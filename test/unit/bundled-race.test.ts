import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, vi } from 'vitest'

const race = vi.hoisted(() => ({ failRename: false }))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>()
  return {
    ...actual,
    renameSync: (from: string, to: string) => {
      const result = actual.renameSync(from, to)
      if (race.failRename) {
        race.failRename = false
        // The rename landed first, then a competing materializer reports the same destination.
        throw Object.assign(new Error('EEXIST: another materializer won the race'), { code: 'EEXIST' })
      }
      return result
    },
  }
})

import { materializePayload } from '@/runtime/bundled.js'
import { writeFixturePayload } from '../helpers/payload-fixture.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('materializePayload adopts a valid cache that won the rename race and cleans its temporary tree', () => {
  const payloadDir = makeTempDir()
  const cacheRoot = makeTempDir()
  race.failRename = true
  try {
    writeFixturePayload(payloadDir, { 'niu.exe': 'exe-bytes', 'winuxcmd/usr/bin/a': 'shared-bytes' })
    const result = materializePayload(payloadDir, { cacheRoot })
    assert.equal(race.failRename, false)
    assert.equal(result.created, false)
    assert.equal(readFileSync(result.executable, 'utf8'), 'exe-bytes')
    assert.equal(readFileSync(join(result.cacheDir, '.ready'), 'utf8'), `${result.manifestSha256}\n`)
    const entries = readdirSync(join(cacheRoot, 'runtimes'))
    assert.deepEqual(entries, [result.cacheDir.split(/[\\/]/).pop()])
    assert.equal(
      entries.some((entry) => entry.startsWith('.tmp-')),
      false
    )
    assert.equal(existsSync(join(result.cacheDir, 'winuxcmd', 'usr', 'bin', 'a')), true)
  } finally {
    race.failRename = false
    removeTempDir(payloadDir)
    removeTempDir(cacheRoot)
  }
})
