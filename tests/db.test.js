/**
 * Database Layer Tests (Node.js built-in test runner)
 * RED phase: tests define expected behavior
 */

const { describe, it, before, after, beforeEach, afterEach, mock } = require('node:test')
const assert = require('node:assert')
const path = require('path')
const fs = require('fs')

// Set up test environment
process.env.ELECTRON_USER_DATA_PATH = '/home/hermes/github-repo-manager/tests/data'

describe('Database Layer', () => {
  const testDbPath = '/home/hermes/github-repo-manager/tests/data/github-repo-manager.db'

  before(() => {
    const testDir = path.dirname(testDbPath)
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true })
    }
  })

  after(() => {
    // Clean up test database
    const shmPath = testDbPath + '-shm'
    const walPath = testDbPath + '-wal'
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath)
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath)
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath)
    } catch (e) {}
  })

  beforeEach(() => {
    // Clean up before each test
    const shmPath = testDbPath + '-shm'
    const walPath = testDbPath + '-wal'
    try {
      if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath)
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath)
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath)
    } catch (e) {}

    // Clear module cache
    delete require.cache[require.resolve('../server/db/init')]
  })

  it('should create database file at correct path', () => {
    const { initDb } = require('../server/db/init')
    const db = initDb()
    assert.strictEqual(fs.existsSync(testDbPath), true, 'Database file should exist')
    db.close()
  })

  it('should return a database instance with prepare and exec', () => {
    const { initDb } = require('../server/db/init')
    const db = initDb()
    assert.strictEqual(typeof db.prepare, 'function', 'db.prepare should be a function')
    assert.strictEqual(typeof db.exec, 'function', 'db.exec should be a function')
    db.close()
  })

  describe('Table Structure', () => {
    let db

    beforeEach(() => {
      const { initDb } = require('../server/db/init')
      db = initDb()
    })

    afterEach(() => {
      db.close()
    })

    it('should create repos table with correct schema', () => {
      const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='repos'").get()
      assert.strictEqual(!!tableInfo, true, 'repos table should exist')
      const sql = tableInfo.sql
      assert.ok(sql.includes('id TEXT PRIMARY KEY'), 'should have id PRIMARY KEY')
      assert.ok(sql.includes('name TEXT NOT NULL'), 'should have name NOT NULL')
      assert.ok(sql.includes('url TEXT NOT NULL'), 'should have url NOT NULL')
      assert.ok(sql.includes("type TEXT NOT NULL DEFAULT 'https'"), 'should have type column')
      assert.ok(sql.includes("group_name TEXT DEFAULT 'default'"), 'should have group_name')
      assert.ok(sql.includes('pull_interval INTEGER DEFAULT 30'), 'should have pull_interval')
      assert.ok(sql.includes('auto_build INTEGER DEFAULT 0'), 'should have auto_build')
      assert.ok(sql.includes('build_command TEXT'), 'should have build_command')
      assert.ok(sql.includes('deploy_path TEXT'), 'should have deploy_path')
      assert.ok(sql.includes('github_token TEXT'), 'should have github_token')
    })

    it('should create pull_logs table with correct schema', () => {
      const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='pull_logs'").get()
      assert.strictEqual(!!tableInfo, true, 'pull_logs table should exist')
      const sql = tableInfo.sql
      assert.ok(sql.includes('repo_id TEXT NOT NULL'), 'should have repo_id')
      assert.ok(sql.includes('from_commit TEXT'), 'should have from_commit')
      assert.ok(sql.includes('to_commit TEXT'), 'should have to_commit')
      assert.ok(sql.includes('FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE'), 'should have FK cascade')
    })

    it('should create build_logs table with correct schema', () => {
      const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='build_logs'").get()
      assert.strictEqual(!!tableInfo, true, 'build_logs table should exist')
      const sql = tableInfo.sql
      assert.ok(sql.includes('command TEXT'), 'should have command')
      assert.ok(sql.includes('duration INTEGER'), 'should have duration')
    })

    it('should create deploy_logs table with correct schema', () => {
      const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='deploy_logs'").get()
      assert.strictEqual(!!tableInfo, true, 'deploy_logs table should exist')
      const sql = tableInfo.sql
      assert.ok(sql.includes('source_version TEXT'), 'should have source_version')
      assert.ok(sql.includes('target_path TEXT'), 'should have target_path')
    })

    it('should create settings table', () => {
      const tableInfo = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='settings'").get()
      assert.strictEqual(!!tableInfo, true, 'settings table should exist')
    })

    it('should create indexes for log tables', () => {
      const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all()
      const indexNames = indexes.map(i => i.name)
      assert.ok(indexNames.includes('idx_pull_logs_repo'), 'should have pull_logs index')
      assert.ok(indexNames.includes('idx_build_logs_repo'), 'should have build_logs index')
      assert.ok(indexNames.includes('idx_deploy_logs_repo'), 'should have deploy_logs index')
    })
  })

  describe('Repos CRUD', () => {
    let db

    beforeEach(() => {
      const { initDb } = require('../server/db/init')
      db = initDb()
    })

    afterEach(() => {
      db.close()
    })

    it('should insert and retrieve a repo', () => {
      db.prepare(`INSERT INTO repos (id, name, url, type, group_name, clone_path, status) VALUES (?, ?, ?, 'https', 'default', '/tmp/test', 'idle')`)
        .run('repo-001', 'test-repo', 'https://github.com/test/repo.git')
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get('repo-001')
      assert.strictEqual(repo.id, 'repo-001')
      assert.strictEqual(repo.name, 'test-repo')
      assert.strictEqual(repo.url, 'https://github.com/test/repo.git')
      assert.strictEqual(repo.status, 'idle')
    })

    it('should update an existing repo', () => {
      db.prepare(`INSERT INTO repos (id, name, url) VALUES (?, 'original', 'https://x.com/x/x.git')`).run('repo-002')
      db.prepare('UPDATE repos SET name = ?, status = ? WHERE id = ?').run('updated', 'building', 'repo-002')
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get('repo-002')
      assert.strictEqual(repo.name, 'updated')
      assert.strictEqual(repo.status, 'building')
    })

    it('should delete a repo', () => {
      db.prepare(`INSERT INTO repos (id, name, url) VALUES (?, 'todelete', 'https://x.com/x/x.git')`).run('repo-003')
      db.prepare('DELETE FROM repos WHERE id = ?').run('repo-003')
      const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get('repo-003')
      assert.strictEqual(repo, undefined)
    })

    it('should list all repos', () => {
      db.prepare('INSERT INTO repos (id, name, url) VALUES (?, ?, ?)').run('lr1', 'repo-a', 'https://x.com/a/a.git')
      db.prepare('INSERT INTO repos (id, name, url) VALUES (?, ?, ?)').run('lr2', 'repo-b', 'https://x.com/b/b.git')
      const repos = db.prepare('SELECT * FROM repos ORDER BY name').all()
      assert.strictEqual(repos.length, 2)
      assert.strictEqual(repos[0].name, 'repo-a')
      assert.strictEqual(repos[1].name, 'repo-b')
    })
  })

  describe('Log Tables', () => {
    let db

    beforeEach(() => {
      const { initDb } = require('../server/db/init')
      db = initDb()
      db.prepare(`INSERT INTO repos (id, name, url, status) VALUES ('log-test-repo', 'log-repo', 'https://x.com/x/x.git', 'idle')`).run()
    })

    afterEach(() => {
      db.close()
    })

    it('should insert and retrieve pull log', () => {
      db.prepare(`INSERT INTO pull_logs (id, repo_id, status, from_commit, to_commit, message) VALUES (?, ?, 'success', 'abc', 'def', '5 files changed')`)
        .run('pl-001', 'log-test-repo')
      const log = db.prepare('SELECT * FROM pull_logs WHERE id = ?').get('pl-001')
      assert.strictEqual(log.status, 'success')
      assert.strictEqual(log.from_commit, 'abc')
      assert.strictEqual(log.to_commit, 'def')
    })

    it('should insert and retrieve build log', () => {
      db.prepare(`INSERT INTO build_logs (id, repo_id, status, command, duration) VALUES (?, ?, 'success', 'npm run build', 5000)`)
        .run('bl-001', 'log-test-repo')
      const log = db.prepare('SELECT * FROM build_logs WHERE id = ?').get('bl-001')
      assert.strictEqual(log.status, 'success')
      assert.strictEqual(log.command, 'npm run build')
      assert.strictEqual(log.duration, 5000)
    })

    it('should insert and retrieve deploy log', () => {
      db.prepare(`INSERT INTO deploy_logs (id, repo_id, status, source_version, target_path, deploy_type) VALUES (?, ?, 'success', 'abc123', '/var/www', 'copy')`)
        .run('dl-001', 'log-test-repo')
      const log = db.prepare('SELECT * FROM deploy_logs WHERE id = ?').get('dl-001')
      assert.strictEqual(log.status, 'success')
      assert.strictEqual(log.source_version, 'abc123')
      assert.strictEqual(log.target_path, '/var/www')
    })

    it('should cascade delete logs when repo deleted', () => {
      db.prepare(`INSERT INTO pull_logs (id, repo_id, status) VALUES ('cpl', 'log-test-repo', 'success')`).run()
      db.prepare(`INSERT INTO build_logs (id, repo_id, status) VALUES ('cbl', 'log-test-repo', 'success')`).run()
      db.prepare('DELETE FROM repos WHERE id = ?').run('log-test-repo')
      assert.strictEqual(db.prepare('SELECT * FROM pull_logs WHERE id = ?').get('cpl'), undefined)
      assert.strictEqual(db.prepare('SELECT * FROM build_logs WHERE id = ?').get('cbl'), undefined)
    })
  })
})
