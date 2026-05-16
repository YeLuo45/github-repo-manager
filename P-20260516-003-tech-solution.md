# 技术方案: MessageBus 事件驱动重构 + 无人值守模式

**提案ID**: P-20260516-003
**项目**: github-repo-manager
**日期**: 2026-05-16
**状态**: approved_for_dev

---

## 1. 架构设计

### 1.1 目录结构

```
server/
├── services/
│   ├── messageBus.js           # 核心事件总线（新增）
│   ├── git.js                  # 重构：emit 替代直接调用
│   ├── build.js                # 重构：订阅事件替代直接调用
│   ├── deploy.js               # 重构：订阅事件驱动
│   ├── notification.js         # 重构：订阅各阶段事件
│   └── pipelineOrchestrator.js # 流水线编排器（新增）
├── events/
│   └── index.js                # 事件常量定义（新增）
├── jobs/
│   ├── scheduler.js            # 现有调度器（保留）
│   └── unattendedScheduler.js  # 无人值守调度器（新增）
└── index.js                    # 重构：初始化 MessageBus
```

### 1.2 MessageBus 实现

```javascript
// server/services/messageBus.js
const { EventEmitter } = require('events')

class MessageBus extends EventEmitter {
  constructor() {
    super()
    this.setMaxListeners(100)
    this.pipelineLog = new Map() // pipelineId → event history
  }

  // 发起一个 pipeline，返回 pipelineId
  startPipeline(pipelineId, initialPayload) {
    this.pipelineLog.set(pipelineId, [initialPayload])
    this.emit('pipeline:started', { pipelineId, payload: initialPayload })
    return pipelineId
  }

  // 记录事件到 pipeline 历史
  logEvent(pipelineId, event) {
    if (this.pipelineLog.has(pipelineId)) {
      this.pipelineLog.get(pipelineId).push(event)
    }
  }

  // 获取 pipeline 完整历史
  getPipelineHistory(pipelineId) {
    return this.pipelineLog.get(pipelineId) || []
  }
}

module.exports = new MessageBus()
```

### 1.3 事件定义

```javascript
// server/events/index.js
const Events = {
  // Repo 事件
  REPO_CHANGE_DETECTED: 'repo:change_detected',
  REPO_PULLED: 'repo:pulled',
  
  // Build 事件
  BUILD_TRIGGERED: 'build:triggered',
  BUILD_COMPLETED: 'build:completed',
  BUILD_FAILED: 'build:failed',
  
  // Deploy 事件
  DEPLOY_READY: 'deploy:ready',
  DEPLOY_FINISHED: 'deploy:finished',
  DEPLOY_FAILED: 'deploy:failed',
  
  // Pipeline 事件
  PIPELINE_STARTED: 'pipeline:started',
  PIPELINE_COMPLETED: 'pipeline:completed',
  PIPELINE_FAILED: 'pipeline:failed',
  
  // Notification 事件
  NOTIFY_SUCCESS: 'notify:success',
  NOTIFY_FAILURE: 'notify:failure'
}

module.exports = Events
```

---

## 2. 重构方案

### 2.1 GitService 重构

```javascript
// server/services/git.js 修改点

// 原：直接更新数据库 + 调用 build
async pull(repoId, ...) {
  // ... git pull 逻辑
  db.prepare('UPDATE repos SET ...').run(...)
  buildService.triggerBuild(repoId)  // 紧耦合
}

// 新：emit 事件
async pull(repoId, ...) {
  // ... git pull 逻辑
  db.prepare('UPDATE repos SET ...').run(...)
  
  const payload = { repoId, branch, commit: hash }
  messageBus.emit('repo:pulled', payload)
  messageBus.logEvent(pipelineId, { event: 'repo:pulled', ...payload })
}
```

### 2.2 BuildService 重构

```javascript
// server/services/build.js 修改点

constructor() {
  super()
  this.activeBuilds = new Map()
  
  // 订阅 repo:pulled 事件，自动触发构建
  messageBus.on('repo:pulled', (payload) => this.onRepoPulled(payload))
}

onRepoPulled({ repoId, branch, commit }) {
  // 检查 auto_config 配置
  const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
  if (!repo.auto_config?.enabled) return
  
  this.triggerBuild(repoId, commit)
}
```

### 2.3 DeployService 重构

```javascript
// server/services/deploy.js 修改点

constructor() {
  // 订阅 build:completed 事件
  messageBus.on('build:completed', (payload) => this.onBuildCompleted(payload))
}

onBuildCompleted({ repoId, buildId, status, artifact }) {
  if (status !== 'success') {
    messageBus.emit('deploy:failed', { repoId, reason: 'build_failed' })
    return
  }
  
  // 检查 auto_deploy 配置
  const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
  if (!repo.auto_config?.stages?.deploy?.auto_confirm) {
    // 等待人工确认（无人值守模式下自动通过）
    this.executeDeploy(repoId, artifact)
  }
}
```

### 2.4 NotificationService 重构

```javascript
// server/services/notification.js 修改点

constructor() {
  messageBus.on('build:completed', this.notifyBuildComplete.bind(this))
  messageBus.on('deploy:finished', this.notifyDeployFinish.bind(this))
  messageBus.on('deploy:failed', this.notifyDeployFailed.bind(this))
}
```

---

## 3. PipelineOrchestrator 实现

```javascript
// server/services/pipelineOrchestrator.js

const messageBus = require('./messageBus')
const Events = require('../events')

class PipelineOrchestrator {
  constructor() {
    this.activePipelines = new Map()
  }

  // 启动完整流水线
  async runPipeline(repoId, options = {}) {
    const pipelineId = `pl-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`
    
    messageBus.startPipeline(pipelineId, {
      repoId,
      startedAt: new Date().toISOString(),
      options
    })

    // 阶段1: 检测变更
    await this.detectChanges(pipelineId, repoId)
    
    // 阶段2: 构建
    if (options.skipBuild !== true) {
      await this.runBuild(pipelineId, repoId)
    }
    
    // 阶段3: 部署
    if (options.skipDeploy !== true) {
      await this.runDeploy(pipelineId, repoId)
    }

    messageBus.emit('pipeline:completed', { pipelineId, repoId })
    return pipelineId
  }

  // 自动验收检查
  validateArtifact(artifactPath) {
    if (!artifactPath) return { valid: false, reason: 'no_artifact' }
    
    const fs = require('fs')
    if (!fs.existsSync(artifactPath)) return { valid: false, reason: 'not_found' }
    
    const stats = fs.statSync(artifactPath)
    if (stats.size === 0) return { valid: false, reason: 'empty' }
    
    return { valid: true }
  }

  // 自动迭代检查
  shouldIterate(repoId) {
    const repo = db.prepare('SELECT * FROM repos WHERE id = ?').get(repoId)
    return repo.auto_config?.enabled && repo.auto_config?.schedule
  }
}

module.exports = new PipelineOrchestrator()
```

---

## 4. 无人值守调度器

```javascript
// server/jobs/unattendedScheduler.js

const cron = require('node-cron')
const pipelineOrchestrator = require('../services/pipelineOrchestrator')

class UnattendedScheduler {
  constructor() {
    this.jobs = new Map()
  }

  // 为仓库注册无人值守任务
  registerRepo(repo) {
    if (!repo.auto_config?.enabled || !repo.auto_config?.schedule) return

    const job = cron.schedule(repo.auto_config.schedule, async () => {
      console.log(`[Unattended] Running pipeline for repo: ${repo.name}`)
      
      try {
        await pipelineOrchestrator.runPipeline(repo.id, {
          dry_run: repo.auto_config.dry_run,
          skipDeploy: false
        })
      } catch (error) {
        console.error(`[Unattended] Pipeline failed:`, error)
      }
    }, {
      scheduled: true,
      timezone: 'Asia/Shanghai'
    })

    this.jobs.set(repo.id, job)
    console.log(`[Unattended] Registered job for ${repo.name}: ${repo.auto_config.schedule}`)
  }

  // 取消仓库的无人值守任务
  unregisterRepo(repoId) {
    if (this.jobs.has(repoId)) {
      this.jobs.get(repoId).stop()
      this.jobs.delete(repoId)
    }
  }

  // 加载所有启用无人值守的仓库
  loadAll() {
    const db = require('../db/init').getDb()
    const repos = db.prepare('SELECT * FROM repos WHERE auto_config->>"$.enabled" = "true"').all()
    repos.forEach(repo => this.registerRepo(repo))
  }
}

module.exports = new UnattendedScheduler()
```

---

## 5. API 扩展

### 5.1 触发完整流水线

```
POST /api/repos/:id/pipeline
Body: { skip_build?: boolean, skip_deploy?: boolean, dry_run?: boolean }
Response: { pipelineId: string }
```

### 5.2 设置仓库无人值守配置

```
PUT /api/repos/:id/auto-mode
Body: {
  enabled: boolean,
  schedule: string,        // cron expression
  dry_run: boolean,
  stages: {
    build: { auto_confirm: boolean, timeout: number },
    deploy: { auto_confirm: boolean, timeout: number }
  },
  notification: { on_success: boolean, on_failure: boolean }
}
```

### 5.3 查询流水线状态

```
GET /api/pipelines/:pipelineId
Response: {
  pipelineId: string,
  repoId: string,
  status: 'running' | 'completed' | 'failed',
  events: [{ event, payload, timestamp }],
  startedAt: string,
  completedAt?: string
}
```

---

## 6. 数据库变更

```sql
-- repos 表新增字段
ALTER TABLE repos ADD COLUMN auto_config TEXT;

-- build_cache 表新增 pipeline_id
ALTER TABLE build_cache ADD COLUMN pipeline_id TEXT;

-- 新增 pipelines 表
CREATE TABLE IF NOT EXISTS pipelines (
  id TEXT PRIMARY KEY,
  repo_id TEXT NOT NULL,
  status TEXT DEFAULT 'running',
  started_at TEXT NOT NULL,
  completed_at TEXT,
  options TEXT,
  FOREIGN KEY (repo_id) REFERENCES repos(id)
);
```

---

## 7. 实施步骤

### Phase 1: 核心 MessageBus
1. 创建 `server/services/messageBus.js`
2. 创建 `server/events/index.js`
3. 重构 `server/index.js` 初始化 messageBus

### Phase 2: 服务解耦
4. 重构 GitService → emit 事件
5. 重构 BuildService → 订阅事件
6. 重构 DeployService → 订阅事件
7. 重构 NotificationService → 订阅事件

### Phase 3: PipelineOrchestrator
8. 实现 `server/services/pipelineOrchestrator.js`
9. 实现自动验收逻辑

### Phase 4: 无人值守
10. 实现 `server/jobs/unattendedScheduler.js`
11. 添加 API 端点
12. 数据库迁移

### Phase 5: 集成测试
13. 手动触发 pipeline 测试
14. 无人值守 Cron 测试

---

## 8. 验收清单

- [ ] `npm run build` 成功
- [ ] `messageBus.emit()` / `messageBus.on()` 正常工作
- [ ] repo:pulled 事件正确触发 build
- [ ] build:completed 事件正确触发 deploy
- [ ] 无人值守模式：设置 schedule 后自动执行
- [ ] 自动验收：build 失败不触发 deploy
- [ ] Pipeline history 可查询