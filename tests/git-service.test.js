/**
 * Git Service Tests (Node.js built-in test runner)
 * RED phase: tests define expected behavior
 */

const { describe, it, before, after, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert')
const path = require('path')
const fs = require('fs')

process.env.ELECTRON_USER_DATA_PATH = '/home/hermes/github-repo-manager/tests/data'

describe('Git Service', () => {
  const testDbPath = '/home/hermes/github-repo-manager/tests/data/github-repo-manager.db'
  const testDataDir = '/home/hermes/github-repo-manager/tests/data'

  before(() => {
    if (!fs.existsSync(testDataDir)) {
      fs.mkdirSync(testDataDir, { recursive: true })
    }
  })

  beforeEach(() => {
    // Clean up database
    try {
      const { getDb } = require('../server/db/init')
      getDb().close()
    } catch (e) {}

    const shmPath = testDbPath + '-shm'
    const walPath = testDbPath + '-wal'
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath)
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath)
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath)
    } catch (e) {}

    // Clear module cache
    delete require.cache[require.resolve('../server/db/init')]
    delete require.cache[require.resolve('../server/services/git')]
  })

  describe('parseGitHubUrl()', () => {
    it('should parse HTTPS GitHub URL with .git suffix', () => {
      const { parseGitHubUrl } = require('../server/services/git')
      const result = parseGitHubUrl('https://github.com/owner/repo.git')
      assert.strictEqual(result.owner, 'owner')
      assert.strictEqual(result.repo, 'repo')
      assert.strictEqual(result.type, 'https')
    })

    it('should parse HTTPS GitHub URL without .git suffix', () => {
      const { parseGitHubUrl } = require('../server/services/git')
      const result = parseGitHubUrl('https://github.com/owner/repo')
      assert.strictEqual(result.owner, 'owner')
      assert.strictEqual(result.repo, 'repo')
      assert.strictEqual(result.type, 'https')
    })

    it('should parse SSH GitHub URL with .git suffix', () => {
      const { parseGitHubUrl } = require('../server/services/git')
      const result = parseGitHubUrl('git@github.com:owner/repo.git')
      assert.strictEqual(result.owner, 'owner')
      assert.strictEqual(result.repo, 'repo')
      assert.strictEqual(result.type, 'ssh')
    })

    it('should parse SSH GitHub URL without .git suffix', () => {
      const { parseGitHubUrl } = require('../server/services/git')
      const result = parseGitHubUrl('git@github.com:owner/repo')
      assert.strictEqual(result.owner, 'owner')
      assert.strictEqual(result.repo, 'repo')
      assert.strictEqual(result.type, 'ssh')
    })

    it('should return null for invalid URL', () => {
      const { parseGitHubUrl } = require('../server/services/git')
      assert.strictEqual(parseGitHubUrl('invalid-url'), null)
      assert.strictEqual(parseGitHubUrl('https://gitlab.com/owner/repo'), null)
      assert.strictEqual(parseGitHubUrl(''), null)
    })
  })

  describe('getStatus()', () => {
    it('should return not_cloned for non-existent clone_path', async () => {
      const { initDb, getDb } = require('../server/db/init')
      const db = initDb()
      db.prepare(`INSERT INTO repos (id, name, url, clone_path, status) VALUES (?, ?, ?, ?, 'idle')`)
        .run('status-test', 'status-test', 'https://github.com/test/repo.git', '/non/existent/path')

      const { getStatus } = require('../server/services/git')
      const status = await getStatus('status-test')
      assert.strictEqual(status.status, 'not_cloned')
      assert.strictEqual(status.ahead, 0)
      assert.strictEqual(status.behind, 0)
      db.close()
    })

    it('should return not_cloned for non-existent repo id', async () => {
      const { initDb } = require('../server/db/init')
      initDb()

      const { getStatus } = require('../server/services/git')
      const status = await getStatus('non-existent-id')
      assert.strictEqual(status.status, 'not_cloned')
    })
  })

  describe('clone()', () => {
    it('should fail gracefully for invalid repository URL', async () => {
      const { initDb, getDb } = require('../server/db/init')
      const db = initDb()
      db.prepare(`INSERT INTO repos (id, name, url, clone_path) VALUES (?, ?, ?, ?)`)
        .run('clone-test', 'clone-test', 'https://invalid-repo-12345.com/nonexistent/repo.git', '/tmp/test-invalid-clone')

      const { clone } = require('../server/services/git')
      const result = await clone('clone-test')

      assert.strictEqual(result.success, false)
      assert.ok(result.error != null, 'should have error message')
      db.close()
    })
  })

  describe('pull()', () => {
    it('should return error for non-existent repo', async () => {
      const { initDb } = require('../server/db/init')
      initDb()

      const { pull } = require('../server/services/git')
      const result = await pull('non-existent-repo-id')
      assert.strictEqual(result.success, false)
      assert.strictEqual(result.error, 'Repository not found')
    })

    it('should return error for repo without clone_path', async () => {
      const { initDb, getDb } = require('../server/db/init')
      const db = initDb()
      db.prepare(`INSERT INTO repos (id, name, url, clone_path) VALUES (?, ?, ?, ?)`)
        .run('nopull-test', 'nopull', 'https://github.com/test/repo.git', null)

      const { pull } = require('../server/services/git')
      const result = await pull('nopull-test')
      assert.strictEqual(result.success, false)
      assert.strictEqual(result.error, 'Clone path not set. Please clone the repository first.')
      db.close()
    })
  })
})
