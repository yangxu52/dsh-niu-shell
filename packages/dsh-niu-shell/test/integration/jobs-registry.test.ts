import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { Context } from '@deepseek-ai/cordis'
import LocalJobRegistry from '@deepseek-ai/dsh-jobs-local'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import type { JobId } from '@deepseek-ai/dsh-jobs'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { afterAll, beforeAll, test } from 'vitest'
import { DEFAULT_CONFIG, MAX_TIMER_MS, type NiuConfig } from '@/config.js'
import type { NiuArgs } from '@/contracts.js'
import type { NiuRuntime } from '@/runtime/locate.js'
import { createManagedRuntime } from '@/runtime/managed.js'
import { executeNiu, type ExecuteNiuContext } from '@/tool/execute.js'
import type { NiuResult } from '@/contracts.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

const skip = process.env.DSH_NIU_IT !== '1'
let root: string
let runtime: NiuRuntime

beforeAll(() => {
  if (skip) return
  root = makeTempDir('dsh-niu-jobs-')
  const installed = createManagedRuntime().resolve()
  if (installed === undefined) throw new Error('Install the built-in niu runtime (plugin settings) before running DSH_NIU_IT tests')
  runtime = installed
})

afterAll(() => {
  if (!skip && root !== undefined) removeTempDir(root)
})

interface Harness {
  readonly registry: LocalJobRegistry
  readonly warnings: string[]
  readonly run: (input: NiuArgs, options?: { signal?: AbortSignal; config?: Partial<NiuConfig> }) => Promise<NiuResult>
  dispose(): Promise<void>
}

type SessionCaller = Parameters<LocalJobRegistry['get']>[1]

interface FakeOwner {
  readonly id: string
  readonly session: { readonly id: string; append(...args: unknown[]): void }
  readonly ctx: Context
}

function harness(ownerId?: string): Harness {
  const cordis = new Context()
  const registry = new LocalJobRegistry(cordis, LocalJobRegistry.Config({ pumpPollMs: 10 }))
  const detach = registry.attachController('jobs-registry-integration-test')
  const owner: FakeOwner | undefined = ownerId === undefined ? undefined : { id: ownerId, session: { id: ownerId, append: () => {} }, ctx: cordis.extend({}) }
  const undoAgents = owner === undefined ? undefined : cordis.provide('agents', { get: (id: string) => (id === owner.id ? owner : undefined) })
  const caller = owner?.id as SessionCaller
  const warnings: string[] = []
  const services = new Map<string, unknown>([
    ['jobs', registry],
    ['shellEnv', { collect: () => ({}) }],
    ['workingDirectory', { ensure: async () => root }],
  ])
  const ctx: ExecuteNiuContext = {
    get: (name) => services.get(name),
    logger: { warn: (message) => warnings.push(message) },
    workingDirectory: { ensure: async () => root },
  }
  const dispose = async (): Promise<void> => {
    detach()
    const live = registry.list(caller).filter((job) => job.status === 'running' || job.status === 'stopping')
    for (const job of live) {
      try {
        registry.kill(job.id, caller, 'test cleanup')
      } catch {
        // A job that settled concurrently is already on its way out.
      }
    }
    await Promise.all(live.map((job) => registry.wait(job.id, 5000, caller).catch(() => undefined)))
    for (const job of registry.list(caller)) {
      try {
        registry.remove(job.id, caller)
      } catch {
        // Removal is best-effort once every test assertion has finished.
      }
    }
    if (undoAgents !== undefined) await Promise.resolve(undoAgents())
  }
  return {
    registry,
    warnings,
    dispose,
    run: async (input, options = {}) => {
      const controller = new AbortController()
      const signal = options.signal ?? controller.signal
      const exec = {
        callId: 'call-jobs-it',
        rootCallId: 'root-jobs-it',
        name: 'niu',
        arguments: input,
        signal,
        ...(owner === undefined ? {} : { agent: { id: owner.id, session: owner.session } }),
      } as unknown as ToolRunContext
      return await executeNiu({ ctx, config: { ...DEFAULT_CONFIG, ...options.config }, runtime, support: undefined }, input, exec)
    },
  }
}

test('a foreground timeout is promoted to a real registry job and its output is pumped to completion', { skip, timeout: 30000 }, async () => {
  const h = harness()
  try {
    const result = await h.run(
      {
        description: 'Promote after timeout',
        command: `echo started; node -e "setTimeout(() => console.log('finished'), 800)"`,
        timeoutMs: 150,
      },
      { config: { maxTimeoutMs: 5000, terminateGraceMs: 500 } }
    )
    assert.equal(result.kind, 'promoted')
    if (result.kind !== 'promoted') throw new Error('expected a promoted result')
    assert.match(result.jobId, /^niu-/)
    assert.equal(result.timeoutMs, 150)
    assert.equal(result.cwd, process.cwd())
    const id = result.jobId as JobId

    const settled = await h.registry.wait(id, 8000)
    assert.equal(settled.status, 'completed', settled.detail)
    assert.equal(settled.exitCode, 0)
    assert.match(settled.detail ?? '', /exit code: 0/)

    const after = h.registry.read(id)
    const combined = `${result.output}\n${after.chunks.map((chunk) => chunk.text).join('')}`
    assert.match(combined, /started/)
    assert.match(combined, /finished/)
    h.registry.remove(id)
    assert.deepEqual(h.registry.list(), [])
  } finally {
    await h.dispose()
  }
})

test('a background job pumps output through the real registry and exposes its spill path', { skip, timeout: 30000 }, async () => {
  const h = harness()
  try {
    const result = await h.run(
      { description: 'Spill through pump', command: `node -e "process.stdout.write('a'.repeat(400))"`, run_in_background: true },
      { config: { outputTailBytes: 32, outputSpillBytes: 1024 } }
    )
    assert.equal(result.kind, 'background')
    if (result.kind !== 'background') throw new Error('expected a background result')
    assert.match(result.jobId, /^niu-/)
    const id = result.jobId as JobId

    const settled = await h.registry.wait(id, 8000)
    assert.equal(settled.status, 'completed', settled.detail)
    assert.equal(settled.exitCode, 0)
    assert.equal(settled.detail, 'exit code: 0')
    const spillPaths = settled.output.spillPaths ?? []
    assert.equal(spillPaths.length, 1)
    const spillPath = spillPaths[0]
    assert.ok(spillPath !== undefined && existsSync(spillPath), String(spillPath))
    assert.equal(readFileSync(spillPath, 'utf8'), 'a'.repeat(400))

    const read = h.registry.read(id)
    const text = read.chunks.map((chunk) => chunk.text).join('')
    assert.ok(text.endsWith('a'.repeat(32)), `unexpected retained tail length ${text.length}`)
    assert.ok(read.chunks.every((chunk) => chunk.channel === 'stdout'))
    h.registry.remove(id)
  } finally {
    await h.dispose()
  }
})

test('a running background job settles killed when stopped through the real registry', { skip, timeout: 30000 }, async () => {
  const h = harness()
  try {
    const result = await h.run({ description: 'Stop a running job', command: 'sleep 5', run_in_background: true })
    assert.equal(result.kind, 'background')
    if (result.kind !== 'background') throw new Error('expected a background result')
    const id = result.jobId as JobId
    assert.equal(h.registry.kill(id, undefined, 'test stop'), 'requested')
    const settled = await h.registry.wait(id, 8000)
    assert.equal(settled.status, 'killed', settled.detail)
    assert.match(settled.detail ?? '', /test stop/)
    assert.equal(settled.exitCode, undefined)
    h.registry.remove(id)
  } finally {
    await h.dispose()
  }
})

test('a background job that already finished keeps its result when a late kill is requested', { skip, timeout: 30000 }, async () => {
  const h = harness()
  try {
    const result = await h.run({ description: 'Finish before stop', command: 'echo done', run_in_background: true })
    assert.equal(result.kind, 'background')
    if (result.kind !== 'background') throw new Error('expected a background result')
    const id = result.jobId as JobId
    const settled = await h.registry.wait(id, 8000)
    assert.equal(settled.status, 'completed', settled.detail)
    assert.equal(h.registry.kill(id, undefined, 'too late'), 'already-finished')
    const projected = h.registry.get(id)
    assert.equal(projected.status, 'completed')
    assert.equal(projected.exitCode, 0)
    assert.equal(projected.detail, 'exit code: 0')
    h.registry.remove(id)
  } finally {
    await h.dispose()
  }
})

test('a short foreground call does not appear in the job registry or emit job events', { skip, timeout: 30000 }, async () => {
  const h = harness()
  try {
    const events: string[] = []
    const unsubscribe = h.registry.events.subscribe({ owners: 'all' }, (event) => events.push(event.type))
    const result = await h.run({ description: 'Quick foreground', command: 'echo quick', timeoutMs: 5000 })
    unsubscribe()
    assert.equal(result.kind, 'foreground')
    if (result.kind !== 'foreground') throw new Error('expected a foreground result')
    assert.equal(result.exitCode, 0)
    assert.equal(result.stdout.text, 'quick\n')
    assert.deepEqual(h.registry.list(), [])
    assert.deepEqual(events, [])
  } finally {
    await h.dispose()
  }
})

test('an owned background job is visible and controllable only through its own session', { skip, timeout: 30000 }, async () => {
  const h = harness('session-owned')
  try {
    const result = await h.run({ description: 'Owned job', command: 'sleep 5', run_in_background: true })
    assert.equal(result.kind, 'background')
    if (result.kind !== 'background') throw new Error('expected a background result')
    const id = result.jobId as JobId
    assert.deepEqual(h.registry.list(), [])
    assert.equal(h.registry.list('session-owned' as SessionCaller).length, 1)
    assert.equal(h.registry.get(id, 'session-owned' as SessionCaller).owner, 'session-owned')
    const foreign = (error: unknown) => (error as { code?: unknown }).code === 'JOB_FOREIGN_SESSION'
    assert.throws(() => h.registry.get(id), foreign)
    assert.throws(() => h.registry.get(id, 'foreign-session' as SessionCaller), foreign)
    assert.throws(() => h.registry.kill(id, 'foreign-session' as SessionCaller, 'steal'), foreign)
    assert.equal(h.registry.kill(id, 'session-owned' as SessionCaller, 'owner stop'), 'requested')
    const settled = await h.registry.wait(id, 8000, 'session-owned' as SessionCaller)
    assert.equal(settled.status, 'killed', settled.detail)
    assert.match(settled.detail ?? '', /owner stop/)
    h.registry.remove(id, 'session-owned' as SessionCaller)
    assert.deepEqual(h.registry.list('session-owned' as SessionCaller), [])
  } finally {
    await h.dispose()
  }
})

test('aborting a foreground call does not leave a registry job at default or maximum termination grace', { skip, timeout: 60000 }, async () => {
  for (const terminateGraceMs of [DEFAULT_CONFIG.terminateGraceMs, MAX_TIMER_MS]) {
    const h = harness()
    try {
      const controller = new AbortController()
      const pending = h.run(
        { description: 'Abort a job-backed foreground call', command: 'sleep 5', timeoutMs: 5000 },
        { signal: controller.signal, config: { terminateGraceMs } }
      )
      const timer = setTimeout(() => controller.abort(), 250)
      try {
        await assert.rejects(pending, (error: unknown) => error instanceof HarnessError && error.name === 'AbortError' && error.code === 'ABORTED')
      } finally {
        clearTimeout(timer)
      }
      assert.deepEqual(h.registry.list(), [], `registry retained a job for terminateGraceMs=${terminateGraceMs}`)
      assert.deepEqual(h.warnings, [], `unexpected cleanup warnings for terminateGraceMs=${terminateGraceMs}`)
    } finally {
      await h.dispose()
    }
  }
})
