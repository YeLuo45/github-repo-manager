const express = require('express')
const router = express.Router()
const { getDb } = require('../db/init')
const log = require('electron-log')

// Get all settings
router.get('/', (req, res) => {
  const db = getDb()

  try {
    const settings = {}
    const rows = db.prepare('SELECT key, value FROM settings').all()
    rows.forEach(row => {
      settings[row.key] = row.value
    })

    res.json({ success: true, data: settings })
  } catch (error) {
    log.error('Failed to get settings:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get single setting
router.get('/:key', (req, res) => {
  const db = getDb()

  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(req.params.key)
    res.json({ success: true, data: row ? row.value : null })
  } catch (error) {
    log.error('Failed to get setting:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Update setting
router.put('/:key', (req, res) => {
  const db = getDb()
  const { value } = req.body

  try {
    db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = datetime('now')
    `).run(req.params.key, value, value)

    log.info(`Setting updated: ${req.params.key}`)
    res.json({ success: true, data: { key: req.params.key, value } })
  } catch (error) {
    log.error('Failed to update setting:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Delete setting
router.delete('/:key', (req, res) => {
  const db = getDb()

  try {
    db.prepare('DELETE FROM settings WHERE key = ?').run(req.params.key)
    res.json({ success: true, message: 'Setting deleted' })
  } catch (error) {
    log.error('Failed to delete setting:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Batch update settings
router.post('/batch', (req, res) => {
  const db = getDb()
  const settings = req.body

  try {
    const stmt = db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO UPDATE SET value = ?, updated_at = datetime('now')
    `)

    const transaction = db.transaction((items) => {
      for (const [key, value] of Object.entries(items)) {
        stmt.run(key, value, value)
      }
    })

    transaction(settings)

    log.info('Batch settings updated')
    res.json({ success: true, message: 'Settings updated' })
  } catch (error) {
    log.error('Failed to batch update settings:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Test email configuration
router.post('/test-email', async (req, res) => {
  const notificationService = require('../services/notification')
  
  try {
    const result = await notificationService.testEmail()
    if (result.success) {
      res.json({ success: true, message: 'Test email sent' })
    } else {
      res.status(400).json({ success: false, error: result.error })
    }
  } catch (error) {
    log.error('Failed to send test email:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Get Telegram settings
router.get('/telegram', (req, res) => {
  const db = getDb()
  try {
    const rows = db.prepare('SELECT key, value FROM settings WHERE key LIKE "telegram_%"').all()
    const settings = {}
    rows.forEach(row => {
      const key = row.key.replace('telegram_', '')
      if (key === 'enabled') {
        settings[key] = row.value === '1'
      } else {
        settings[key] = row.value
      }
    })
    res.json({ success: true, data: settings })
  } catch (error) {
    log.error('Failed to get Telegram settings:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Update Telegram settings
router.put('/telegram', (req, res) => {
  const db = getDb()
  const { enabled, bot_token, chat_id, api_url } = req.body

  try {
    if (enabled !== undefined) {
      db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))').run('telegram_enabled', enabled ? '1' : '0')
    }
    if (bot_token !== undefined) {
      db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))').run('telegram_bot_token', bot_token)
    }
    if (chat_id !== undefined) {
      db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))').run('telegram_chat_id', chat_id)
    }
    if (api_url !== undefined) {
      db.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime(\'now\'))').run('telegram_api_url', api_url)
    }
    
    log.info('Telegram settings updated')
    res.json({ success: true })
  } catch (error) {
    log.error('Failed to update Telegram settings:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

// Test Telegram Bot
router.post('/telegram/test', async (req, res) => {
  try {
    const telegramBot = require('../services/telegramBot')
    const result = await telegramBot.test()
    if (result.success) {
      res.json({ success: true, message: 'Test message sent' })
    } else {
      res.status(400).json({ success: false, error: result.error })
    }
  } catch (error) {
    log.error('Failed to send test Telegram:', error)
    res.status(500).json({ success: false, error: error.message })
  }
})

module.exports = router
