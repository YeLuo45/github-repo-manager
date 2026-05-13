const { getDb } = require('../db/init')
const { v4: uuidv4 } = require('uuid')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const log = require('electron-log')

class DeployService {
  constructor() {
    this.activeDeploys = new Map()
  }

  // Deploy a repository (copy or serve)
  async deploy(repoId) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    
    if (!repo) {
      return { success: false, error: 'Repository not found' }
    }

    if (!repo.deploy_path) {
      return { success: false, error: 'No deploy path configured' }
    }

    const id = uuidv4()
    const startTime = Date.now()
    
    // Mark repo as deploying
    db.prepare(`UPDATE repos SET status = 'deploying', updated_at = datetime('now') WHERE id = ?`)
      .run(repoId)
    
    this.activeDeploys.set(repoId, { id, startTime })

    try {
      let result
      if (repo.deploy_type === 'copy') {
        result = await this.deployCopy(repo, id)
      } else if (repo.deploy_type === 'serve') {
        result = await this.deployServe(repo, id)
      } else {
        result = { success: false, error: `Unknown deploy type: ${repo.deploy_type}` }
      }

      const duration = Date.now() - startTime
      
      db.prepare(`
        INSERT INTO deploy_logs (id, repo_id, status, source_version, target_path, deploy_type, output, duration)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, repoId,
        result.success ? 'success' : 'failed',
        repo.last_commit,
        repo.deploy_path,
        repo.deploy_type,
        result.output || '',
        duration
      )

      db.prepare(`
        UPDATE repos SET status = ?, updated_at = datetime('now') WHERE id = ?
      `).run(result.success ? 'idle' : 'error', repoId)

      this.activeDeploys.delete(repoId)

      return result
    } catch (error) {
      const duration = Date.now() - startTime
      
      db.prepare(`
        INSERT INTO deploy_logs (id, repo_id, status, source_version, target_path, deploy_type, output, duration)
        VALUES (?, ?, 'failed', ?, ?, ?, ?, ?)
      `).run(
        id, repoId,
        repo.last_commit,
        repo.deploy_path,
        repo.deploy_type,
        error.message,
        duration
      )

      db.prepare(`UPDATE repos SET status = 'error', updated_at = datetime('now') WHERE id = ?`)
        .run(repoId)

      this.activeDeploys.delete(repoId)

      return { success: false, error: error.message }
    }
  }

  // Deploy by copying files
  async deployCopy(repo, logId) {
    return new Promise((resolve, reject) => {
      const sourcePath = repo.clone_path
      const targetPath = repo.deploy_path

      if (!fs.existsSync(sourcePath)) {
        resolve({ success: false, error: `Source path does not exist: ${sourcePath}` })
        return
      }

      // Ensure target directory exists
      if (!fs.existsSync(targetPath)) {
        fs.mkdirSync(targetPath, { recursive: true })
      }

      // Use robocopy on Windows, rsync-like copy on Unix
      const isWindows = process.platform === 'win32'
      
      if (isWindows) {
        // Windows: use xcopy or robocopy
        const child = spawn('xcopy', [
          sourcePath, targetPath,
          '/E', '/I', '/Y', '/Q'
        ], { shell: true })

        let output = ''
        child.stdout.on('data', (data) => { output += data.toString() })
        child.stderr.on('data', (data) => { output += data.toString() })

        child.on('close', (code) => {
          if (code <= 4) {  // xcopy returns codes 0-4 for success
            log.info(`Deployed ${repo.name} to ${targetPath}`)
            resolve({ success: true, output: `Copied to ${targetPath}` })
          } else {
            log.error(`Deploy failed with code ${code}`)
            resolve({ success: false, error: `Deploy failed with code ${code}`, output })
          }
        })
      } else {
        // Unix: use cp
        const child = spawn('cp', ['-r', sourcePath + '/', targetPath], { shell: true })
        
        let output = ''
        child.stdout.on('data', (data) => { output += data.toString() })
        child.stderr.on('data', (data) => { output += data.toString() })

        child.on('close', (code) => {
          if (code === 0) {
            log.info(`Deployed ${repo.name} to ${targetPath}`)
            resolve({ success: true, output: `Copied to ${targetPath}` })
          } else {
            resolve({ success: false, error: `Deploy failed with code ${code}`, output })
          }
        })
      }
    })
  }

  // Deploy by starting a static server
  async deployServe(repo, logId) {
    // This is a placeholder for serving mode
    // In a real implementation, you might start a simple HTTP server
    log.info(`Serve mode requested for ${repo.name} at ${repo.deploy_path}`)
    
    // For now, just copy and indicate serving would be handled externally
    const copyResult = await this.deployCopy(repo, logId)
    
    if (copyResult.success) {
      return {
        success: true,
        output: `Files copied to ${repo.deploy_path}. To serve, run: cd ${repo.deploy_path} && npx serve .`
      }
    }
    
    return copyResult
  }

  // Get deploy history
  getHistory(repoId, limit = 20) {
    const db = getDb()
    return db.prepare(`
      SELECT * FROM deploy_logs 
      WHERE repo_id = ? 
      ORDER BY created_at DESC 
      LIMIT ?
    `).all(repoId, limit)
  }

  // Get active deploys
  getActiveDeploys() {
    return Array.from(this.activeDeploys.keys())
  }
}

module.exports = new DeployService()
