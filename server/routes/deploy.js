const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const deployService = require('../services/deploy')
const log = require('electron-log')

// Trigger deploy for a single repo
router.post('/:id', async (req, res) => {
  try {
    const result = await deployService.deploy(req.params.id)
    res.json(result)
  } catch (error) {
    log.error('Deploy failed:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get deploy history for a repo
router.get('/:id/history', (req, res) => {
  const limit = parseInt(req.query.limit) || 20

  try {
    const history = deployService.getHistory(req.params.id, limit)
    res.json({ success: true, data: history })
  } catch (error) {
    log.error('Failed to get deploy history:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get all recent deploy logs
router.get('/logs/recent', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 100

  try {
    const logs = db.prepare(`
      SELECT dl.*, r.name as repo_name 
      FROM deploy_logs dl
      LEFT JOIN repos r ON dl.repo_id = r.id
      ORDER BY dl.created_at DESC 
      LIMIT ?
    `).all(limit)

    res.json({ success: true, data: logs })
  } catch (error) {
    log.error('Failed to get recent deploy logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get deploy targets for a repo
router.get('/:id/targets', (req, res) => {
  try {
    const targets = deployService.getTargets(req.params.id)
    res.json({ success: true, data: targets })
  } catch (error) {
    log.error('Failed to get deploy targets:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get active deploys
router.get('/active', (req, res) => {
  const active = deployService.getActiveDeploys()
  res.json({ success: true, data: active })
})

module.exports = router
