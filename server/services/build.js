const { getDb } = require('../db/init')
const { v4: uuidv4 } = require('uuid')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const log = require('electron-log')
const messageBus = require('./messageBus')
const Events = require('../events')

class BuildService {
  constructor() {
    this.activeBuilds = new Map()

    // Subscribe to repo:pulled event - auto-trigger build when repo is pulled
    messageBus.on('repo:pulled', (payload) => this.onRepoPulled(payload))
  }

  // Handle repo:pulled event - auto-trigger build if enabled
  onRepoPulled({ repoId, commit, hasChanges }) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    if (!repo) return

    // Check if auto_build is enabled
    if (!repo.auto_build && !repo.auto_config?.enabled) return

    // Only build if there were changes
    if (!hasChanges) return

    log.info(`[BuildService] Auto-triggering build for ${repo.name} after pull`)

    // Small delay to ensure status is updated
    setTimeout(() => {
      this.build(repoId).catch(err => {
        log.error(`[BuildService] Auto-build failed for ${repo.name}:`, err)
      })
    }, 500)
  }

  // Parse environment variables string to object
  parseEnv(envStr) {
    if (!envStr) return {}
    const env = {}
    envStr.split('\n').forEach(line => {
      const [key, ...valueParts] = line.split('=')
      if (key && valueParts.length) {
        env[key.trim()] = valueParts.join('=').trim()
      }
    })
    return env
  }

  // Get artifact size and file count
  getArtifactInfo(artifactPath) {
    if (!artifactPath || !fs.existsSync(artifactPath)) {
      return { size: 0, fileCount: 0 }
    }
    
    const stats = fs.statSync(artifactPath)
    if (stats.isDirectory()) {
      let totalSize = 0
      let fileCount = 0
      const walkDir = (dir) => {
        const entries = fs.readdirSync(dir, { withFileTypes: true })
        for (const entry of entries) {
          if (entry.isDirectory()) {
            walkDir(path.join(dir, entry.name))
          } else {
            totalSize += fs.statSync(path.join(dir, entry.name)).size
            fileCount++
          }
        }
      }
      walkDir(artifactPath)
      return { size: totalSize, fileCount }
    }
    return { size: stats.size, fileCount: 1 }
  }

  // Scan for build artifacts (common output dirs)
  findArtifactPath(repoPath, buildCommand) {
    const candidates = [
      path.join(repoPath, 'dist'),
      path.join(repoPath, 'build'),
      path.join(repoPath, '.next'),
      path.join(repoPath, 'out'),
      path.join(repoPath, 'public'),
      path.join(repoPath, 'storybook-static'),
    ]
    
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        const files = fs.readdirSync(candidate)
        if (files.length > 0) {
          return candidate
        }
      }
    }
    return null
  }

  // Check build cache
  getCachedBuild(repoId, commitHash) {
    const db = getDb()
    const cached = db.prepare(`
      SELECT * FROM build_cache 
      WHERE repo_id = ? AND commit_hash = ? AND status = 'success'
      ORDER BY cached_at DESC LIMIT 1
    `).get(repoId, commitHash)
    return cached
  }

  // Save build to cache
  saveBuildCache(repoId, commitHash, artifactPath, duration, status) {
    const db = getDb()
    const id = uuidv4()
    let artifactSize = 0
    let fileCount = 0
    
    if (artifactPath && status === 'success') {
      const info = this.getArtifactInfo(artifactPath)
      artifactSize = info.size
      fileCount = info.fileCount
    }
    
    // Delete old cache for this repo+commit
    db.prepare('DELETE FROM build_cache WHERE repo_id = ? AND commit_hash = ?')
      .run(repoId, commitHash)
    
    db.prepare(`
      INSERT INTO build_cache (id, repo_id, commit_hash, artifact_path, artifact_size, file_count, duration, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, repoId, commitHash, artifactPath, artifactSize, fileCount, duration, status)
    
    return id
  }

  // Execute a build command
  async build(repoId, skipCache = false) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    if (!repo) {
      return { success: false, error: 'Repository not found' }
    }

    if (!repo.build_command) {
      return { success: false, error: 'No build command configured' }
    }

    // Check cache if not skipping
    if (!skipCache && repo.last_commit) {
      const cached = this.getCachedBuild(repoId, repo.last_commit)
      if (cached) {
        log.info(`Build cache hit for ${repo.name} at ${repo.last_commit.substring(0, 7)}`)
        return {
          success: true,
          cached: true,
          commitHash: repo.last_commit,
          artifactPath: cached.artifact_path,
          artifactSize: cached.artifact_size,
          fileCount: cached.file_count,
          duration: cached.duration,
          cachedAt: cached.cached_at
        }
      }
    }

    const id = uuidv4()
    const startTime = Date.now()

    // Mark repo as building
    db.prepare(`UPDATE repos SET status = 'building', updated_at = datetime('now') WHERE id = ?`)
      .run(repoId)

    // Determine working directory
    const workingDir = repo.build_working_dir
      ? path.join(repo.clone_path, repo.build_working_dir)
      : repo.clone_path

    if (!fs.existsSync(workingDir)) {
      const error = `Working directory does not exist: ${workingDir}`
      log.error(error)

      const startedAt = new Date(startTime).toISOString()
      db.prepare(`
        INSERT INTO build_logs (id, repo_id, status, command, output, duration, started_at)
        VALUES (?, ?, 'failed', ?, ?, ?, ?)
      `).run(id, repoId, repo.build_command, error, 0, startedAt)

      db.prepare(`UPDATE repos SET status = 'error', updated_at = datetime('now') WHERE id = ?`)
        .run(repoId)

      return { success: false, error }
    }

    return new Promise((resolve) => {
      let output = ''
      let errorOutput = ''
      let timer = null
      let isKilled = false

      // Parse command and arguments
      const commandParts = repo.build_command.split(' ')
      const command = commandParts[0]
      const args = commandParts.slice(1)

      log.info(`Building ${repo.name} with command: ${repo.build_command} in ${workingDir}`)

      // Build timeout protection (default 1 hour)
      const timeout = repo.build_timeout || 3600000
      const child = spawn(command, args, {
        cwd: workingDir,
        shell: true,
        env: {
          ...process.env,
          ...this.parseEnv(repo.build_env)
        }
      })

      timer = setTimeout(() => {
        isKilled = true
        child.kill('SIGTERM')
        log.warn(`Build timeout (${timeout}ms) reached for ${repo.name}, killing process`)
      }, timeout)

      // Store timer + child reference for potential cancellation
      this.activeBuilds.set(repoId, { id, startTime, timer, child })

      child.stdout.on('data', (data) => {
        const text = data.toString()
        output += text
        log.info(`[Build ${repo.name}] ${text}`)
      })

      child.stderr.on('data', (data) => {
        const text = data.toString()
        errorOutput += text
        log.warn(`[Build ${repo.name} stderr] ${text}`)
      })

      child.on('error', (error) => {
        log.error(`Build process error for ${repo.name}:`, error)
      })

      child.on('close', (code) => {
        // Clear timeout timer
        if (timer) clearTimeout(timer)

        const duration = Date.now() - startTime
        const success = code === 0 && !isKilled
        const status = isKilled ? 'timeout' : (success ? 'success' : 'failed')

        output += errorOutput

        // Append timeout message if killed
        if (isKilled) {
          output += `\n[Build Service] Process killed after ${timeout}ms timeout`
        }

        const startedAt = new Date(startTime).toISOString()
        db.prepare(`
          INSERT INTO build_logs (id, repo_id, status, command, output, duration, started_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(id, repoId, status, repo.build_command, output, duration, startedAt)

        db.prepare(`
          UPDATE repos SET status = ?, updated_at = datetime('now') WHERE id = ?
        `).run(status === 'success' ? 'idle' : 'error', repoId)

        // Save to cache if successful
        let artifactPath = null
        if (status === 'success') {
          artifactPath = this.findArtifactPath(workingDir, repo.build_command)
          this.saveBuildCache(repoId, repo.last_commit, artifactPath, duration, status)
        }

        this.activeBuilds.delete(repoId)

        log.info(`Build completed for ${repo.name} with code ${code}, status: ${status}`)

        // Send notification
        const notificationService = require('./notification')
        const notifyOnFailure = getDb().prepare("SELECT value FROM settings WHERE key = 'notify_on_failure'").get()?.value === '1'
        if (status === 'success') {
          notificationService.notifyBuildSuccess(repo.name, { duration, commit: repo.last_commit })
          // Emit build:completed event for event-driven architecture
          messageBus.emit('build:completed', {
            repoId,
            buildId: id,
            status: 'success',
            artifact: artifactPath,
            duration,
            commit: repo.last_commit
          })
          messageBus.logEvent(`build-${repoId}-${id}`, {
            event: Events.BUILD_COMPLETED,
            repoId,
            buildId: id,
            status: 'success',
            artifact: artifactPath,
            duration
          })
        } else if (notifyOnFailure) {
          notificationService.notifyBuildFailure(repo.name, { duration, message: output.substring(0, 500) })
          // Emit build:failed event
          messageBus.emit('build:failed', {
            repoId,
            buildId: id,
            status: 'failed',
            error: output.substring(0, 500)
          })
          messageBus.logEvent(`build-${repoId}-${id}`, {
            event: Events.BUILD_FAILED,
            repoId,
            buildId: id,
            status: 'failed',
            error: output.substring(0, 500)
          })
        }

        resolve({
          success: status === 'success',
          exitCode: isKilled ? -1 : code,
          output,
          duration,
          timedOut: isKilled,
          artifactPath,
          artifactSize: artifactPath ? this.getArtifactInfo(artifactPath).size : 0,
          fileCount: artifactPath ? this.getArtifactInfo(artifactPath).fileCount : 0
        })
      })
    })
  }

  // Build with cache bypass
  async buildFresh(repoId) {
    return this.build(repoId, true)
  }

  // Build multiple repos in parallel (with concurrency limit)
  async buildMultiple(repoIds, concurrency = 2) {
    const results = []

    for (let i = 0; i < repoIds.length; i += concurrency) {
      const batch = repoIds.slice(i, i + concurrency)
      const batchResults = await Promise.allSettled(
        batch.map(id => this.build(id))
      )

      results.push(...batchResults.map((result, index) => ({
        repoId: batch[index],
        success: result.status === 'fulfilled' ? result.value.success : false,
        data: result.status === 'fulfilled' ? result.value : result.reason
      })))
    }

    return results
  }

  // Get build status
  getBuildStatus(repoId) {
    return this.activeBuilds.has(repoId)
  }

  // Cancel a build
  cancelBuild(repoId) {
    if (this.activeBuilds.has(repoId)) {
      const buildInfo = this.activeBuilds.get(repoId)
      if (buildInfo.timer) {
        clearTimeout(buildInfo.timer)
      }
      if (buildInfo.child) {
        buildInfo.child.kill('SIGTERM')
      }
      log.warn(`Build cancelled for ${repoId}`)
      return true
    }
    return false
  }

  // Get build stats
  getBuildStats(repoId, days = 30) {
    const db = getDb()
    const since = new Date()
    since.setDate(since.getDate() - days)
    
    const stats = db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN status = 'timeout' THEN 1 ELSE 0 END) as timeouts,
        AVG(duration) as avg_duration,
        SUM(duration) as total_duration
      FROM build_logs
      WHERE repo_id = ? AND created_at >= ?
    `).get(repoId, since.toISOString())
    
    // Success rate
    stats.successRate = stats.total > 0 
      ? Math.round((stats.success / stats.total) * 100) 
      : 0
    
    // Duration stats
    stats.avgDuration = Math.round(stats.avg_duration || 0)
    stats.totalDuration = stats.total_duration || 0
    
    return stats
  }

  // Get build history for charts
  getBuildHistory(repoId, days = 30) {
    const db = getDb()
    const since = new Date()
    since.setDate(since.getDate() - days)
    
    const history = db.prepare(`
      SELECT 
        DATE(created_at) as date,
        COUNT(*) as count,
        SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) as success,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        AVG(duration) as avg_duration
      FROM build_logs
      WHERE repo_id = ? AND created_at >= ?
      GROUP BY DATE(created_at)
      ORDER BY date
    `).all(repoId, since.toISOString())
    
    return history
  }

  // Get cache list for a repo
  getCacheList(repoId) {
    const db = getDb()
    return db.prepare(`
      SELECT * FROM build_cache 
      WHERE repo_id = ?
      ORDER BY cached_at DESC
      LIMIT 20
    `).all(repoId)
  }

  // Clear cache for a repo
  clearCache(repoId) {
    const db = getDb()
    db.prepare('DELETE FROM build_cache WHERE repo_id = ?').run(repoId)
    return { success: true }
  }
}

module.exports = new BuildService()
