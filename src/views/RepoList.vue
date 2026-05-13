<template>
  <div class="repo-list">
    <div class="toolbar">
      <button @click="showAddModal = true" class="btn btn-primary">添加仓库</button>
    </div>

    <div class="repo-grid">
      <div v-for="repo in repos" :key="repo.id" class="repo-card">
        <div class="repo-header">
          <h3>{{ repo.name }}</h3>
          <span class="badge" :class="repo.status">{{ statusText(repo.status) }}</span>
        </div>
        <div class="repo-url">{{ repo.url }}</div>
        <div class="repo-meta">
          <span>分组: {{ repo.group_name }}</span>
          <span v-if="repo.last_commit">Commit: {{ repo.last_commit }}</span>
        </div>
        <div class="repo-schedule" v-if="repo.pull_cron">
          拉取: {{ repo.pull_interval }}分钟
        </div>
        <div class="repo-actions">
          <button @click="pullRepo(repo.id)" :disabled="repo.status === 'pulling'" class="btn btn-sm">拉取</button>
          <button @click="buildRepo(repo.id)" :disabled="repo.status === 'building'" class="btn btn-sm">构建</button>
          <button @click="deployRepo(repo.id)" :disabled="repo.status === 'deploying'" class="btn btn-sm">部署</button>
          <button @click="editRepo(repo)" class="btn btn-sm btn-secondary">编辑</button>
          <button @click="confirmDelete(repo)" class="btn btn-sm btn-danger">删除</button>
        </div>
      </div>
      <div v-if="repos.length === 0" class="empty-state">
        暂无仓库，点击上方按钮添加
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
            <input v-model="form.group_name" type="text" placeholder="default" />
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
            <div class="form-group">
              <label>环境变量（每行一个，格式: KEY=value）</label>
              <textarea v-model="form.build_env" rows="3" placeholder="NODE_ENV=production"></textarea>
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
              <label>部署路径</label>
              <input v-model="form.deploy_path" type="text" placeholder="C:\inetpub\wwwroot" />
            </div>
          </div>

          <div class="modal-actions">
            <button type="button" @click="closeModal" class="btn btn-secondary">取消</button>
            <button type="submit" class="btn btn-primary">{{ editingRepo ? '保存' : '添加' }}</button>
          </div>
        </form>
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
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRepoStore } from '../stores/repos'

const repoStore = useRepoStore()
const repos = computed(() => repoStore.repos)

const showAddModal = ref(false)
const showDeleteConfirm = ref(false)
const editingRepo = ref(null)
const deletingRepo = ref(null)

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
  deploy_path: ''
})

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
    deploy_path: repo.deploy_path || ''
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
})
</script>

<style scoped>
.repo-list {
  padding: 20px;
}

.toolbar {
  margin-bottom: 20px;
}

.repo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 16px;
}

.repo-card {
  background: #fff;
  border-radius: 8px;
  padding: 20px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.repo-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.repo-header h3 {
  margin: 0;
  font-size: 18px;
  color: #333;
}

.badge {
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 12px;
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

.repo-url {
  font-size: 13px;
  color: #666;
  margin-bottom: 12px;
  word-break: break-all;
}

.repo-meta {
  display: flex;
  gap: 16px;
  font-size: 12px;
  color: #999;
  margin-bottom: 8px;
}

.repo-schedule {
  font-size: 12px;
  color: #666;
  margin-bottom: 12px;
}

.repo-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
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

.modal h2 {
  margin: 0 0 20px 0;
  font-size: 20px;
}

.modal-sm {
  max-width: 400px;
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
</style>
