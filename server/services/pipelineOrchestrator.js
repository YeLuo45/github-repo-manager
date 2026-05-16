const messageBus = require('./messageBus')
const Events = require('../events')
const { getDb } = require('../db/init')

class PipelineOrchestrator {
  constructor() {
    this.activePipelines = new Map()
  }

  // Run complete pipeline
  async runPipeline(repoId, options = {}) {
    const pipelineId = `pl-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`

    messageBus.startPipeline(pipelineId, {
      repoId,
      startedAt: new Date().toISOString(),
      options
    })

    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    if (!repo) {
      messageBus.emit('pipeline:failed', { pipelineId, repoId, error: 'Repository not found' })
      return pipelineId
    }

    // Stage 1: Pull/Detect changes
    await this.detectChanges(pipelineId, repoId, options)

    // Stage 2: Build (if not skipped and auto_config allows)
    if (options.skipBuild !== true) {
      const shouldBuild = repo.auto_config?.enabled || repo.auto_build
      if (shouldBuild) {
        await this.runBuild(pipelineId, repoId, options)
      }
    }

    // Stage 3: Deploy (if not skipped and auto_config allows)
    if (options.skipDeploy !== true) {
      const shouldDeploy = repo.auto_config?.stages?.deploy?.auto_confirm || repo.deploy_path
      if (shouldDeploy) {
        await this.runDeploy(pipelineId, repoId, options)
      }
    }

    messageBus.emit('pipeline:completed', { pipelineId, repoId })
    messageBus.logEvent(pipelineId, { event: Events.PIPELINE_COMPLETED, repoId })

    return pipelineId
  }

  // Stage 1: Detect changes (pull)
  async detectChanges(pipelineId, repoId, options = {}) {
    const gitService = require('./git')
    const { v4: uuidv4 } = require('uuid')

    messageBus.logEvent(pipelineId, { event: Events.REPO_CHANGE_DETECTED, repoId })

    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    const token = repo.github_token

    const taskLogId = uuidv4()
    const startedAt = new Date().toISOString()

    try {
      const pullResult = await gitService.pull(repoId, token)

      messageBus.logEvent(pipelineId, {
        event: Events.REPO_PULLED,
        repoId,
        hasChanges: pullResult.hasChanges,
        commit: pullResult.to
      })

      if (pullResult.success) {
        messageBus.emit('repo:pulled', {
          pipelineId,
          repoId,
          branch: 'main',
          commit: pullResult.to,
          hasChanges: pullResult.hasChanges
        })
      }

      return pullResult
    } catch (error) {
      messageBus.logEvent(pipelineId, {
        event: Events.REPO_CHANGE_DETECTED,
        repoId,
        error: error.message
      })
      throw error
    }
  }

  // Stage 2: Build
  async runBuild(pipelineId, repoId, options = {}) {
    const buildService = require('./build')

    messageBus.logEvent(pipelineId, { event: Events.BUILD_TRIGGERED, repoId })
    messageBus.emit('build:triggered', { pipelineId, repoId })

    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    // Check if unattended mode - in dry_run, skip actual build
    const dryRun = options.dry_run || repo.auto_config?.dry_run

    if (dryRun) {
      messageBus.logEvent(pipelineId, {
        event: Events.BUILD_COMPLETED,
        repoId,
        dryRun: true,
        message: 'Skipped in dry_run mode'
      })
      messageBus.emit('build:completed', {
        pipelineId,
        repoId,
        buildId: null,
        status: 'skipped',
        dryRun: true
      })
      return { success: true, dryRun: true }
    }

    try {
      const buildResult = await buildService.build(repoId)

      if (buildResult.success) {
        messageBus.logEvent(pipelineId, {
          event: Events.BUILD_COMPLETED,
          repoId,
          buildId: buildResult.id,
          artifactPath: buildResult.artifactPath,
          duration: buildResult.duration
        })
        messageBus.emit('build:completed', {
          pipelineId,
          repoId,
          buildId: buildResult.id,
          status: 'success',
          artifact: buildResult.artifactPath
        })
      } else {
        messageBus.logEvent(pipelineId, {
          event: Events.BUILD_FAILED,
          repoId,
          error: buildResult.error
        })
        messageBus.emit('build:failed', {
          pipelineId,
          repoId,
          status: 'failed',
          error: buildResult.error
        })
      }

      return buildResult
    } catch (error) {
      messageBus.logEvent(pipelineId, {
        event: Events.BUILD_FAILED,
        repoId,
        error: error.message
      })
      messageBus.emit('build:failed', { pipelineId, repoId, status: 'failed', error: error.message })
      throw error
    }
  }

  // Stage 3: Deploy
  async runDeploy(pipelineId, repoId, options = {}) {
    const deployService = require('./deploy')

    messageBus.logEvent(pipelineId, { event: Events.DEPLOY_READY, repoId })

    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    // Check auto_confirm setting (in unattended mode, auto_confirm allows auto-deploy)
    const autoConfirm = repo.auto_config?.stages?.deploy?.auto_confirm
    const dryRun = options.dry_run || repo.auto_config?.dry_run

    // In unattended mode, skip if not auto_confirmed
    if (!autoConfirm && options.unattended) {
      messageBus.logEvent(pipelineId, {
        event: Events.DEPLOY_FINISHED,
        repoId,
        status: 'skipped',
        reason: 'auto_confirm disabled'
      })
      return { success: true, skipped: true, reason: 'auto_confirm disabled' }
    }

    if (dryRun) {
      messageBus.logEvent(pipelineId, {
        event: Events.DEPLOY_FINISHED,
        repoId,
        dryRun: true,
        message: 'Skipped in dry_run mode'
      })
      messageBus.emit('deploy:finished', {
        pipelineId,
        repoId,
        status: 'skipped',
        dryRun: true
      })
      return { success: true, dryRun: true }
    }

    try {
      const deployResult = await deployService.deploy(repoId)

      if (deployResult.success) {
        messageBus.logEvent(pipelineId, {
          event: Events.DEPLOY_FINISHED,
          repoId,
          targets: deployResult.targets,
          duration: deployResult.duration
        })
        messageBus.emit('deploy:finished', {
          pipelineId,
          repoId,
          status: 'success',
          targets: deployResult.targets
        })
      } else {
        messageBus.logEvent(pipelineId, {
          event: Events.DEPLOY_FAILED,
          repoId,
          error: deployResult.error
        })
        messageBus.emit('deploy:failed', {
          pipelineId,
          repoId,
          status: 'failed',
          error: deployResult.error
        })
      }

      return deployResult
    } catch (error) {
      messageBus.logEvent(pipelineId, {
        event: Events.DEPLOY_FAILED,
        repoId,
        error: error.message
      })
      messageBus.emit('deploy:failed', { pipelineId, repoId, status: 'failed', error: error.message })
      throw error
    }
  }

  // Auto-validate artifact
  validateArtifact(artifactPath) {
    if (!artifactPath) return { valid: false, reason: 'no_artifact' }

    const fs = require('fs')
    if (!fs.existsSync(artifactPath)) return { valid: false, reason: 'not_found' }

    const stats = fs.statSync(artifactPath)
    if (stats.size === 0) return { valid: false, reason: 'empty' }

    return { valid: true }
  }

  // Check if repo should iterate (has auto_config and schedule)
  shouldIterate(repoId) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    return repo.auto_config?.enabled && repo.auto_config?.schedule
  }
}

module.exports = new PipelineOrchestrator()