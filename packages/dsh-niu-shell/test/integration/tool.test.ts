import assert from 'node:assert/strict'
import { readFileSync, rmSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, test } from 'vitest'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { JobId } from '@deepseek-ai/dsh-jobs'
import { DEFAULT_CONFIG, type NiuConfig } from '@/config.js'
import type { NiuRuntime } from '@/runtime/locate.js'
import { createManagedRuntime } from '@/runtime/managed.js'
import { executeNiu, type ExecuteNiuContext } from '@/tool/execute.js'
import type { NiuArgs } from '@/contracts.js'
import { renderForegroundResult } from '@/tool/render.js'
import type { NiuResult } from '@/contracts.js'
import { FakeJobs } from '../helpers/fake-jobs.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

const skip = process.env.DSH_NIU_IT !== '1'
let root: string
let runtime: NiuRuntime

beforeAll(() => {
  if (skip) return
  root = makeTempDir('dsh-niu-it-')
  const installed = createManagedRuntime().resolve()
  if (installed === undefined) throw new Error('Install the built-in niu runtime (plugin settings) before running DSH_NIU_IT tests')
  runtime = installed
})

afterAll(() => {
  if (!skip && root !== undefined) removeTempDir(root)
})

interface Harness {
  readonly run: (input: NiuArgs, options?: { signal?: AbortSignal; config?: Partial<NiuConfig> }) => Promise<NiuResult>
  readonly warnings: string[]
}

function harness(jobs?: FakeJobs): Harness {
  const warnings: string[] = []
  const services = new Map<string, unknown>([
    ['shellEnv', { collect: () => ({}) }],
    ['workingDirectory', { ensure: async () => root }],
  ])
  if (jobs !== undefined) services.set('jobs', jobs)
  const ctx: ExecuteNiuContext = {
    get: (name) => services.get(name),
    logger: { warn: (message) => warnings.push(message) },
    workingDirectory: { ensure: async () => root },
  }
  return {
    warnings,
    run: async (input, options = {}) => {
      const controller = new AbortController()
      const signal = options.signal ?? controller.signal
      const exec = {
        callId: 'call-it',
        rootCallId: 'root-it',
        name: 'niu',
        arguments: input,
        signal,
        agent: { id: 'session-it', session: { id: 'session-it' } },
      } as unknown as ToolRunContext
      return await executeNiu({ ctx, config: { ...DEFAULT_CONFIG, ...options.config }, runtime, support: undefined }, input, exec)
    },
  }
}

function foregroundOf(result: NiuResult) {
  assert.equal(result.kind, 'foreground')
  if (result.kind !== 'foreground') throw new Error('unreachable')
  return result
}

test('niu runs echo hi, propagates exit 7 and decodes UTF-8 output', { skip, timeout: 30000 }, async () => {
  const h = harness()
  const hi = foregroundOf(await h.run({ description: 'Say hi', command: 'echo hi' }))
  assert.equal(hi.exitCode, 0)
  assert.equal(hi.signal, null)
  assert.equal(hi.timedOut, false)
  assert.equal(hi.stdout.text, 'hi\n')
  assert.equal(hi.stderr.text, '')

  const seven = foregroundOf(await h.run({ description: 'Exit 7', command: 'exit 7' }))
  assert.equal(seven.exitCode, 7)
  assert.equal(seven.stdout.text, '')
  assert.equal(renderForegroundResult(seven), '(no output)\n[exit code: 7]')

  const chinese = foregroundOf(await h.run({ description: 'Chinese output', command: 'echo 中文OK' }))
  assert.equal(chinese.exitCode, 0)
  assert.equal(chinese.stdout.text, '中文OK\n')
})

test('niu runs the pnpm .cmd shim without cmd /c', { skip, timeout: 60000 }, async (t) => {
  const result = foregroundOf(await harness().run({ description: 'pnpm version', command: 'pnpm --version', timeoutMs: 60000 }))
  assert.equal(result.exitCode, 0, result.stderr.text)
  assert.match(result.stdout.text, /\d+\.\d+\.\d+/)
  await t.annotate(`pnpm --version => ${result.stdout.text.trim()}`, 'info')
})

test('quotes, dollar signs and backslashes reach niu argv verbatim', { skip, timeout: 30000 }, async () => {
  const command = String.raw`printf '%s' 'a'\''b "q" $HOME \backslash'`
  const expected = String.raw`a'b "q" $HOME \backslash`
  const result = foregroundOf(await harness().run({ description: 'Quoting', command }))
  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout.text, expected)
  assert.equal(result.stderr.text, '')
})

test('workdir is resolved against the session working directory and pwd reflects it', { skip, timeout: 30000 }, async () => {
  const sub = join(root, 'sub-dir')
  mkdirSync(sub, { recursive: true })
  const result = foregroundOf(await harness().run({ description: 'pwd', command: 'pwd', workdir: 'sub-dir' }))
  assert.equal(result.exitCode, 0)
  assert.equal(result.cwd, sub)
  assert.ok(result.stdout.text.trim().endsWith('/sub-dir'), result.stdout.text)
})

test('timeoutMs kills a foreground niu process when no job registry is composed', { skip, timeout: 30000 }, async () => {
  const result = foregroundOf(await harness().run({ description: 'Sleep', command: 'sleep 5', timeoutMs: 100 }))
  assert.equal(result.timedOut, true)
  assert.equal(result.aborted, false)
  assert.notEqual(result.exitCode, 0)
  assert.match(renderForegroundResult(result), /\[timed out after 100ms\]/)
})

test('aborting a foreground niu call rejects it as aborted', { skip, timeout: 30000 }, async () => {
  const controller = new AbortController()
  const running = harness().run({ description: 'Sleep', command: 'sleep 5' }, { signal: controller.signal })
  setTimeout(() => controller.abort(), 100)
  await assert.rejects(
    running,
    (error: unknown) =>
      error instanceof Error && error.name === 'AbortError' && error.message === 'tool call aborted' && (error as { code?: unknown }).code === 'ABORTED'
  )
})

test('output over the in-memory tail is truncated and fully spilled', { skip, timeout: 30000 }, async () => {
  const result = foregroundOf(
    await harness().run({
      description: 'Large output',
      command: `node -e "process.stdout.write('x'.repeat(1100000))"`,
    })
  )
  const spillPath = result.stdout.spillPath
  try {
    assert.equal(result.exitCode, 0)
    assert.equal(result.stdout.truncated, true)
    assert.ok(spillPath !== undefined)
    assert.ok(result.stdout.text.length < 1100000)
    const full = readFileSync(spillPath, 'utf8')
    assert.equal(full.length, 1100000)
    assert.equal(full, 'x'.repeat(1100000))
    assert.match(renderForegroundResult(result), /\[output truncated; full output: .*\]/)
  } finally {
    if (spillPath !== undefined) rmSync(spillPath, { force: true })
  }
})

test('a capped spill keeps only the configured prefix and is reported as partial', { skip, timeout: 30000 }, async () => {
  const result = foregroundOf(
    await harness().run(
      { description: 'Capped output', command: `node -e "process.stdout.write('x'.repeat(500))"` },
      { config: { outputTailBytes: 16, outputSpillBytes: 100 } }
    )
  )
  const spillPath = result.stdout.spillPath
  try {
    assert.equal(result.exitCode, 0)
    assert.equal(result.stdout.truncated, true)
    assert.equal(result.stdout.spillTruncated, true)
    assert.equal(result.stdout.spillBytes, 100)
    assert.ok(spillPath !== undefined)
    assert.equal(readFileSync(spillPath, 'utf8'), 'x'.repeat(100))
    assert.match(renderForegroundResult(result), /\[output truncated; saved first 100 bytes to: .+\]/)
  } finally {
    if (spillPath !== undefined) rmSync(spillPath, { force: true })
  }
})

test('background jobs and timeout promotion work through the real niu process', { skip, timeout: 30000 }, async () => {
  const jobs = new FakeJobs()
  const h = harness(jobs)
  const background = await h.run({ description: 'Background', command: 'sleep 1; echo bg-ok', run_in_background: true })
  assert.equal(background.kind, 'background')
  if (background.kind === 'background') {
    const jobId = background.jobId as JobId
    const view = await jobs.wait(jobId, 5000)
    assert.equal(view.status, 'completed')
    assert.equal(view.detail, 'exit code: 0')
    jobs.remove(jobId)
  }
  assert.equal(jobs.size, 0)

  const promoted = await h.run({ description: 'Promote', command: 'sleep 5', timeoutMs: 100 })
  assert.equal(promoted.kind, 'promoted')
  if (promoted.kind === 'promoted') {
    const jobId = promoted.jobId as JobId
    const after = foregroundOf(await h.run({ description: 'Still works', command: 'echo after-promote' }))
    assert.equal(after.exitCode, 0)
    assert.equal(after.stdout.text, 'after-promote\n')
    jobs.kill(jobId, undefined, 'test finished')
    const view = await jobs.wait(jobId, 5000)
    assert.equal(view.status, 'killed')
    jobs.remove(jobId)
  }
  assert.equal(jobs.size, 0)
})

test('promoteOnTimeout=false kills a timed-out foreground command even when jobs exist', { skip, timeout: 30000 }, async () => {
  const jobs = new FakeJobs()
  const h = harness(jobs)
  const result = foregroundOf(await h.run({ description: 'No promote', command: 'sleep 5', timeoutMs: 100 }, { config: { promoteOnTimeout: false } }))
  assert.equal(result.timedOut, true)
  assert.equal(result.aborted, false)
  assert.notEqual(result.exitCode, 0)
  assert.equal(jobs.size, 0)
  assert.match(renderForegroundResult(result), /\[timed out after 100ms\]/)
})

test('enableRunInBackground=false kills on timeout instead of promoting', { skip, timeout: 30000 }, async () => {
  const jobs = new FakeJobs()
  const h = harness(jobs)
  const result = foregroundOf(
    await h.run({ description: 'No background', command: 'sleep 5', timeoutMs: 100 }, { config: { enableRunInBackground: false, promoteOnTimeout: true } })
  )
  assert.equal(result.kind, 'foreground')
  assert.equal(result.timedOut, true)
  assert.equal(result.aborted, false)
  assert.equal(jobs.size, 0)
  assert.match(renderForegroundResult(result), /\[timed out after 100ms\]/)
})

test('aborting a foreground command with jobs available cleans up without registering a job', { skip, timeout: 30000 }, async () => {
  const jobs = new FakeJobs()
  const h = harness(jobs)
  const controller = new AbortController()
  const running = h.run({ description: 'Abort with jobs', command: 'sleep 5' }, { signal: controller.signal })
  setTimeout(() => controller.abort(), 100)
  await assert.rejects(
    running,
    (error: unknown) =>
      error instanceof Error && error.name === 'AbortError' && error.message === 'tool call aborted' && (error as { code?: unknown }).code === 'ABORTED'
  )
  assert.equal(jobs.size, 0)
})
