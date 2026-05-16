const nodemailer = require('nodemailer')
const { getDb } = require('../db/init')
const log = require('electron-log')
const messageBus = require('./messageBus')
const Events = require('../events')

class NotificationService {
  constructor() {
    this.transporter = null

    // Subscribe to build and deploy events for notifications
    messageBus.on('build:completed', this.notifyBuildComplete.bind(this))
    messageBus.on('deploy:finished', this.notifyDeployFinish.bind(this))
    messageBus.on('deploy:failed', this.notifyDeployFailed.bind(this))
  }

  // Get enabled notification channels
  getEnabledChannels() {
    const channels = []
    if (this.isEmailEnabled()) channels.push('email')
    if (this.isTelegramEnabled()) channels.push('telegram')
    return channels
  }

  // Check if Telegram is enabled
  isTelegramEnabled() {
    const { getDb } = require('../db/init')
    const db = getDb()
    const settings = {}
    db.prepare('SELECT key, value FROM settings').all().forEach(row => { settings[row.key] = row.value })
    return settings.telegram_enabled === '1' && settings.telegram_bot_token && settings.telegram_chat_id
  }

  // Check if Email is enabled
  isEmailEnabled() {
    const settings = this.getEmailSettings()
    return settings.enabled
  }

  // Send notification via all enabled channels
  async send(event, data) {
    const channels = this.getEnabledChannels()
    const results = []
    
    for (const channel of channels) {
      if (channel === 'email') {
        results.push(await this.sendEmailNotification(event, data))
      } else if (channel === 'telegram') {
        results.push(await this.sendTelegramNotification(event, data))
      }
    }
    
    return results
  }

  // Send via Telegram
  async sendTelegramNotification(event, data) {
    if (!this.isTelegramEnabled()) {
      return { success: false, error: 'Telegram not enabled' }
    }
    
    try {
      const telegramBot = require('./telegramBot')
      return await telegramBot.notify(data.repoName || data.repoId, event, data.status, data)
    } catch (error) {
      log.error('Telegram notification failed:', error)
      return { success: false, error: error.message }
    }
  }

  // Legacy email method renamed to avoid conflict
  async sendEmailNotification(event, data) {
    return this.notifyOperation(data.repoName || data.repoId, event, data.status, data)
  }

  // Handle build:completed event
  notifyBuildComplete({ repoId, status, artifact, duration, error }) {
    const db = getDb()
    const repo = db.prepare('SELECT name FROM repos WHERE id = ?').get(repoId)
    if (!repo) return

    this.send('build', {
      repoName: repo.name,
      status: status,
      artifact: artifact,
      duration: duration,
      error: error
    })
  }

  // Handle deploy:finished event
  notifyDeployFinish({ repoId, status, targets, duration }) {
    const db = getDb()
    const repo = db.prepare('SELECT name FROM repos WHERE id = ?').get(repoId)
    if (!repo) return

    this.send('deploy', {
      repoName: repo.name,
      status: status,
      targets: targets,
      duration: duration
    })
  }

  // Handle deploy:failed event
  notifyDeployFailed({ repoId, status, error }) {
    const db = getDb()
    const repo = db.prepare('SELECT name FROM repos WHERE id = ?').get(repoId)
    if (!repo) return

    this.send('deploy', {
      repoName: repo.name,
      status: 'failed',
      error: error
    })
  }

  // Get email settings from database
  getEmailSettings() {
    const db = getDb()
    const settings = {}
    const rows = db.prepare('SELECT key, value FROM settings').all()
    rows.forEach(row => {
      settings[row.key] = row.value
    })
    return {
      enabled: settings.email_enabled === '1',
      host: settings.email_host || '',
      port: parseInt(settings.email_port) || 587,
      secure: settings.email_secure === '1',
      user: settings.email_user || '',
      pass: settings.email_pass || '',
      from: settings.email_from || '',
      to: settings.email_to || ''
    }
  }

  // Initialize transporter from settings
  initTransporter() {
    const settings = this.getEmailSettings()
    if (!settings.enabled || !settings.host || !settings.user) {
      return null
    }

    this.transporter = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.secure,
      auth: {
        user: settings.user,
        pass: settings.pass
      }
    })

    return this.transporter
  }

  // Send notification email
  async sendEmail(subject, html, alternatives = null) {
    const settings = this.getEmailSettings()
    
    if (!settings.enabled) {
      log.debug('Email notifications disabled')
      return { success: false, error: 'Notifications disabled' }
    }

    if (!settings.to) {
      return { success: false, error: 'No recipient configured' }
    }

    try {
      if (!this.transporter) {
        this.initTransporter()
      }

      if (!this.transporter) {
        return { success: false, error: 'Transporter not initialized' }
      }

      const mailOptions = {
        from: settings.from || settings.user,
        to: settings.to,
        subject: subject,
        html: html
      }

      if (alternatives) {
        mailOptionsalternatives = alternatives
      }

      const info = await this.transporter.sendMail(mailOptions)
      log.info(`Email sent: ${subject} to ${settings.to}`)
      return { success: true, messageId: info.messageId }
    } catch (error) {
      log.error('Failed to send email:', error)
      return { success: false, error: error.message }
    }
  }

  // Notify on repo operation (pull/build/deploy)
  async notifyOperation(repoName, operation, status, details = {}) {
    const settings = this.getEmailSettings()
    if (!settings.enabled) return

    const statusText = status === 'success' ? '成功' : '失败'
    const subject = `[${operation.toUpperCase()}] ${repoName} ${statusText}`

    let html = `
      <h2>${operation} 通知</h2>
      <p><strong>仓库:</strong> ${repoName}</p>
      <p><strong>操作:</strong> ${operation}</p>
      <p><strong>状态:</strong> <span style="color: ${status === 'success' ? 'green' : 'red'}">${statusText}</span></p>
    `

    if (details.message) {
      html += `<p><strong>消息:</strong> ${details.message}</p>`
    }
    if (details.duration) {
      html += `<p><strong>耗时:</strong> ${Math.round(details.duration / 1000)}s</p>`
    }
    if (details.commit) {
      html += `<p><strong>Commit:</strong> ${details.commit.substring(0, 7)}</p>`
    }

    html += `<p style="color:#666;font-size:12px">时间: ${new Date().toLocaleString('zh-CN')}</p>`

    await this.sendEmail(subject, html)
  }

  // Notify on build failure
  async notifyBuildFailure(repoName, details = {}) {
    return this.notifyOperation(repoName, 'build', 'failed', details)
  }

  // Notify on build success
  async notifyBuildSuccess(repoName, details = {}) {
    return this.notifyOperation(repoName, 'build', 'success', details)
  }

  // Notify on deploy failure
  async notifyDeployFailure(repoName, details = {}) {
    return this.notifyOperation(repoName, 'deploy', 'failed', details)
  }

  // Notify on deploy success
  async notifyDeploySuccess(repoName, details = {}) {
    return this.notifyOperation(repoName, 'deploy', 'success', details)
  }

  // Notify on pull failure
  async notifyPullFailure(repoName, details = {}) {
    return this.notifyOperation(repoName, 'pull', 'failed', details)
  }

  // Notify on pull success
  async notifyPullSuccess(repoName, details = {}) {
    return this.notifyOperation(repoName, 'pull', 'success', details)
  }

  // Test email configuration
  async testEmail() {
    const settings = this.getEmailSettings()
    if (!settings.enabled) {
      return { success: false, error: 'Email not enabled' }
    }

    const subject = 'GitHub Repo Manager - 测试邮件'
    const html = `
      <h2>测试邮件</h2>
      <p>这是一封来自 GitHub Repo Manager 的测试邮件。</p>
      <p>如果您收到此邮件，说明邮件通知配置正确。</p>
      <p style="color:#666;font-size:12px">时间: ${new Date().toLocaleString('zh-CN')}</p>
    `

    return this.sendEmail(subject, html)
  }
}

module.exports = new NotificationService()