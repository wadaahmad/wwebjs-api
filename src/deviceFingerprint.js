const crypto = require('crypto')
const os = require('os')

/**
 * Base OS families. Concrete UA / viewport / locale / HW / Client Hints are derived
 * from NODE_ID so tens of workers get stable unique fingerprints without a huge static pool.
 * Keep UA ↔ platform ↔ uaCh ↔ viewport ↔ WebGL coherent (no Canvas noise).
 */
const FAMILY_POOL = [
  {
    id: 'win',
    platform: 'Win32',
    uaChPlatform: 'Windows',
    platformVersions: ['10.0.0', '15.0.0'],
    uaPrefix: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
    viewports: [
      { width: 1920, height: 1080 },
      { width: 1366, height: 768 },
      { width: 1536, height: 864 },
      { width: 1600, height: 900 },
      { width: 1280, height: 720 }
    ]
  },
  {
    id: 'mac',
    platform: 'MacIntel',
    uaChPlatform: 'macOS',
    platformVersions: ['14.0.0', '15.0.0'],
    uaPrefix: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko)',
    viewports: [
      { width: 1440, height: 900 },
      { width: 1680, height: 1050 },
      { width: 1512, height: 982 },
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 }
    ]
  },
  {
    id: 'linux',
    platform: 'Linux x86_64',
    uaChPlatform: 'Linux',
    platformVersions: ['6.5.0', '6.8.0'],
    uaPrefix: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko)',
    viewports: [
      { width: 1920, height: 1080 },
      { width: 1600, height: 900 },
      { width: 1366, height: 768 },
      { width: 2560, height: 1440 },
      { width: 1280, height: 1024 }
    ]
  }
]

/** @deprecated kept for callers that still import PROFILE_POOL */
const PROFILE_POOL = FAMILY_POOL

const CHROME_MAJORS = [128, 129, 130, 131]

const HW_CONCURRENCY_POOL = [4, 6, 8]
const DEVICE_MEMORY_POOL = [4, 8, 16]

/** Realistic ANGLE/WebGL strings — never llvmpipe (headless giveaway). */
const WEBGL_BY_FAMILY = {
  win: [
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (NVIDIA)',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (NVIDIA)',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)'
    },
    {
      vendor: 'Google Inc. (AMD)',
      renderer: 'ANGLE (AMD, AMD Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)'
    }
  ],
  mac: [
    {
      vendor: 'Google Inc. (Apple)',
      renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)'
    },
    {
      vendor: 'Google Inc. (Apple)',
      renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'
    },
    {
      vendor: 'Google Inc. (Apple)',
      renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Intel(R) UHD Graphics 630, Unspecified Version)'
    }
  ],
  linux: [
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)'
    },
    {
      vendor: 'Google Inc. (Intel)',
      renderer: 'ANGLE (Intel, Mesa Intel(R) Iris(R) Xe Graphics (TGL GT2), OpenGL 4.6)'
    },
    {
      vendor: 'Google Inc. (NVIDIA)',
      renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660/PCIe/SSE2, OpenGL 4.5.0)'
    },
    {
      vendor: 'Google Inc. (AMD)',
      renderer: 'ANGLE (AMD, AMD Radeon RX 570 Series (POLARIS10, DRM 3.42.0), OpenGL 4.6)'
    }
  ]
}

const nodeDigest = (nodeId) => crypto.createHash('sha256').update(String(nodeId)).digest()

const parseViewport = (raw) => {
  if (!raw || typeof raw !== 'string') return null
  const m = raw.trim().match(/^(\d+)\s*[xX]\s*(\d+)$/)
  if (!m) return null
  const width = parseInt(m[1], 10)
  const height = parseInt(m[2], 10)
  if (!width || !height) return null
  return { width, height }
}

const parsePositiveInt = (raw) => {
  if (raw == null || raw === '') return null
  const n = parseInt(String(raw).trim(), 10)
  if (!Number.isFinite(n) || n <= 0) return null
  return n
}

const buildChromeBrands = (chromeMajor) => {
  const major = String(chromeMajor)
  const brands = [
    { brand: 'Not)A;Brand', version: '99' },
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major }
  ]
  const full = `${chromeMajor}.0.0.0`
  const fullVersionList = [
    { brand: 'Not)A;Brand', version: '10.0.0.0' },
    { brand: 'Chromium', version: full },
    { brand: 'Google Chrome', version: full }
  ]
  return { brands, fullVersionList, fullVersion: full }
}

/**
 * Map DEVICE_PLATFORM override (or navigator.platform) onto Client Hints platform.
 * Falls back to family uaChPlatform when ambiguous.
 */
const resolveUaChPlatform = (platform, familyUaCh) => {
  const p = String(platform || '').toLowerCase()
  if (p.includes('win')) return 'Windows'
  if (p.includes('mac')) return 'macOS'
  if (p.includes('linux') || p.includes('x11')) return 'Linux'
  return familyUaCh
}

/**
 * Resolve stable node id: NODE_ID env, else hostname.
 */
const resolveNodeId = () => {
  const fromEnv = (process.env.NODE_ID || '').trim()
  if (fromEnv) return fromEnv
  return os.hostname() || 'wa-node'
}

/**
 * Build a stable, unique-enough device fingerprint for this NODE_ID.
 * Same NODE_ID → same fingerprint for the life of that worker identity.
 */
const resolveDeviceFingerprint = () => {
  const nodeId = resolveNodeId()
  const digest = nodeDigest(nodeId)

  const family = FAMILY_POOL[digest.readUInt32BE(0) % FAMILY_POOL.length]
  const chromeMajor = CHROME_MAJORS[digest[4] % CHROME_MAJORS.length]
  const chromeBuild = digest[5] % 10 // 0–9 patch-ish in major.0.0.0 style
  const vpBase = family.viewports[digest[6] % family.viewports.length]
  // Small even offsets so many nodes don't share exact pixels.
  const wOff = (digest[7] % 5) * 2 // 0,2,4,6,8
  const hOff = (digest[8] % 5) * 2
  const useIdLocale = (digest[9] % 2) === 1

  const languages = useIdLocale
    ? ['id-ID', 'id', 'en-US', 'en']
    : ['en-US', 'en']

  const derivedUA =
    `${family.uaPrefix} Chrome/${chromeMajor}.0.${chromeBuild}00.0 Safari/537.36`
  const derivedViewport = {
    width: vpBase.width + wOff,
    height: vpBase.height + hOff
  }
  const hash8 = digest.subarray(0, 4).toString('hex')
  const profileId = `${family.id}-c${chromeMajor}-${hash8}`

  const hardwareConcurrency =
    parsePositiveInt(process.env.HW_CONCURRENCY) ||
    HW_CONCURRENCY_POOL[digest[10] % HW_CONCURRENCY_POOL.length]
  const deviceMemory =
    parsePositiveInt(process.env.DEVICE_MEMORY) ||
    DEVICE_MEMORY_POOL[digest[11] % DEVICE_MEMORY_POOL.length]

  const webglPool = WEBGL_BY_FAMILY[family.id] || WEBGL_BY_FAMILY.linux
  const webglPick = webglPool[digest[12] % webglPool.length]
  const webglVendor = (process.env.WEBGL_VENDOR || '').trim() || webglPick.vendor
  const webglRenderer = (process.env.WEBGL_RENDERER || '').trim() || webglPick.renderer

  const userAgent = (process.env.USER_AGENT || '').trim() || derivedUA
  const platform = (process.env.DEVICE_PLATFORM || '').trim() || family.platform
  const viewport = parseViewport(process.env.VIEWPORT) || derivedViewport
  const timezoneId = (process.env.TZ || '').trim() || 'Asia/Jakarta'

  const uaChPlatform = resolveUaChPlatform(platform, family.uaChPlatform)
  const platformVersion =
    family.platformVersions[digest[14] % family.platformVersions.length]
  const { brands, fullVersionList, fullVersion } = buildChromeBrands(chromeMajor)

  // Taskbar / dock-ish avail height so screen !== exact viewport always.
  const availInset = 40 + (digest[13] % 3) * 8 // 40, 48, 56
  const screen = {
    width: viewport.width,
    height: viewport.height,
    availWidth: viewport.width,
    availHeight: Math.max(viewport.height - availInset, Math.floor(viewport.height * 0.9)),
    colorDepth: 24,
    pixelDepth: 24
  }

  return {
    nodeId,
    profileId,
    familyId: family.id,
    chromeMajor,
    userAgent,
    platform,
    uaChPlatform,
    platformVersion,
    brands,
    fullVersionList,
    fullVersion,
    languages,
    viewport,
    timezoneId,
    hardwareConcurrency,
    deviceMemory,
    maxTouchPoints: 0,
    webglVendor,
    webglRenderer,
    screen
  }
}

/** Cached at require-time so the node fingerprint stays stable for the process lifetime. */
const deviceFingerprint = resolveDeviceFingerprint()

/**
 * Align Sec-CH-UA HTTP headers with the spoofed UA via CDP.
 * Failures are non-fatal.
 */
const applyUserAgentOverride = async (page, profile = deviceFingerprint) => {
  if (!page || typeof page.createCDPSession !== 'function') return
  try {
    const client = await page.createCDPSession()
    const acceptLanguage = (profile.languages || ['en-US', 'en']).join(',')
    await client.send('Network.setUserAgentOverride', {
      userAgent: profile.userAgent,
      acceptLanguage,
      platform: profile.platform,
      userAgentMetadata: {
        brands: profile.brands,
        fullVersionList: profile.fullVersionList,
        fullVersion: profile.fullVersion,
        platform: profile.uaChPlatform,
        platformVersion: profile.platformVersion,
        architecture: 'x86',
        model: '',
        mobile: false,
        bitness: '64',
        wow64: false
      }
    })
  } catch (_) {
    // CDP may be unavailable mid-navigation
  }
}

/**
 * Lightweight navigator / screen / WebGL / userAgentData patches (aligned with profile).
 * Failures are non-fatal — WhatsApp Web must keep working.
 */
const applyNavigatorPatches = async (page, profile = deviceFingerprint) => {
  if (!page) return
  const payload = {
    platform: profile.platform,
    languages: profile.languages || ['en-US', 'en'],
    hardwareConcurrency: profile.hardwareConcurrency,
    deviceMemory: profile.deviceMemory,
    maxTouchPoints: profile.maxTouchPoints ?? 0,
    webglVendor: profile.webglVendor,
    webglRenderer: profile.webglRenderer,
    screen: profile.screen,
    uaChPlatform: profile.uaChPlatform,
    platformVersion: profile.platformVersion,
    brands: profile.brands,
    fullVersionList: profile.fullVersionList,
    fullVersion: profile.fullVersion
  }
  try {
    await page.evaluateOnNewDocument((p) => {
      const define = (obj, prop, value) => {
        try {
          Object.defineProperty(obj, prop, { get: () => value, configurable: true })
        } catch (_) { /* ignore */ }
      }

      try {
        define(navigator, 'webdriver', undefined)
      } catch (_) { /* ignore */ }
      define(navigator, 'platform', p.platform)
      define(navigator, 'languages', p.languages)
      define(navigator, 'hardwareConcurrency', p.hardwareConcurrency)
      define(navigator, 'deviceMemory', p.deviceMemory)
      define(navigator, 'maxTouchPoints', p.maxTouchPoints)

      if (p.screen) {
        define(screen, 'width', p.screen.width)
        define(screen, 'height', p.screen.height)
        define(screen, 'availWidth', p.screen.availWidth)
        define(screen, 'availHeight', p.screen.availHeight)
        define(screen, 'colorDepth', p.screen.colorDepth)
        define(screen, 'pixelDepth', p.screen.pixelDepth)
      }

      // Client Hints JS API — must match UA / CDP metadata (not host Linux).
      try {
        const uaData = {
          brands: p.brands,
          mobile: false,
          platform: p.uaChPlatform,
          getHighEntropyValues: async (hints) => {
            const all = {
              architecture: 'x86',
              bitness: '64',
              brands: p.brands,
              fullVersionList: p.fullVersionList,
              mobile: false,
              model: '',
              platform: p.uaChPlatform,
              platformVersion: p.platformVersion,
              uaFullVersion: p.fullVersion,
              wow64: false
            }
            const out = {}
            for (const h of hints || []) {
              if (Object.prototype.hasOwnProperty.call(all, h)) out[h] = all[h]
            }
            return out
          },
          toJSON: () => ({
            brands: p.brands,
            mobile: false,
            platform: p.uaChPlatform
          })
        }
        define(navigator, 'userAgentData', uaData)
      } catch (_) { /* ignore */ }

      const UNMASKED_VENDOR_WEBGL = 0x9245
      const UNMASKED_RENDERER_WEBGL = 0x9246

      const patchGetParameter = (proto) => {
        if (!proto || proto.__wwebFpPatched) return
        const original = proto.getParameter
        if (typeof original !== 'function') return
        proto.getParameter = function (param) {
          if (param === UNMASKED_VENDOR_WEBGL) return p.webglVendor
          if (param === UNMASKED_RENDERER_WEBGL) return p.webglRenderer
          return original.apply(this, arguments)
        }
        proto.__wwebFpPatched = true
      }

      try {
        const canvas = document.createElement('canvas')
        const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
        if (gl) patchGetParameter(Object.getPrototypeOf(gl))
        const gl2 = canvas.getContext('webgl2')
        if (gl2) patchGetParameter(Object.getPrototypeOf(gl2))
      } catch (_) { /* ignore */ }

      try {
        if (typeof WebGLRenderingContext !== 'undefined') {
          patchGetParameter(WebGLRenderingContext.prototype)
        }
        if (typeof WebGL2RenderingContext !== 'undefined') {
          patchGetParameter(WebGL2RenderingContext.prototype)
        }
      } catch (_) { /* ignore */ }
    }, payload)
  } catch (_) {
    // page may not support evaluateOnNewDocument in odd states
  }
}

/** CDP UA override + navigator patches (non-fatal). */
const applyDeviceFingerprint = async (page, profile = deviceFingerprint) => {
  await applyUserAgentOverride(page, profile)
  await applyNavigatorPatches(page, profile)
}

module.exports = {
  FAMILY_POOL,
  PROFILE_POOL,
  HW_CONCURRENCY_POOL,
  DEVICE_MEMORY_POOL,
  WEBGL_BY_FAMILY,
  resolveNodeId,
  resolveDeviceFingerprint,
  resolveUaChPlatform,
  buildChromeBrands,
  deviceFingerprint,
  applyUserAgentOverride,
  applyNavigatorPatches,
  applyDeviceFingerprint
}
