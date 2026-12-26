import assert from 'node:assert/strict'
import { test } from 'vitest'
import type { JobRegistry } from '@deepseek-ai/dsh-jobs'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { runForegroundNiuJob, startNiuJob } from '@/jobs/background.js'
import { buildEnv } from '@/process/environment.js'
import type { LaunchSpec, ProcessHandle } from '@/process/launch.js'
import type { SandboxContext } from '@/sandbox/policy.js'
import type { NiuArgs } from '@/contracts.js'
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

interface ControlledHandle {
  readonly handle: ProcessHandle
  release(): void
  readonly killReasons: string[]
}

/** A launch handle whose exit status is fixed and whose settlement is released by the test. */
function controlledHandle(exit: { readonly exitCode: number | null; readonly signal: NodeJS.Signals | null }): ControlledHandle {
  let release!: () => void
  const done = new Promise<void>((resolve) => {
    release = resolve
  })
  const killReasons: string[] = []
  let killed = false
  const empty = { text: '', truncated: false }
  const handle: ProcessHandle = {
    child: { exitCode: exit.exitCode, signalCode: exit.signal } as unknown as ProcessHandle['child'],
    done,
    observed: {
      stdout: { readFrom: (from: number) => ({ text: '', nextOffset: from, lossy: false }) },
      stderr: { readFrom: (from: number) => ({ text: '', nextOffset: from, lossy: false }) },
    },
    wasKilled: () => killed,
    spawnError: () => undefined,
    kill: (reason: string) => {
      killed = true
      killReasons.push(reason)
    },
    result: async () => {
      await done
      return {
        exitCode: exit.exitCode,
        signal: exit.signal,
        timedOut: false,
        aborted: false,
        stdout: empty,
        stderr: empty,
      }
    },
  }
  return { handle, release: () => release(), killReasons }
}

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

test('job exit before close is reported as completed despite a late cancel', async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  const controlled = controlledHandle({ exitCode: 0, signal: null })
  const exec = makeExec(new AbortController().signal)
  try {
    const attached = startNiuJob(registry, args, exec, specFor(root, 'ignored'), sandbox, { launch: () => controlled.handle })
    assert.equal(registry.kill(attached.id, undefined, 'late stop'), 'requested')
    controlled.release()
    const view = await registry.wait(attached.id, 3000)
    assert.equal(view.status, 'completed')
    assert.equal(view.detail, 'exit code: 0')
    assert.equal(view.exitCode, 0)
    assert.deepEqual(controlled.killReasons, ['late stop'])
  } finally {
    removeTempDir(root)
  }
})

test('signal-terminated job does not report exit code 0', async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  const controlled = controlledHandle({ exitCode: null, signal: 'SIGTERM' })
  const exec = makeExec(new AbortController().signal)
  try {
    const attached = startNiuJob(registry, args, exec, specFor(root, 'ignored'), sandbox, { launch: () => controlled.handle })
    controlled.release()
    const view = await registry.wait(attached.id, 3000)
    assert.equal(view.status, 'failed')
    assert.equal(view.detail, 'signal: SIGTERM')
    assert.equal(view.exitCode, undefined)
  } finally {
    removeTempDir(root)
  }
})

test('job ending without an exit status or signal is reported as failed without an exit code', async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  const controlled = controlledHandle({ exitCode: null, signal: null })
  const exec = makeExec(new AbortController().signal)
  try {
    const attached = startNiuJob(registry, args, exec, specFor(root, 'ignored'), sandbox, { launch: () => controlled.handle })
    controlled.release()
    const view = await registry.wait(attached.id, 3000)
    assert.equal(view.status, 'failed')
    assert.equal(view.detail, 'process ended without an exit status')
    assert.equal(view.exitCode, undefined)
  } finally {
    removeTempDir(root)
  }
})

test('runForegroundNiuJob keeps a fast command out of the registry', async () => {
  const root = makeTempDir()
  const controlled = controlledHandle({ exitCode: 0, signal: null })
  controlled.release()
  let starts = 0
  const registry = {
    start: () => {
      starts += 1
      throw new Error('short foreground calls must not register a job')
    },
  } as unknown as JobRegistry
  try {
    const result = await runForegroundNiuJob(
      registry,
      args,
      makeExec(new AbortController().signal),
      specFor(root, 'ignored'),
      root,
      5000,
      sandbox,
      startupFailure,
      { launch: () => controlled.handle }
    )
    assert.equal(starts, 0)
    assert.equal(result.kind, 'foreground')
    if (result.kind === 'foreground') {
      assert.equal(result.exitCode, 0)
      assert.equal(result.timedOut, false)
    }
  } finally {
    removeTempDir(root)
  }
})

test('runForegroundNiuJob promotes an exited child whose stdio pipes are still held open at the timeout', async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  const controlled = controlledHandle({ exitCode: 0, signal: null })
  try {
    const result = await runForegroundNiuJob(
      registry,
      args,
      makeExec(new AbortController().signal),
      specFor(root, 'ignored'),
      root,
      20,
      sandbox,
      startupFailure,
      { launch: () => controlled.handle }
    )
    assert.equal(result.kind, 'promoted')
    if (result.kind === 'promoted') assert.match(String(result.jobId), /^niu-/)
    assert.equal(fake.size, 1)
  } finally {
    removeTempDir(root)
  }
})

test('runForegroundNiuJob kills the process when job registration is refused at timeout', async () => {
  const root = makeTempDir()
  let release!: () => void
  const done = new Promise<void>((resolve) => {
    release = resolve
  })
  const killReasons: string[] = []
  const empty = { text: '', truncated: false }
  const handle: ProcessHandle = {
    child: { exitCode: null, signalCode: null } as unknown as ProcessHandle['child'],
    done,
    observed: {
      stdout: { readFrom: (from: number) => ({ text: '', nextOffset: from, lossy: false }) },
      stderr: { readFrom: (from: number) => ({ text: '', nextOffset: from, lossy: false }) },
    },
    wasKilled: () => killReasons.length > 0,
    spawnError: () => undefined,
    kill: (reason: string) => {
      killReasons.push(reason)
      release()
    },
    result: async () => {
      await done
      return { exitCode: null, signal: 'SIGTERM', timedOut: false, aborted: false, stdout: empty, stderr: empty }
    },
  }
  const warnings: string[] = []
  const registry = {
    start: () => {
      throw new Error('registry closed')
    },
  } as unknown as JobRegistry
  try {
    const result = await runForegroundNiuJob(
      registry,
      args,
      makeExec(new AbortController().signal),
      specFor(root, 'ignored'),
      root,
      20,
      sandbox,
      startupFailure,
      { launch: () => handle, warn: (message) => warnings.push(message) }
    )
    assert.equal(result.kind, 'foreground')
    if (result.kind === 'foreground') {
      assert.equal(result.timedOut, true)
      assert.equal(result.signal, 'SIGTERM')
    }
    assert.deepEqual(killReasons, ['timed out after 20ms'])
    assert.ok(
      warnings.some((line) => line.includes('job registration refused on timeout') && line.includes('registry closed')),
      warnings.join('\n')
    )
  } finally {
    removeTempDir(root)
  }
})
