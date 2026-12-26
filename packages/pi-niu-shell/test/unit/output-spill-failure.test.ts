import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, test, vi } from 'vitest'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

const state = vi.hoisted(() => ({ failOnWrite: 0, writes: 0 }))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    writeSync: ((...args: Parameters<typeof actual.writeSync>) => {
      state.writes += 1
      if (state.failOnWrite > 0 && state.writes >= state.failOnWrite) {
        const error = new Error('simulated disk full') as NodeJS.ErrnoException
        error.code = 'ENOSPC'
        throw error
      }
      return actual.writeSync(...args)
    }) as typeof actual.writeSync,
  }
})

import { OutputStreamBuffer } from '@/core/process/output.js'

afterEach(() => {
  state.failOnWrite = 0
  state.writes = 0
})

test('a spill write failure after open removes the partial file and keeps the tail', () => {
  const root = makeTempDir()
  const spillPath = join(root, 'out.log')
  const buffer = new OutputStreamBuffer({ tailBytes: 4, spillBytes: 1024, spillPath })
  try {
    state.failOnWrite = 1
    assert.doesNotThrow(() => buffer.push(Buffer.from('0123456789', 'utf8')))
    assert.equal(state.writes >= 1, true)
    assert.equal(existsSync(spillPath), false)
    assert.equal(buffer.spilled, false)
    const tail = buffer.tail()
    assert.equal(tail.text, '6789')
    assert.equal(tail.spillPath, undefined)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})

test('a failed spill write after earlier bytes reached disk removes the stale prefix', () => {
  const root = makeTempDir()
  const spillPath = join(root, 'out.log')
  const buffer = new OutputStreamBuffer({ tailBytes: 4, spillBytes: 1024, spillPath })
  try {
    buffer.push(Buffer.from('abcd', 'utf8'))
    assert.equal(existsSync(spillPath), false)
    state.failOnWrite = 2
    assert.doesNotThrow(() => buffer.push(Buffer.from('ef', 'utf8')))
    assert.equal(existsSync(spillPath), false)
    assert.equal(buffer.spilled, false)
    assert.equal(buffer.tail().spillPath, undefined)
  } finally {
    buffer.close()
    removeTempDir(root)
  }
})
