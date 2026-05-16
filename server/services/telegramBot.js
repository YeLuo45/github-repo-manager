const log = require('electron-log')

class TelegramBot {
  constructor() {
    this.apiUrl = 'https://api.telegram.org'
  }

  // Get settings from database
  getSettings() {
    const { getDb } = require('../db/init')
    const db = getDb()
    const rows = db.prepare('SELECT key, value FROM settings').all()
    const settings = {}
    rows.forEach(row => { settings[row.key] = row.value })
    return {
      enabled: settings.telegram_enabled === '1',
      token: settings.telegram_bot_token || '',
      chatId: settings.telegram_chat_id || '',
      apiUrl: settings.telegram_api_url || this.apiUrl
    }
  }

  // Check if Telegram is enabled and configured
  isEnabled() {
    const settings = this.getSettings()
    return settings.enabled && settings.token && settings.chatId
  }

  // Send a plain text message
  async sendMessage(text) {
    if (!this.isEnabled()) {
      return { success: false, error: 'Telegram not enabled or configured' }
    }

    const settings = this.getSettings()
    const url = `${settings.apiUrl}/bot${settings.token}/sendMessage`

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: settings.chatId,
          text: text,
          parse_mode: 'Markdown'
        })
      })

      const data = await response.json()
      if (data.ok) {
        log.info(`Telegram message sent: ${text.substring(0, 50)}...`)
        return { success: true, messageId: data.result.message_id }
      } else {
        log.error(`Telegram API error: ${data.description}`)
        return { success: false, error: data.description }
      }
    } catch (error) {
      log.error(`Telegram send failed:`, error)
      return { success: false, error: error.message }
    }
  }

  // Send formatted message with repo info
  async notify(repoName, event, status, details = {}) {
    const emoji = status === 'success' ? '✅' : '❌'
    const statusText = status === 'success' ? '成功' : '失败'
    
    let message = `${emoji} *${event} ${statusText}*\n`
    message += `📦 ${repoName}\n`
    
    if (details.duration) {
      message += `⏱️ 耗时: ${Math.round(details.duration / 1000)}s\n`
    }
    if (details.commit) {
      message += `🔗 commit: ${details.commit.substring(0, 7)}\n`
    }
    if (details.artifact) {
      message += `📂 artifact: ${details.artifact}\n`
    }
    if (details.url) {
      message += `🌐 ${details.url}\n`
    }
    if (details.error) {
      message += `📝 错误: ${details.error.substring(0, 100)}\n`
    }
    if (details.message) {
      message += `📝 ${details.message.substring(0, 100)}\n`
    }
    
    message += `\n🕐 ${new Date().toLocaleString('zh-CN')}`

    return this.sendMessage(message)
  }

  // Test the bot configuration
  async test() {
    return this.sendMessage('🔔 *GitHub Repo Manager*\n✅ Telegram Bot 配置正确！\n🕐 测试消息')
  }
}

module.exports = new TelegramBot()