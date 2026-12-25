import assert from 'node:assert/strict'
import { test } from 'vitest'
import { buildOps, draftFromValue, formatByteSize, isOverridden, isRuntimeAutoInstalling, validateDraft } from '@/client-logic.js'
import { DEFAULT_CONFIG } from '@/config-defaults.js'

test('draftFromValue renders every config field as an editable string', () => {
  const draft = draftFromValue(DEFAULT_CONFIG)
  assert.deepEqual(Object.keys(draft), Object.keys(DEFAULT_CONFIG))
  assert.equal(draft.runtimePath, '')
  assert.equal(draft.defaultTimeoutMs, '120000')
  assert.equal(draft.enableRunInBackground, 'true')
  assert.equal(draft.promptGuidance, 'true')
})

test('validateDraft catches non-integer input and cross-field violations', () => {
  const baseline = draftFromValue(DEFAULT_CONFIG)
  assert.deepEqual(validateDraft(baseline), {})
  assert.equal(validateDraft({ ...baseline, defaultTimeoutMs: '1.5' }).defaultTimeoutMs, 'invalidNumber')
  assert.equal(validateDraft({ ...baseline, defaultTimeoutMs: '' }).defaultTimeoutMs, 'invalidNumber')
  assert.equal(validateDraft({ ...baseline, defaultTimeoutMs: '0' }).defaultTimeoutMs, 'invalidNumber')
  assert.equal(validateDraft({ ...baseline, defaultTimeoutMs: '700000' }).defaultTimeoutMs, 'defaultExceedsMax')
  assert.equal(validateDraft({ ...baseline, outputTailBytes: '2000', outputSpillBytes: '1000' }).outputSpillBytes, 'spillBelowTail')
  assert.equal(validateDraft({ ...baseline, runtimePath: '' }).runtimePath, undefined)
})

test('buildOps only sends changed values and can unset an override', () => {
  const baseline = draftFromValue(DEFAULT_CONFIG)
  assert.deepEqual(buildOps(baseline, DEFAULT_CONFIG, undefined), [])
  assert.deepEqual(buildOps({ ...baseline, defaultTimeoutMs: '1000' }, DEFAULT_CONFIG, undefined), [{ op: 'set', path: ['defaultTimeoutMs'], value: 1000 }])
  assert.deepEqual(buildOps({ ...baseline, enableRunInBackground: 'false' }, DEFAULT_CONFIG, undefined), [
    { op: 'set', path: ['enableRunInBackground'], value: false },
  ])
  // An invalid field never reaches the Host.
  assert.deepEqual(buildOps({ ...baseline, defaultTimeoutMs: '' }, DEFAULT_CONFIG, undefined), [])
  assert.equal(isOverridden({ runtimePath: 'C:/niu.exe' }, 'runtimePath'), true)
  assert.deepEqual(buildOps({ ...baseline, runtimePath: '' }, { ...DEFAULT_CONFIG, runtimePath: 'C:/niu.exe' }, { runtimePath: 'C:/niu.exe' }), [
    { op: 'unset', path: ['runtimePath'] },
  ])
  assert.deepEqual(buildOps({ ...baseline, runtimePath: '' }, DEFAULT_CONFIG, undefined), [])
})

test('formatByteSize gives a readable size', () => {
  assert.equal(formatByteSize(64000), '62.5 KiB')
  assert.equal(formatByteSize(67108864), '64.0 MiB')
  assert.equal(formatByteSize(0), '0 B')
})

test('runtime auto-install progress is not inferred from selecting an older installed version', () => {
  assert.equal(isRuntimeAutoInstalling(undefined, null), true)
  assert.equal(isRuntimeAutoInstalling('1.5.7', null), false)
  assert.equal(isRuntimeAutoInstalling('1.5.7', { op: 'install' }), true)
  assert.equal(isRuntimeAutoInstalling('1.5.7', { op: 'update' }), false)
})
