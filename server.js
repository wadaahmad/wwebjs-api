const app = require('./src/app')
const { servicePort, baseWebhookURL, enableWebHook, enableWebSocket, autoStartSessions } = require('./src/config')
const { logger } = require('./src/logger')
const { handleUpgrade } = require('./src/websocket')
const { restoreSessions } = require('./src/sessions')
const { startNodeRegistry, stopNodeRegistry } = require('./src/nodeRegistry')
const { deviceFingerprint } = require('./src/deviceFingerprint')

// Check if BASE_WEBHOOK_URL environment variable is available when WebHook is enabled
if (!baseWebhookURL && enableWebHook) {
  logger.error('BASE_WEBHOOK_URL environment variable is not set. Exiting...')
  process.exit(1) // Terminate the application with an error code
}

const server = app.listen(servicePort, () => {
  logger.info(`Server running on port ${servicePort}`)
  logger.info({
    nodeId: deviceFingerprint.nodeId,
    profileId: deviceFingerprint.profileId,
    platform: deviceFingerprint.platform,
    chromeMajor: deviceFingerprint.chromeMajor,
    uaChPlatform: deviceFingerprint.uaChPlatform,
    platformVersion: deviceFingerprint.platformVersion,
    viewport: deviceFingerprint.viewport,
    hardwareConcurrency: deviceFingerprint.hardwareConcurrency,
    deviceMemory: deviceFingerprint.deviceMemory,
    webglVendor: deviceFingerprint.webglVendor,
    webglRenderer: deviceFingerprint.webglRenderer
  }, 'Device fingerprint for this node')
  logger.debug({ configuration: require('./src/config') }, 'Service configuration')
  startNodeRegistry()
  if (autoStartSessions) {
    logger.info('Starting all sessions')
    restoreSessions()
  }
})

if (enableWebSocket) {
  server.on('upgrade', (request, socket, head) => {
    handleUpgrade(request, socket, head)
  })
}

const gracefulShutdown = async (signal) => {
  logger.info({ signal }, 'Shutting down')
  try {
    await stopNodeRegistry()
  } catch (_) { /* ignore */ }
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 5000).unref()
}
process.on('SIGTERM', () => { gracefulShutdown('SIGTERM') })
process.on('SIGINT', () => { gracefulShutdown('SIGINT') })

// puppeteer uses subscriptions to SIGINT, SIGTERM, and SIGHUP to know when to close browser instances
// this disables the warnings when you starts more than 10 browser instances
process.setMaxListeners(0)
