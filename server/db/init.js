const Database = require('better-sqlite3')
const path = require('path')
const log = require('electron-log')

let db = null

function getDbPath() {
  // Check if we have a userDataPath from main process (passed via env)
  const userDataPath = process.env.ELECTRON_USER_DATA_PATH
  if (userDataPath) {
    return path.join(userDataPath, 'github-repo-manager.db')
  }
  // Fallback for standalone server runs
  return path.join(__dirname, '../../data/github-repo-manager.db')
}

function initDb() {
  const dbPath = getDbPath()
  log.info(`Initializing database at: ${dbPath}`)
  
  // Ensure directory exists
  const fs = require('fs')
  const dir = path.dirname(dbPath)
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }

  db = new Database(dbPath)
  db.pragma('journal_mode = WAL')

  // Create tables first (base schema)
  db.exec(`
    -- Repositories table
    CREATE TABLE IF NOT EXISTS repos (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'https',
      group_name TEXT DEFAULT 'default',
      clone_path TEXT,
      last_pull_time TEXT,
      last_commit TEXT,
      status TEXT DEFAULT 'idle',
      pull_interval INTEGER DEFAULT 30,
      pull_cron TEXT,
      auto_build INTEGER DEFAULT 0,
      build_command TEXT,
      build_working_dir TEXT,
      build_env TEXT,
      build_timeout INTEGER DEFAULT 3600000,
      deploy_path TEXT,
      deploy_type TEXT DEFAULT 'copy',
      deploy_targets TEXT DEFAULT '[]',
      github_token TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Pull logs table
    CREATE TABLE IF NOT EXISTS pull_logs (
      id TEXT PRIMARY KEY,
      repo_id TEXT NOT NULL,
      status TEXT NOT NULL,
      from_commit TEXT,
      to_commit TEXT,
      message TEXT,
      output TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
    );

    -- Build logs table
    CREATE TABLE IF NOT EXISTS build_logs (
      id TEXT PRIMARY KEY,
      repo_id TEXT NOT NULL,
      status TEXT NOT NULL,
      command TEXT,
      output TEXT,
      duration INTEGER,
      started_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
    );

    -- Deploy logs table
    CREATE TABLE IF NOT EXISTS deploy_logs (
      id TEXT PRIMARY KEY,
      repo_id TEXT NOT NULL,
      status TEXT NOT NULL,
      source_version TEXT,
      target_path TEXT,
      deploy_type TEXT,
      output TEXT,
      duration INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
    );

    -- Settings table
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- Scheduled task execution logs
    CREATE TABLE IF NOT EXISTS scheduled_task_logs (
      id TEXT PRIMARY KEY,
      repo_id TEXT NOT NULL,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT,
      ended_at TEXT,
      result TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
    );

    -- Groups table
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      parent_id TEXT,
      sort_order INTEGER DEFAULT 0,
      color TEXT DEFAULT '#4a90d9',
      repo_ids TEXT DEFAULT '[]',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (parent_id) REFERENCES groups(id) ON DELETE SET NULL
    );

    -- Build cache table
    CREATE TABLE IF NOT EXISTS build_cache (
      id TEXT PRIMARY KEY,
      repo_id TEXT NOT NULL,
      commit_hash TEXT NOT NULL,
      artifact_path TEXT,
      artifact_size INTEGER DEFAULT 0,
      file_count INTEGER DEFAULT 0,
      duration INTEGER,
      status TEXT,
      cached_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
    );

    -- Create indexes
    CREATE INDEX IF NOT EXISTS idx_pull_logs_repo ON pull_logs(repo_id);
    CREATE INDEX IF NOT EXISTS idx_build_logs_repo ON build_logs(repo_id);
    CREATE INDEX IF NOT EXISTS idx_deploy_logs_repo ON deploy_logs(repo_id);
    CREATE INDEX IF NOT EXISTS idx_build_cache_repo ON build_cache(repo_id);
    CREATE INDEX IF NOT EXISTS idx_build_cache_commit ON build_cache(repo_id, commit_hash);
  `)

  log.info('Database tables created')

  // Schema migrations (ALTER TABLE only - for existing installs)
  const migrations = [
    { name: 'add_build_timeout', sql: `ALTER TABLE repos ADD COLUMN build_timeout INTEGER DEFAULT 3600000` },
    { name: 'add_build_logs_started_at', sql: `ALTER TABLE build_logs ADD COLUMN started_at TEXT` },
    { name: 'add_parent_group_to_repos', sql: `ALTER TABLE repos ADD COLUMN parent_group TEXT DEFAULT 'default'` },
    { name: 'add_repo_ids_to_groups', sql: `ALTER TABLE groups ADD COLUMN repo_ids TEXT DEFAULT '[]'` },
    { name: 'add_deploy_targets', sql: `ALTER TABLE repos ADD COLUMN deploy_targets TEXT DEFAULT '[]'` },
    { name: 'add_auto_config', sql: `ALTER TABLE repos ADD COLUMN auto_config TEXT` },
    { name: 'add_telegram_settings', sql: `ALTER TABLE settings ADD COLUMN telegram_enabled TEXT DEFAULT '0'` },
    { name: 'add_telegram_bot_token', sql: `ALTER TABLE settings ADD COLUMN telegram_bot_token TEXT DEFAULT ''` },
    { name: 'add_telegram_chat_id', sql: `ALTER TABLE settings ADD COLUMN telegram_chat_id TEXT DEFAULT ''` },
  ]

  for (const mig of migrations) {
    try {
      db.exec(mig.sql)
      log.info(`Migration applied: ${mig.name}`)
    } catch (e) {
      if (e.message.includes('duplicate column') || e.message.includes('no such column')) {
        // Column may already exist, skip
      } else {
        throw e
      }
    }
  }

  // Create pipelines table if not exists
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pipelines (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL,
        status TEXT DEFAULT 'running',
        started_at TEXT NOT NULL,
        completed_at TEXT,
        options TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
      )
    `)
    log.info('Migration applied: create_pipelines_table')
  } catch (e) {
    if (e.message.includes('already exists')) {
      // Table already exists, skip
    } else {
      throw e
    }
  }

  // Create index on pipelines
  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_pipelines_repo ON pipelines(repo_id)')
  } catch (e) {
    // Ignore
  }

  log.info('Database migrations complete')
  return db
}

function getDb() {
  if (!db) {
    throw new Error('Database not initialized')
  }
  return db
}

module.exports = { initDb, getDb, getDbPath }
