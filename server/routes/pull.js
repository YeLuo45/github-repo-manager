const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const { triggerPull, triggerPullAll, getTaskHistory, getRecentTaskHistory } = require('../jobs/scheduler')
const log = require('electron-log')

// Trigger pull for a single repo
router.post('/:id', async (req, res) => {
  try {
    const result = await triggerPull(req.params.id)
    res.json(result)
  } catch (error) {
    log.error('Pull failed:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Trigger pull for all repos
router.post('/all', async (req, res) => {
  try {
    const results = await triggerPullAll()
    res.json({ success: true, results })
  } catch (error) {
    log.error('Pull all failed:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get pull logs for a repo
router.get('/:id/logs', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 50

  try {
    const logs = db.prepare(`
      SELECT * FROM pull_logs 
      WHERE repo_id = ? 
      ORDER BY created_at DESC 
      LIMIT ?
    `).all(req.params.id, limit)

    res.json({ success: true, data: logs })
  } catch (error) {
    log.error('Failed to get pull logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get all recent pull logs
router.get('/logs/recent', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 100

  try {
    const logs = db.prepare(`
      SELECT pl.*, r.name as repo_name 
      FROM pull_logs pl
      LEFT JOIN repos r ON pl.repo_id = r.id
      ORDER BY pl.created_at DESC 
      LIMIT ?
    `).all(limit)

    res.json({ success: true, data: logs })
  } catch (error) {
    log.error('Failed to get recent pull logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Clear pull logs for a repo
router.delete('/:id/logs', (req, res) => {
  const db = getDb()

  try {
    db.prepare('DELETE FROM pull_logs WHERE repo_id = ?').run(req.params.id)
    res.json({ success: true, message: 'Pull logs cleared' })
  } catch (error) {
    log.error('Failed to clear pull logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// A3: Get scheduled task history for a repo
router.get('/:id/tasks', (req, res) => {
  const limit = parseInt(req.query.limit) || 50
  try {
    const tasks = getTaskHistory(req.params.id, limit)
    res.json({ success: true, data: tasks })
  } catch (error) {
    log.error('Failed to get task history:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// A3: Get recent scheduled task history across all repos
router.get('/tasks/recent', (req, res) => {
  const limit = parseInt(req.query.limit) || 100
  try {
    const tasks = getRecentTaskHistory(limit)
    res.json({ success: true, data: tasks })
  } catch (error) {
    log.error('Failed to get recent task history:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

module.exports = router
