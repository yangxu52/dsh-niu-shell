import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { buildEnv } from '@/process/environment.js'
import { launchProcess } from '@/process/launch.js'
import type { LaunchSpec, ProcessHandle } from '@/process/launch.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

function launchNode(workdir: string, script: string, overrides: Partial<Omit<LaunchSpec, 'program' | 'args' | 'workdir'>> = {}): ProcessHandle {
  return launchProcess({
    program: process.execPath,
    args: ['-e', script],
    workdir,
    env: buildEnv(),
    ...overrides,
  })
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function waitForExit(pid: number, timeoutMs = 3000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return !isAlive(pid)
}

test('launchProcess captures UTF-8 stdout and stderr and propagates exit codes', async () => {
  const root = makeTempDir()
  try {
    const handle = launchNode(root, 'process.stdout.write("中文OK"); process.stderr.write("oops"); process.exit(7)')
    const result = await handle.result()
    assert.equal(result.exitCode, 7)
    assert.equal(result.signal, null)
    assert.equal(result.timedOut, false)
    assert.equal(result.aborted, false)
    assert.equal(result.stdout.text, '中文OK')
    assert.equal(result.stderr.text, 'oops')
    assert.equal(result.stdout.truncated, false)

    const ok = await launchNode(root, 'process.stdout.write("ok")').result()
    assert.equal(ok.exitCode, 0)
    assert.equal(ok.stdout.text, 'ok')
    assert.equal(ok.stderr.text, '')
  } finally {
    removeTempDir(root)
  }
})

test('launchProcess uses workdir as the child working directory', async () => {
  const root = makeTempDir()
  const childDir = join(root, 'child-dir')
  try {
    mkdirSync(childDir)
    const result = await launchNode(childDir, 'process.stdout.write(process.cwd())').result()
    assert.equal(result.exitCode, 0)
    assert.equal(result.stdout.text, childDir)
  } finally {
    removeTempDir(root)
  }
})

test('launchProcess rejects an unusable workdir before starting the executable', () => {
  const root = makeTempDir()
  try {
    assert.throws(() => launchNode(join(root, 'missing'), 'process.stdout.write("unreachable")'), /working directory does not exist/)
  } finally {
    removeTempDir(root)
  }
})

test('launchProcess reports an executable spawn failure with its errno', async () => {
  const root = makeTempDir()
  try {
    const handle = launchProcess({
      program: join(root, 'missing-niu.exe'),
      args: [],
      workdir: root,
      env: buildEnv(),
      terminateGraceMs: 50,
    })
    await assert.rejects(handle.result(), (error: NodeJS.ErrnoException) => error.code === 'ENOENT')
    const spawnError = handle.spawnError()
    assert.ok(spawnError !== undefined)
    assert.equal((spawnError as NodeJS.ErrnoException).code, 'ENOENT')
  } finally {
    removeTempDir(root)
  }
})

test('launchProcess times out, kills the process tree and has no surviving grandchild', async () => {
  const root = makeTempDir()
  const script = [
    "const { spawn } = require('node:child_process')",
    "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'inherit' })",
    'process.stdout.write(String(child.pid))',
    'setInterval(() => {}, 1000)',
  ].join('; ')
  let handle: ProcessHandle | undefined
  let grandchildPid: number | undefined
  try {
    handle = launchNode(root, script, { timeoutMs: 300, terminateGraceMs: 200 })
    const parentPid = handle.child.pid
    assert.ok(parentPid !== undefined)
    const result = await handle.result()
    assert.equal(result.timedOut, true)
    assert.equal(result.aborted, false)
    assert.equal(handle.wasKilled(), true)
    assert.match(handle.killReason() ?? '', /^timed out after 300ms$/)
    assert.notEqual(result.exitCode, 0)
    grandchildPid = Number(result.stdout.text.trim())
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 0, `unexpected grandchild pid: ${result.stdout.text}`)
    assert.equal(await waitForExit(parentPid), true, 'parent process should be gone')
    assert.equal(await waitForExit(grandchildPid), true, 'grandchild process should be gone')
  } finally {
    if (grandchildPid !== undefined && isAlive(grandchildPid)) {
      try {
        process.kill(grandchildPid, 'SIGKILL')
      } catch {
        // Best-effort cleanup for a failed assertion.
      }
    }
    if (handle !== undefined && isAlive(handle.child.pid ?? -1)) {
      handle.kill('test cleanup')
      await handle.done
    }
    removeTempDir(root)
  }
})

test('launchProcess aborts on AbortSignal and reports aborted', async () => {
  const root = makeTempDir()
  const controller = new AbortController()
  let handle: ProcessHandle | undefined
  try {
    handle = launchNode(root, 'setInterval(() => {}, 1000)', {
      signal: controller.signal,
      terminateGraceMs: 100,
    })
    setTimeout(() => controller.abort(), 80)
    const result = await handle.result()
    assert.equal(result.aborted, true)
    assert.equal(result.timedOut, false)
    assert.equal(handle.killReason(), 'tool call aborted')
  } finally {
    if (handle !== undefined && handle.child.pid !== undefined) await waitForExit(handle.child.pid)
    removeTempDir(root)
  }
})

test('launchProcess truncates large stdout and keeps the complete bytes in a spill file', async () => {
  const root = makeTempDir()
  let spillPath: string | undefined
  try {
    const handle = launchNode(root, 'process.stdout.write("x".repeat(2000))', {
      outputTailBytes: 100,
      outputSpillBytes: 4096,
    })
    const result = await handle.result()
    assert.equal(result.exitCode, 0)
    assert.equal(result.stdout.truncated, true)
    assert.ok(result.stdout.text.length >= 100 && result.stdout.text.length < 2000)
    assert.equal(result.stdout.text, 'x'.repeat(result.stdout.text.length))
    spillPath = result.stdout.spillPath
    assert.ok(spillPath !== undefined)
    assert.equal(existsSync(spillPath), true)
    assert.equal(readFileSync(spillPath, 'utf8'), 'x'.repeat(2000))
  } finally {
    if (spillPath !== undefined) rmSync(spillPath, { force: true })
    removeTempDir(root)
  }
})

test('incremental observed reads keep UTF-8 text intact across arbitrary byte chunks beyond the tail window', { timeout: 20000 }, async () => {
  const root = makeTempDir()
  const unit = '中文😀'
  const repeat = 8000
  const expected = unit.repeat(repeat)
  const script = [
    `const bytes = Buffer.from('${unit}'.repeat(${repeat}), 'utf8')`,
    'let i = 0',
    'const timer = setInterval(() => {',
    '  const start = i * 997',
    '  if (start >= bytes.length) { clearInterval(timer); return }',
    '  process.stdout.write(bytes.subarray(start, start + 997))',
    '  i += 1',
    '}, 10)',
  ].join('\n')
  try {
    const handle = launchNode(root, script, { outputTailBytes: 64000, outputSpillBytes: 1024 * 1024 })
    let offset = 0
    let text = ''
    const deadline = Date.now() + 15000
    while (text.length < expected.length && Date.now() < deadline) {
      const read = handle.observed.stdout.readFrom(offset)
      if (read.text.length > 0 || read.nextOffset > offset) {
        text += read.text
        offset = read.nextOffset
      }
      await new Promise((resolve) => setTimeout(resolve, 2))
    }
    for (;;) {
      const read = handle.observed.stdout.readFrom(offset)
      if (read.text.length === 0 && read.nextOffset === offset) break
      text += read.text
      offset = read.nextOffset
    }
    const result = await handle.result()
    assert.equal(result.exitCode, 0)
    assert.equal(text, expected)
    assert.equal(text.includes('\ufffd'), false)
    const finalTail = result.stdout.text.replace(/^\ufffd+/, '')
    assert.ok(finalTail.length > 0)
    assert.ok(expected.endsWith(finalTail))
    assert.equal(finalTail.includes('\ufffd'), false)
  } finally {
    removeTempDir(root)
  }
})
