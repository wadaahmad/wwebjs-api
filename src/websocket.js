const { WebSocketServer } = require('ws')
const { enableWebSocket, basePath } = require('./config')
const { logger } = require('./logger')
const wssMap = new Map()

// Function to initialize the WebSocket server if enabled
const initWebSocketServer = (sessionId) => {
  if (enableWebSocket) {
    const server = wssMap.get(sessionId)
    if (server) {
      // happens on session restart
      return
    }
    // init websocket server
    const wss = new WebSocketServer({ noServer: true })
    wssMap.set(sessionId, wss)
    wss.on('connection', (ws) => {
      logger.debug({ sessionId }, 'WebSocket connection established')
      ws.on('close', () => {
        logger.debug({ sessionId }, 'WebSocket connection closed')
      })
      ws.on('error', () => {
        logger.error({ sessionId }, 'WebSocket connection error')
      })
    })
  }
}

// Function to initialize the WebSocket server
const terminateWebSocketServer = async (sessionId) => {
  const server = wssMap.get(sessionId)
  if (!server) {
    return Promise.resolve()
  }
  const closeEventSignal = new Promise((resolve, reject) =>
    server.close(err => (err ? reject(err) : resolve(undefined)))
  )
  for (const ws of server.clients) {
    ws.terminate()
  }
  wssMap.delete(sessionId)
  await closeEventSignal
}

const triggerWebSocket = (sessionId, dataType, data) => {
  const server = wssMap.get(sessionId)
  if (server) {
    for (const ws of server.clients) {
      ws.send(JSON.stringify({ dataType, data, sessionId }))
    }
  }
}

// BASE_PATH defaults to '/' in config; treat root/empty as no prefix so we match /ws/:id
// (otherwise `${basePath}/ws/` becomes "//ws/" and every upgrade is destroyed).
const websocketPathPrefix = () => {
  const raw = (basePath || '').trim()
  if (!raw || raw === '/') {
    return ''
  }
  return raw.replace(/\/+$/, '')
}

const handleUpgrade = (request, socket, head) => {
  const host = request.headers['x-forwarded-host'] || request.headers.host
  const baseUrl = 'ws://' + host + '/'
  const { pathname } = new URL(request.url, baseUrl)

  const wsPath = `${websocketPathPrefix()}/ws/`
  if (pathname.startsWith(wsPath)) {
    const pathParts = pathname.split('/').filter(Boolean)
    const sessionId = pathParts[pathParts.length - 1]
    const server = wssMap.get(sessionId)
    if (server) {
      server.handleUpgrade(request, socket, head, (ws) => {
        server.emit('connection', ws, request)
      })
      return
    }
  }
  socket.destroy()
}

module.exports = { initWebSocketServer, terminateWebSocketServer, handleUpgrade, triggerWebSocket }
