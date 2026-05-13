const { getDb } = require('../db/init')
const { v4: uuidv4 } = require('uuid')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const log = require('electron-log')

class BuildService {
  constructor() {
    this.activeBuilds = new Map()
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

  // Execute a build command
  async build(repoId) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

    if (!repo) {
      return { success: false, error: 'Repository not found' }
    }

    if (!repo.build_command) {
      return { success: false, error: 'No build command configured' }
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

      // A1: Build timeout protection (default 1 hour)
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

        this.activeBuilds.delete(repoId)

        log.info(`Build completed for ${repo.name} with code ${code}, status: ${status}`)

        resolve({
          success: status === 'success',
          exitCode: isKilled ? -1 : code,
          output,
          duration,
          timedOut: isKilled
        })
      })
    })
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
}

module.exports = new BuildService()
