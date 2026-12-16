import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'vitest'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import type { JobId, JobRegistry, JobSpec } from '@deepseek-ai/dsh-jobs'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { startNiuJob, waitNiuJob } from '@/jobs/background.js'
import { buildEnv } from '@/process/environment.js'
import type { LaunchSpec, ProcessHandle } from '@/process/launch.js'
import type { SandboxContext } from '@/sandbox/policy.js'
import type { NiuArgs } from '@/tool/params.js'
import { FakeJobs } from '../helpers/fake-jobs.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

const args: NiuArgs = { description: 'Test command', command: 'node -e test' }
const sandbox: SandboxContext = { wrap: undefined, policy: undefined, support: undefined }

function asRegistry(fake: FakeJobs): JobRegistry {
  return fake as unknown as JobRegistry
}

function makeExec(signal: AbortSignal): ToolRunContext {
  return { callId: 'call-1', rootCallId: 'root-1', signal } as unknown as ToolRunContext
}

function specFor(workdir: string, script: string, overrides: Partial<LaunchSpec> = {}): LaunchSpec {
  return {
    program: process.execPath,
    args: ['-e', script],
    workdir,
    env: buildEnv(),
    outputTailBytes: 4096,
    outputSpillBytes: 1024 * 1024,
    terminateGraceMs: 300,
    ...overrides,
  }
}

function startupFailure(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

async function cleanup(handle: ProcessHandle | undefined): Promise<void> {
  if (handle === undefined) return
  if (handle.child.exitCode === null && handle.child.signalCode === null) {
    handle.kill('test cleanup')
    await handle.done.catch(() => {})
  }
  const deadline = Date.now() + 5000
  while (handle.child.exitCode === null && handle.child.signalCode === null && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

test('waitNiuJob resolves a settled foreground job with its result and removes the job record', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  let attached
  try {
    const exec = makeExec(new AbortController().signal)
    attached = startNiuJob(registry, args, exec, specFor(root, "process.stdout.write('bg-ok'); process.stderr.write('bg-err'); process.exitCode = 3"), sandbox)
    assert.match(String(attached.id), /^niu-/)
    const result = await waitNiuJob(registry, attached, exec, root, 3000, sandbox, startupFailure)
    assert.equal(result.kind, 'foreground')
    if (result.kind === 'foreground') {
      assert.equal(result.exitCode, 3)
      assert.equal(result.signal, null)
      assert.equal(result.timedOut, false)
      assert.equal(result.aborted, false)
      assert.equal(result.cwd, root)
      assert.equal(result.timeoutMs, 3000)
      assert.equal(result.stdout.text, 'bg-ok')
      assert.equal(result.stderr.text, 'bg-err')
    }
    assert.equal(fake.size, 0)
  } finally {
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})

test('waitNiuJob promotes a running job when its wait expires without killing it', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  let attached
  try {
    const exec = makeExec(new AbortController().signal)
    attached = startNiuJob(
      registry,
      args,
      exec,
      specFor(root, "process.stdout.write('early'); setTimeout(() => { process.stdout.write('late') }, 800)"),
      sandbox
    )
    const result = await waitNiuJob(registry, attached, exec, root, 80, sandbox, startupFailure)
    assert.equal(result.kind, 'promoted')
    if (result.kind === 'promoted') {
      assert.equal(result.jobId, attached.id)
      assert.equal(result.cwd, root)
      assert.equal(result.timeoutMs, 80)
    }
    const before = fake.get(attached.id)
    assert.ok(before.status === 'running' || before.status === 'stopping')
    assert.equal(attached.stopped(), undefined)

    const settled = await registry.wait(attached.id, 5000)
    assert.equal(settled.status, 'completed')
    assert.equal(settled.detail, 'exit code: 0')
    registry.remove(attached.id)
    assert.equal(fake.size, 0)
  } finally {
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})

test('waitNiuJob kills the job on caller abort, removes its record and throws AbortError', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  let attached
  let timer: NodeJS.Timeout | undefined
  try {
    const controller = new AbortController()
    const exec = makeExec(controller.signal)
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)'), sandbox)
    const waiting = waitNiuJob(registry, attached, exec, root, 5000, sandbox, startupFailure)
    timer = setTimeout(() => controller.abort(), 100)
    await assert.rejects(
      waiting,
      (error: unknown) => error instanceof HarnessError && error.name === 'AbortError' && error.message === 'tool call aborted' && error.code === 'ABORTED'
    )
    assert.equal(fake.size, 0)
    const handle = attached.process()
    assert.ok(handle !== undefined)
    const result = await handle.result()
    assert.equal(result.aborted, false)
    assert.equal(result.timedOut, false)
    assert.equal(handle.wasKilled(), true)
    assert.equal(attached.stopped(), 'tool call aborted')
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})

test('a running niu job can be cancelled through its hook and settles as killed', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  let attached
  try {
    const exec = makeExec(new AbortController().signal)
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)'), sandbox)
    assert.equal(fake.get(attached.id).status, 'running')
    assert.equal(registry.kill(attached.id, undefined, 'stop it'), 'requested')
    const view = await registry.wait(attached.id, 5000)
    assert.equal(view.status, 'killed')
    assert.equal(attached.stopped(), 'stop it')
    assert.equal(attached.process()?.wasKilled(), true)
    fake.remove(attached.id)
    assert.equal(fake.size, 0)
  } finally {
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})

test('waitNiuJob preserves the original start failure for a missing workdir', async () => {
  const root = makeTempDir()
  const missing = join(root, 'does-not-exist')
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  const exec = makeExec(new AbortController().signal)
  try {
    const attached = startNiuJob(registry, args, exec, specFor(missing, 'echo hi'), sandbox)
    const original = attached.startError()
    assert.ok(original instanceof Error)
    assert.match(original.message, /working directory does not exist/)
    assert.equal(attached.process(), undefined)
    await assert.rejects(waitNiuJob(registry, attached, exec, missing, 3000, sandbox, startupFailure), (error: unknown) => error === original)
    assert.equal(fake.size, 0)
  } finally {
    removeTempDir(root)
  }
})

test('waitNiuJob rethrows a registry wait failure when the caller did not abort', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const failure = new Error('registry unavailable')
  const registry = {
    start: (spec: JobSpec) => fake.start(spec),
    wait: () => Promise.reject(failure),
    kill: () => 'requested' as const,
  } as unknown as JobRegistry
  const exec = makeExec(new AbortController().signal)
  let attached
  try {
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)'), sandbox)
    await assert.rejects(waitNiuJob(registry, attached, exec, root, 3000, sandbox, startupFailure), (error: unknown) => error === failure)
    assert.equal(attached.stopped(), undefined)
  } finally {
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})

test('waitNiuJob bounds its post-abort settlement wait by the terminate grace', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const waits: number[] = []
  let kills = 0
  const registry = {
    start: (spec: JobSpec) => fake.start(spec),
    kill: (id: JobId, owner?: unknown, reason?: string) => {
      kills += 1
      return fake.kill(id, owner, reason)
    },
    wait: (id: JobId, timeoutMs: number, owner?: unknown, signal?: AbortSignal) => {
      waits.push(timeoutMs)
      return fake.wait(id, timeoutMs, owner, signal)
    },
    read: (id: JobId) => fake.read(id),
    remove: (id: JobId) => fake.remove(id),
  } as unknown as JobRegistry
  let attached
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60)
  try {
    const exec = makeExec(controller.signal)
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)', { terminateGraceMs: 150 }), sandbox)
    const waiting = waitNiuJob(registry, attached, exec, root, 5000, sandbox, startupFailure, 250)
    await assert.rejects(waiting, (error: unknown) => error instanceof HarnessError && error.name === 'AbortError' && error.code === 'ABORTED')
    assert.equal(kills, 1)
    assert.deepEqual(waits, [5000, 1250])
    assert.equal(fake.size, 0)
  } finally {
    clearTimeout(timer)
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})
