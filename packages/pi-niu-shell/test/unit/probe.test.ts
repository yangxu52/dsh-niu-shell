import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { clearCustomRuntimeProbeCache, inspectCustomRuntime, parseNiuVersionOutput, parsePinnedVersionMetadata } from '@/core/runtime/probe.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('parseNiuVersionOutput reads only the anchored Niubash banner line, not other versions in the banner', () => {
  const output = [
    'Niubash 1.5.8 — bash-compatible shell for Windows, Linux, macOS, and Android',
    '  rubash   git 4baeefabb85c',
    '  winuxcmd WinuxCmd 1.2.9',
    'Home: <https://unixwin.dev>',
  ].join('\n')
  assert.equal(parseNiuVersionOutput(output), '1.5.8')
  assert.equal(parseNiuVersionOutput('Niubash v1.6.0\nwinuxcmd 9.9.9'), '1.6.0')
  assert.equal(parseNiuVersionOutput('  Niubash 1.5.8\nwinuxcmd 1.2.9'), undefined)
  assert.equal(parseNiuVersionOutput('winuxcmd 1.2.9'), undefined)
})

test('parsePinnedVersionMetadata accepts only a single PE-style version token', () => {
  assert.equal(parsePinnedVersionMetadata('1.5.8\r\n'), '1.5.8')
  assert.equal(parsePinnedVersionMetadata(' v1.5.9 '), '1.5.9')
  assert.equal(parsePinnedVersionMetadata('1.5.8 extra'), undefined)
  assert.equal(parsePinnedVersionMetadata(''), undefined)
})

test('inspectCustomRuntime reports unrunnable for empty, missing and wrong-named paths without throwing', () => {
  clearCustomRuntimeProbeCache()
  const root = makeTempDir()
  try {
    assert.deepEqual(inspectCustomRuntime(''), { status: 'unrunnable' })
    assert.deepEqual(inspectCustomRuntime(join(root, 'missing', 'niu.exe')), { status: 'unrunnable' })
    const wrongName = join(root, 'other.exe')
    writeFileSync(wrongName, 'not an executable', 'utf8')
    assert.deepEqual(inspectCustomRuntime(wrongName), { status: 'unrunnable' })
  } finally {
    removeTempDir(root)
  }
})
