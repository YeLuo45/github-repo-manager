const cron = require('node-cron')
const pipelineOrchestrator = require('../services/pipelineOrchestrator')
const log = require('electron-log')
const { getDb } = require('../db/init')

class UnattendedScheduler {
  constructor() {
    this.jobs = new Map()
  }

  // Register a repo for unattended mode
  registerRepo(repo) {
    if (!repo.auto_config?.enabled || !repo.auto_config?.schedule) {
      return
    }

    // Stop existing job if any
    if (this.jobs.has(repo.id)) {
      this.jobs.get(repo.id).stop()
    }

    try {
      const job = cron.schedule(repo.auto_config.schedule, async () => {
        log.info(`[Unattended] Running pipeline for repo: ${repo.name}`)

        try {
          await pipelineOrchestrator.runPipeline(repo.id, {
            dry_run: repo.auto_config.dry_run !== false,
            unattended: true,
            skipDeploy: false
          })
        } catch (error) {
          log.error(`[Unattended] Pipeline failed:`, error)
        }
      }, {
        scheduled: true,
        timezone: 'Asia/Shanghai'
      })

      this.jobs.set(repo.id, job)
      log.info(`[Unattended] Registered job for ${repo.name}: ${repo.auto_config.schedule}`)
    } catch (error) {
      log.error(`[Unattended] Failed to register job for ${repo.name}:`, error)
    }
  }

  // Unregister a repo from unattended mode
  unregisterRepo(repoId) {
    if (this.jobs.has(repoId)) {
      this.jobs.get(repoId).stop()
      this.jobs.delete(repoId)
      log.info(`[Unattended] Unregistered job for repo ${repoId}`)
    }
  }

  // Update an existing job
  updateRepo(repo) {
    this.unregisterRepo(repo.id)
    if (repo.auto_config?.enabled && repo.auto_config?.schedule) {
      this.registerRepo(repo)
    }
  }

  // Load all repos with unattended mode enabled
  loadAll() {
    const db = getDb()
    try {
      const repos = db.prepare(`
        SELECT * FROM repos 
        WHERE auto_config IS NOT NULL 
        AND auto_config != ''
      `).all()

      repos.forEach(repo => {
        try {
          if (repo.auto_config) {
            repo.auto_config = JSON.parse(repo.auto_config)
          }
        } catch (e) {
          // Invalid JSON, skip
        }
        this.registerRepo(repo)
      })

      log.info(`[Unattended] Loaded ${repos.length} unattended jobs`)
    } catch (error) {
      log.error('[Unattended] Failed to load repos:', error)
    }
  }

  // Stop all jobs
  stopAll() {
    this.jobs.forEach((job, repoId) => {
      job.stop()
    })
    this.jobs.clear()
    log.info('[Unattended] Stopped all jobs')
  }

  // Get status of all jobs
  getStatus() {
    return Array.from(this.jobs.keys()).map(repoId => ({
      repoId,
      active: this.jobs.has(repoId)
    }))
  }
}

module.exports = new UnattendedScheduler()