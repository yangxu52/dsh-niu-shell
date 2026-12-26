import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { DEFAULT_CONFIG } from '@/core/config-defaults.js'
import { executeNiu } from '@/pi/execute.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

const executable = process.env.PI_NIU_RUNTIME ?? join(process.env.LOCALAPPDATA ?? '', 'pi-niu-shell', 'versions', '1.5.8', 'niu.exe')
const itIf = process.env.PI_NIU_IT === '1' && existsSync(executable) ? test : test.skip
const runtime = { executable, origin: 'config' as const }
const options = { config: DEFAULT_CONFIG, runtime }
const cwd = process.cwd()

itIf('runs echo through the real niu.exe', async () => {
  const result = await executeNiu(options, { description: 'Say hi', command: 'echo hi' }, { cwd })
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout.text.trim(), 'hi')
})

itIf('reports non-zero exits as normal foreground results', async () => {
  const result = await executeNiu(options, { description: 'Fail', command: 'echo out; echo err >&2; exit 3' }, { cwd })
  assert.equal(result.exitCode, 3)
  assert.equal(result.stdout.text.trim(), 'out')
  assert.equal(result.stderr.text.trim(), 'err')
})

itIf('resolves workdir and kills on timeout', async () => {
  const dir = makeTempDir()
  try {
    writeFileSync(join(dir, 'hello.txt'), 'hello', 'utf8')
    const result = await executeNiu(options, { description: 'Read file', command: 'cat hello.txt' }, { cwd: dir })
    assert.equal(result.stdout.text.trim(), 'hello')

    const timed = await executeNiu(options, { description: 'Wait', command: 'while true; do :; done', timeoutMs: 50 }, { cwd })
    assert.equal(timed.timedOut, true)
  } finally {
    removeTempDir(dir)
  }
})
