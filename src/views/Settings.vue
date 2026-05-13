<template>
  <div class="settings-page">
    <div class="settings-section">
      <h3>GitHub Token</h3>
      <p class="section-desc">用于访问私有仓库和提高 API 限频</p>
      <div class="form-group">
        <label>Personal Access Token</label>
        <input 
          v-model="settings.github_token" 
          type="password" 
          placeholder="ghp_xxx"
          @blur="saveSetting('github_token', settings.github_token)"
        />
      </div>
    </div>

    <div class="settings-section">
      <h3>默认拉取设置</h3>
      <div class="form-group">
        <label>默认拉取间隔（分钟）</label>
        <input 
          v-model.number="settings.default_pull_interval" 
          type="number" 
          min="1"
          @blur="saveSetting('default_pull_interval', settings.default_pull_interval)"
        />
      </div>
    </div>

    <div class="settings-section">
      <h3>通知设置</h3>
      <div class="form-group checkbox-group">
        <label>
          <input v-model="settings.notify_on_failure" type="checkbox" @change="saveSetting('notify_on_failure', settings.notify_on_failure ? '1' : '0')" />
          构建/拉取失败时发送通知
        </label>
      </div>
    </div>

    <div class="settings-section">
      <h3>数据管理</h3>
      <div class="actions">
        <button @click="exportData" class="btn btn-secondary">导出数据</button>
        <button @click="confirmClearLogs" class="btn btn-danger">清理日志</button>
      </div>
    </div>

    <div class="settings-section">
      <h3>关于</h3>
      <p>GitHub Repo Manager v1.0.0</p>
      <p class="muted">定时拉取 + 自动构建 + 本地部署</p>
    </div>

    <div v-if="saving" class="save-indicator">保存中...</div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue'

const settings = ref({
  github_token: '',
  default_pull_interval: 30,
  notify_on_failure: false
})

const saving = ref(false)

async function loadSettings() {
  try {
    const res = await fetch('/api/settings')
    const data = await res.json()
    if (data.success) {
      settings.value = {
        github_token: data.data.github_token || '',
        default_pull_interval: parseInt(data.data.default_pull_interval) || 30,
        notify_on_failure: data.data.notify_on_failure === '1'
      }
    }
  } catch (e) {
    console.error('Failed to load settings:', e)
  }
}

async function saveSetting(key, value) {
  saving.value = true
  try {
    await fetch(`/api/settings/${key}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ value: String(value) })
    })
  } catch (e) {
    console.error('Failed to save setting:', e)
  }
  saving.value = false
}

function exportData() {
  fetch('/api/repos')
    .then(res => res.json())
    .then(data => {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'github-repo-manager-backup.json'
      a.click()
      URL.revokeObjectURL(url)
    })
}

function confirmClearLogs() {
  if (confirm('确定要清理所有日志吗？此操作不可撤销。')) {
    // Would call API to clear logs
    alert('日志清理功能开发中')
  }
}

onMounted(() => {
  loadSettings()
})
</script>

<style scoped>
.settings-page {
  padding: 20px;
  max-width: 600px;
}

.settings-section {
  background: #fff;
  border-radius: 8px;
  padding: 20px;
  margin-bottom: 20px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.settings-section h3 {
  margin: 0 0 8px 0;
  font-size: 16px;
  color: #333;
}

.section-desc {
  color: #666;
  font-size: 13px;
  margin: 0 0 16px 0;
}

.form-group {
  margin-bottom: 16px;
}

.form-group label {
  display: block;
  margin-bottom: 6px;
  font-size: 14px;
  color: #666;
}

.form-group input[type="text"],
.form-group input[type="number"],
.form-group input[type="password"] {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 14px;
  box-sizing: border-box;
}

.form-group input:focus {
  outline: none;
  border-color: #4a90d9;
}

.checkbox-group label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}

.checkbox-group input[type="checkbox"] {
  width: auto;
}

.actions {
  display: flex;
  gap: 12px;
}

.muted {
  color: #999;
  font-size: 13px;
}

.save-indicator {
  position: fixed;
  bottom: 20px;
  right: 20px;
  padding: 10px 20px;
  background: #4a90d9;
  color: #fff;
  border-radius: 6px;
  font-size: 14px;
}

.btn {
  padding: 10px 20px;
  border: none;
  border-radius: 6px;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s;
}

.btn-secondary {
  background: #e0e0e0;
  color: #333;
}

.btn-secondary:hover {
  background: #d0d0d0;
}

.btn-danger {
  background: #e53935;
  color: #fff;
}

.btn-danger:hover {
  background: #c62828;
}
</style>
