const nodemailer = require('nodemailer')
const { getDb } = require('../db/init')
const log = require('electron-log')

class NotificationService {
  constructor() {
    this.transporter = null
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