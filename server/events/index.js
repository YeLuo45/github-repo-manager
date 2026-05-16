const Events = {
  // Repo events
  REPO_CHANGE_DETECTED: 'repo:change_detected',
  REPO_PULLED: 'repo:pulled',

  // Build events
  BUILD_TRIGGERED: 'build:triggered',
  BUILD_COMPLETED: 'build:completed',
  BUILD_FAILED: 'build:failed',

  // Deploy events
  DEPLOY_READY: 'deploy:ready',
  DEPLOY_FINISHED: 'deploy:finished',
  DEPLOY_FAILED: 'deploy:failed',

  // Pipeline events
  PIPELINE_STARTED: 'pipeline:started',
  PIPELINE_COMPLETED: 'pipeline:completed',
  PIPELINE_FAILED: 'pipeline:failed',

  // Notification events
  NOTIFY_SUCCESS: 'notify:success',
  NOTIFY_FAILURE: 'notify:failure'
}

module.exports = Events