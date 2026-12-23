import assert from 'node:assert/strict'
import { test } from 'vitest'
import z from '@deepseek-ai/schemastery'
import { resolveConfig } from '@deepseek-ai/cordis'
import { Config, DEFAULT_CONFIG, liveConfig, MAX_TIMER_MS, validateConfig } from '@/config.js'
import { CONFIG_FIELD_NAMES } from '@/config-defaults.js'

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

test('Config standard-schema validation rejects cross-field violations before a write', () => {
  const schema = Config as unknown as { '~standard': { validate(value: unknown): { issues?: unknown[]; value?: unknown } } }
  const accepted = schema['~standard'].validate({ ...DEFAULT_CONFIG })
  assert.equal(accepted.issues, undefined)
  assert.ok(accepted.value !== undefined)
  const timeout = schema['~standard'].validate({ ...DEFAULT_CONFIG, defaultTimeoutMs: 700000, maxTimeoutMs: 600000 })
  assert.ok(Array.isArray(timeout.issues) && timeout.issues.length > 0)
  const spill = schema['~standard'].validate({ ...DEFAULT_CONFIG, outputTailBytes: 2000, outputSpillBytes: 1000 })
  assert.ok(Array.isArray(spill.issues) && spill.issues.length > 0)
})

test('Config JSON round-trip keeps every volatile field for the settings form', () => {
  const Rehydrate = z as unknown as new (source: unknown) => z
  const rehydrated = new Rehydrate(Config.toJSON())
  assert.equal(rehydrated.type, 'object')
  assert.deepEqual(Object.keys(rehydrated.dict ?? {}).sort(), [...CONFIG_FIELD_NAMES].sort())
  for (const key of CONFIG_FIELD_NAMES) {
    assert.equal(rehydrated.dict?.[key]?.meta.volatile, true, key)
  }
})

test('cordis resolveConfig rejects cross-field violations on the write path', () => {
  const runtime = { Config } as unknown as Parameters<typeof resolveConfig>[0]
  assert.doesNotThrow(() => resolveConfig(runtime, { ...DEFAULT_CONFIG }))
  assert.throws(
    () => resolveConfig(runtime, { ...DEFAULT_CONFIG, defaultTimeoutMs: 700000, maxTimeoutMs: 600000 }),
    /defaultTimeoutMs \(700000\) must not exceed maxTimeoutMs \(600000\)/
  )
  assert.throws(
    () => resolveConfig(runtime, { ...DEFAULT_CONFIG, outputTailBytes: 2000, outputSpillBytes: 1000 }),
    /outputSpillBytes \(1000\) must be at least outputTailBytes \(2000\)/
  )
})

test('liveConfig reads volatile references on every access and falls back to defaults', () => {
  let outputTailBytes = 64000
  const config = liveConfig({ outputTailBytes: { get: () => outputTailBytes } as never })
  assert.equal(config.outputTailBytes, 64000)
  outputTailBytes = 1234
  assert.equal(config.outputTailBytes, 1234)
  assert.equal(config.defaultTimeoutMs, DEFAULT_CONFIG.defaultTimeoutMs)
})
