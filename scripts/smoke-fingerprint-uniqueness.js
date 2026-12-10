#!/usr/bin/env node
/**
 * Smoke: 10 NODE_IDs should not collide on the uniqueness tuple
 * (webglRenderer, hardwareConcurrency, viewport WxH).
 * Adjacent pairs should differ in at least 2 of those 3 fields.
 */
const path = require('path')
const modPath = path.join(__dirname, '..', 'src', 'deviceFingerprint.js')

const ids = Array.from({ length: 10 }, (_, i) => `hwa-w${i + 1}`)
const rows = []

for (const id of ids) {
  process.env.NODE_ID = id
  delete require.cache[require.resolve(modPath)]
  const { resolveDeviceFingerprint } = require(modPath)
  const fp = resolveDeviceFingerprint()
  rows.push({
    nodeId: id,
    familyId: fp.familyId,
    chromeMajor: fp.chromeMajor,
    uaChPlatform: fp.uaChPlatform,
    platform: fp.platform,
    hardwareConcurrency: fp.hardwareConcurrency,
    viewport: `${fp.viewport.width}x${fp.viewport.height}`,
    webglRenderer: fp.webglRenderer
  })
}

const key = (r) => `${r.webglRenderer}|${r.hardwareConcurrency}|${r.viewport}`
const keys = rows.map(key)
const unique = new Set(keys)

let adjacentOk = true
for (let i = 1; i < rows.length; i++) {
  const a = rows[i - 1]
  const b = rows[i]
  let diff = 0
  if (a.webglRenderer !== b.webglRenderer) diff++
  if (a.hardwareConcurrency !== b.hardwareConcurrency) diff++
  if (a.viewport !== b.viewport) diff++
  if (diff < 2) {
    adjacentOk = false
    console.error(`Adjacent weak uniqueness: ${a.nodeId} vs ${b.nodeId} (diff=${diff})`)
  }
}

const uaChOk = rows.every((r) => {
  if (r.familyId === 'win') return r.uaChPlatform === 'Windows' && r.platform.includes('Win')
  if (r.familyId === 'mac') return r.uaChPlatform === 'macOS' && r.platform.includes('Mac')
  if (r.familyId === 'linux') return r.uaChPlatform === 'Linux' && r.platform.includes('Linux')
  return false
})

console.table(rows.map((r) => ({
  nodeId: r.nodeId,
  family: r.familyId,
  ch: r.uaChPlatform,
  chrome: r.chromeMajor,
  hc: r.hardwareConcurrency,
  vp: r.viewport,
  gl: r.webglRenderer.slice(0, 48)
})))

if (unique.size !== rows.length) {
  console.error(`FAIL: uniqueness keys ${unique.size}/${rows.length}`)
  process.exit(1)
}
if (!adjacentOk) {
  console.error('FAIL: adjacent pairs must differ in >=2 of (webgl, concurrency, viewport)')
  process.exit(1)
}
if (!uaChOk) {
  console.error('FAIL: uaChPlatform not aligned with family/platform')
  process.exit(1)
}

console.log('OK: unique tuples, adjacent diversity, UA↔Client Hints family alignment')
