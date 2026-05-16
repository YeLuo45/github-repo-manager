const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const pipelineOrchestrator = require('../services/pipelineOrchestrator')
const messageBus = require('../services/messageBus')
const unattendedScheduler = require('../jobs/unattendedScheduler')

// Get pipeline status
router.get('/:pipelineId', (req, res) => {
  const { pipelineId } = req.params

  try {
    const status = messageBus.getPipelineStatus(pipelineId)
    res.json({ success: true, data: status })
  } catch (error) {
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get pipeline history for a repo
router.get('/repo/:repoId', (req, res) => {
  const db = getDb()
  const { repoId } = req.params
  const limit = parseInt(req.query.limit) || 50

  try {
    const pipelines = db.prepare(`
      SELECT * FROM pipelines
      WHERE repo_id = ?
      ORDER BY created_at DESC
      LIMIT ?
    `).all(repoId, limit)

    res.json({ success: true, data: pipelines })
  } catch (error) {
    res.status(500).json({ success: false, error: error.message })
  }
})

// Manually trigger a full pipeline for a repo
router.post('/repos/:id', async (req, res) => {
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

// Update auto-mode settings for a repo
router.put('/repos/:id/auto-mode', (req, res) => {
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
router.get('/repos/:id/auto-mode', (req, res) => {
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

// List all pipelines (recent)
router.get('/', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 100

  try {
    const pipelines = db.prepare(`
      SELECT p.*, r.name as repo_name
      FROM pipelines p
      LEFT JOIN repos r ON p.repo_id = r.id
      ORDER BY p.created_at DESC
      LIMIT ?
    `).all(limit)

    res.json({ success: true, data: pipelines })
  } catch (error) {
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get unattended scheduler status
router.get('/scheduler/status', (req, res) => {
  try {
    const status = unattendedScheduler.getStatus()
    res.json({ success: true, data: status })
  } catch (error) {
    res.status(500).json({ success: false, error: error.message })
  }
})

module.exports = router