import assert from 'node:assert/strict'
import { test } from 'vitest'
import { Config, DEFAULT_CONFIG, MAX_TIMER_MS, validateConfig } from '@/config.js'
import { BOOLEAN_CONFIG_FIELDS, CONFIG_FIELDS, CONFIG_FIELD_NAMES, NUMBER_CONFIG_FIELDS, type ConfigFieldName } from '@/config-defaults.js'
import { DEFAULT_OUTPUT_SPILL_BYTES, DEFAULT_OUTPUT_TAIL_BYTES } from '@/process/output.js'
import { DEFAULT_TERMINATE_GRACE_MS } from '@/process/terminate-tree.js'

test('Config defaults match DEFAULT_CONFIG', () => {
  const parsed = Config({})
  const read = (value: unknown): unknown => (typeof (value as { get?: unknown } | null)?.get === 'function' ? (value as { get(): unknown }).get() : value)
  assert.deepEqual(Object.keys(DEFAULT_CONFIG), [...CONFIG_FIELD_NAMES])
  assert.deepEqual(Object.keys(CONFIG_FIELDS), [...CONFIG_FIELD_NAMES])
  for (const key of CONFIG_FIELD_NAMES) {
    assert.equal(DEFAULT_CONFIG[key], CONFIG_FIELDS[key].default, key)
    assert.equal(typeof (parsed[key] as { get?: unknown }).get, 'function', key)
    assert.equal(read(parsed[key]), DEFAULT_CONFIG[key], key)
  }
  assert.equal(DEFAULT_OUTPUT_TAIL_BYTES, CONFIG_FIELDS.outputTailBytes.default)
  assert.equal(DEFAULT_OUTPUT_SPILL_BYTES, CONFIG_FIELDS.outputSpillBytes.default)
  assert.equal(DEFAULT_TERMINATE_GRACE_MS, CONFIG_FIELDS.terminateGraceMs.default)
})

test('numeric field metadata drives schema bounds and config validation', () => {
  assert.deepEqual(NUMBER_CONFIG_FIELDS, ['defaultTimeoutMs', 'maxTimeoutMs', 'outputTailBytes', 'outputSpillBytes', 'terminateGraceMs'])
  assert.deepEqual(BOOLEAN_CONFIG_FIELDS, ['enableRunInBackground', 'promoteOnTimeout', 'promptGuidance'])
  assert.equal(CONFIG_FIELDS.defaultTimeoutMs.max, MAX_TIMER_MS)
  assert.equal(CONFIG_FIELDS.maxTimeoutMs.max, MAX_TIMER_MS)
  assert.equal(CONFIG_FIELDS.terminateGraceMs.max, MAX_TIMER_MS)
  for (const key of NUMBER_CONFIG_FIELDS) {
    const field = CONFIG_FIELDS[key]
    assert.throws(() => Config({ [key]: field.max + 1 }), /<=/)
    assert.throws(
      () => validateConfig({ ...DEFAULT_CONFIG, [key]: field.min - 1 }),
      new RegExp(`${key} \\(${field.min - 1}\\) must be an integer between ${field.min} and ${field.max}`)
    )
  }
})

test('the shared field table covers every config key with a primitive kind', () => {
  const expected: Record<ConfigFieldName, string> = {
    runtimePath: 'string',
    defaultTimeoutMs: 'number',
    maxTimeoutMs: 'number',
    outputTailBytes: 'number',
    outputSpillBytes: 'number',
    terminateGraceMs: 'number',
    enableRunInBackground: 'boolean',
    promoteOnTimeout: 'boolean',
    promptGuidance: 'boolean',
  }
  for (const key of CONFIG_FIELD_NAMES) {
    assert.equal(CONFIG_FIELDS[key].kind, expected[key])
  }
})
