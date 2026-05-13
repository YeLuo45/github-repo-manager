<template>
  <div class="app-container">
    <aside class="sidebar" :class="{ collapsed: sidebarCollapsed }">
      <div class="logo">
        <span v-if="!sidebarCollapsed">GitHub Repo Manager</span>
        <button @click="sidebarCollapsed = !sidebarCollapsed" class="collapse-btn">
          {{ sidebarCollapsed ? '→' : '←' }}
        </button>
      </div>
      <nav class="nav-menu">
        <router-link to="/" class="nav-item">
          <span class="icon">📊</span>
          <span v-if="!sidebarCollapsed">Dashboard</span>
        </router-link>
        <router-link to="/repos" class="nav-item">
          <span class="icon">📦</span>
          <span v-if="!sidebarCollapsed">仓库列表</span>
        </router-link>
        <router-link to="/logs" class="nav-item">
          <span class="icon">📋</span>
          <span v-if="!sidebarCollapsed">日志</span>
        </router-link>
        <router-link to="/settings" class="nav-item">
          <span class="icon">⚙️</span>
          <span v-if="!sidebarCollapsed">设置</span>
        </router-link>
      </nav>
    </aside>
    
    <main class="main-content">
      <header class="top-bar">
        <h1 class="page-title">{{ pageTitle }}</h1>
        <div class="actions">
          <button @click="pullAll" class="btn btn-primary" :disabled="loading">
            拉取全部
          </button>
          <button @click="buildAll" class="btn btn-secondary" :disabled="loading">
            构建全部
          </button>
        </div>
      </header>
      
      <div class="content-area">
        <router-view />
      </div>
    </main>

    <div v-if="alert.show" class="alert" :class="alert.type">
      <span>{{ alert.message }}</span>
      <button @click="alert.show = false">×</button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'
import { useRepoStore } from './stores/repos'

const route = useRoute()
const repoStore = useRepoStore()

const sidebarCollapsed = ref(false)
const loading = ref(false)
const alert = ref({ show: false, type: 'info', message: '' })

const pageTitle = computed(() => {
  const titles = {
    '/': 'Dashboard',
    '/repos': '仓库列表',
    '/logs': '日志',
    '/settings': '设置'
  }
  return titles[route.path] || 'GitHub Repo Manager'
})

function showAlert(message, type = 'info') {
  alert.value = { show: true, type, message }
  setTimeout(() => {
    alert.value.show = false
  }, 5000)
}

async function pullAll() {
  loading.value = true
  try {
    const res = await fetch('/api/pull/all', { method: 'POST' })
    const data = await res.json()
    if (data.success) {
      const successCount = data.results.filter(r => r.success).length
      showAlert(`拉取完成: ${successCount}/${data.results.length} 成功`, 'success')
      repoStore.fetchRepos()
    } else {
      showAlert('拉取失败', 'error')
    }
  } catch (e) {
    showAlert('拉取请求失败', 'error')
  }
  loading.value = false
}

async function buildAll() {
  loading.value = true
  try {
    const res = await fetch('/api/build/all', { method: 'POST' })
    const data = await res.json()
    if (data.success) {
      const successCount = data.results.filter(r => r.success).length
      showAlert(`构建完成: ${successCount}/${data.results.length} 成功`, 'success')
      repoStore.fetchRepos()
    } else {
      showAlert('构建失败', 'error')
    }
  } catch (e) {
    showAlert('构建请求失败', 'error')
  }
  loading.value = false
}

onMounted(() => {
  repoStore.fetchRepos()
  
  // Listen for electron events
  if (window.electronAPI) {
    window.electronAPI.onTriggerPullAll(() => {
      pullAll()
    })
    window.electronAPI.onTriggerBuildAll(() => {
      buildAll()
    })
  }
})

onUnmounted(() => {
  if (window.electronAPI) {
    window.electronAPI.removeAllListeners('trigger-pull-all')
    window.electronAPI.removeAllListeners('trigger-build-all')
  }
})
</script>
