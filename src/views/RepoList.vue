<template>
  <div class="repo-list">
    <div class="toolbar">
      <div class="toolbar-left">
        <button @click="showAddModal = true" class="btn btn-primary">添加仓库</button>
        <button @click="showGroupModal = true" class="btn btn-secondary">管理分组</button>
      </div>
      <div class="toolbar-right">
        <input v-model="searchQuery" type="text" placeholder="搜索仓库..." class="search-input" />
        <select v-model="filterGroup" class="filter-select">
          <option value="">全部分组</option>
          <option v-for="g in flatGroups" :key="g.id" :value="g.name">{{ g.name }}</option>
        </select>
      </div>
    </div>

    <!-- Batch Actions Bar -->
    <div v-if="selectedRepos.length > 0" class="batch-actions">
      <span class="selected-count">已选择 {{ selectedRepos.length }} 个仓库</span>
      <button @click="batchPullSelected" class="btn btn-sm">批量拉取</button>
      <button @click="batchBuildSelected" class="btn btn-sm">批量构建</button>
      <button @click="showMoveModal = true" class="btn btn-sm">移动到分组</button>
      <button @click="confirmBatchDelete" class="btn btn-sm btn-danger">批量删除</button>
      <button @click="selectedRepos = []" class="btn btn-sm btn-secondary">取消</button>
    </div>

    <!-- Group Tree View -->
    <div class="group-tree" v-if="!searchQuery && !filterGroup">
      <div v-for="group in groupTree" :key="group.id" class="group-node">
        <div class="group-header" :style="{ borderLeftColor: group.color }">
          <span class="group-name">{{ group.name }}</span>
          <span class="group-count">{{ getGroupRepoCount(group.name) }}</span>
        </div>
        <div class="group-repos">
          <div 
            v-for="repo in getReposByGroup(group.name)" 
            :key="repo.id" 
            class="repo-card"
            :class="{ selected: selectedRepos.includes(repo.id) }"
          >
            <div class="repo-checkbox">
              <input 
                type="checkbox" 
                :checked="selectedRepos.includes(repo.id)"
                @change="toggleSelect(repo.id)"
              />
            </div>
            <div class="repo-content" @click="toggleSelect(repo.id)">
              <div class="repo-header">
                <h3>{{ repo.name }}</h3>
                <span class="badge" :class="repo.status">{{ statusText(repo.status) }}</span>
              </div>
              <div class="repo-url">{{ repo.url }}</div>
              <div class="repo-meta">
                <span v-if="repo.last_commit">Commit: {{ repo.last_commit.substring(0, 7) }}</span>
                <span v-if="repo.last_pull_time">{{ formatTime(repo.last_pull_time) }}</span>
              </div>
            </div>
            <div class="repo-actions">
              <button @click.stop="pullRepo(repo.id)" :disabled="repo.status === 'pulling'" class="btn btn-sm">拉取</button>
              <button @click.stop="buildRepo(repo.id)" :disabled="repo.status === 'building'" class="btn btn-sm">构建</button>
              <button @click.stop="deployRepo(repo.id)" :disabled="repo.status === 'deploying'" class="btn btn-sm">部署</button>
              <button @click.stop="editRepo(repo)" class="btn btn-sm btn-secondary">编辑</button>
              <button @click.stop="confirmDelete(repo)" class="btn btn-sm btn-danger">删除</button>
            </div>
          </div>
          <div v-if="getReposByGroup(group.name).length === 0" class="empty-group">
            暂无仓库
          </div>
        </div>
        <!-- Child groups -->
        <div v-if="group.children && group.children.length > 0" class="child-groups">
          <div v-for="child in group.children" :key="child.id" class="group-node child">
            <div class="group-header" :style="{ borderLeftColor: child.color }">
              <span class="group-name">{{ child.name }}</span>
              <span class="group-count">{{ getGroupRepoCount(child.name) }}</span>
            </div>
            <div class="group-repos">
              <div 
                v-for="repo in getReposByGroup(child.name)" 
                :key="repo.id" 
                class="repo-card"
                :class="{ selected: selectedRepos.includes(repo.id) }"
              >
                <div class="repo-checkbox">
                  <input 
                    type="checkbox" 
                    :checked="selectedRepos.includes(repo.id)"
                    @change="toggleSelect(repo.id)"
                  />
                </div>
                <div class="repo-content" @click="toggleSelect(repo.id)">
                  <div class="repo-header">
                    <h3>{{ repo.name }}</h3>
                    <span class="badge" :class="repo.status">{{ statusText(repo.status) }}</span>
                  </div>
                  <div class="repo-url">{{ repo.url }}</div>
                  <div class="repo-meta">
                    <span v-if="repo.last_commit">Commit: {{ repo.last_commit.substring(0, 7) }}</span>
                  </div>
                </div>
                <div class="repo-actions">
                  <button @click.stop="pullRepo(repo.id)" :disabled="repo.status === 'pulling'" class="btn btn-sm">拉取</button>
                  <button @click.stop="buildRepo(repo.id)" :disabled="repo.status === 'building'" class="btn btn-sm">构建</button>
                  <button @click.stop="deployRepo(repo.id)" :disabled="repo.status === 'deploying'" class="btn btn-sm">部署</button>
                  <button @click.stop="editRepo(repo)" class="btn btn-sm btn-secondary">编辑</button>
                  <button @click.stop="confirmDelete(repo)" class="btn btn-sm btn-danger">删除</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Flat search/filter view -->
    <div v-else class="repo-grid">
      <div 
        v-for="repo in filteredRepos" 
        :key="repo.id" 
        class="repo-card"
        :class="{ selected: selectedRepos.includes(repo.id) }"
      >
        <div class="repo-checkbox">
          <input 
            type="checkbox" 
            :checked="selectedRepos.includes(repo.id)"
            @change="toggleSelect(repo.id)"
          />
        </div>
        <div class="repo-content" @click="toggleSelect(repo.id)">
          <div class="repo-header">
            <h3>{{ repo.name }}</h3>
            <span class="badge" :class="repo.status">{{ statusText(repo.status) }}</span>
          </div>
          <div class="repo-url">{{ repo.url }}</div>
          <div class="repo-meta">
            <span>分组: {{ repo.group_name }}</span>
            <span v-if="repo.last_commit">Commit: {{ repo.last_commit.substring(0, 7) }}</span>
          </div>
        </div>
        <div class="repo-actions">
          <button @click.stop="pullRepo(repo.id)" :disabled="repo.status === 'pulling'" class="btn btn-sm">拉取</button>
          <button @click.stop="buildRepo(repo.id)" :disabled="repo.status === 'building'" class="btn btn-sm">构建</button>
          <button @click.stop="deployRepo(repo.id)" :disabled="repo.status === 'deploying'" class="btn btn-sm">部署</button>
          <button @click.stop="editRepo(repo)" class="btn btn-sm btn-secondary">编辑</button>
          <button @click.stop="showBuildStats(repo)" class="btn btn-sm btn-info">统计</button>
          <button @click.stop="confirmDelete(repo)" class="btn btn-sm btn-danger">删除</button>
        </div>
      </div>
      <div v-if="filteredRepos.length === 0" class="empty-state">
        {{ searchQuery || filterGroup ? '没有匹配的仓库' : '暂无仓库，点击上方按钮添加' }}
      </div>
    </div>

    <!-- Add/Edit Modal -->
    <div v-if="showAddModal" class="modal-overlay" @click.self="closeModal">
      <div class="modal">
        <h2>{{ editingRepo ? '编辑仓库' : '添加仓库' }}</h2>
        <form @submit.prevent="saveRepo">
          <div class="form-group">
            <label>仓库名称</label>
            <input v-model="form.name" type="text" required placeholder="my-repo" />
          </div>
          <div class="form-group">
            <label>GitHub URL</label>
            <input v-model="form.url" type="text" required placeholder="https://github.com/owner/repo" />
          </div>
          <div class="form-group">
            <label>分组</label>
            <select v-model="form.group_name">
              <option v-for="g in flatGroups" :key="g.id" :value="g.name">{{ g.name }}</option>
            </select>
          </div>
          <div class="form-group">
            <label>拉取间隔（分钟）</label>
            <input v-model.number="form.pull_interval" type="number" min="1" />
          </div>
          <div class="form-group">
            <label>GitHub Token（可选，用于私有仓库）</label>
            <input v-model="form.github_token" type="password" placeholder="ghp_xxx" />
          </div>
          
          <div class="form-section">
            <h4>构建配置</h4>
            <div class="form-group">
              <label>自动构建</label>
              <input v-model="form.auto_build" type="checkbox" />
            </div>
            <div class="form-group">
              <label>构建命令</label>
              <input v-model="form.build_command" type="text" placeholder="npm run build" />
            </div>
            <div class="form-group">
              <label>工作目录</label>
              <input v-model="form.build_working_dir" type="text" placeholder="./" />
            </div>
          </div>
          
          <div class="form-section">
            <h4>部署配置</h4>
            <div class="form-group">
              <label>部署类型</label>
              <select v-model="form.deploy_type">
                <option value="copy">复制文件</option>
                <option value="serve">启动服务器</option>
              </select>
            </div>
            <div class="form-group">
              <label>部署路径（主）</label>
              <input v-model="form.deploy_path" type="text" placeholder="C:\inetpub\wwwroot" />
            </div>
            <div class="form-group">
              <label>多目标部署（JSON数组）</label>
              <textarea v-model="form.deploy_targets" rows="3" placeholder='[{"path":"D:\web\prod","type":"copy"},{"path":"\\nas\share","type":"copy"}]'></textarea>
              <small style="color:#666;font-size:11px">格式: [{"path":"路径","type":"copy|serve"}]</small>
            </div>
          </div>

          <div class="modal-actions">
            <button type="button" @click="closeModal" class="btn btn-secondary">取消</button>
            <button type="submit" class="btn btn-primary">{{ editingRepo ? '保存' : '添加' }}</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Group Management Modal -->
    <div v-if="showGroupModal" class="modal-overlay" @click.self="showGroupModal = false">
      <div class="modal modal-lg">
        <h2>管理分组</h2>
        <div class="group-management">
          <div class="group-form">
            <input v-model="newGroupName" type="text" placeholder="新分组名称" />
            <select v-model="newGroupParent">
              <option value="">无父分组</option>
              <option v-for="g in flatGroups" :key="g.id" :value="g.id">{{ g.name }}</option>
            </select>
            <input v-model="newGroupColor" type="color" class="color-picker" />
            <button @click="createNewGroup" class="btn btn-primary btn-sm">创建</button>
          </div>
          <div class="group-list">
            <div v-for="g in flatGroups" :key="g.id" class="group-item">
              <span class="group-color" :style="{ background: g.color }"></span>
              <span class="group-item-name">{{ g.name }}</span>
              <span v-if="g.parent_id" class="group-parent">子分组</span>
              <span class="group-repo-count">{{ getGroupRepoCount(g.name) }} 仓库</span>
              <button @click="deleteGroup(g.id)" class="btn btn-sm btn-danger">删除</button>
            </div>
            <div v-if="flatGroups.length === 0" class="empty-state">
              暂无分组
            </div>
          </div>
        </div>
        <div class="modal-actions">
          <button @click="showGroupModal = false" class="btn btn-secondary">关闭</button>
        </div>
      </div>
    </div>

    <!-- Move to Group Modal -->
    <div v-if="showMoveModal" class="modal-overlay" @click.self="showMoveModal = false">
      <div class="modal modal-sm">
        <h2>移动到分组</h2>
        <div class="form-group">
          <label>选择目标分组</label>
          <select v-model="targetMoveGroup">
            <option v-for="g in flatGroups" :key="g.id" :value="g.name">{{ g.name }}</option>
          </select>
        </div>
        <div class="modal-actions">
          <button @click="showMoveModal = false" class="btn btn-secondary">取消</button>
          <button @click="doBatchMove" class="btn btn-primary">移动</button>
        </div>
      </div>
    </div>

    <!-- Delete Confirmation -->
    <div v-if="showDeleteConfirm" class="modal-overlay" @click.self="showDeleteConfirm = false">
      <div class="modal modal-sm">
        <h2>确认删除</h2>
        <p>确定要删除仓库 "{{ deletingRepo?.name }}" 吗？</p>
        <div class="modal-actions">
          <button @click="showDeleteConfirm = false" class="btn btn-secondary">取消</button>
          <button @click="doDelete" class="btn btn-danger">删除</button>
        </div>
      </div>
    </div>

    <!-- Batch Delete Confirmation -->
    <div v-if="showBatchDeleteConfirm" class="modal-overlay" @click.self="showBatchDeleteConfirm = false">
      <div class="modal modal-sm">
        <h2>确认批量删除</h2>
        <p>确定要删除选中的 {{ selectedRepos.length }} 个仓库吗？</p>
        <div class="modal-actions">
          <button @click="showBatchDeleteConfirm = false" class="btn btn-secondary">取消</button>
          <button @click="doBatchDelete" class="btn btn-danger">删除</button>
        </div>
      </div>
    </div>

    <!-- Build Stats Modal -->
    <div v-if="showStatsModal" class="modal-overlay" @click.self="showStatsModal = false">
      <div class="modal modal-lg">
        <h2>{{ statsRepo?.name }} - 构建统计</h2>
        <div v-if="buildStats" class="stats-content">
          <div class="stats-summary">
            <div class="stat-item">
              <span class="stat-label">总构建次数</span>
              <span class="stat-value">{{ buildStats.total }}</span>
            </div>
            <div class="stat-item success">
              <span class="stat-label">成功</span>
              <span class="stat-value">{{ buildStats.success }}</span>
            </div>
            <div class="stat-item error">
              <span class="stat-label">失败</span>
              <span class="stat-value">{{ buildStats.failed }}</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">成功率</span>
              <span class="stat-value">{{ buildStats.successRate }}%</span>
            </div>
            <div class="stat-item">
              <span class="stat-label">平均耗时</span>
              <span class="stat-value">{{ formatDuration(buildStats.avgDuration) }}</span>
            </div>
          </div>
          <div v-if="buildCache && buildCache.length > 0" class="cache-section">
            <h4>构建缓存</h4>
            <div class="cache-list">
              <div v-for="c in buildCache" :key="c.id" class="cache-item">
                <span class="cache-commit">{{ c.commit_hash?.substring(0, 7) }}</span>
                <span class="cache-info">{{ formatSize(c.artifact_size) }}, {{ c.file_count }} 文件</span>
                <span class="cache-time">{{ formatTime(c.cached_at) }}</span>
              </div>
            </div>
            <button @click="clearBuildCache" class="btn btn-sm btn-danger">清除缓存</button>
          </div>
        </div>
        <div class="modal-actions">
          <button @click="showStatsModal = false" class="btn btn-secondary">关闭</button>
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
const showAddModal = ref(false)
const showGroupModal = ref(false)
const showMoveModal = ref(false)
const showDeleteConfirm = ref(false)
const showBatchDeleteConfirm = ref(false)
const editingRepo = ref(null)
const deletingRepo = ref(null)
const selectedRepos = ref([])
const searchQuery = ref('')
const filterGroup = ref('')
const targetMoveGroup = ref('')

// Group management
const groupTree = ref([])
const flatGroups = ref([])
const newGroupName = ref('')
const newGroupParent = ref('')
const newGroupColor = ref('#4a90d9')

// Build stats
const showStatsModal = ref(false)
const statsRepo = ref(null)
const buildStats = ref(null)
const buildCache = ref([])

const form = ref({
  name: '',
  url: '',
  group_name: 'default',
  pull_interval: 30,
  github_token: '',
  auto_build: false,
  build_command: '',
  build_working_dir: '',
  build_env: '',
  deploy_type: 'copy',
  deploy_path: '',
  deploy_targets: ''
})

const filteredRepos = computed(() => {
  let result = repos.value
  if (searchQuery.value) {
    const q = searchQuery.value.toLowerCase()
    result = result.filter(r => 
      r.name.toLowerCase().includes(q) || 
      r.url.toLowerCase().includes(q)
    )
  }
  if (filterGroup.value) {
    result = result.filter(r => r.group_name === filterGroup.value)
  }
  return result
})

function getReposByGroup(groupName) {
  return repos.value.filter(r => r.group_name === groupName)
}

function getGroupRepoCount(groupName) {
  return repos.value.filter(r => r.group_name === groupName).length
}

function toggleSelect(repoId) {
  const idx = selectedRepos.value.indexOf(repoId)
  if (idx === -1) {
    selectedRepos.value.push(repoId)
  } else {
    selectedRepos.value.splice(idx, 1)
  }
}

async function loadGroups() {
  const result = await repoStore.fetchGroups()
  if (result.success) {
    groupTree.value = result.data
    flatGroups.value = result.flat || []
  }
}

async function createNewGroup() {
  if (!newGroupName.value.trim()) return
  await repoStore.createGroup({
    name: newGroupName.value,
    parent_id: newGroupParent.value || null,
    color: newGroupColor.value
  })
  newGroupName.value = ''
  newGroupParent.value = ''
  newGroupColor.value = '#4a90d9'
  await loadGroups()
}

async function deleteGroup(id) {
  await repoStore.deleteGroup(id)
  await loadGroups()
  await repoStore.fetchRepos()
}

function resetForm() {
  form.value = {
    name: '',
    url: '',
    group_name: 'default',
    pull_interval: 30,
    github_token: '',
    auto_build: false,
    build_command: '',
    build_working_dir: '',
    build_env: '',
    deploy_type: 'copy',
    deploy_path: ''
  }
  editingRepo.value = null
}

function editRepo(repo) {
  editingRepo.value = repo
  form.value = {
    name: repo.name,
    url: repo.url,
    group_name: repo.group_name,
    pull_interval: repo.pull_interval,
    github_token: repo.github_token || '',
    auto_build: !!repo.auto_build,
    build_command: repo.build_command || '',
    build_working_dir: repo.build_working_dir || '',
    build_env: repo.build_env || '',
    deploy_type: repo.deploy_type || 'copy',
    deploy_path: repo.deploy_path || '',
    deploy_targets: repo.deploy_targets || ''
  }
  showAddModal.value = true
}

function closeModal() {
  showAddModal.value = false
  resetForm()
}

async function saveRepo() {
  let result
  if (editingRepo.value) {
    result = await repoStore.updateRepo(editingRepo.value.id, form.value)
  } else {
    result = await repoStore.addRepo(form.value)
  }
  
  if (result.success) {
    closeModal()
    repoStore.fetchRepos()
  } else {
    alert('操作失败: ' + result.error)
  }
}

function confirmDelete(repo) {
  deletingRepo.value = repo
  showDeleteConfirm.value = true
}

async function doDelete() {
  if (deletingRepo.value) {
    await repoStore.deleteRepo(deletingRepo.value.id)
    showDeleteConfirm.value = false
    deletingRepo.value = null
  }
}

async function pullRepo(id) {
  await repoStore.pullRepo(id)
  repoStore.fetchRepos()
}

async function buildRepo(id) {
  await repoStore.buildRepo(id)
  repoStore.fetchRepos()
}

async function deployRepo(id) {
  await repoStore.deployRepo(id)
  repoStore.fetchRepos()
}

async function batchPullSelected() {
  await repoStore.batchPull(selectedRepos.value)
  selectedRepos.value = []
}

async function batchBuildSelected() {
  await repoStore.batchBuild(selectedRepos.value)
  selectedRepos.value = []
}

function confirmBatchDelete() {
  showBatchDeleteConfirm.value = true
}

async function doBatchDelete() {
  await repoStore.batchDelete(selectedRepos.value)
  selectedRepos.value = []
  showBatchDeleteConfirm.value = false
}

function doBatchMove() {
  if (targetMoveGroup.value) {
    repoStore.batchMove(selectedRepos.value, targetMoveGroup.value)
    selectedRepos.value = []
    showMoveModal.value = false
    targetMoveGroup.value = ''
  }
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

function formatTime(time) {
  if (!time) return ''
  const d = new Date(time)
  const now = new Date()
  const diff = now - d
  if (diff < 60000) return '刚刚'
  if (diff < 3600000) return Math.floor(diff / 60000) + '分钟前'
  if (diff < 86400000) return Math.floor(diff / 3600000) + '小时前'
  return d.toLocaleDateString()
}

function formatDuration(ms) {
  if (!ms) return '0s'
  if (ms < 1000) return ms + 'ms'
  if (ms < 60000) return Math.round(ms / 1000) + 's'
  return Math.round(ms / 60000) + 'm'
}

function formatSize(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB'
  return Math.round(bytes / (1024 * 1024)) + ' MB'
}

async function showBuildStats(repo) {
  statsRepo.value = repo
  showStatsModal.value = true
  buildStats.value = null
  buildCache.value = []
  try {
    const res = await fetch(`/api/build/${repo.id}/stats`)
    const data = await res.json()
    if (data.success) {
      buildStats.value = data.data.stats
    }
    const cacheRes = await fetch(`/api/build/${repo.id}/cache`)
    const cacheData = await cacheRes.json()
    if (cacheData.success) {
      buildCache.value = cacheData.data
    }
  } catch (e) {
    console.error('Failed to load build stats:', e)
  }
}

async function clearBuildCache() {
  if (statsRepo.value) {
    await fetch(`/api/build/${statsRepo.value.id}/cache`, { method: 'DELETE' })
    buildCache.value = []
  }
}

onMounted(() => {
  repoStore.fetchRepos()
  loadGroups()
})
</script>

<style scoped>
.repo-list {
  padding: 20px;
}

.toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
  gap: 16px;
  flex-wrap: wrap;
}

.toolbar-left, .toolbar-right {
  display: flex;
  gap: 12px;
  align-items: center;
}

.search-input {
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 14px;
}

.filter-select {
  padding: 8px 12px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 14px;
}

.batch-actions {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 12px 16px;
  background: #e3f2fd;
  border-radius: 8px;
  margin-bottom: 16px;
}

.selected-count {
  font-weight: 500;
  color: #1565c0;
  margin-right: 8px;
}

.group-tree {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.group-node {
  background: #fafafa;
  border-radius: 8px;
  overflow: hidden;
}

.group-node.child {
  margin-left: 24px;
  width: calc(100% - 24px);
}

.group-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-left: 4px solid #4a90d9;
  background: #fff;
}

.group-name {
  font-weight: 600;
  font-size: 16px;
  color: #333;
}

.group-count {
  font-size: 12px;
  color: #666;
  background: #eee;
  padding: 2px 8px;
  border-radius: 10px;
}

.group-repos {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
  gap: 16px;
  padding: 16px;
}

.empty-group {
  padding: 20px;
  text-align: center;
  color: #999;
  font-size: 13px;
}

.repo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 16px;
}

.repo-card {
  background: #fff;
  border-radius: 8px;
  padding: 16px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: box-shadow 0.2s;
}

.repo-card:hover {
  box-shadow: 0 4px 8px rgba(0,0,0,0.15);
}

.repo-card.selected {
  outline: 2px solid #4a90d9;
  background: #f8f9fa;
}

.repo-checkbox {
  display: flex;
  align-items: center;
}

.repo-checkbox input {
  width: 18px;
  height: 18px;
  cursor: pointer;
}

.repo-content {
  cursor: pointer;
  flex: 1;
}

.repo-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.repo-header h3 {
  margin: 0;
  font-size: 16px;
  color: #333;
}

.repo-url {
  font-size: 12px;
  color: #666;
  margin-bottom: 8px;
  word-break: break-all;
}

.repo-meta {
  display: flex;
  gap: 16px;
  font-size: 12px;
  color: #999;
}

.repo-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.badge {
  padding: 4px 10px;
  border-radius: 12px;
  font-size: 11px;
  background: #e8f5e9;
  color: #2e7d32;
}

.badge.pulling, .badge.building, .badge.deploying {
  background: #fff3e0;
  color: #ef6c00;
}

.badge.error {
  background: #ffebee;
  color: #c62828;
}

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
}

.modal {
  background: #fff;
  border-radius: 12px;
  padding: 24px;
  width: 90%;
  max-width: 600px;
  max-height: 90vh;
  overflow-y: auto;
}

.modal-lg {
  max-width: 800px;
}

.modal-sm {
  max-width: 400px;
}

.modal h2 {
  margin: 0 0 20px 0;
  font-size: 20px;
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
.form-group input[type="password"],
.form-group textarea,
.form-group select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid #ddd;
  border-radius: 6px;
  font-size: 14px;
  box-sizing: border-box;
}

.form-group input:focus,
.form-group textarea:focus,
.form-group select:focus {
  outline: none;
  border-color: #4a90d9;
}

.form-group input[type="checkbox"] {
  width: auto;
}

.form-section {
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid #eee;
}

.form-section h4 {
  margin: 0 0 12px 0;
  font-size: 14px;
  color: #333;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 24px;
}

.btn {
  padding: 10px 20px;
  border: none;
  border-radius: 6px;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-primary {
  background: #4a90d9;
  color: #fff;
}

.btn-primary:hover:not(:disabled) {
  background: #3a7bc8;
}

.btn-secondary {
  background: #e0e0e0;
  color: #333;
}

.btn-secondary:hover:not(:disabled) {
  background: #d0d0d0;
}

.btn-danger {
  background: #e53935;
  color: #fff;
}

.btn-danger:hover:not(:disabled) {
  background: #c62828;
}

.btn-sm {
  padding: 6px 12px;
  font-size: 12px;
}

.empty-state {
  grid-column: 1 / -1;
  text-align: center;
  padding: 60px 20px;
  color: #999;
  background: #f9f9f9;
  border-radius: 8px;
}

/* Group management */
.group-management {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.group-form {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
}

.group-form input[type="text"] {
  flex: 1;
  min-width: 150px;
}

.color-picker {
  width: 40px;
  height: 36px;
  padding: 2px;
  cursor: pointer;
}

.group-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 400px;
  overflow-y: auto;
}

.group-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  background: #f5f5f5;
  border-radius: 6px;
}

.group-color {
  width: 16px;
  height: 16px;
  border-radius: 4px;
}

.group-item-name {
  flex: 1;
  font-weight: 500;
}

.group-parent {
  font-size: 11px;
  color: #666;
  background: #e0e0e0;
  padding: 2px 6px;
  border-radius: 4px;
}

.group-repo-count {
  font-size: 12px;
  color: #666;
}

/* Build stats modal */
.stats-content {
  margin-top: 16px;
}

.stats-summary {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 12px;
  margin-bottom: 20px;
}

.stat-item {
  background: #f5f5f5;
  padding: 16px;
  border-radius: 8px;
  text-align: center;
}

.stat-item.success {
  background: #e8f5e9;
}

.stat-item.error {
  background: #ffebee;
}

.stat-label {
  display: block;
  font-size: 12px;
  color: #666;
  margin-bottom: 4px;
}

.stat-value {
  display: block;
  font-size: 24px;
  font-weight: 600;
  color: #333;
}

.cache-section {
  border-top: 1px solid #eee;
  padding-top: 16px;
}

.cache-section h4 {
  margin: 0 0 12px 0;
  font-size: 14px;
  color: #333;
}

.cache-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
}

.cache-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: #f9f9f9;
  border-radius: 6px;
  font-size: 13px;
}

.cache-commit {
  font-family: monospace;
  background: #e0e0e0;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 12px;
}

.cache-info {
  flex: 1;
  color: #666;
}

.cache-time {
  color: #999;
  font-size: 12px;
}

.btn-info {
  background: #0288d1;
  color: #fff;
}

.btn-info:hover:not(:disabled) {
  background: #0277bd;
}
</style>
