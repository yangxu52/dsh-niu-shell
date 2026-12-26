import assert from 'node:assert/strict'
import { test } from 'vitest'
import { CONFIG_FIELDS, CONFIG_FIELD_NAMES, DEFAULT_CONFIG, MAX_TIMER_MS, NUMBER_CONFIG_FIELDS } from '@/core/config-defaults.js'
import { configIssues, validateConfig } from '@/core/config-validation.js'

test('config defaults match the field table', () => {
  assert.deepEqual(Object.keys(DEFAULT_CONFIG), [...CONFIG_FIELD_NAMES])
  for (const key of CONFIG_FIELD_NAMES) {
    assert.equal(DEFAULT_CONFIG[key], CONFIG_FIELDS[key].default, key)
  }
})

test('numeric field metadata drives validation bounds', () => {
  assert.deepEqual(NUMBER_CONFIG_FIELDS, ['defaultTimeoutMs', 'maxTimeoutMs', 'outputTailBytes', 'outputSpillBytes', 'terminateGraceMs'])
  assert.equal(CONFIG_FIELDS.defaultTimeoutMs.max, MAX_TIMER_MS)
  assert.equal(CONFIG_FIELDS.maxTimeoutMs.max, MAX_TIMER_MS)
  assert.equal(CONFIG_FIELDS.terminateGraceMs.max, MAX_TIMER_MS)
  for (const key of NUMBER_CONFIG_FIELDS) {
    const field = CONFIG_FIELDS[key]
    assert.throws(
      () => validateConfig({ ...DEFAULT_CONFIG, [key]: field.min - 1 }),
      new RegExp(`${key} \\(${field.min - 1}\\) must be an integer between ${field.min} and ${field.max}`)
    )
  }
})

test('config validation rejects inconsistent default/max and spill/tail', () => {
  assert.deepEqual(configIssues(DEFAULT_CONFIG), [])
  assert.throws(
    () => validateConfig({ ...DEFAULT_CONFIG, defaultTimeoutMs: 700000, maxTimeoutMs: 600000 }),
    /defaultTimeoutMs \(700000\) must not exceed maxTimeoutMs \(600000\)/
  )
  assert.throws(
    () => validateConfig({ ...DEFAULT_CONFIG, outputTailBytes: 1000, outputSpillBytes: 999 }),
    /outputSpillBytes \(999\) must be at least outputTailBytes \(1000\)/
  )
  assert.throws(() => validateConfig({ ...DEFAULT_CONFIG, terminateGraceMs: MAX_TIMER_MS + 1 }), /must be an integer between 0 and 2147483647/)
})
