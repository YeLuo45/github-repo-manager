const cron = require('node-cron')
const { v4: uuidv4 } = require('uuid')
const log = require('electron-log')
const { getDb } = require('../db/init')
const gitService = require('../services/git')
const buildService = require('../services/build')
const deployService = require('../services/deploy')

let scheduledJobs = []
let isRunning = false

// Get global settings
function getGlobalSettings() {
  const db = getDb()
  const settings = {}

  const rows = db.prepare('SELECT key, value FROM settings').all()
  rows.forEach(row => {
    settings[row.key] = row.value
  })

  return settings
}

// A3: Log scheduled task start
function logTaskStart(repoId, type) {
  const db = getDb()
  const id = uuidv4()
  const startedAt = new Date().toISOString()
  db.prepare(`
    INSERT INTO scheduled_task_logs (id, repo_id, type, status, started_at)
    VALUES (?, ?, ?, 'running', ?)
  `).run(id, repoId, type, startedAt)
  return id
}

// A3: Log scheduled task end
function logTaskEnd(taskLogId, status, result) {
  const db = getDb()
  const endedAt = new Date().toISOString()
  db.prepare(`
    UPDATE scheduled_task_logs
    SET status = ?, ended_at = ?, result = ?
    WHERE id = ?
  `).run(status, endedAt, JSON.stringify(result), taskLogId)
}

// A3: Recover stuck tasks from previous session
function recoverStuckTasks() {
  const db = getDb()
  const stuckTasks = db.prepare(`
    SELECT * FROM scheduled_task_logs
    WHERE status = 'running'
    AND ended_at IS NULL
  `).all()

  if (stuckTasks.length > 0) {
    log.warn(`Found ${stuckTasks.length} stuck tasks from previous session, marking as failed`)
    for (const task of stuckTasks) {
      db.prepare(`
        UPDATE scheduled_task_logs
        SET status = 'interrupted', ended_at = datetime('now'), result = ?
        WHERE id = ?
      `).run(JSON.stringify({ error: 'Interrupted by service restart' }), task.id)

      // Reset repo status if it was in a pending state
      if (task.type === 'pull') {
        db.prepare(`UPDATE repos SET status = 'idle', updated_at = datetime('now') WHERE id = ?`)
          .run(task.repo_id)
      }
    }
  }
}

// Initialize scheduled jobs
async function initJobs() {
  if (isRunning) {
    log.warn('Jobs already running')
    return
  }

  isRunning = true
  log.info('Initializing scheduled jobs')

  // A3: Recover any tasks that were running when service last stopped
  recoverStuckTasks()

  // Load and schedule all repo jobs
  await refreshJobs()
}

// Refresh all scheduled jobs
async function refreshJobs() {
  const db = getDb()
  const repos = db.prepare('SELECT * FROM repos').all()

  // Clear existing scheduled jobs (not running ones)
  scheduledJobs.forEach(job => {
    if (!job.isRunning) {
      job.task.stop()
    }
  })
  scheduledJobs = []

  for (const repo of repos) {
    if (repo.pull_cron && repo.pull_interval > 0) {
      scheduleRepoJob(repo)
    }
  }

  log.info(`Scheduled ${scheduledJobs.length} pull jobs`)
}

// Schedule a single repo pull job
function scheduleRepoJob(repo) {
  if (!repo.pull_cron) return

  try {
    const task = cron.schedule(repo.pull_cron, async () => {
      const db = getDb()
      const currentRepo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repo.id)

      if (!currentRepo || currentRepo.status === 'pulling') {
        log.info(`Skipping pull for ${repo.name} - status: ${currentRepo?.status || 'not found'}`)
        return
      }

      log.info(`Scheduled pull starting for ${repo.name}`)

      const settings = getGlobalSettings()
      const token = currentRepo.github_token || settings.github_token

      // A3: Log task start
      const taskLogId = logTaskStart(repo.id, 'pull')

      // Update status
      db.prepare(`UPDATE repos SET status = 'pulling', updated_at = datetime('now') WHERE id = ?`)
        .run(repo.id)

      let pullResult
      try {
        pullResult = await gitService.pull(repo.id, token)

        // If auto_build is enabled and there were changes, trigger build
        if (pullResult.success && pullResult.hasChanges && currentRepo.auto_build) {
          log.info(`Triggering auto-build for ${repo.name}`)

          const buildTaskLogId = logTaskStart(repo.id, 'build')

          // Small delay to ensure status is updated
          await new Promise(resolve => setTimeout(resolve, 500))

          let buildResult
          try {
            buildResult = await buildService.build(repo.id)

            // If auto-deploy is enabled and build succeeded, trigger deploy
            if (buildResult.success && currentRepo.deploy_path) {
              await new Promise(resolve => setTimeout(resolve, 500))
              await deployService.deploy(repo.id)
            }

            logTaskEnd(buildTaskLogId, buildResult.success ? 'success' : 'failed', buildResult)
          } catch (buildErr) {
            logTaskEnd(buildTaskLogId, 'failed', { error: buildErr.message })
            throw buildErr
          }
        }

        logTaskEnd(taskLogId, pullResult.success ? 'success' : 'failed', pullResult)
      } catch (pullErr) {
        logTaskEnd(taskLogId, 'failed', { error: pullErr.message })
        throw pullErr
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    })

    scheduledJobs.push({
      repoId: repo.id,
      task,
      cron: repo.pull_cron
    })

    log.info(`Scheduled job for ${repo.name} with cron: ${repo.pull_cron}`)
  } catch (error) {
    log.error(`Failed to schedule job for ${repo.name}:`, error)
  }
}

// Add or update a scheduled job for a repo
function updateRepoJob(repo) {
  // Remove existing job if any
  removeRepoJob(repo.id)

  // Add new job if cron is set
  if (repo.pull_cron && repo.pull_interval > 0) {
    scheduleRepoJob(repo)
  }
}

// Remove a scheduled job
function removeRepoJob(repoId) {
  const index = scheduledJobs.findIndex(j => j.repoId === repoId)
  if (index !== -1) {
    scheduledJobs[index].task.stop()
    scheduledJobs.splice(index, 1)
    log.info(`Removed scheduled job for repo ${repoId}`)
  }
}

// Trigger manual pull for a repo
async function triggerPull(repoId) {
  const db = getDb()
  const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

  if (!repo) {
    return { success: false, error: 'Repository not found' }
  }

  const settings = getGlobalSettings()
  const token = repo.github_token || settings.github_token

  // Update status
  db.prepare(`UPDATE repos SET status = 'pulling', updated_at = datetime('now') WHERE id = ?`)
    .run(repoId)

  const result = await gitService.pull(repoId, token)

  // Handle auto-build
  if (result.success && result.hasChanges && repo.auto_build) {
    await new Promise(resolve => setTimeout(resolve, 500))
    await buildService.build(repoId)
  }

  return result
}

// Trigger pull for all repos
async function triggerPullAll() {
  const db = getDb()
  const repos = db.prepare('SELECT * FROM repos WHERE status != ?').all('pulling')

  const results = await Promise.allSettled(
    repos.map(repo => triggerPull(repo.id))
  )

  return results.map((result, index) => ({
    repoId: repos[index].id,
    success: result.status === 'fulfilled' ? result.value.success : false,
    data: result.status === 'fulfilled' ? result.value : result.reason
  }))
}

// Trigger build for a repo
async function triggerBuild(repoId) {
  return await buildService.build(repoId)
}

// Trigger build for all repos
async function triggerBuildAll() {
  const db = getDb()
  const repos = db.prepare('SELECT * FROM repos WHERE status NOT IN (?, ?)').all('pulling', 'building')

  const results = await Promise.allSettled(
    repos.map(repo => buildService.build(repo.id))
  )

  return results.map((result, index) => ({
    repoId: repos[index].id,
    success: result.status === 'fulfilled' ? result.value.success : false,
    data: result.status === 'fulfilled' ? result.value : result.reason
  }))
}

// Stop all jobs
function stopJobs() {
  log.info('Stopping all scheduled jobs')
  scheduledJobs.forEach(job => {
    try {
      job.task.stop()
    } catch (e) {
      log.warn(`Error stopping job ${job.repoId}:`, e)
    }
  })
  scheduledJobs = []
  isRunning = false
}

// Get job status
function getJobsStatus() {
  return scheduledJobs.map(job => ({
    repoId: job.repoId,
    cron: job.cron,
    running: job.isRunning || false
  }))
}

// A3: Get scheduled task history
function getTaskHistory(repoId, limit = 50) {
  const db = getDb()
  return db.prepare(`
    SELECT * FROM scheduled_task_logs
    WHERE repo_id = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).all(repoId, limit)
}

// A3: Get recent task history across all repos
function getRecentTaskHistory(limit = 100) {
  const db = getDb()
  return db.prepare(`
    SELECT stl.*, r.name as repo_name
    FROM scheduled_task_logs stl
    LEFT JOIN repos r ON stl.repo_id = r.id
    ORDER BY stl.created_at DESC
    LIMIT ?
  `).all(limit)
}

module.exports = {
  initJobs,
  refreshJobs,
  updateRepoJob,
  removeRepoJob,
  triggerPull,
  triggerPullAll,
  triggerBuild,
  triggerBuildAll,
  stopJobs,
  getJobsStatus,
  getTaskHistory,
  getRecentTaskHistory
}
