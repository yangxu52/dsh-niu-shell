import assert from 'node:assert/strict'
import { test } from 'vitest'
import { Config, DEFAULT_CONFIG, MAX_TIMER_MS, validateConfig } from '@/config.js'

test('Config rejects values beyond the timer range', () => {
  assert.throws(() => Config({ defaultTimeoutMs: MAX_TIMER_MS + 1 }), /<= 2147483647/)
  assert.throws(() => Config({ maxTimeoutMs: MAX_TIMER_MS + 1 }), /<= 2147483647/)
  assert.throws(() => Config({ terminateGraceMs: MAX_TIMER_MS + 1 }), /<= 2147483647/)
  const accepted = Config({ defaultTimeoutMs: MAX_TIMER_MS, maxTimeoutMs: MAX_TIMER_MS, terminateGraceMs: MAX_TIMER_MS })
  assert.equal(accepted.defaultTimeoutMs, MAX_TIMER_MS)
  assert.equal(accepted.maxTimeoutMs, MAX_TIMER_MS)
  assert.equal(accepted.terminateGraceMs, MAX_TIMER_MS)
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
  assert.equal(Config({}).defaultTimeoutMs, DEFAULT_CONFIG.defaultTimeoutMs)
  assert.equal(Config({}).maxTimeoutMs, DEFAULT_CONFIG.maxTimeoutMs)
})
