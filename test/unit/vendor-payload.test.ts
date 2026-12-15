import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { readPayloadManifest, verifyPayloadBlobs } from '../../dist/runtime/payload.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

const SCRIPT = fileURLToPath(new URL('../../scripts/vendor-payload.mjs', import.meta.url))

test('vendor-payload builds a deterministic, deduplicated manifest from a source tree', () => {
  const root = makeTempDir()
  try {
    const source = join(root, 'source')
    const output = join(root, 'payload')
    mkdirSync(join(source, 'winuxcmd', 'usr', 'bin'), { recursive: true })
    writeFileSync(join(source, 'niu.exe'), 'exe-bytes', 'utf8')
    writeFileSync(join(source, 'winuxcmd', 'usr', 'bin', 'a'), 'shared', 'utf8')
    writeFileSync(join(source, 'winuxcmd', 'usr', 'bin', 'b'), 'shared', 'utf8')

    const run = spawnSync(process.execPath, [SCRIPT, source, output], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    assert.match(run.stdout, /3 entries, 2 blobs/)

    const payload = readPayloadManifest(output)
    assert.equal(payload.manifest.niuVersion, '1.5.7')
    assert.equal(payload.manifest.target, 'win32-x64')
    assert.deepEqual(
      payload.manifest.entries.map((entry) => entry.path),
      ['niu.exe', 'winuxcmd/usr/bin/a', 'winuxcmd/usr/bin/b']
    )
    assert.equal(payload.manifest.entries[1]?.blob, payload.manifest.entries[2]?.blob)
    assert.equal(readdirSync(join(output, 'blobs')).length, 2)
    assert.doesNotThrow(() => verifyPayloadBlobs(payload))
    assert.equal(readFileSync(join(output, 'manifest.json'), 'utf8').endsWith('\n'), true)
  } finally {
    removeTempDir(root)
  }
})

test('vendor-payload refuses an output directory inside the source tree', () => {
  const root = makeTempDir()
  try {
    const source = join(root, 'source')
    mkdirSync(source)
    writeFileSync(join(source, 'niu.exe'), 'exe-bytes', 'utf8')
    const run = spawnSync(process.execPath, [SCRIPT, source, join(source, 'payload')], { encoding: 'utf8' })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /must not be inside the source directory/)
  } finally {
    removeTempDir(root)
  }
})

test('vendor-payload rejects symbolic links inside the source tree', (context) => {
  const root = makeTempDir()
  try {
    const source = join(root, 'source')
    const target = join(root, 'target')
    mkdirSync(source)
    mkdirSync(target)
    writeFileSync(join(source, 'niu.exe'), 'exe-bytes', 'utf8')
    writeFileSync(join(target, 'linked-file'), 'x', 'utf8')
    try {
      symlinkSync(target, join(source, 'linked'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      context.skip('symbolic link or junction creation is unavailable in this environment')
      return
    }
    const run = spawnSync(process.execPath, [SCRIPT, source, join(root, 'payload')], { encoding: 'utf8' })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /symbolic links are not allowed/)
  } finally {
    removeTempDir(root)
  }
})
