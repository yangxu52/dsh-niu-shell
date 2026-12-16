import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { test } from 'vitest'
import { defaultBundledPayloadDir, defaultCacheRoots, materializeBundledRuntime, materializePayload } from '@/runtime/bundled.js'
import { readPayloadManifest } from '@/runtime/payload.js'
import { writeFixturePayload } from '../helpers/payload-fixture.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

function fixtureFiles(): Record<string, string> {
  return {
    'niu.exe': 'exe-bytes',
    'winuxcmd/usr/bin/a': 'shared-bytes',
    'winuxcmd/usr/bin/b': 'shared-bytes',
    'licenses/LICENSE': 'license-text',
  }
}

test('materializePayload builds a hard-linked tree once and reuses the ready cache', () => {
  const payloadDir = makeTempDir()
  const cacheRoot = makeTempDir()
  try {
    writeFixturePayload(payloadDir, fixtureFiles())
    const first = materializePayload(payloadDir, { cacheRoot })
    assert.equal(first.created, true)
    assert.equal(first.niuVersion, '1.5.7')
    assert.equal(first.cacheRoot, cacheRoot)
    assert.match(basename(first.cacheDir), /^1\.5\.7-[0-9a-f]{16}$/)
    assert.equal(readFileSync(first.executable, 'utf8'), 'exe-bytes')
    const aliasA = join(first.cacheDir, 'winuxcmd', 'usr', 'bin', 'a')
    const aliasB = join(first.cacheDir, 'winuxcmd', 'usr', 'bin', 'b')
    assert.equal(readFileSync(aliasA, 'utf8'), 'shared-bytes')
    assert.equal(readFileSync(aliasB, 'utf8'), 'shared-bytes')
    if (process.platform === 'win32') assert.ok(statSync(aliasA).nlink >= 2)
    assert.equal(readFileSync(join(first.cacheDir, '.ready'), 'utf8'), `${first.manifestSha256}\n`)

    // A ready cache must not re-hash payload blobs on every activation.
    rmSync(join(payloadDir, 'blobs'), { recursive: true, force: true })
    const second = materializePayload(payloadDir, { cacheRoot })
    assert.equal(second.created, false)
    assert.equal(second.executable, first.executable)
    assert.equal(readFileSync(second.executable, 'utf8'), 'exe-bytes')
  } finally {
    removeTempDir(payloadDir)
    removeTempDir(cacheRoot)
  }
})

test('materializePayload falls back to copying when hard-link creation fails', () => {
  const payloadDir = makeTempDir()
  const cacheRoot = makeTempDir()
  try {
    writeFixturePayload(payloadDir, fixtureFiles())
    let calls = 0
    const result = materializePayload(payloadDir, {
      cacheRoot,
      linkFile: () => {
        calls += 1
        throw new Error('link unavailable')
      },
    })
    assert.equal(result.created, true)
    assert.ok(calls > 0)
    assert.equal(readFileSync(result.executable, 'utf8'), 'exe-bytes')
    assert.equal(readFileSync(join(result.cacheDir, 'winuxcmd', 'usr', 'bin', 'a'), 'utf8'), 'shared-bytes')
    assert.equal(readFileSync(join(result.cacheDir, 'winuxcmd', 'usr', 'bin', 'b'), 'utf8'), 'shared-bytes')
  } finally {
    removeTempDir(payloadDir)
    removeTempDir(cacheRoot)
  }
})

test('materializePayload rejects tampered payloads and leaves no temporary tree behind', () => {
  const payloadDir = makeTempDir()
  const cacheRoot = makeTempDir()
  try {
    const manifest = writeFixturePayload(payloadDir, { 'niu.exe': 'exe-bytes' })
    const entry = manifest.entries[0]
    assert.ok(entry)
    writeFileSync(join(payloadDir, 'blobs', entry.blob), 'EXE-BYTES', 'utf8')
    assert.throws(() => materializePayload(payloadDir, { cacheRoot }), /sha256 mismatch/)
    const runtimesDir = join(cacheRoot, 'runtimes')
    assert.equal(existsSync(runtimesDir) ? readdirSync(runtimesDir).length : 0, 0)
  } finally {
    removeTempDir(payloadDir)
    removeTempDir(cacheRoot)
  }
})

test('materializePayload refuses an existing cache directory without a valid ready marker', () => {
  const payloadDir = makeTempDir()
  const cacheRoot = makeTempDir()
  try {
    writeFixturePayload(payloadDir, fixtureFiles())
    const first = materializePayload(payloadDir, { cacheRoot })
    rmSync(join(first.cacheDir, '.ready'))
    assert.throws(() => materializePayload(payloadDir, { cacheRoot }), /no valid \.ready marker/)
  } finally {
    removeTempDir(payloadDir)
    removeTempDir(cacheRoot)
  }
})

test('materializePayload rejects a corrupted ready marker and materializes again after the directory is removed', () => {
  const payloadDir = makeTempDir()
  const cacheRoot = makeTempDir()
  try {
    writeFixturePayload(payloadDir, fixtureFiles())
    const first = materializePayload(payloadDir, { cacheRoot })
    writeFileSync(join(first.cacheDir, '.ready'), 'corrupted-marker\n', 'utf8')
    assert.throws(() => materializePayload(payloadDir, { cacheRoot }), /no valid \.ready marker/)
    assert.equal(readFileSync(first.executable, 'utf8'), 'exe-bytes')
    rmSync(first.cacheDir, { recursive: true, force: true })
    const recovered = materializePayload(payloadDir, { cacheRoot })
    assert.equal(recovered.created, true)
    assert.equal(recovered.cacheDir, first.cacheDir)
    assert.equal(readFileSync(recovered.executable, 'utf8'), 'exe-bytes')
    assert.equal(readFileSync(join(recovered.cacheDir, '.ready'), 'utf8'), `${recovered.manifestSha256}\n`)
  } finally {
    removeTempDir(payloadDir)
    removeTempDir(cacheRoot)
  }
})

test('materializeBundledRuntime moves on to the next cache root when one is unusable', () => {
  const payloadDir = makeTempDir()
  const badRootParent = makeTempDir()
  const goodRoot = makeTempDir()
  try {
    writeFixturePayload(payloadDir, fixtureFiles())
    const blockedRoot = join(badRootParent, 'not-a-directory')
    writeFileSync(blockedRoot, 'x', 'utf8')
    const result = materializeBundledRuntime({ payloadDir, cacheRoots: [blockedRoot, goodRoot] })
    assert.equal(result.cacheRoot, goodRoot)
    assert.equal(result.created, true)
    assert.equal(readPayloadManifest(payloadDir).manifest.niuVersion, '1.5.7')
  } finally {
    removeTempDir(payloadDir)
    removeTempDir(badRootParent)
    removeTempDir(goodRoot)
  }
})

test('defaultCacheRoots prefers LOCALAPPDATA and falls back to the temp directory', () => {
  const local = 'C:\\Users\\example\\AppData\\Local'
  const tempDirectory = 'C:\\TempBase'
  assert.deepEqual(defaultCacheRoots({ LOCALAPPDATA: local }, tempDirectory), [join(local, 'dsh-niu-shell'), join(tempDirectory, 'dsh-niu-shell')])
  assert.deepEqual(defaultCacheRoots({}, tempDirectory), [join(tempDirectory, 'dsh-niu-shell')])
  assert.ok(defaultBundledPayloadDir().endsWith(join('vendor', 'niu', '1.5.7')))
})
