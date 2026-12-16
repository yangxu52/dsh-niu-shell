import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'vitest'
import { createTreeTerminator, defaultTaskkillPath, runTaskkill } from '@/process/terminate-tree.js'

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('createTreeTerminator runs taskkill once on win32, keeps the first reason and fires grace once', async () => {
  const events: string[] = []
  let graceCalls = 0
  const terminator = createTreeTerminator({
    child: {
      pid: 4242,
      kill: (signal) => {
        events.push(`child.kill:${String(signal)}`)
        return true
      },
    },
    graceMs: 20,
    onGrace: () => {
      graceCalls += 1
    },
    platform: 'win32',
    runTaskkill: (pid, fallback) => {
      events.push(`taskkill:${pid}`)
      fallback()
    },
  })
  try {
    terminator.kill('timed out after 20ms')
    terminator.kill('tool call aborted')
    assert.equal(terminator.wasKilled(), true)
    assert.equal(terminator.killReason(), 'timed out after 20ms')
    assert.deepEqual(events, ['taskkill:4242', 'child.kill:SIGKILL'])
    await delay(45)
    assert.deepEqual(events, ['taskkill:4242', 'child.kill:SIGKILL', 'child.kill:SIGKILL'])
    assert.equal(graceCalls, 1)
    terminator.dispose()
  } finally {
    terminator.dispose()
  }
})

test('createTreeTerminator uses child.kill off win32 and dispose cancels the grace callback', async () => {
  const events: string[] = []
  let graceCalls = 0
  const terminator = createTreeTerminator({
    child: {
      pid: 11,
      kill: (signal) => {
        events.push(String(signal))
        return true
      },
    },
    graceMs: 10,
    onGrace: () => {
      graceCalls += 1
    },
    platform: 'linux',
    runTaskkill: () => {
      throw new Error('taskkill must not run off win32')
    },
  })
  terminator.kill('stopped')
  terminator.dispose()
  await delay(30)
  assert.equal(graceCalls, 0)
  assert.deepEqual(events, ['SIGKILL'])
  terminator.kill('again')
  assert.equal(terminator.killReason(), 'stopped')
  assert.deepEqual(events, ['SIGKILL'])
})

test('runTaskkill calls the fallback when the PID cannot be killed', { timeout: 5000 }, async () => {
  const fellBack = await new Promise<boolean>((resolve) => {
    runTaskkill(99999999, () => resolve(true))
  })
  assert.equal(fellBack, true)
})

test('grace expiry attempts a final kill and destroys both streams before onGrace', async () => {
  const events: string[] = []
  const terminator = createTreeTerminator({
    child: {
      pid: 7,
      kill: (signal) => {
        events.push(`kill:${String(signal)}`)
        return true
      },
      stdout: { destroy: () => events.push('destroy:stdout') },
      stderr: { destroy: () => events.push('destroy:stderr') },
    },
    graceMs: 5,
    onGrace: () => {
      events.push('grace')
    },
    platform: 'linux',
  })
  try {
    terminator.kill('stopped')
    await delay(30)
    assert.deepEqual(events, ['kill:SIGKILL', 'kill:SIGKILL', 'destroy:stdout', 'destroy:stderr', 'grace'])
  } finally {
    terminator.dispose()
  }
})

test('defaultTaskkillPath resolves taskkill.exe under the Windows system root only when it exists', () => {
  assert.equal(
    defaultTaskkillPath({ SystemRoot: 'C:\\Windows' }, () => true),
    join('C:\\Windows', 'System32', 'taskkill.exe')
  )
  assert.equal(
    defaultTaskkillPath({ SystemRoot: 'C:\\Windows' }, () => false),
    undefined
  )
  assert.equal(
    defaultTaskkillPath({}, () => true),
    undefined
  )
})
