import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { locateRuntime } from '@/core/runtime/locate.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('locateRuntime uses a valid configured niu.exe without touching the managed runtime', () => {
  const root = makeTempDir()
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'exe', 'utf8')
    const runtime = locateRuntime({
      runtimePath: executable,
      useManaged: () => {
        throw new Error('managed runtime must not be used')
      },
    })
    assert.deepEqual(runtime, { executable, origin: 'config' })
  } finally {
    removeTempDir(root)
  }
})

test('locateRuntime never falls back to the managed runtime for an invalid configured path', () => {
  const root = makeTempDir()
  try {
    let managedCalls = 0
    const useManaged = () => {
      managedCalls += 1
      return { executable: join(root, 'managed', 'niu.exe'), origin: 'managed' as const }
    }
    assert.throws(() => locateRuntime({ runtimePath: join(root, 'missing', 'niu.exe'), useManaged }), /not accessible/)

    const wrongName = join(root, 'bash.exe')
    writeFileSync(wrongName, 'exe', 'utf8')
    assert.throws(() => locateRuntime({ runtimePath: wrongName, useManaged }), /must point to niu\.exe/)

    const directory = join(root, 'niu.exe')
    mkdirSync(directory)
    assert.throws(() => locateRuntime({ runtimePath: directory, useManaged }), /existing niu\.exe file/)
    assert.equal(managedCalls, 0)
  } finally {
    removeTempDir(root)
  }
})

test('locateRuntime uses the managed runtime when runtimePath is empty or omitted', () => {
  const managed = { executable: 'C:\\managed\\niu.exe', origin: 'managed' as const, version: '1.5.8' }
  const useManaged = () => managed
  assert.deepEqual(locateRuntime({ runtimePath: '', useManaged }), managed)
  assert.deepEqual(locateRuntime({ useManaged }), managed)
  assert.equal(locateRuntime({ useManaged: () => undefined }), undefined)
  assert.throws(() => locateRuntime({ runtimePath: '   ', useManaged }), /not accessible/)
})
