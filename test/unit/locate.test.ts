import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { locateRuntime } from '../../dist/runtime/locate.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('locateRuntime uses a valid configured niu.exe without touching the bundled runtime', () => {
  const root = makeTempDir()
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'exe', 'utf8')
    const runtime = locateRuntime({
      runtimePath: executable,
      useBundled: () => {
        throw new Error('bundled runtime must not be used')
      },
    })
    assert.deepEqual(runtime, { executable, origin: 'config' })
  } finally {
    removeTempDir(root)
  }
})

test('locateRuntime never falls back to the bundled runtime for an invalid configured path', () => {
  const root = makeTempDir()
  try {
    let bundledCalls = 0
    const useBundled = () => {
      bundledCalls += 1
      return { executable: join(root, 'bundled', 'niu.exe'), origin: 'bundled' as const }
    }
    assert.throws(() => locateRuntime({ runtimePath: join(root, 'missing', 'niu.exe'), useBundled }), /not accessible/)

    const wrongName = join(root, 'bash.exe')
    writeFileSync(wrongName, 'exe', 'utf8')
    assert.throws(() => locateRuntime({ runtimePath: wrongName, useBundled }), /must point to niu\.exe/)

    const directory = join(root, 'niu.exe')
    mkdirSync(directory)
    assert.throws(() => locateRuntime({ runtimePath: directory, useBundled }), /existing niu\.exe file/)
    assert.equal(bundledCalls, 0)
  } finally {
    removeTempDir(root)
  }
})

test('locateRuntime uses the bundled runtime when runtimePath is empty or omitted', () => {
  const bundled = { executable: 'C:\\bundled\\niu.exe', origin: 'bundled' as const, version: '1.5.7' }
  const useBundled = () => bundled
  assert.deepEqual(locateRuntime({ runtimePath: '', useBundled }), bundled)
  assert.deepEqual(locateRuntime({ useBundled }), bundled)
  assert.throws(() => locateRuntime({ runtimePath: '   ', useBundled }), /not accessible/)
})
