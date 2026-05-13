const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const buildService = require('../services/build')
const { triggerBuild, triggerBuildAll } = require('../jobs/scheduler')
const log = require('electron-log')

// Trigger build for a single repo
router.post('/:id', async (req, res) => {
  try {
    const result = await triggerBuild(req.params.id)
    res.json(result)
  } catch (error) {
    log.error('Build failed:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Trigger build for all repos
router.post('/all', async (req, res) => {
  try {
    const results = await triggerBuildAll()
    res.json({ success: true, results })
  } catch (error) {
    log.error('Build all failed:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get build logs for a repo
router.get('/:id/logs', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 50

  try {
    const logs = db.prepare(`
      SELECT * FROM build_logs 
      WHERE repo_id = ? 
      ORDER BY created_at DESC 
      LIMIT ?
    `).all(req.params.id, limit)

    res.json({ success: true, data: logs })
  } catch (error) {
    log.error('Failed to get build logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get all recent build logs
router.get('/logs/recent', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 100

  try {
    const logs = db.prepare(`
      SELECT bl.*, r.name as repo_name 
      FROM build_logs bl
      LEFT JOIN repos r ON bl.repo_id = r.id
      ORDER BY bl.created_at DESC 
      LIMIT ?
    `).all(limit)

    res.json({ success: true, data: logs })
  } catch (error) {
    log.error('Failed to get recent build logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get build status
router.get('/:id/status', (req, res) => {
  const isBuilding = buildService.getBuildStatus(req.params.id)
  res.json({ success: true, data: { isBuilding } })
})

// Cancel build (if supported)
router.delete('/:id', (req, res) => {
  const cancelled = buildService.cancelBuild(req.params.id)
  res.json({ success: cancelled, message: cancelled ? 'Build cancellation requested' : 'Build not found or cannot be cancelled' })
})

module.exports = router
