/**
 * API Routes Tests - Integration style
 * Each test creates its own data and cleans up after itself
 */

const { describe, it, before, after } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')

process.env.ELECTRON_USER_DATA_PATH = '/home/hermes/github-repo-manager/tests/data'
process.env.NODE_ENV = 'test'

describe('API Routes', () => {
  const testDbPath = '/home/hermes/github-repo-manager/tests/data/github-repo-manager.db'
  let server, baseUrl

  before(async () => {
    // Clean DB once
    const shmPath = testDbPath + '-shm'
    const walPath = testDbPath + '-wal'
    try {
      if (fs.existsSync(testDbPath)) {
        const { getDb } = require('../server/db/init')
        try { getDb().close() } catch (e) {}
      }
      delete require.cache[require.resolve('../server/db/init')]
    } catch (e) {}
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath)
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath)
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath)
    } catch (e) {}

    const { startServer } = require('../server/index')
    server = await startServer()
    const addr = server.address()
    baseUrl = `http://localhost:${addr.port}`
  })

  after(() => {
    if (server) server.close()
  })

  async function api(method, urlPath, body) {
    const url = new URL(urlPath, baseUrl)
    const options = {
      method,
      headers: { 'Content-Type': 'application/json' }
    }
    if (body !== undefined) {
      options.body = JSON.stringify(body)
    }
    const res = await fetch(url, options)
    const text = await res.text()
    let data
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
    return { status: res.status, data }
  }

  async function createRepo(name) {
    return api('POST', '/api/repos', {
      name: name || 'repo-' + Date.now() + Math.random(),
      url: `https://github.com/test/${Date.now()}.git`,
      clone_path: '/tmp/test-repo'
    })
  }

  async function deleteRepo(id) {
    return api('DELETE', `/api/repos/${id}`)
  }

  describe('GET /api/health', () => {
    it('should return health status', async () => {
      const { status, data } = await api('GET', '/api/health')
      assert.strictEqual(status, 200)
      assert.strictEqual(data.status, 'ok')
    })
  })

  describe('GET /api/repos', () => {
    it('should return repos list', async () => {
      const { status, data } = await api('GET', '/api/repos')
      assert.strictEqual(status, 200)
      assert.strictEqual(data.success, true)
      assert.ok(Array.isArray(data.data))
    })
  })

  describe('POST /api/repos', () => {
    it('should create a new repo', async () => {
      const { status, data } = await api('POST', '/api/repos', {
        name: 'test-repo-' + Date.now(),
        url: `https://github.com/test/repo-${Date.now()}.git`,
        type: 'https',
        group_name: 'default',
        clone_path: '/tmp/test-repo'
      })
      assert.strictEqual(status, 200)
      assert.strictEqual(data.success, true)
      assert.ok(data.data && data.data.id)

      // Clean up
      await deleteRepo(data.data.id)
    })

    it('should reject repo without url', async () => {
      const { status } = await api('POST', '/api/repos', { name: 'no-url-repo' })
      assert.strictEqual(status, 400)
    })
  })

  describe('GET /api/repos/:id', () => {
    it('should return 404 for non-existent repo', async () => {
      const { status } = await api('GET', '/api/repos/non-existent-id')
      assert.strictEqual(status, 404)
    })

    it('should return existing repo', async () => {
      const create = await createRepo('get-test')
      assert.strictEqual(create.status, 200, 'create should succeed')
      const id = create.data.data.id

      const { status, data } = await api('GET', `/api/repos/${id}`)
      assert.strictEqual(status, 200)
      assert.strictEqual(data.data.id, id)

      await deleteRepo(id)
    })
  })

  describe('DELETE /api/repos/:id', () => {
    it('should delete a repo', async () => {
      const create = await createRepo('delete-test')
      assert.strictEqual(create.status, 200)
      const id = create.data.data.id

      const del = await deleteRepo(id)
      assert.strictEqual(del.status, 200)

      const get = await api('GET', `/api/repos/${id}`)
      assert.strictEqual(get.status, 404)
    })
  })

  describe('POST /api/pull/:id', () => {
    it('should return error for non-existent repo', async () => {
      const { status, data } = await api('POST', '/api/pull/non-existent-id', {})
      // Route returns 200 with success:false (handled by triggerPull)
      assert.strictEqual(status, 200)
      assert.strictEqual(data.success, false)
    })
  })

  describe('GET /api/logs/combined', () => {
    it('should return combined logs', async () => {
      const { status, data } = await api('GET', '/api/logs/combined')
      assert.strictEqual(status, 200)
      assert.strictEqual(data.success, true)
      assert.ok(Array.isArray(data.data))
    })
  })

  describe('GET /api/settings', () => {
    it('should return settings', async () => {
      const { status, data } = await api('GET', '/api/settings')
      assert.strictEqual(status, 200)
      assert.ok(data.data !== undefined)
    })
  })

  describe('PUT /api/settings/:key', () => {
    it('should update a setting', async () => {
      const { status, data } = await api('PUT', '/api/settings/theme', { value: 'dark-' + Date.now() })
      assert.strictEqual(status, 200)
      assert.strictEqual(data.success, true)
      assert.strictEqual(data.data.value.startsWith('dark-'), true)
    })
  })

  describe('GET /api/logs/stats', () => {
    it('should return system stats', async () => {
      const { status, data } = await api('GET', '/api/logs/stats')
      assert.strictEqual(status, 200)
      assert.ok(data.data && data.data.totalRepos !== undefined)
    })
  })
})
