const { getDb } = require('../db/init')
const { v4: uuidv4 } = require('uuid')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const log = require('electron-log')
const messageBus = require('./messageBus')
const Events = require('../events')

class DeployService {
  constructor() {
    this.activeDeploys = new Map()

    // Subscribe to build:completed event - auto-trigger deploy when build succeeds
    messageBus.on('build:completed', (payload) => this.onBuildCompleted(payload))
  }

  // Handle build:completed event - auto-deploy if enabled
  onBuildCompleted({ repoId, status, artifact }) {
    if (status !== 'success') {
      log.info(`[DeployService] Skipping deploy - build failed for repo ${repoId}`)
      return
    }

    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    if (!repo) return

    // Check if deploy is configured
    if (!repo.deploy_path && !this.hasDeployTargets(repo)) return

    // Check auto_config for auto_confirm setting
    const autoConfirm = repo.auto_config?.stages?.deploy?.auto_confirm

    // In unattended mode, only deploy if auto_confirm is enabled
    if (!autoConfirm && repo.auto_config?.enabled) {
      log.info(`[DeployService] Skipping deploy - auto_confirm not enabled for ${repo.name}`)
      return
    }

    log.info(`[DeployService] Auto-triggering deploy for ${repo.name} after build`)

    // Small delay to ensure status is updated
    setTimeout(() => {
      this.deploy(repoId).catch(err => {
        log.error(`[DeployService] Auto-deploy failed for ${repo.name}:`, err)
      })
    }, 500)
  }

  // Deploy a repository to single or multiple targets
  async deploy(repoId) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    
    if (!repo) {
      return { success: false, error: 'Repository not found' }
    }

    if (!repo.deploy_path && !this.hasDeployTargets(repo)) {
      return { success: false, error: 'No deploy path or targets configured' }
    }

    const id = uuidv4()
    const startTime = Date.now()
    
    // Mark repo as deploying
    db.prepare(`UPDATE repos SET status = 'deploying', updated_at = datetime('now') WHERE id = ?`)
      .run(repoId)
    
    this.activeDeploys.set(repoId, { id, startTime })

    try {
      // Parse deploy targets
      let targets = []
      if (repo.deploy_targets) {
        try {
          targets = JSON.parse(repo.deploy_targets)
        } catch (e) {
          targets = []
        }
      }

      // If no targets, fall back to single deploy_path
      if (targets.length === 0 && repo.deploy_path) {
        targets = [{ path: repo.deploy_path, type: repo.deploy_type || 'copy' }]
      }

      if (targets.length === 0) {
        throw new Error('No deploy targets configured')
      }

      // Deploy to all targets in parallel
      const results = await Promise.all(
        targets.map(t => this.deployToTarget(repo, t, id))
      )

      const allSuccess = results.every(r => r.success)
      const duration = Date.now() - startTime

      // Log each target result
      const logStmt = db.prepare(`
        INSERT INTO deploy_logs (id, repo_id, status, source_version, target_path, deploy_type, output, duration)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)

      const logs = []
      results.forEach((r, i) => {
        const target = targets[i]
        logStmt.run(
          uuidv4(), repoId,
          r.success ? 'success' : 'failed',
          repo.last_commit,
          target.path,
          target.type || 'copy',
          r.output || r.error || '',
          duration
        )
        logs.push({ target: target.path, success: r.success, error: r.error })
      })

      db.prepare(`
        UPDATE repos SET status = ?, updated_at = datetime('now') WHERE id = ?
      `).run(allSuccess ? 'idle' : 'error', repoId)

      this.activeDeploys.delete(repoId)

      // Send notification
      const notificationService = require('./notification')
      const notifyOnFailure = db.prepare("SELECT value FROM settings WHERE key = 'notify_on_failure'").get()?.value === '1'
      if (allSuccess) {
        notificationService.notifyDeploySuccess(repo.name, { duration })
        // Emit deploy:finished event for event-driven architecture
        messageBus.emit('deploy:finished', {
          repoId,
          deployId: id,
          status: 'success',
          targets: logs,
          duration
        })
        messageBus.logEvent(`deploy-${repoId}-${id}`, {
          event: Events.DEPLOY_FINISHED,
          repoId,
          deployId: id,
          status: 'success',
          targets: logs,
          duration
        })
      } else if (notifyOnFailure) {
        const failedTargets = logs.filter(l => !l.success).map(l => l.target).join(', ')
        notificationService.notifyDeployFailure(repo.name, { duration, message: `Failed targets: ${failedTargets}` })
        // Emit deploy:failed event
        messageBus.emit('deploy:failed', {
          repoId,
          deployId: id,
          status: 'failed',
          error: `Failed targets: ${failedTargets}`
        })
        messageBus.logEvent(`deploy-${repoId}-${id}`, {
          event: Events.DEPLOY_FAILED,
          repoId,
          deployId: id,
          status: 'failed',
          error: `Failed targets: ${failedTargets}`
        })
      }

      return {
        success: allSuccess,
        targets: logs,
        output: allSuccess 
          ? `Deployed to ${targets.length} target(s)` 
          : `部分目标部署失败: ${logs.filter(l => !l.success).map(l => l.target).join(', ')}`
      }
    } catch (error) {
      const duration = Date.now() - startTime
      
      db.prepare(`
        INSERT INTO deploy_logs (id, repo_id, status, source_version, target_path, deploy_type, output, duration)
        VALUES (?, ?, 'failed', ?, ?, ?, ?, ?)
      `).run(
        id, repoId,
        repo.last_commit,
        repo.deploy_path || 'unknown',
        repo.deploy_type || 'copy',
        error.message,
        duration
      )

      // Emit deploy:failed event
      messageBus.emit('deploy:failed', {
        repoId,
        deployId: id,
        status: 'failed',
        error: error.message
      })
      messageBus.logEvent(`deploy-${repoId}-${id}`, {
        event: Events.DEPLOY_FAILED,
        repoId,
        deployId: id,
        status: 'failed',
        error: error.message
      })

      db.prepare(`UPDATE repos SET status = 'error', updated_at = datetime('now') WHERE id = ?`)
        .run(repoId)

      this.activeDeploys.delete(repoId)

      return { success: false, error: error.message }
    }
  }

  // Check if repo has deploy_targets configured
  hasDeployTargets(repo) {
    if (!repo.deploy_targets) return false
    try {
      const targets = JSON.parse(repo.deploy_targets)
      return Array.isArray(targets) && targets.length > 0
    } catch (e) {
      return false
    }
  }

  // Deploy to a specific target
  async deployToTarget(repo, target, parentLogId) {
    const targetType = target.type || repo.deploy_type || 'copy'
    
    if (targetType === 'copy') {
      return this.deployCopyTo(repo, target.path, target.subPath)
    } else if (targetType === 'serve') {
      return this.deployServeTo(repo, target.path)
    } else {
      return { success: false, error: `Unknown deploy type: ${targetType}` }
    }
  }

  // Deploy by copying files to a specific path
  async deployCopyTo(repo, targetPath, subPath) {
    return new Promise((resolve) => {
      const sourcePath = repo.clone_path
      let finalTarget = targetPath

      // Append subPath if provided (for partial deployment)
      if (subPath) {
        finalTarget = path.join(targetPath, subPath)
      }

      if (!fs.existsSync(sourcePath)) {
        resolve({ success: false, error: `Source path does not exist: ${sourcePath}` })
        return
      }

      // Ensure target directory exists
      if (!fs.existsSync(finalTarget)) {
        fs.mkdirSync(finalTarget, { recursive: true })
      }

      const isWindows = process.platform === 'win32'
      
      if (isWindows) {
        const child = spawn('xcopy', [
          sourcePath, finalTarget,
          '/E', '/I', '/Y', '/Q'
        ], { shell: true })

        let output = ''
        child.stdout.on('data', (data) => { output += data.toString() })
        child.stderr.on('data', (data) => { output += data.toString() })

        child.on('close', (code) => {
          if (code <= 4) {
            log.info(`Deployed ${repo.name} to ${finalTarget}`)
            resolve({ success: true, output: `Copied to ${finalTarget}` })
          } else {
            log.error(`Deploy failed with code ${code}`)
            resolve({ success: false, error: `Deploy failed with code ${code}`, output })
          }
        })
      } else {
        const child = spawn('cp', ['-r', sourcePath + '/', finalTarget], { shell: true })
        
        let output = ''
        child.stdout.on('data', (data) => { output += data.toString() })
        child.stderr.on('data', (data) => { output += data.toString() })

        child.on('close', (code) => {
          if (code === 0) {
            log.info(`Deployed ${repo.name} to ${finalTarget}`)
            resolve({ success: true, output: `Copied to ${finalTarget}` })
          } else {
            resolve({ success: false, error: `Deploy failed with code ${code}`, output })
          }
        })
      }
    })
  }

  // Deploy by starting a static server
  async deployServeTo(repo, targetPath) {
    log.info(`Serve mode requested for ${repo.name} at ${targetPath}`)
    
    const copyResult = await this.deployCopyTo(repo, targetPath)
    
    if (copyResult.success) {
      return {
        success: true,
        output: `Files copied to ${targetPath}. To serve, run: cd ${targetPath} && npx serve .`
      }
    }
    
    return copyResult
  }

  // Deploy a single repo (backward compatible alias)
  async deploySingle(repoId) {
    return this.deploy(repoId)
  }

  // Get deploy history for a repo
  getHistory(repoId, limit = 20) {
    const db = getDb()
    return db.prepare(`
      SELECT * FROM deploy_logs 
      WHERE repo_id = ? 
      ORDER BY created_at DESC 
      LIMIT ?
    `).all(repoId, limit)
  }

  // Get deploy targets for a repo
  getTargets(repoId) {
    const db = getDb()
    const repo = db.prepare('SELECT deploy_path, deploy_targets, deploy_type FROM repos WHERE id = ?').get(repoId)
    if (!repo) return []

    let targets = []
    if (repo.deploy_targets) {
      try {
        targets = JSON.parse(repo.deploy_targets)
      } catch (e) {
        targets = []
      }
    }

    // Fallback to deploy_path if no targets
    if (targets.length === 0 && repo.deploy_path) {
      targets = [{ path: repo.deploy_path, type: repo.deploy_type || 'copy' }]
    }

    return targets
  }

  // Get active deploys
  getActiveDeploys() {
    return Array.from(this.activeDeploys.keys())
  }
}

module.exports = new DeployService()