import assert from 'node:assert/strict'
import { test } from 'vitest'
import { Config, DEFAULT_CONFIG, liveConfig, MAX_TIMER_MS, validateConfig } from '@/config.js'

const read = (value: unknown): unknown => (typeof (value as { get?: unknown } | null)?.get === 'function' ? (value as { get(): unknown }).get() : value)

test('Config rejects values beyond the timer range', () => {
  assert.throws(() => Config({ defaultTimeoutMs: MAX_TIMER_MS + 1 }), /<= 2147483647/)
  assert.throws(() => Config({ maxTimeoutMs: MAX_TIMER_MS + 1 }), /<= 2147483647/)
  assert.throws(() => Config({ terminateGraceMs: MAX_TIMER_MS + 1 }), /<= 2147483647/)
  const accepted = Config({ defaultTimeoutMs: MAX_TIMER_MS, maxTimeoutMs: MAX_TIMER_MS, terminateGraceMs: MAX_TIMER_MS })
  assert.equal(read(accepted.defaultTimeoutMs), MAX_TIMER_MS)
  assert.equal(read(accepted.maxTimeoutMs), MAX_TIMER_MS)
  assert.equal(read(accepted.terminateGraceMs), MAX_TIMER_MS)
})

test('config validation rejects inconsistent default/max and spill/tail', () => {
  assert.throws(
    () => validateConfig({ ...DEFAULT_CONFIG, defaultTimeoutMs: 700000, maxTimeoutMs: 600000 }),
    /defaultTimeoutMs \(700000\) must not exceed maxTimeoutMs \(600000\)/
  )
  assert.throws(
    () => validateConfig({ ...DEFAULT_CONFIG, outputTailBytes: 1000, outputSpillBytes: 999 }),
    /outputSpillBytes \(999\) must be at least outputTailBytes \(1000\)/
  )
  assert.throws(() => validateConfig({ ...DEFAULT_CONFIG, terminateGraceMs: MAX_TIMER_MS + 1 }), /must be an integer between 0 and 2147483647/)
  assert.equal(read(Config({}).defaultTimeoutMs), DEFAULT_CONFIG.defaultTimeoutMs)
  assert.equal(read(Config({}).maxTimeoutMs), DEFAULT_CONFIG.maxTimeoutMs)
})

test('liveConfig reads volatile references on every access and falls back to defaults', () => {
  let outputTailBytes = 64000
  const config = liveConfig({ outputTailBytes: { get: () => outputTailBytes } as never })
  assert.equal(config.outputTailBytes, 64000)
  outputTailBytes = 1234
  assert.equal(config.outputTailBytes, 1234)
  assert.equal(config.defaultTimeoutMs, DEFAULT_CONFIG.defaultTimeoutMs)
})
