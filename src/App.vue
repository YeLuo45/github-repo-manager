<template>
  <div class="app-container">
    <!-- Mobile overlay -->
    <div v-if="sidebarOpen && isMobile" class="sidebar-overlay" @click="sidebarOpen = false"></div>
    
    <aside class="sidebar" :class="{ collapsed: sidebarCollapsed || isMobile, 'mobile-open': sidebarOpen }">
      <div class="logo">
        <span v-if="!(sidebarCollapsed || isMobile)">GitHub Repo Manager</span>
        <button @click="toggleSidebar" class="collapse-btn">
          {{ sidebarCollapsed || isMobile ? '→' : '←' }}
        </button>
      </div>
      <nav class="nav-menu">
        <router-link to="/" class="nav-item" @click="closeSidebarOnMobile">
          <span class="icon">📊</span>
          <span v-if="!(sidebarCollapsed || isMobile)">Dashboard</span>
        </router-link>
        <router-link to="/repos" class="nav-item" @click="closeSidebarOnMobile">
          <span class="icon">📦</span>
          <span v-if="!(sidebarCollapsed || isMobile)">仓库列表</span>
        </router-link>
        <router-link to="/logs" class="nav-item" @click="closeSidebarOnMobile">
          <span class="icon">📋</span>
          <span v-if="!(sidebarCollapsed || isMobile)">日志</span>
        </router-link>
        <router-link to="/settings" class="nav-item" @click="closeSidebarOnMobile">
          <span class="icon">⚙️</span>
          <span v-if="!(sidebarCollapsed || isMobile)">设置</span>
        </router-link>
      </nav>
    </aside>
    
    <main class="main-content">
      <header class="top-bar">
        <button v-if="isMobile" @click="sidebarOpen = true" class="hamburger-btn">☰</button>
        <h1 class="page-title">{{ pageTitle }}</h1>
        <div class="actions">
          <button @click="themeStore.toggleTheme" class="theme-toggle" :title="themeStore.theme === 'light' ? '切换深色' : '切换浅色'">
            {{ themeStore.theme === 'light' ? '🌙' : '☀️' }}
          </button>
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
import { useThemeStore } from './stores/theme'

const route = useRoute()
const repoStore = useRepoStore()
const themeStore = useThemeStore()

const sidebarCollapsed = ref(false)
const sidebarOpen = ref(false)
const isMobile = ref(false)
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

function checkMobile() {
  isMobile.value = window.innerWidth < 768
}

function toggleSidebar() {
  if (isMobile.value) {
    sidebarOpen.value = !sidebarOpen.value
  } else {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }
}

function closeSidebarOnMobile() {
  if (isMobile.value) {
    sidebarOpen.value = false
  }
}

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
  checkMobile()
  window.addEventListener('resize', checkMobile)
  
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
  window.removeEventListener('resize', checkMobile)
  if (window.electronAPI) {
    window.electronAPI.removeAllListeners('trigger-pull-all')
    window.electronAPI.removeAllListeners('trigger-build-all')
  }
})
</script>
