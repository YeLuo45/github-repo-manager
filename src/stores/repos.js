import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useRepoStore = defineStore('repos', () => {
  const repos = ref([])
  const loading = ref(false)
  const error = ref(null)

  async function fetchRepos() {
    loading.value = true
    try {
      const res = await fetch('/api/repos')
      const data = await res.json()
      if (data.success) {
        repos.value = data.data
      }
    } catch (e) {
      error.value = e.message
    }
    loading.value = false
  }

  async function addRepo(repoData) {
    loading.value = true
    try {
      const res = await fetch('/api/repos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(repoData)
      })
      const data = await res.json()
      if (data.success) {
        repos.value.unshift(data.data)
        return { success: true, data: data.data }
      }
      return { success: false, error: data.error }
    } catch (e) {
      return { success: false, error: e.message }
    }
    loading.value = false
  }

  async function updateRepo(id, repoData) {
    loading.value = true
    try {
      const res = await fetch(`/api/repos/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(repoData)
      })
      const data = await res.json()
      if (data.success) {
        const index = repos.value.findIndex(r => r.id === id)
        if (index !== -1) {
          repos.value[index] = data.data
        }
        return { success: true, data: data.data }
      }
      return { success: false, error: data.error }
    } catch (e) {
      return { success: false, error: e.message }
    }
    loading.value = false
  }

  async function deleteRepo(id) {
    loading.value = true
    try {
      const res = await fetch(`/api/repos/${id}`, { method: 'DELETE' })
      const data = await res.json()
      if (data.success) {
        repos.value = repos.value.filter(r => r.id !== id)
        return { success: true }
      }
      return { success: false, error: data.error }
    } catch (e) {
      return { success: false, error: e.message }
    }
    loading.value = false
  }

  async function pullRepo(id) {
    try {
      const res = await fetch(`/api/pull/${id}`, { method: 'POST' })
      const data = await res.json()
      await fetchRepos()
      return data
    } catch (e) {
      return { success: false, error: e.message }
    }
  }

  async function buildRepo(id) {
    try {
      const res = await fetch(`/api/build/${id}`, { method: 'POST' })
      const data = await res.json()
      await fetchRepos()
      return data
    } catch (e) {
      return { success: false, error: e.message }
    }
  }

  async function deployRepo(id) {
    try {
      const res = await fetch(`/api/deploy/${id}`, { method: 'POST' })
      const data = await res.json()
      await fetchRepos()
      return data
    } catch (e) {
      return { success: false, error: e.message }
    }
  }

  return {
    repos,
    loading,
    error,
    fetchRepos,
    addRepo,
    updateRepo,
    deleteRepo,
    pullRepo,
    buildRepo,
    deployRepo
  }
})
