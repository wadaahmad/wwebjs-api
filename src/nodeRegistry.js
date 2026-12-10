const {
  gatewayRegisterUrl,
  workerRegisterSecret,
  publicBaseUrl,
  globalApiKey,
  maxSessions,
  servicePort,
  basePath
} = require('./config')
const { deviceFingerprint } = require('./deviceFingerprint')
const { sessions, startingSessions, activeSessionCount } = require('./sessions')
const { logger } = require('./logger')

const HEARTBEAT_MS = 15000

let heartbeatTimer = null
let stopped = false

const normalizeBasePath = () => {
  const raw = (basePath || '/').trim()
  if (!raw || raw === '/') return ''
  return raw.endsWith('/') ? raw.slice(0, -1) : raw
}

const resolvePublicBaseUrl = () => {
  if (publicBaseUrl) return publicBaseUrl
  const fp = deviceFingerprint
  // Same Docker network: gateway reaches this worker by service/container name + BASE_PATH.
  return `http://${fp.nodeId}:${servicePort}${normalizeBasePath()}`
}

const buildPayload = () => {
  const fp = deviceFingerprint
  return {
    nodeId: fp.nodeId,
    baseUrl: resolvePublicBaseUrl(),
    apiKey: globalApiKey || '',
    maxSessions,
    activeSessions: sessions.size,
    startingSessions: startingSessions.size,
    totalCounted: activeSessionCount(),
    fingerprint: {
      profileId: fp.profileId,
      userAgent: fp.userAgent,
      platform: fp.platform,
      chromeMajor: fp.chromeMajor,
      uaChPlatform: fp.uaChPlatform,
      platformVersion: fp.platformVersion,
      viewport: fp.viewport,
      timezoneId: fp.timezoneId,
      hardwareConcurrency: fp.hardwareConcurrency,
      deviceMemory: fp.deviceMemory,
      webglVendor: fp.webglVendor,
      webglRenderer: fp.webglRenderer
    }
  }
}

const postRegistry = async (path, body) => {
  if (!gatewayRegisterUrl) return { skipped: true }
  const url = `${gatewayRegisterUrl}${path}`
  const headers = {
    'Content-Type': 'application/json'
  }
  if (workerRegisterSecret) {
    headers['X-Wwebjs-Register-Secret'] = workerRegisterSecret
    headers['X-Worker-Register-Secret'] = workerRegisterSecret
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000)
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`registry ${path} HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
  return res.json().catch(() => ({}))
}

const sendHeartbeat = async () => {
  if (!gatewayRegisterUrl || stopped) return
  try {
    await postRegistry('/internal/workers/heartbeat', buildPayload())
    logger.debug({ nodeId: deviceFingerprint.nodeId, active: sessions.size }, 'Worker heartbeat ok')
  } catch (err) {
    logger.warn({ err, nodeId: deviceFingerprint.nodeId }, 'Worker heartbeat failed')
  }
}

const sendDeregister = async () => {
  if (!gatewayRegisterUrl) return
  try {
    await postRegistry('/internal/workers/deregister', {
      nodeId: deviceFingerprint.nodeId
    })
    logger.info({ nodeId: deviceFingerprint.nodeId }, 'Worker deregistered')
  } catch (err) {
    logger.warn({ err, nodeId: deviceFingerprint.nodeId }, 'Worker deregister failed')
  }
}

const startNodeRegistry = () => {
  if (!gatewayRegisterUrl) {
    logger.info('GATEWAY_REGISTER_URL unset — worker registry disabled (standalone)')
    return
  }
  stopped = false
  logger.info({
    nodeId: deviceFingerprint.nodeId,
    registerUrl: gatewayRegisterUrl,
    publicBaseUrl: resolvePublicBaseUrl(),
    maxSessions
  }, 'Starting gateway worker heartbeat')
  sendHeartbeat().catch(() => {})
  heartbeatTimer = setInterval(() => {
    sendHeartbeat().catch(() => {})
  }, HEARTBEAT_MS)
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref()
  }
}

const stopNodeRegistry = async () => {
  stopped = true
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer)
    heartbeatTimer = null
  }
  await sendDeregister()
}

module.exports = {
  startNodeRegistry,
  stopNodeRegistry,
  sendHeartbeat,
  buildPayload,
  resolvePublicBaseUrl
}
