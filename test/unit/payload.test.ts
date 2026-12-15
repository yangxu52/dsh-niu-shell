import assert from 'node:assert/strict'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { assertSafePayloadPath, readPayloadManifest, sha256Hex, validatePayloadManifest, verifyPayloadBlobs } from '../../dist/runtime/payload.js'
import { writeFixturePayload } from '../helpers/payload-fixture.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

function baseManifest(): { schemaVersion: number; niuVersion: string; target: string; entries: Record<string, unknown>[] } {
  return {
    schemaVersion: 1,
    niuVersion: '1.5.7',
    target: 'win32-x64',
    entries: [{ path: 'niu.exe', blob: 'a'.repeat(64), size: 1 }],
  }
}

test('payload manifest validation accepts a fixture and deduplicates identical blobs', () => {
  const root = makeTempDir()
  try {
    writeFixturePayload(root, {
      'niu.exe': 'exe-bytes',
      'winuxcmd/usr/bin/a': 'shared-bytes',
      'winuxcmd/usr/bin/b': 'shared-bytes',
      'licenses/LICENSE': 'license-text',
    })
    const payload = readPayloadManifest(root)
    assert.equal(payload.manifest.entries.length, 4)
    assert.match(payload.manifestSha256, /^[0-9a-f]{64}$/)
    assert.equal(payload.manifest.target, 'win32-x64')
    assert.equal(payload.manifest.niuVersion, '1.5.7')
    assert.equal(readdirSync(join(root, 'blobs')).length, 3)
    assert.doesNotThrow(() => verifyPayloadBlobs(payload))
    assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  } finally {
    removeTempDir(root)
  }
})

test('payload entry paths reject escape, absolute, traversal and Windows-reserved forms', () => {
  assert.throws(() => assertSafePayloadPath(''), /non-empty string/)
  const unsafe = [
    '../escape',
    '/absolute',
    'C:/drive',
    'a\\b',
    'a//b',
    'a/./b',
    'a/../b',
    'con',
    'aux.txt',
    'a/trailing ',
    'a/trailing.',
    'a/b:c',
    'a/control\tchar',
  ]
  for (const path of unsafe) {
    assert.throws(() => assertSafePayloadPath(path), /unsafe entry path/, JSON.stringify(path))
  }
  for (const path of ['niu.exe', 'winuxcmd/usr/bin/ls', 'licenses/LICENSE']) {
    assert.doesNotThrow(() => assertSafePayloadPath(path))
  }
})

test('manifest validation rejects malformed fields and case-insensitive duplicate paths', () => {
  assert.doesNotThrow(() => validatePayloadManifest(baseManifest()))
  assert.throws(() => validatePayloadManifest(null), /Invalid niu payload manifest/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), schemaVersion: 2 }), /schemaVersion/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), target: 'linux-x64' }), /target/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), niuVersion: '../1.5.7' }), /niuVersion/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), entries: [] }), /non-empty/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), entries: [{ path: 'niu.exe', blob: 'xyz', size: 1 }] }), /blob/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), entries: [{ path: 'niu.exe', blob: 'a'.repeat(64), size: -1 }] }), /size/)
  assert.throws(() => validatePayloadManifest({ ...baseManifest(), entries: [{ path: 'niu.exe', blob: 'a'.repeat(64), size: 1.5 }] }), /size/)
  assert.throws(
    () =>
      validatePayloadManifest({
        ...baseManifest(),
        entries: [
          { path: 'winuxcmd/LS', blob: 'a'.repeat(64), size: 1 },
          { path: 'winuxcmd/ls', blob: 'a'.repeat(64), size: 1 },
        ],
      }),
    /duplicate entry path/
  )
})

test('manifest reading reports missing or malformed JSON distinctly', () => {
  const root = makeTempDir()
  try {
    assert.throws(() => readPayloadManifest(root), /Cannot read niu payload manifest/)
    writeFileSync(join(root, 'manifest.json'), '{not-json', 'utf8')
    assert.throws(() => readPayloadManifest(root), /not valid JSON/)
    writeFileSync(join(root, 'manifest.json'), JSON.stringify({ ...baseManifest(), schemaVersion: 99 }), 'utf8')
    assert.throws(() => readPayloadManifest(root), /Invalid niu payload manifest/)
  } finally {
    removeTempDir(root)
  }
})

test('verifyPayloadBlobs detects content tampering, missing blobs and size mismatches', () => {
  const tamperRoot = makeTempDir()
  try {
    const manifest = writeFixturePayload(tamperRoot, { 'niu.exe': 'exe-bytes', 'winuxcmd/a': 'shared' })
    const entry = manifest.entries.find((candidate) => candidate.path === 'niu.exe')
    assert.ok(entry)
    writeFileSync(join(tamperRoot, 'blobs', entry.blob), Buffer.from('EXE-BYTES'), 'utf8')
    assert.throws(() => verifyPayloadBlobs(readPayloadManifest(tamperRoot)), /sha256 mismatch/)
    rmSync(join(tamperRoot, 'blobs', entry.blob))
    assert.throws(() => verifyPayloadBlobs(readPayloadManifest(tamperRoot)), /missing blob/)
  } finally {
    removeTempDir(tamperRoot)
  }

  const sizeRoot = makeTempDir()
  try {
    const manifest = writeFixturePayload(sizeRoot, { 'niu.exe': 'exe-bytes' })
    const entry = manifest.entries[0]
    assert.ok(entry)
    entry.size += 1
    writeFileSync(join(sizeRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    assert.throws(() => verifyPayloadBlobs(readPayloadManifest(sizeRoot)), /size mismatch/)
  } finally {
    removeTempDir(sizeRoot)
  }

  const manifestCheckRoot = makeTempDir()
  try {
    const manifest = writeFixturePayload(manifestCheckRoot, { 'niu.exe': 'exe' })
    const entry = manifest.entries[0]
    assert.ok(entry)
    assert.equal(readFileSync(join(manifestCheckRoot, 'blobs', entry.blob), 'utf8'), 'exe')
  } finally {
    removeTempDir(manifestCheckRoot)
  }
})
