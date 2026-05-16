const { EventEmitter } = require('events')

class MessageBus extends EventEmitter {
  constructor() {
    super()
    this.setMaxListeners(100)
    this.pipelineLog = new Map() // pipelineId → event history
  }

  // Start a pipeline, return pipelineId
  startPipeline(pipelineId, initialPayload) {
    this.pipelineLog.set(pipelineId, [initialPayload])
    this.emit('pipeline:started', { pipelineId, payload: initialPayload })
    return pipelineId
  }

  // Record event to pipeline history
  logEvent(pipelineId, event) {
    if (this.pipelineLog.has(pipelineId)) {
      this.pipelineLog.get(pipelineId).push({
        ...event,
        timestamp: new Date().toISOString()
      })
    }
  }

  // Get pipeline full history
  getPipelineHistory(pipelineId) {
    return this.pipelineLog.get(pipelineId) || []
  }

  // Get pipeline status
  getPipelineStatus(pipelineId) {
    const history = this.getPipelineHistory(pipelineId)
    if (history.length === 0) {
      return { status: 'not_found' }
    }

    const lastEvent = history[history.length - 1]
    let status = 'running'
    if (lastEvent.event === 'pipeline:completed') {
      status = 'completed'
    } else if (lastEvent.event === 'pipeline:failed') {
      status = 'failed'
    }

    return {
      pipelineId,
      status,
      events: history,
      startedAt: history[0]?.payload?.startedAt || history[0]?.timestamp,
      completedAt: lastEvent.timestamp
    }
  }

  // Clear pipeline log (for completed pipelines)
  clearPipeline(pipelineId) {
    this.pipelineLog.delete(pipelineId)
  }
}

module.exports = new MessageBus()