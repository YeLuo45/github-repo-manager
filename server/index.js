const express = require('express')
const cors = require('cors')
const path = require('path')
const log = require('electron-log')

// Configure server logging
log.transports.file.level = 'info'
log.transports.console.level = 'debug'

const app = express()
const PORT = process.env.SERVER_PORT || 3000

// Middleware
app.use(cors())
app.use(express.json())

// Request logging
app.use((req, res, next) => {
  log.info(`${req.method} ${req.path}`)
  next()
})

// Import routes
const repoRoutes = require('./routes/repos')
const pullRoutes = require('./routes/pull')
const buildRoutes = require('./routes/build')
const deployRoutes = require('./routes/deploy')
const settingsRoutes = require('./routes/settings')
const logsRoutes = require('./routes/logs')
const groupsRoutes = require('./routes/groups')
const pipelineRoutes = require('./routes/pipeline')

// API Routes
app.use('/api/repos', repoRoutes)
app.use('/api/groups', groupsRoutes)
app.use('/api/pull', pullRoutes)
app.use('/api/build', buildRoutes)
app.use('/api/deploy', deployRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api/logs', logsRoutes)
app.use('/api/pipelines', pipelineRoutes)

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// Initialize database and jobs
const { initDb } = require('./db/init')
const { initJobs, stopJobs } = require('./jobs/scheduler')
const unattendedScheduler = require('./jobs/unattendedScheduler')

async function startServer() {
  return new Promise((resolve, reject) => {
    try {
      // Initialize database
      initDb()
      log.info('Database initialized')

      // Initialize scheduled jobs (existing scheduler)
      initJobs()
      log.info('Jobs initialized')

      // Initialize unattended scheduler (event-driven automation)
      unattendedScheduler.loadAll()
      log.info('Unattended scheduler initialized')

      const srv = app.listen(PORT, '127.0.0.1', () => {
        log.info(`Server running on http://127.0.0.1:${PORT}`)
        resolve(srv)
      })
      srv.on('error', reject)
    } catch (error) {
      log.error('Failed to start server:', error)
      reject(error)
    }
  })
}

// Graceful shutdown
process.on('SIGTERM', () => {
  log.info('SIGTERM received, shutting down...')
  stopJobs()
  unattendedScheduler.stopAll()
  process.exit(0)
})

// Only start server if not being imported as a module
if (require.main === module) {
  startServer()
}

module.exports = { app, startServer }
