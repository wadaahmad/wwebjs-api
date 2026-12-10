const fsp = require('fs').promises
const qrcode = require('qrcode-terminal')
const { sessionFolderPath, maxSessions } = require('../config')
const { logger } = require('../logger')
const { deviceFingerprint } = require('../deviceFingerprint')
const { sessions, startingSessions, activeSessionCount } = require('../sessions')

/**
 * Responds to request with 'pong'
 *
 * @function ping
 * @async
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @returns {Promise<void>} - Promise that resolves once response is sent
 * @throws {Object} - Throws error if response fails
 */
const ping = async (req, res) => {
  /*
    #swagger.tags = ['Various']
    #swagger.summary = 'Health check'
    #swagger.description = 'Responds to request with "pong" message'
    #swagger.responses[200] = {
      description: "Response message",
      content: {
        "application/json": {
          example: {
            success: true,
            message: "pong"
          }
        }
      }
    }
  */
  res.json({ success: true, message: 'pong' })
}

/**
 * Example local callback that generates a QR code and writes a log file
 *
 * @function localCallbackExample
 * @async
 * @param {Object} req - Express request object containing a body object with dataType and data
 * @param {string} req.body.dataType - Type of data (in this case, 'qr')
 * @param {Object} req.body.data - Data to generate a QR code from
 * @param {Object} res - Express response object
 * @returns {Promise<void>} - Promise that resolves once response is sent
 * @throws {Object} - Throws error if response fails
 */
const localCallbackExample = async (req, res) => {
  /*
    #swagger.tags = ['Various']
    #swagger.summary = 'Local callback'
    #swagger.description = 'Used to generate a QR code and writes a log file. ONLY FOR DEVELOPMENT/TEST PURPOSES.'
    #swagger.responses[200] = {
      description: "Response message",
      content: {
        "application/json": {
          example: {
            success: true
          }
        }
      }
    }
  */
  try {
    const { dataType, data } = req.body
    if (dataType === 'qr') { qrcode.generate(data.qr, { small: true }) }
    await fsp.mkdir(sessionFolderPath, { recursive: true })
    await fsp.writeFile(`${sessionFolderPath}/message_log.txt`, `${JSON.stringify(req.body)}\r\n`, { flag: 'a+' })
    res.json({ success: true })
  } catch (error) {
    /* #swagger.responses[500] = {
      description: "Server Failure.",
      content: {
        "application/json": {
          schema: { "$ref": "#/definitions/ErrorResponse" }
        }
      }
    }
    */
    logger.error({ err: error }, 'Failed to handle local callback')
    res.status(500).json({ success: false, error: error.message })
  }
}

/**
 * Node capacity + fingerprint summary for moutbox_be registry / assign.
 */
const nodeInfo = async (req, res) => {
  /*
    #swagger.tags = ['Various']
    #swagger.summary = 'Node info'
    #swagger.description = 'Returns this container NODE_ID, session capacity, and device fingerprint summary'
  */
  const fp = deviceFingerprint
  res.json({
    success: true,
    nodeId: fp.nodeId,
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
      languages: fp.languages,
      hardwareConcurrency: fp.hardwareConcurrency,
      deviceMemory: fp.deviceMemory,
      webglVendor: fp.webglVendor,
      webglRenderer: fp.webglRenderer
    }
  })
}

module.exports = { ping, localCallbackExample, nodeInfo }
