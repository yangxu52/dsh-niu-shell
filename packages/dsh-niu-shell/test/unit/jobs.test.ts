import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'vitest'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import type { JobId, JobRegistry, JobSpec } from '@deepseek-ai/dsh-jobs'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import * as sandboxModule from '@deepseek-ai/dsh-sandbox'
import { startNiuJob, waitNiuJob } from '@/jobs/background.js'
import { buildEnv } from '@/process/environment.js'
import type { LaunchSpec, ProcessHandle } from '@/process/launch.js'
import type { SandboxContext } from '@/sandbox/policy.js'
import type { NiuArgs } from '@/contracts.js'
import { MAX_TIMER_MS } from '@/config-defaults.js'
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

test('promoted result carries sandbox notes and escalation hint', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const registry = asRegistry(fake)
  let attached: ReturnType<typeof startNiuJob> | undefined
  const seen: unknown[] = []
  const confined: SandboxContext = {
    wrap: {
      argv: ['runner.exe', '--', 'C:\\niu.exe', '-c', 'test'],
      enforcement: 'partial',
      denialSignatures: ['EACCES'],
      runnerFailureRules: [],
    },
    policy: { mode: 'workspace-write', workspaceRoot: root },
    support: {
      h: sandboxModule,
      available: true,
      escalationModes: ['workspace-write', 'danger-full-access'],
      notes: (facts) => {
        seen.push(facts)
        return facts.denied ? [`[sandbox: file access denied under ${facts.mode} mode]`, '[sandbox escalation hint: command]'] : []
      },
    },
  }
  try {
    const exec = makeExec(new AbortController().signal)
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)'), confined)
    const jobId = attached.id
    fake.read = () => ({
      chunks: [
        { at: 0, channel: 'stdout', text: 'early\n' },
        { at: 6, channel: 'stderr', text: 'Access is denied (EACCES)' },
      ],
      lossy: false,
      job: fake.get(jobId),
    })
    const result = await waitNiuJob(registry, attached, exec, root, 80, confined, startupFailure)
    assert.equal(result.kind, 'promoted')
    if (result.kind === 'promoted') {
      assert.equal(
        result.output,
        'early\n[stderr]\nAccess is denied (EACCES)\n[sandbox: file access denied under workspace-write mode]\n[sandbox escalation hint: command]'
      )
    }
    assert.deepEqual(seen, [{ mode: 'workspace-write', enforcement: 'partial', denied: true }])
    fake.kill(jobId, undefined, 'test finished')
    await registry.wait(jobId, 5000)
    registry.remove(jobId)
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

test('waitNiuJob clamps its post-abort settlement wait to the host timer limit', { timeout: 15000 }, async () => {
  for (const graceMs of [MAX_TIMER_MS - 1000, MAX_TIMER_MS - 999, MAX_TIMER_MS]) {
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
      attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)', { terminateGraceMs: graceMs }), sandbox)
      const waiting = waitNiuJob(registry, attached, exec, root, 5000, sandbox, startupFailure, graceMs)
      await assert.rejects(waiting, (error: unknown) => error instanceof HarnessError && error.name === 'AbortError' && error.code === 'ABORTED')
      assert.equal(kills, 1)
      assert.deepEqual(waits, [5000, MAX_TIMER_MS])
      assert.equal(fake.size, 0)
    } finally {
      clearTimeout(timer)
      await cleanup(attached?.process())
      removeTempDir(root)
    }
  }
})

test('waitNiuJob logs a cleanup failure after abort without masking ABORTED', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const warnings: string[] = []
  let kills = 0
  let waits = 0
  const registry = {
    start: (spec: JobSpec) => fake.start(spec),
    kill: () => {
      kills += 1
      return 'requested' as const
    },
    wait: (_id: JobId, _timeoutMs: number, _owner?: unknown, signal?: AbortSignal) => {
      waits += 1
      if (waits === 1) {
        return new Promise<never>((_resolve, reject) => {
          if (signal?.aborted) {
            reject(new Error('aborted'))
            return
          }
          signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
        })
      }
      return Promise.reject(new Error('cleanup boom'))
    },
  } as unknown as JobRegistry
  let attached
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 60)
  try {
    const exec = makeExec(controller.signal)
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)'), sandbox)
    await assert.rejects(
      waitNiuJob(registry, attached, exec, root, 5000, sandbox, startupFailure, 150, (message) => warnings.push(message)),
      (error: unknown) => error instanceof HarnessError && error.name === 'AbortError' && error.code === 'ABORTED'
    )
    assert.equal(kills, 1)
    assert.equal(waits, 2)
    assert.ok(
      warnings.some((line) => line.includes('job cleanup after abort failed') && line.includes('cleanup boom')),
      warnings.join('\n')
    )
  } finally {
    clearTimeout(timer)
    await cleanup(attached?.process())
    removeTempDir(root)
  }
})

test('waitNiuJob treats an abort delivered after the registry wait resolves as cancelled', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = new FakeJobs()
  const controller = new AbortController()
  let kills = 0
  let waits = 0
  const registry = {
    start: (spec: JobSpec) => fake.start(spec),
    kill: (id: JobId, owner?: unknown, reason?: string) => {
      kills += 1
      return fake.kill(id, owner, reason)
    },
    wait: (id: JobId, timeoutMs: number, owner?: unknown) => {
      waits += 1
      if (waits === 1) {
        controller.abort()
        return Promise.resolve(fake.get(id))
      }
      return fake.wait(id, timeoutMs, owner)
    },
    read: (id: JobId) => fake.read(id),
    remove: (id: JobId) => fake.remove(id),
  } as unknown as JobRegistry
  let attached
  try {
    const exec = makeExec(controller.signal)
    attached = startNiuJob(registry, args, exec, specFor(root, 'setInterval(() => {}, 1000)'), sandbox)
    await assert.rejects(
      waitNiuJob(registry, attached, exec, root, 5000, sandbox, startupFailure, 150),
      (error: unknown) => error instanceof HarnessError && error.name === 'AbortError' && error.code === 'ABORTED'
    )
    assert.equal(kills, 1)
    assert.equal(waits, 2)
    assert.equal(attached.stopped(), 'tool call aborted')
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
