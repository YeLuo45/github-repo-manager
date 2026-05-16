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

// Get build stats
router.get('/:id/stats', (req, res) => {
  const days = parseInt(req.query.days) || 30
  const stats = buildService.getBuildStats(req.params.id, days)
  const history = buildService.getBuildHistory(req.params.id, days)
  res.json({ success: true, data: { stats, history } })
})

// Get build cache list
router.get('/:id/cache', (req, res) => {
  const cache = buildService.getCacheList(req.params.id)
  res.json({ success: true, data: cache })
})

// Clear build cache
router.delete('/:id/cache', (req, res) => {
  const result = buildService.clearCache(req.params.id)
  res.json(result)
})

// Force fresh build (bypass cache)
router.post('/:id/fresh', async (req, res) => {
  try {
    const result = await buildService.buildFresh(req.params.id)
    res.json({ success: result.success, data: result })
  } catch (error) {
    log.error('Fresh build failed:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

module.exports = router
