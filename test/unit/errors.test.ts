import assert from 'node:assert/strict'
import { test } from 'vitest'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { SubprocessError } from '@deepseek-ai/dsh-subprocess'
import { toolAborted } from '@/contracts.js'
import { describeStartupError } from '@/tool/errors.js'

test('describeStartupError maps ENAMETOOLONG to the command length guidance', () => {
  const original = Object.assign(new Error('spawn ENAMETOOLONG'), { code: 'ENAMETOOLONG', syscall: 'spawn' })
  const described = describeStartupError(original, 'C:\\niu\\niu.exe')
  assert.match(described.message, /Command line too long/)
  assert.equal((described as NodeJS.ErrnoException).code, 'ENAMETOOLONG')
  assert.equal(described.cause, original)
})

test('describeStartupError maps a message mentioning ENAMETOOLONG even without a code', () => {
  const original = new Error('failed: ENAMETOOLONG while starting')
  const described = describeStartupError(original, 'C:\\niu\\niu.exe')
  assert.match(described.message, /Command line too long/)
  assert.equal(described.cause, original)
})

test('describeStartupError gives runtime guidance for missing or inaccessible executables', () => {
  const missing = Object.assign(new Error('spawn C:\\niu\\niu.exe ENOENT'), {
    code: 'ENOENT',
    syscall: 'spawn C:\\niu\\niu.exe',
  })
  const described = describeStartupError(missing, 'C:\\niu\\niu.exe')
  assert.match(described.message, /Could not start niu\.exe at C:\\niu\\niu\.exe: the file does not exist/)
  assert.equal((described as NodeJS.ErrnoException).code, 'ENOENT')
  assert.equal(described.cause, missing)

  const denied = Object.assign(new Error('spawn EACCES'), { code: 'EACCES', syscall: 'spawn' })
  const deniedGuidance = describeStartupError(denied, 'C:\\niu\\niu.exe')
  assert.match(deniedGuidance.message, /permission denied/)
  assert.equal((deniedGuidance as NodeJS.ErrnoException).code, 'EACCES')
  assert.equal(deniedGuidance.cause, denied)
})

test('describeStartupError delegates other spawn failures to subprocessSpawnFailure', () => {
  const original = Object.assign(new Error('spawn EMFILE'), { code: 'EMFILE', syscall: 'spawn' })
  const described = describeStartupError(original, 'C:\\niu\\niu.exe') as NodeJS.ErrnoException
  assert.ok(described instanceof SubprocessError)
  assert.equal(described.code, 'SUBPROCESS_SPAWN_FAILED')
  assert.equal(described.cause, original)
})

test('describeStartupError leaves a plain error untouched', () => {
  const plain = new Error('not a spawn error')
  assert.equal(describeStartupError(plain, 'C:\\niu\\niu.exe'), plain)
})

test('toolAborted carries the harness ABORTED code and the AbortError name', () => {
  const error = toolAborted()
  assert.ok(error instanceof HarnessError)
  assert.equal(error.name, 'AbortError')
  assert.equal(error.message, 'tool call aborted')
  assert.equal(error.code, 'ABORTED')
})
