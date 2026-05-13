const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const log = require('electron-log')

// Get combined logs (pull + build + deploy)
router.get('/combined', (req, res) => {
  const db = getDb()
  const limit = parseInt(req.query.limit) || 100

  try {
    const pullLogs = db.prepare(`
      SELECT id, repo_id, status, 'pull' as type, message, output, created_at
      FROM pull_logs ORDER BY created_at DESC LIMIT ?
    `).all(limit)

    const buildLogs = db.prepare(`
      SELECT id, repo_id, status, 'build' as type, command as message, output, duration, started_at, created_at
      FROM build_logs ORDER BY created_at DESC LIMIT ?
    `).all(limit)

    const deployLogs = db.prepare(`
      SELECT id, repo_id, status, 'deploy' as type, target_path as message, output, duration, created_at
      FROM deploy_logs ORDER BY created_at DESC LIMIT ?
    `).all(limit)

    // Combine and sort by date
    const allLogs = [...pullLogs, ...buildLogs, ...deployLogs]
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .slice(0, limit)

    res.json({ success: true, data: allLogs })
  } catch (error) {
    log.error('Failed to get combined logs:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get job status
router.get('/jobs', (req, res) => {
  const { getJobsStatus } = require('../jobs/scheduler')
  
  try {
    const jobs = getJobsStatus()
    res.json({ success: true, data: jobs })
  } catch (error) {
    log.error('Failed to get jobs status:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get system stats
router.get('/stats', (req, res) => {
  const db = getDb()

  try {
    const repoCount = db.prepare('SELECT COUNT(*) as count FROM repos').get().count
    
    const statusCounts = db.prepare(`
      SELECT status, COUNT(*) as count FROM repos GROUP BY status
    `).all()
    
    const recentPulls = db.prepare(`
      SELECT COUNT(*) as count FROM pull_logs 
      WHERE created_at > datetime('now', '-24 hours')
    `).get().count

    const recentBuilds = db.prepare(`
      SELECT COUNT(*) as count FROM build_logs 
      WHERE created_at > datetime('now', '-24 hours')
    `).get().count

    const recentDeploys = db.prepare(`
      SELECT COUNT(*) as count FROM deploy_logs 
      WHERE created_at > datetime('now', '-24 hours')
    `).get().count

    res.json({
      success: true,
      data: {
        totalRepos: repoCount,
        statusCounts: Object.fromEntries(statusCounts.map(s => [s.status, s.count])),
        last24Hours: {
          pulls: recentPulls,
          builds: recentBuilds,
          deploys: recentDeploys
        }
      }
    })
  } catch (error) {
    log.error('Failed to get stats:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

module.exports = router
