import assert from 'node:assert/strict'
import test from 'node:test'
import { validateArgs } from '../../dist/tool/params.js'

const base = { description: 'Say hi', command: 'echo hi' }

test('validateArgs accepts the minimal and the fully populated argument objects', () => {
  assert.doesNotThrow(() => validateArgs(base))
  assert.doesNotThrow(() =>
    validateArgs({
      ...base,
      timeoutMs: 120000,
      workdir: 'C:\\work',
      run_in_background: true,
      sandbox_permissions: 'workspace-write',
      justification: 'The command needs to write build output.',
    })
  )
})

test('validateArgs requires non-empty command and description strings', () => {
  assert.throws(() => validateArgs({ description: 'x' }), /invalid command: expected a non-empty string/)
  assert.throws(() => validateArgs({ ...base, command: '   ' }), /invalid command: expected a non-empty string/)
  assert.throws(() => validateArgs({ ...base, command: 42 }), /invalid command: expected a non-empty string/)
  assert.throws(() => validateArgs({ command: 'echo hi' }), /invalid description: expected a non-empty string/)
  assert.throws(() => validateArgs({ ...base, description: ' ' }), /invalid description: expected a non-empty string/)
})

test('validateArgs rejects timeoutMs that is not a positive integer', () => {
  for (const timeoutMs of [0, -1, 1.5, '100', Number.NaN, Number.POSITIVE_INFINITY, null]) {
    assert.throws(() => validateArgs({ ...base, timeoutMs }), /invalid timeoutMs: expected a positive integer/)
  }
})

test('validateArgs rejects an empty workdir and non-boolean run_in_background', () => {
  assert.throws(() => validateArgs({ ...base, workdir: '' }), /invalid workdir: expected a non-empty string/)
  assert.throws(() => validateArgs({ ...base, workdir: '  ' }), /invalid workdir: expected a non-empty string/)
  assert.throws(() => validateArgs({ ...base, workdir: 7 }), /invalid workdir: expected a non-empty string/)
  assert.throws(() => validateArgs({ ...base, run_in_background: 'yes' }), /invalid run_in_background: expected a boolean/)
  assert.throws(() => validateArgs({ ...base, sandbox_permissions: 1 }), /invalid sandbox_permissions: expected a string/)
  assert.throws(() => validateArgs({ ...base, justification: false }), /invalid justification: expected a string/)
})

test('validateArgs rejects unknown arguments and over-long commands', () => {
  assert.throws(() => validateArgs({ ...base, extra: true }), /unknown argument: extra/)
  assert.throws(() => validateArgs({ ...base, command: 'x'.repeat(32001) }), /Command line too long/)
  assert.doesNotThrow(() => validateArgs({ ...base, command: 'x'.repeat(32000) }))
})
