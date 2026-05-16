const { getDb } = require('../db/init')
const { v4: uuidv4 } = require('uuid')
const simpleGit = require('simple-git')
const path = require('path')
const log = require('electron-log')
const fs = require('fs')
const messageBus = require('./messageBus')
const Events = require('../events')

class GitService {
  constructor() {
    this.activeOperations = new Map()
  }

  // Check if a clone_path is already used by another repository
  checkPathConflict(clonePath, excludeRepoId = null) {
    const db = require('../db/init').getDb()
    let query = `
      SELECT id, name, url, clone_path FROM repos 
      WHERE clone_path = ?
    `
    const params = [clonePath]

    if (excludeRepoId) {
      query += ' AND id != ?'
      params.push(excludeRepoId)
    }

    const conflicts = db.prepare(query).all(...params)
    return conflicts
  }

  // Get all repositories with path conflicts
  getAllPathConflicts() {
    const db = require('../db/init').getDb()
    // Find clone_paths that appear more than once
    const conflicts = db.prepare(`
      SELECT clone_path, GROUP_CONCAT(id) as repo_ids, GROUP_CONCAT(name) as repo_names, COUNT(*) as count
      FROM repos
      WHERE clone_path IS NOT NULL AND clone_path != ''
      GROUP BY clone_path
      HAVING count > 1
    `).all()
    return conflicts
  }

  // Parse GitHub URL to get owner and repo
  parseGitHubUrl(url) {
    // Handle SSH format: git@github.com:owner/repo.git
    const sshMatch = url.match(/git@github\.com:([^/]+)\/([^/.]+)(?:\.git)?$/)
    if (sshMatch) {
      return { owner: sshMatch[1], repo: sshMatch[2], type: 'ssh' }
    }

    // Handle HTTPS format: https://github.com/owner/repo.git
    const httpsMatch = url.match(/https?:\/\/github\.com\/([^/]+)\/([^/.]+)(?:\.git)?$/)
    if (httpsMatch) {
      return { owner: httpsMatch[1], repo: httpsMatch[2], type: 'https' }
    }

    return null
  }

  // Clone a repository
  async clone(repoId, url, targetPath, token = null) {
    const db = getDb()
    const id = uuidv4()
    
    try {
      log.info(`Cloning repository ${url} to ${targetPath}`)
      
      // Ensure target directory exists
      if (!fs.existsSync(targetPath)) {
        fs.mkdirSync(targetPath, { recursive: true })
      }

      let cloneUrl = url
      if (token && url.startsWith('https://github.com/')) {
        // Inject token for private repos
        const parsed = this.parseGitHubUrl(url)
        cloneUrl = `https://${token}@github.com/${parsed.owner}/${parsed.repo}.git`
      }

      const git = simpleGit()
      await git.clone(cloneUrl, targetPath, ['--depth=1'])

      // Get current commit hash
      const gitDir = simpleGit(targetPath)
      const commit = await gitDir.revparse(['HEAD'])
      
      // Update repo status
      db.prepare(`
        UPDATE repos SET 
          status = 'idle', 
          last_pull_time = datetime('now'),
          last_commit = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(commit.substring(0, 8), repoId)

      // Log success
      db.prepare(`
        INSERT INTO pull_logs (id, repo_id, status, to_commit, message)
        VALUES (?, ?, 'success', ?, 'Clone successful')
      `).run(id, repoId, commit.substring(0, 8))

      return { success: true, commit: commit.substring(0, 8) }
    } catch (error) {
      log.error(`Clone failed for ${url}:`, error)
      
      db.prepare(`
        INSERT INTO pull_logs (id, repo_id, status, message, output)
        VALUES (?, ?, 'failed', ?, ?)
      `).run(id, repoId, error.message, error.stack)

      // Update repo status
      db.prepare(`UPDATE repos SET status = 'error', updated_at = datetime('now') WHERE id = ?`)
        .run(repoId)

      return { success: false, error: error.message }
    }
  }

  // Pull latest changes
  async pull(repoId, token = null) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    
    if (!repo) {
      return { success: false, error: 'Repository not found' }
    }

    const id = uuidv4()
    const clonePath = repo.clone_path

    if (!clonePath) {
      // Cannot pull without a clone path - need manual clone first
      return { success: false, error: 'Clone path not set. Please clone the repository first.' }
    }

    if (!fs.existsSync(clonePath)) {
      // Clone path doesn't exist - try to clone
      return await this.clone(repoId, repo.url, path.join(__dirname, '../../repos', repo.name), token)
    }

    try {
      log.info(`Pulling repository ${repo.name} from ${clonePath}`)
      
      const git = simpleGit(clonePath)
      
      // Get current commit before pull
      const beforeCommit = await git.revparse(['HEAD'])
      
      // Configure token if provided
      if (token) {
        await git.addConfig('url."https://github.com/".insteadOf', `git@github.com:`)
      }

      // Fetch and pull
      await git.fetch('origin')
      const result = await git.pull('origin', 'main', { '--rebase': 'false' })
      
      // Get new commit
      const afterCommit = await git.revparse(['HEAD'])
      const hasChanges = beforeCommit !== afterCommit

      // Update repo status
      db.prepare(`
        UPDATE repos SET 
          status = 'idle', 
          last_pull_time = datetime('now'),
          last_commit = ?,
          updated_at = datetime('now')
        WHERE id = ?
      `).run(afterCommit.substring(0, 8), repoId)

      // Log the pull
      db.prepare(`
        INSERT INTO pull_logs (id, repo_id, status, from_commit, to_commit, message)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(
        id, repoId, 'success',
        beforeCommit.substring(0, 8),
        afterCommit.substring(0, 8),
        hasChanges ? `Updated: ${result.summary.changes} files changed` : 'Already up to date'
      )

      // Emit repo:pulled event for event-driven architecture
      messageBus.emit('repo:pulled', {
        repoId,
        branch: 'main',
        commit: afterCommit.substring(0, 8),
        hasChanges,
        from: beforeCommit.substring(0, 8),
        to: afterCommit.substring(0, 8)
      })
      messageBus.logEvent(`git-${repoId}-${id}`, {
        event: Events.REPO_PULLED,
        repoId,
        hasChanges,
        commit: afterCommit.substring(0, 8)
      })

      return {
        success: true,
        hasChanges,
        from: beforeCommit.substring(0, 8),
        to: afterCommit.substring(0, 8),
        summary: result.summary
      }
    } catch (error) {
      log.error(`Pull failed for ${repo.name}:`, error)
      
      // Try to fallback to clone if pull fails (maybe branch changed)
      try {
        fs.rmSync(clonePath, { recursive: true, force: true })
        const newPath = path.join(__dirname, '../../repos', repo.name)
        return await this.clone(repoId, repo.url, newPath, token)
      } catch (fallbackError) {
        db.prepare(`
          INSERT INTO pull_logs (id, repo_id, status, message, output)
          VALUES (?, ?, 'failed', ?, ?)
        `).run(id, repoId, error.message, error.stack)

        db.prepare(`UPDATE repos SET status = 'error', updated_at = datetime('now') WHERE id = ?`)
          .run(repoId)

        return { success: false, error: error.message }
      }
    }
  }

  // Pull multiple repos in parallel
  async pullMultiple(repoIds, token = null) {
    const results = await Promise.allSettled(
      repoIds.map(id => this.pull(id, token))
    )
    
    return results.map((result, index) => ({
      repoId: repoIds[index],
      success: result.status === 'fulfilled' ? result.value.success : false,
      data: result.status === 'fulfilled' ? result.value : result.reason
    }))
  }

  // Get repository status
  async getStatus(repoId) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    
    if (!repo || !repo.clone_path || !fs.existsSync(repo.clone_path)) {
      return { status: 'not_cloned', branch: null, ahead: 0, behind: 0 }
    }

    try {
      const git = simpleGit(repo.clone_path)
      const status = await git.status()
      
      return {
        status: status.current ? 'clean' : 'dirty',
        branch: status.current,
        ahead: status.ahead,
        behind: status.behind,
        tracking: status.tracking
      }
    } catch (error) {
      log.error(`Get status failed for repo ${repoId}:`, error)
      return { status: 'error', error: error.message }
    }
  }

  // Get commit history
  async getCommits(repoId, limit = 10) {
    const db = getDb()
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    
    if (!repo || !repo.clone_path) {
      return []
    }

    try {
      const git = simpleGit(repo.clone_path)
      const log = await git.log({ maxCount: limit })
      return log.all
    } catch (error) {
      log.error(`Get commits failed for repo ${repoId}:`, error)
      return []
    }
  }
}

module.exports = new GitService()
