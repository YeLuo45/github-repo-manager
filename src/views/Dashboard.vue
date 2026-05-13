<template>
  <div class="dashboard">
    <div class="stats-cards">
      <div class="stat-card">
        <div class="stat-icon">📦</div>
        <div class="stat-info">
          <span class="stat-value">{{ stats.totalRepos }}</span>
          <span class="stat-label">仓库总数</span>
        </div>
      </div>
      <div class="stat-card success">
        <div class="stat-icon">✓</div>
        <div class="stat-info">
          <span class="stat-value">{{ stats.statusCounts.idle || 0 }}</span>
          <span class="stat-label">正常</span>
        </div>
      </div>
      <div class="stat-card warning">
        <div class="stat-icon">⚡</div>
        <div class="stat-info">
          <span class="stat-value">{{ (stats.statusCounts.pulling || 0) + (stats.statusCounts.building || 0) + (stats.statusCounts.deploying || 0) }}</span>
          <span class="stat-label">进行中</span>
        </div>
      </div>
      <div class="stat-card error">
        <div class="stat-icon">✗</div>
        <div class="stat-info">
          <span class="stat-value">{{ stats.statusCounts.error || 0 }}</span>
          <span class="stat-label">失败</span>
        </div>
      </div>
    </div>

    <div class="dashboard-grid">
      <div class="panel repo-status-panel">
        <h3>仓库状态</h3>
        <div class="repo-status-list">
          <div 
            v-for="repo in repos" 
            :key="repo.id" 
            class="repo-status-item"
            :class="repo.status"
          >
            <div class="repo-info">
              <span class="repo-name">{{ repo.name }}</span>
              <span class="repo-group">{{ repo.group_name }}</span>
            </div>
            <div class="repo-meta">
              <span v-if="repo.last_pull_time" class="last-pull">
                {{ formatTime(repo.last_pull_time) }}
              </span>
              <span v-if="repo.last_commit" class="commit-hash">{{ repo.last_commit }}</span>
            </div>
            <div class="status-badge" :class="repo.status">
              {{ statusText(repo.status) }}
            </div>
          </div>
          <div v-if="repos.length === 0" class="empty-state">
            暂无仓库，请添加仓库
          </div>
        </div>
      </div>

      <div class="panel recent-activity-panel">
        <h3>最近活动</h3>
        <div class="activity-list">
          <div 
            v-for="log in recentLogs" 
            :key="log.id" 
            class="activity-item"
            :class="log.type"
          >
            <span class="activity-type">{{ log.type.toUpperCase() }}</span>
            <span class="activity-message">{{ log.message || log.status }}</span>
            <span class="activity-time">{{ formatTime(log.created_at) }}</span>
          </div>
          <div v-if="recentLogs.length === 0" class="empty-state">
            暂无活动记录
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRepoStore } from '../stores/repos'

const repoStore = useRepoStore()
const repos = computed(() => repoStore.repos)
const recentLogs = ref([])
const stats = ref({
  totalRepos: 0,
  statusCounts: {},
  last24Hours: { pulls: 0, builds: 0, deploys: 0 }
})

async function fetchDashboardData() {
  try {
    // Fetch logs
    const logsRes = await fetch('/api/logs/combined?limit=20')
    const logsData = await logsRes.json()
    if (logsData.success) {
      recentLogs.value = logsData.data
    }

    // Fetch stats
    const statsRes = await fetch('/api/logs/stats')
    const statsData = await statsRes.json()
    if (statsData.success) {
      stats.value = statsData.data
    }
  } catch (e) {
    console.error('Failed to fetch dashboard data:', e)
  }
}

function formatTime(timeStr) {
  if (!timeStr) return ''
  const date = new Date(timeStr)
  const now = new Date()
  const diff = now - date
  
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`
  return date.toLocaleDateString('zh-CN')
}

function statusText(status) {
  const texts = {
    idle: '正常',
    pulling: '拉取中',
    building: '构建中',
    deploying: '部署中',
    error: '失败',
    not_cloned: '未克隆'
  }
  return texts[status] || status
}

onMounted(() => {
  repoStore.fetchRepos()
  fetchDashboardData()
  
  // Refresh every 30 seconds
  setInterval(fetchDashboardData, 30000)
})
</script>

<style scoped>
.dashboard {
  padding: 20px;
}

.stats-cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
  margin-bottom: 24px;
}

.stat-card {
  background: #fff;
  border-radius: 8px;
  padding: 20px;
  display: flex;
  align-items: center;
  gap: 16px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.stat-icon {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  background: #f0f0f0;
}

.stat-card.success .stat-icon { background: #e8f5e9; color: #2e7d32; }
.stat-card.warning .stat-icon { background: #fff3e0; color: #ef6c00; }
.stat-card.error .stat-icon { background: #ffebee; color: #c62828; }

.stat-info {
  display: flex;
  flex-direction: column;
}

.stat-value {
  font-size: 28px;
  font-weight: bold;
  color: #333;
}

.stat-label {
  font-size: 14px;
  color: #666;
}

.dashboard-grid {
  display: grid;
  grid-template-columns: 2fr 1fr;
  gap: 24px;
}

@media (max-width: 1200px) {
  .dashboard-grid {
    grid-template-columns: 1fr;
  }
}

.panel {
  background: #fff;
  border-radius: 8px;
  padding: 20px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.panel h3 {
  margin: 0 0 16px 0;
  font-size: 16px;
  color: #333;
}

.repo-status-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 400px;
  overflow-y: auto;
}

.repo-status-item {
  display: flex;
  align-items: center;
  padding: 12px;
  border-radius: 6px;
  background: #f9f9f9;
  gap: 12px;
}

.repo-status-item.error {
  background: #ffebee;
}

.repo-status-item.pulling, .repo-status-item.building, .repo-status-item.deploying {
  background: #fff3e0;
}

.repo-info {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.repo-name {
  font-weight: 500;
  color: #333;
}

.repo-group {
  font-size: 12px;
  color: #999;
}

.repo-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  font-size: 12px;
  color: #666;
}

.commit-hash {
  font-family: monospace;
  background: #eee;
  padding: 2px 6px;
  border-radius: 3px;
}

.status-badge {
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 500;
}

.status-badge.idle { background: #e8f5e9; color: #2e7d32; }
.status-badge.pulling, .status-badge.building, .status-badge.deploying { background: #fff3e0; color: #ef6c00; }
.status-badge.error { background: #ffebee; color: #c62828; }

.activity-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 400px;
  overflow-y: auto;
}

.activity-item {
  display: flex;
  align-items: center;
  padding: 10px;
  border-radius: 6px;
  background: #f9f9f9;
  gap: 10px;
  font-size: 13px;
}

.activity-type {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: bold;
  background: #ddd;
  color: #666;
}

.activity-item.pull .activity-type { background: #bbdefb; color: #1565c0; }
.activity-item.build .activity-type { background: #ffe0b2; color: #e65100; }
.activity-item.deploy .activity-type { background: #c8e6c9; color: #2e7d32; }

.activity-message {
  flex: 1;
  color: #333;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.activity-time {
  color: #999;
  font-size: 12px;
}

.empty-state {
  text-align: center;
  padding: 40px;
  color: #999;
}
</style>
