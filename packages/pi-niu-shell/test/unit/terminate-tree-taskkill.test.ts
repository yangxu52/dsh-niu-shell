import assert from 'node:assert/strict'
import { join } from 'node:path'
import { afterEach, test, vi } from 'vitest'

const spawnMock = vi.hoisted(() => vi.fn())

vi.mock('node:child_process', () => ({ spawn: spawnMock }))

import { runTaskkill } from '@/core/process/terminate-tree.js'

afterEach(() => {
  spawnMock.mockReset()
})

test('runTaskkill uses the absolute System32 taskkill path', () => {
  spawnMock.mockReturnValue({ once: () => {} })
  let fellBack = false
  runTaskkill(4242, () => {
    fellBack = true
  })
  assert.equal(fellBack, false)
  assert.equal(spawnMock.mock.calls.length, 1)
  const call = spawnMock.mock.calls[0] as [string, string[], { stdio: string; windowsHide: boolean }] | undefined
  assert.ok(call !== undefined)
  const systemRoot = process.env.SystemRoot ?? process.env.windir ?? ''
  assert.equal(call[0], join(systemRoot, 'System32', 'taskkill.exe'))
  assert.deepEqual(call[1], ['/F', '/T', '/PID', '4242'])
  assert.deepEqual(call[2], { stdio: 'ignore', windowsHide: true })
})
