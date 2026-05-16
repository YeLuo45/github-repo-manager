const express = require('express')
const router = express.Router()
const { v4: uuidv4 } = require('uuid')
const { getDb } = require('../db/init')
const path = require('path')
const fs = require('fs')
const log = require('electron-log')
const gitService = require('../services/git')
const { updateRepoJob, removeRepoJob } = require('../jobs/scheduler')
const pipelineOrchestrator = require('../services/pipelineOrchestrator')
const messageBus = require('../services/messageBus')
const unattendedScheduler = require('../jobs/unattendedScheduler')

// Get all repositories
router.get('/', (req, res) => {
  const db = getDb()
  
  try {
    const repos = db.prepare(`
      SELECT id, name, url, type, group_name, clone_path, last_pull_time, 
             last_commit, status, pull_interval, pull_cron, auto_build,
             build_command, build_working_dir, deploy_path, deploy_type, deploy_targets,
             auto_config, created_at, updated_at
      FROM repos
      ORDER BY created_at DESC
    `).all()

    res.json({ success: true, data: repos })
  } catch (error) {
    log.error('Failed to get repos:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get single repository
router.get('/:id', (req, res) => {
  const db = getDb()
  
  try {
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(req.params.id)
    
    if (!repo) {
      return res.status(404).json({ success: false, error: 'Repository not found' })
    }

    res.json({ success: true, data: repo })
  } catch (error) {
    log.error('Failed to get repo:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Add new repository
router.post('/', async (req, res) => {
  const db = getDb()
  const {
    name, url, type = 'https', group_name = 'default',
    pull_interval = 30, github_token = null
  } = req.body

  if (!name || !url) {
    return res.status(400).json({ success: false, error: 'Name and URL are required' })
  }

  // Parse URL to validate and get owner/repo
  const parsed = gitService.parseGitHubUrl(url)
  if (!parsed) {
    return res.status(400).json({ success: false, error: 'Invalid GitHub URL format' })
  }

  const id = uuidv4()
  const clonePath = path.join(__dirname, '../../repos', name)

  // Generate cron expression based on interval
  const cronExpr = `*/${pull_interval} * * * *`

  try {
    // Check for duplicate URL
    const existing = db.prepare('SELECT id FROM repos WHERE url = ?').get(url)
    if (existing) {
      return res.status(400).json({ success: false, error: 'Repository with this URL already exists' })
    }

    // Check for path conflict
    const pathConflicts = gitService.checkPathConflict(clonePath)
    if (pathConflicts.length > 0) {
      log.warn(`Path conflict detected: ${clonePath} already used by`, pathConflicts.map(r => r.name))
    }

    db.prepare(`
      INSERT INTO repos (
        id, name, url, type, group_name, clone_path, 
        pull_interval, pull_cron, github_token, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle')
    `).run(id, name, url, type, group_name, clonePath, pull_interval, cronExpr, github_token)

    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(id)
    
    // Initialize and schedule the pull job
    updateRepoJob(repo)

    log.info(`Added repository: ${name}`)
    res.json({ success: true, data: repo })
  } catch (error) {
    log.error('Failed to add repo:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Update repository
router.put('/:id', (req, res) => {
  const db = getDb()
  const {
    name, url, type, group_name, pull_interval, pull_cron,
    auto_build, build_command, build_working_dir, build_env,
    deploy_path, deploy_type, deploy_targets, github_token
  } = req.body

  try {
    const existing = db.prepare('SELECT * FROM repos WHERE id = ?').get(req.params.id)
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Repository not found' })
    }

    db.prepare(`
      UPDATE repos SET
        name = COALESCE(?, name),
        url = COALESCE(?, url),
        type = COALESCE(?, type),
        group_name = COALESCE(?, group_name),
        pull_interval = COALESCE(?, pull_interval),
        pull_cron = COALESCE(?, pull_cron),
        auto_build = COALESCE(?, auto_build),
        build_command = COALESCE(?, build_command),
        build_working_dir = COALESCE(?, build_working_dir),
        build_env = COALESCE(?, build_env),
        deploy_path = COALESCE(?, deploy_path),
        deploy_type = COALESCE(?, deploy_type),
        deploy_targets = COALESCE(?, deploy_targets),
        github_token = COALESCE(?, github_token),
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      name, url, type, group_name, pull_interval, pull_cron,
      auto_build, build_command, build_working_dir, build_env,
      deploy_path, deploy_type, deploy_targets, github_token,
      req.params.id
    )

    const updated = db.prepare('SELECT * FROM repos WHERE id = ?').get(req.params.id)
    
    // Update scheduled job
    updateRepoJob(updated)

    log.info(`Updated repository: ${updated.name}`)
    res.json({ success: true, data: updated })
  } catch (error) {
    log.error('Failed to update repo:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Delete repository
router.delete('/:id', (req, res) => {
  const db = getDb()

  try {
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(req.params.id)
    if (!repo) {
      return res.status(404).json({ success: false, error: 'Repository not found' })
    }

    // Remove scheduled job
    removeRepoJob(req.params.id)

    // Delete from database
    db.prepare('DELETE FROM repos WHERE id = ?').run(req.params.id)

    log.info(`Deleted repository: ${repo.name}`)
    res.json({ success: true, message: 'Repository deleted' })
  } catch (error) {
    log.error('Failed to delete repo:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get repository groups
router.get('/groups/list', (req, res) => {
  const db = getDb()

  try {
    const groups = db.prepare(`
      SELECT DISTINCT group_name, COUNT(*) as count 
      FROM repos 
      GROUP BY group_name
    `).all()

    res.json({ success: true, data: groups })
  } catch (error) {
    log.error('Failed to get groups:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get repo status
router.get('/:id/status', async (req, res) => {
  try {
    const status = await gitService.getStatus(req.params.id)
    res.json({ success: true, data: status })
  } catch (error) {
    log.error('Failed to get repo status:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get repo commits
router.get('/:id/commits', async (req, res) => {
  try {
    const commits = await gitService.getCommits(req.params.id, parseInt(req.query.limit) || 10)
    res.json({ success: true, data: commits })
  } catch (error) {
    log.error('Failed to get commits:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Check path conflicts for a repository
router.get('/:id/conflicts', (req, res) => {
  try {
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(req.params.id)
    if (!repo) {
      return res.status(404).json({ success: false, error: 'Repository not found' })
    }

    if (!repo.clone_path) {
      return res.json({ success: true, data: { hasConflict: false, conflicts: [] } })
    }

    const conflicts = gitService.checkPathConflict(repo.clone_path, repo.id)
    res.json({
      success: true,
      data: {
        hasConflict: conflicts.length > 0,
        conflicts
      }
    })
  } catch (error) {
    log.error('Failed to check conflicts:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get all path conflicts in the system
router.get('/conflicts/all', (req, res) => {
  try {
    const conflicts = gitService.getAllPathConflicts()
    res.json({ success: true, data: conflicts })
  } catch (error) {
    log.error('Failed to get all conflicts:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Update auto-mode settings for a repo
router.put('/:id/auto-mode', (req, res) => {
  const { id: repoId } = req.params
  const {
    enabled,
    schedule,
    dry_run,
    stages,
    notification
  } = req.body

  const db = getDb()
  const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

  if (!repo) {
    return res.status(404).json({ success: false, error: 'Repository not found' })
  }

  try {
    // Build auto_config object
    const autoConfig = {
      enabled: enabled !== undefined ? enabled : false,
      schedule: schedule || null,
      dry_run: dry_run !== undefined ? dry_run : true,
      stages: stages || {
        build: { auto_confirm: false, timeout: 3600000 },
        deploy: { auto_confirm: false, timeout: 1800000 }
      },
      notification: notification || {
        on_success: true,
        on_failure: true
      }
    }

    db.prepare(`
      UPDATE repos SET auto_config = ?, updated_at = datetime('now') WHERE id = ?
    `).run(JSON.stringify(autoConfig), repoId)

    // Update unattended scheduler
    const updatedRepo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    updatedRepo.auto_config = autoConfig
    unattendedScheduler.updateRepo(updatedRepo)

    res.json({ success: true, data: autoConfig })
  } catch (error) {
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get auto-mode settings for a repo
router.get('/:id/auto-mode', (req, res) => {
  const { id: repoId } = req.params

  const db = getDb()
  const repo = db.prepare('SELECT id, name, auto_config FROM repos WHERE id = ?').get(repoId)

  if (!repo) {
    return res.status(404).json({ success: false, error: 'Repository not found' })
  }

  let autoConfig = null
  if (repo.auto_config) {
    try {
      autoConfig = typeof repo.auto_config === 'string' ? JSON.parse(repo.auto_config) : repo.auto_config
    } catch (e) {
      autoConfig = null
    }
  }

  res.json({ success: true, data: autoConfig })
})

// Trigger full pipeline for a repo
router.post('/:id/pipeline', async (req, res) => {
  const { id: repoId } = req.params
  const { skip_build, skip_deploy, dry_run, unattended } = req.body

  const db = getDb()
  const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)

  if (!repo) {
    return res.status(404).json({ success: false, error: 'Repository not found' })
  }

  try {
    const pipelineId = await pipelineOrchestrator.runPipeline(repoId, {
      skipBuild: skip_build,
      skipDeploy: skip_deploy,
      dry_run: dry_run || false,
      unattended: unattended || false
    })

    res.json({ success: true, data: { pipelineId, repoId } })
  } catch (error) {
    res.status(500).json({ success: false, error: error.message })
  }
})

// Batch operations
router.post('/batch-pull', async (req, res) => {
  const db = getDb()
  const { repo_ids } = req.body
  
  if (!repo_ids || !Array.isArray(repo_ids)) {
    return res.status(400).json({ success: false, error: 'repo_ids array is required' })
  }
  
  const results = []
  for (const id of repo_ids) {
    try {
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(id)
      if (repo) {
        await gitService.pull(id)
        results.push({ id, success: true })
      } else {
        results.push({ id, success: false, error: 'not found' })
      }
    } catch (e) {
      results.push({ id, success: false, error: e.message })
    }
  }
  
  res.json({ success: true, data: results })
})

router.post('/batch-build', async (req, res) => {
  const db = getDb()
  const { repo_ids } = req.body
  
  if (!repo_ids || !Array.isArray(repo_ids)) {
    return res.status(400).json({ success: false, error: 'repo_ids array is required' })
  }
  
  const results = []
  for (const id of repo_ids) {
    try {
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(id)
      if (repo) {
        const buildService = require('../services/build')
        await buildService.build(id)
        results.push({ id, success: true })
      } else {
        results.push({ id, success: false, error: 'not found' })
      }
    } catch (e) {
      results.push({ id, success: false, error: e.message })
    }
  }
  
  res.json({ success: true, data: results })
})

router.post('/batch-delete', (req, res) => {
  const db = getDb()
  const { repo_ids } = req.body
  
  if (!repo_ids || !Array.isArray(repo_ids)) {
    return res.status(400).json({ success: false, error: 'repo_ids array is required' })
  }
  
  const results = []
  for (const id of repo_ids) {
    try {
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(id)
      if (repo) {
        removeRepoJob(id)
        db.prepare('DELETE FROM repos WHERE id = ?').run(id)
        results.push({ id, success: true })
      } else {
        results.push({ id, success: false, error: 'not found' })
      }
    } catch (e) {
      results.push({ id, success: false, error: e.message })
    }
  }
  
  res.json({ success: true, data: results })
})

router.post('/batch-move', (req, res) => {
  const db = getDb()
  const { repo_ids, target_group } = req.body
  
  if (!repo_ids || !Array.isArray(repo_ids)) {
    return res.status(400).json({ success: false, error: 'repo_ids array is required' })
  }
  if (!target_group) {
    return res.status(400).json({ success: false, error: 'target_group is required' })
  }
  
  const results = []
  const stmt = db.prepare('UPDATE repos SET group_name = ? WHERE id = ?')
  for (const id of repo_ids) {
    try {
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(id)
      if (repo) {
        stmt.run(target_group, id)
        results.push({ id, success: true })
      } else {
        results.push({ id, success: false, error: 'not found' })
      }
    } catch (e) {
      results.push({ id, success: false, error: e.message })
    }
  }
  
  res.json({ success: true, data: results })
})

module.exports = router
