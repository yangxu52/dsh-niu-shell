import assert from 'node:assert/strict'
import { test, vi } from 'vitest'
import type { JobRegistry } from '@deepseek-ai/dsh-jobs'
import { ToolArgsError, ToolContextUnavailableError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { DEFAULT_CONFIG } from '@/config.js'
import type { ProcessHandle, ProcessResult } from '@/process/launch.js'
import type { NiuRuntime } from '@/runtime/locate.js'
import { executeNiu, type ExecuteNiuContext } from '@/tool/execute.js'

const launchState = vi.hoisted(() => ({
  specs: [] as Array<{
    readonly program: string
    readonly args: readonly string[]
    readonly workdir: string
    readonly timeoutMs?: number
    readonly signal?: AbortSignal
    readonly terminateGraceMs?: number
  }>,
}))

vi.mock('@/process/launch.js', () => ({
  launchProcess: (spec: (typeof launchState.specs)[number]) => {
    launchState.specs.push(spec)
    const result: ProcessResult = {
      exitCode: 0,
      signal: null,
      timedOut: false,
      aborted: false,
      stdout: { text: 'ok', truncated: false },
      stderr: { text: '', truncated: false },
    }
    const handle = {
      child: { exitCode: 0, signalCode: null },
      done: Promise.resolve(),
      observed: {
        stdout: { readFrom: (from: number) => ({ text: '', nextOffset: from, lossy: false }) },
        stderr: { readFrom: (from: number) => ({ text: '', nextOffset: from, lossy: false }) },
      },
      wasKilled: () => false,
      spawnError: () => undefined,
      kill: () => {},
      result: async () => result,
    } as unknown as ProcessHandle
    return handle
  },
}))

const runtime: NiuRuntime = { executable: 'C:\\niu\\niu.exe', origin: 'config' }

function context(extraServices: Record<string, unknown> = {}, warnings: string[] = []): ExecuteNiuContext {
  const services = new Map<string, unknown>([['shellEnv', { collect: () => ({}) }], ...Object.entries(extraServices)])
  return {
    get: (name: string) => services.get(name),
    logger: { warn: (message: string) => warnings.push(message) },
    workingDirectory: { ensure: async () => process.cwd() },
  }
}

function exec(signal = new AbortController().signal): ToolRunContext {
  return { callId: 'call-1', rootCallId: 'root-1', signal } as unknown as ToolRunContext
}

test('executeNiu rejects an argv that exceeds the command-line budget after quoting', async () => {
  const command = '"'.repeat(32000)
  await assert.rejects(
    executeNiu({ ctx: context(), config: DEFAULT_CONFIG, runtime, support: undefined }, { description: 'Too many quotes', command }, exec()),
    (error: unknown) => error instanceof ToolArgsError && /Command line too long/.test(error.message)
  )
})

test('run_in_background=true is rejected with ToolArgsError when disabled', async () => {
  await assert.rejects(
    executeNiu(
      { ctx: context(), config: { ...DEFAULT_CONFIG, enableRunInBackground: false }, runtime, support: undefined },
      { description: 'Run in the background', command: 'echo hi', run_in_background: true },
      exec()
    ),
    (error: unknown) => error instanceof ToolArgsError && /run_in_background is disabled for this deployment/.test(error.message)
  )
})

test('unadvertised escalation fields are rejected with ToolArgsError', async () => {
  const fields = [{ sandbox_permissions: 'workspace-write', justification: 'Need writes' }, { justification: '   ' }, { justification: '' }]
  for (const extra of fields) {
    await assert.rejects(
      executeNiu({ ctx: context(), config: DEFAULT_CONFIG, runtime, support: undefined }, { description: 'Escalate', command: 'echo hi', ...extra }, exec()),
      (error: unknown) => error instanceof ToolArgsError && /not available in this composition/.test(error.message)
    )
  }
})

test('executeNiu applies the configured default timeout, clamps explicit values and preserves in-range values', async () => {
  launchState.specs.length = 0
  const config = { ...DEFAULT_CONFIG, defaultTimeoutMs: 1200, maxTimeoutMs: 5000 }
  const options = { ctx: context(), config, runtime, support: undefined }
  const byDefault = await executeNiu(options, { description: 'Default', command: 'echo default' }, exec())
  const overCap = await executeNiu(options, { description: 'Over cap', command: 'echo over', timeoutMs: 9000 }, exec())
  const inRange = await executeNiu(options, { description: 'In range', command: 'echo in-range', timeoutMs: 700 }, exec())

  assert.deepEqual(
    launchState.specs.map((spec) => spec.timeoutMs),
    [1200, 5000, 700]
  )
  assert.equal(byDefault.kind, 'foreground')
  if (byDefault.kind === 'foreground') assert.equal(byDefault.timeoutMs, 1200)
  if (overCap.kind === 'foreground') assert.equal(overCap.timeoutMs, 5000)
  if (inRange.kind === 'foreground') assert.equal(inRange.timeoutMs, 700)
  assert.deepEqual(launchState.specs[0]?.args, ['-c', 'echo default'])
  assert.equal(launchState.specs[0]?.program, runtime.executable)
})

test('invalid timeoutMs is rejected before any process launch', async () => {
  launchState.specs.length = 0
  await assert.rejects(
    executeNiu(
      { ctx: context(), config: DEFAULT_CONFIG, runtime, support: undefined },
      { description: 'Bad timeout', command: 'echo hi', timeoutMs: 0 },
      exec()
    ),
    (error: unknown) => error instanceof ToolArgsError && /invalid timeoutMs: expected a positive integer/.test(error.message)
  )
  assert.equal(launchState.specs.length, 0)
})

test('run_in_background=true without a job registry fails with ToolContextUnavailableError', async () => {
  launchState.specs.length = 0
  await assert.rejects(
    executeNiu(
      { ctx: context(), config: DEFAULT_CONFIG, runtime, support: undefined },
      { description: 'Background', command: 'echo hi', run_in_background: true },
      exec()
    ),
    (error: unknown) => error instanceof ToolContextUnavailableError && /background jobs unavailable/.test(error.message)
  )
  assert.equal(launchState.specs.length, 0)
})

test('a refused job registration falls back to a foreground process with a timeout kill', async () => {
  launchState.specs.length = 0
  const warnings: string[] = []
  let starts = 0
  const jobs = {
    start: () => {
      starts += 1
      throw new Error('registry closed')
    },
  } as unknown as JobRegistry
  const result = await executeNiu(
    { ctx: context({ jobs }, warnings), config: DEFAULT_CONFIG, runtime, support: undefined },
    { description: 'Fallback', command: 'echo fallback', timeoutMs: 800 },
    exec()
  )
  assert.equal(starts, 1)
  assert.equal(result.kind, 'foreground')
  if (result.kind === 'foreground') {
    assert.equal(result.timeoutMs, 800)
    assert.equal(result.exitCode, 0)
  }
  assert.equal(launchState.specs.length, 1)
  assert.equal(launchState.specs[0]?.timeoutMs, 800)
  assert.ok(launchState.specs[0]?.signal instanceof AbortSignal)
  assert.ok(
    warnings.some((line) => line.includes('job registration refused') && line.includes('registry closed')),
    warnings.join('\n')
  )
})
