import assert from 'node:assert/strict'
import { test } from 'vitest'
import { MAX_COMMAND_CHARS, TOO_LONG_GUIDANCE } from '@/core/process/command-line.js'
import { validateArgs } from '@/pi/args.js'

test('validateArgs accepts the v1 niu arguments', () => {
  assert.doesNotThrow(() => validateArgs({ description: 'Say hi', command: 'echo hi', timeoutMs: 1000, workdir: 'sub' }))
})

test('validateArgs rejects malformed and v2-only arguments', () => {
  assert.throws(() => validateArgs(null), /expected an object/)
  assert.throws(() => validateArgs({ description: 'x', command: ' ', timeoutMs: 1 }), /invalid command/)
  assert.throws(() => validateArgs({ description: 'x', command: 'echo hi', timeoutMs: 0 }), /invalid timeoutMs/)
  assert.throws(() => validateArgs({ description: 'x', command: 'echo hi', run_in_background: true }), /unknown argument: run_in_background/)
})

test('validateArgs enforces the command length budget', () => {
  assert.throws(() => validateArgs({ description: 'x', command: 'a'.repeat(MAX_COMMAND_CHARS + 1) }), new RegExp(TOO_LONG_GUIDANCE.slice(0, 20)))
})
