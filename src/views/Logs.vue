<template>
  <div class="logs-page">
    <div class="toolbar">
      <div class="filter-group">
        <button 
          v-for="type in logTypes" 
          :key="type.value"
          @click="activeType = type.value"
          class="btn btn-sm"
          :class="{ 'btn-primary': activeType === type.value, 'btn-secondary': activeType !== type.value }"
        >
          {{ type.label }}
        </button>
      </div>
      <button @click="fetchLogs" class="btn btn-sm btn-secondary">刷新</button>
    </div>

    <div class="logs-container">
      <div v-for="log in filteredLogs" :key="log.id" class="log-item" :class="log.status">
        <div class="log-header">
          <span class="log-type" :class="log.type">{{ log.type.toUpperCase() }}</span>
          <span class="log-repo">{{ getRepoName(log.repo_id) }}</span>
          <span v-if="log.started_at" class="log-started">开始: {{ formatStarted(log.started_at) }}</span>
          <span class="log-time">{{ formatTime(log.created_at) }}</span>
        </div>
        <div class="log-message">{{ log.message || log.status }}</div>
        <div v-if="log.output && showOutput" class="log-output">
          <pre>{{ log.output.substring(0, 500) }}{{ log.output.length > 500 ? '...' : '' }}</pre>
        </div>
      </div>
      <div v-if="logs.length === 0" class="empty-state">
        暂无日志记录
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRepoStore } from '../stores/repos'

const repoStore = useRepoStore()
const logs = ref([])
const activeType = ref('all')
const showOutput = ref(false)

const logTypes = [
  { value: 'all', label: '全部' },
  { value: 'pull', label: '拉取' },
  { value: 'build', label: '构建' },
  { value: 'deploy', label: '部署' }
]

const filteredLogs = computed(() => {
  if (activeType.value === 'all') return logs.value
  return logs.value.filter(log => log.type === activeType.value)
})

function getRepoName(repoId) {
  const repo = repoStore.repos.find(r => r.id === repoId)
  return repo ? repo.name : repoId
}

function formatTime(timeStr) {
  if (!timeStr) return ''
  const date = new Date(timeStr)
  return date.toLocaleString('zh-CN')
}

function formatStarted(timeStr) {
  if (!timeStr) return ''
  const date = new Date(timeStr)
  return date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

async function fetchLogs() {
  try {
    const res = await fetch('/api/logs/combined?limit=100')
    const data = await res.json()
    if (data.success) {
      logs.value = data.data
    }
  } catch (e) {
    console.error('Failed to fetch logs:', e)
  }
}

onMounted(() => {
  repoStore.fetchRepos()
  fetchLogs()
  setInterval(fetchLogs, 30000)
})
</script>

<style scoped>
.logs-page {
  padding: 20px;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.filter-group {
  display: flex;
  gap: 8px;
}

.logs-container {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.log-item {
  background: #fff;
  border-radius: 8px;
  padding: 16px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.log-item.failed {
  border-left: 4px solid #e53935;
}

.log-item.success {
  border-left: 4px solid #4caf50;
}

.log-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 8px;
}

.log-type {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: bold;
}

.log-type.pull { background: #bbdefb; color: #1565c0; }
.log-type.build { background: #ffe0b2; color: #e65100; }
.log-type.deploy { background: #c8e6c9; color: #2e7d32; }

.log-repo {
  font-weight: 500;
  color: #333;
}

.log-time {
  color: #999;
  font-size: 12px;
  margin-left: auto;
}

.log-started {
  color: #888;
  font-size: 11px;
  font-family: monospace;
}

.log-message {
  color: #666;
  font-size: 14px;
}

.log-output {
  margin-top: 12px;
  padding: 12px;
  background: #f5f5f5;
  border-radius: 4px;
  overflow-x: auto;
}

.log-output pre {
  margin: 0;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-all;
}

.empty-state {
  text-align: center;
  padding: 60px 20px;
  color: #999;
  background: #f9f9f9;
  border-radius: 8px;
}

.btn {
  padding: 8px 16px;
  border: none;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.2s;
}

.btn-primary {
  background: #4a90d9;
  color: #fff;
}

.btn-secondary {
  background: #e0e0e0;
  color: #333;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 12px;
}
</style>
