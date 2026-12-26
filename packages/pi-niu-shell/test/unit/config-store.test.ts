import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { DEFAULT_CONFIG } from '@/core/config-defaults.js'
import { loadConfig, parseConfig, patchConfig, saveConfig } from '@/pi/config-store.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('parseConfig fills omitted fields from defaults', () => {
  const parsed = parseConfig({ defaultTimeoutMs: 5000 })
  assert.deepEqual(parsed.issues, [])
  assert.equal(parsed.config.defaultTimeoutMs, 5000)
  assert.equal(parsed.config.maxTimeoutMs, DEFAULT_CONFIG.maxTimeoutMs)
})

test('parseConfig reports bad types and cross-field violations and falls back to defaults', () => {
  assert.deepEqual(parseConfig({ defaultTimeoutMs: 'fast' }).issues, ['defaultTimeoutMs must be a number, got "fast"'])
  const bad = parseConfig({ outputTailBytes: 1000, outputSpillBytes: 999 })
  assert.equal(bad.config, DEFAULT_CONFIG)
  assert.match(bad.issues[0] ?? '', /outputSpillBytes/)
  assert.deepEqual(parseConfig('nope').issues, ['config must be a JSON object'])
})

test('loadConfig returns defaults for a missing or invalid file', () => {
  const dir = makeTempDir()
  try {
    const path = join(dir, 'niu', 'config.json')
    assert.deepEqual(loadConfig(path), { config: DEFAULT_CONFIG, path, issues: [] })
    mkdirSync(join(dir, 'niu'), { recursive: true })
    writeFileSync(path, '{not json', 'utf8')
    const invalid = loadConfig(path)
    assert.equal(invalid.config, DEFAULT_CONFIG)
    assert.match(invalid.issues[0] ?? '', /invalid config JSON/)
  } finally {
    removeTempDir(dir)
  }
})

test('saveConfig round-trips all fields and patchConfig merges partial updates', () => {
  const dir = makeTempDir()
  try {
    const path = join(dir, 'niu', 'config.json')
    const changed = { ...DEFAULT_CONFIG, defaultTimeoutMs: 5000, promptGuidance: false }
    saveConfig(path, changed)
    assert.deepEqual(loadConfig(path).config, changed)
    const patched = patchConfig(path, { maxTimeoutMs: 900000 })
    assert.equal(patched.maxTimeoutMs, 900000)
    assert.equal(patched.promptGuidance, false)
    assert.equal(loadConfig(path).config.maxTimeoutMs, 900000)
  } finally {
    removeTempDir(dir)
  }
})
