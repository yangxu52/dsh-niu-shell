import type { JobId, JobOutcome, JobRegistry } from '@deepseek-ai/dsh-jobs'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { toolAborted, type ForegroundResult, type NiuArgs, type PromotedResult } from '../contracts.js'
import { renderJobRead, ringDelta } from './render.js'
import { foregroundFacts, jobDetailNote, runningSandboxFacts, sandboxStartupFailure, spawnFailureNote } from '../sandbox/outcome.js'
import type { SandboxContext } from '../sandbox/policy.js'
import { launchProcess, type LaunchSpec, type ProcessHandle } from '../process/launch.js'
import './kind.js'

export interface NiuJobAttachment {
  readonly id: JobId
  process(): ProcessHandle | undefined
  startError(): unknown
  stopped(): string | undefined
}

export interface NiuJobStartOptions {
  readonly launch?: (spec: LaunchSpec) => ProcessHandle
  readonly warn?: (message: string) => void
  /** Adopt a process already running outside the registry. */
  readonly existing?: ProcessHandle
}

export function startNiuJob(
  registry: JobRegistry,
  args: NiuArgs,
  exec: ToolRunContext,
  spec: LaunchSpec,
  sandbox: SandboxContext,
  options: NiuJobStartOptions = {}
): NiuJobAttachment {
  const launch = options.launch ?? launchProcess
  let proc: ProcessHandle | undefined
  let launchError: unknown
  let stopped: string | undefined
  let stoppedWhileRunning = false
  const idleRead = (from: number): { text: string; nextOffset: number; lossy: boolean } => ({
    text: '',
    nextOffset: from,
    lossy: false,
  })
  const noteOf = (produce: () => string): string => {
    try {
      return produce()
    } catch (error) {
      options.warn?.(`niu: sandbox note failed: ${String(error)}`)
      return ''
    }
  }

  const id = registry.start({
    kind: 'niu',
    label: args.command,
    toolCall: { callId: exec.callId, rootCallId: exec.rootCallId },
    ...(exec.agent === undefined ? {} : { owner: exec.agent.id }),
    output: [
      {
        channel: 'stdout',
        read: (from) => (proc === undefined ? idleRead(from) : proc.observed.stdout.readFrom(from)),
      },
      {
        channel: 'stderr',
        read: (from) => (proc === undefined ? idleRead(from) : proc.observed.stderr.readFrom(from)),
      },
    ],
    run: () => {
      let active: ProcessHandle
      if (options.existing !== undefined) {
        active = options.existing
        proc = active
      } else {
        try {
          active = launch(spec)
          proc = active
        } catch (error) {
          launchError = error
          return {
            cancel: () => {},
            done: Promise.resolve({
              status: 'failed' as const,
              detail: error instanceof Error ? error.message : String(error),
            }),
          }
        }
      }
      return {
        cancel: (reason?: string) => {
          stopped = reason ?? 'killed'
          if (active.child.exitCode === null && active.child.signalCode === null) stoppedWhileRunning = true
          active.kill(stopped)
        },
        done: (async (): Promise<JobOutcome> => {
          await active.done
          const spawnError = active.spawnError()
          if (spawnError !== undefined) {
            const failure = spawnError instanceof Error ? spawnError.message : String(spawnError)
            const note = noteOf(() => spawnFailureNote(spawnError, sandbox, spec.workdir))
            return { status: 'failed', detail: note === '' ? failure : `${failure}; ${note}` }
          }
          if (stoppedWhileRunning) {
            const signal = active.child.signalCode
            return {
              status: 'killed',
              detail: signal === null || signal === undefined ? 'killed before exit' : `signal: ${signal}`,
            }
          }
          const result = await active.result()
          const note = noteOf(() => jobDetailNote(result, sandbox))
          const withNote = (detail: string): string => (note === '' ? detail : `${detail}; ${note}`)
          if (result.exitCode !== null) {
            return { status: 'completed', detail: withNote(`exit code: ${result.exitCode}`), exitCode: result.exitCode }
          }
          if (result.signal !== null) return { status: 'failed', detail: withNote(`signal: ${result.signal}`) }
          return { status: 'failed', detail: withNote('process ended without an exit status') }
        })(),
      }
    },
  })
  return { id, process: () => proc, startError: () => launchError, stopped: () => stopped }
}

/**
 * Run a foreground command without registering a job up front. If it reaches
 * the timeout while still running, hand the existing process to the registry
 * so only genuinely long commands appear in the background job roster.
 */
export async function runForegroundNiuJob(
  registry: JobRegistry,
  args: NiuArgs,
  exec: ToolRunContext,
  spec: LaunchSpec,
  workdir: string,
  timeoutMs: number,
  sandbox: SandboxContext,
  startupFailure: (error: unknown) => Error,
  options: NiuJobStartOptions = {}
): Promise<ForegroundResult | PromotedResult> {
  const launch = options.launch ?? launchProcess
  const foregroundAbort = new AbortController()
  const onAbort = (): void => foregroundAbort.abort(exec.signal.reason)
  if (exec.signal.aborted) onAbort()
  else exec.signal.addEventListener('abort', onAbort, { once: true })
  const releaseAbort = (): void => {
    exec.signal.removeEventListener('abort', onAbort)
  }
  const foregroundFrom = async (result: Awaited<ReturnType<ProcessHandle['result']>>): Promise<ForegroundResult> => {
    if (exec.signal.aborted || result.aborted) throw toolAborted()
    const settled = foregroundFacts(result, sandbox.wrap, sandbox.policy, sandbox.support)
    return {
      kind: 'foreground',
      cwd: workdir,
      timeoutMs,
      ...settled.result,
      ...(settled.sandbox === undefined ? {} : { sandbox: settled.sandbox }),
    }
  }

  let proc: ProcessHandle
  try {
    proc = launch({ ...spec, timeoutMs: 0, signal: foregroundAbort.signal })
  } catch (error) {
    releaseAbort()
    throw sandboxStartupFailure(error, sandbox, workdir) ?? startupFailure(error)
  }

  let timer: NodeJS.Timeout | undefined
  const timedOut = new Promise<{ readonly kind: 'timeout' }>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'timeout' }), timeoutMs)
    timer.unref?.()
  })
  const resultOutcome = proc.result().then(
    (result) => ({ kind: 'result' as const, result }),
    (error: unknown) => ({ kind: 'error' as const, error })
  )
  let outcome: Awaited<typeof resultOutcome> | { readonly kind: 'timeout' } = await Promise.race([resultOutcome, timedOut])
  if (timer !== undefined) clearTimeout(timer)

  if (outcome.kind === 'timeout' && !exec.signal.aborted) {
    // A process that settled in the same tick as the timer still counts as a
    // foreground completion. Only result() can tell: child.exitCode is set on
    // `exit`, while result() waits for `close`, which a descendant holding the
    // inherited stdio pipes open can postpone indefinitely.
    const late = await Promise.race([resultOutcome, Promise.resolve<undefined>(undefined)])
    if (late !== undefined) outcome = late
  }

  if (outcome.kind === 'error') {
    releaseAbort()
    throw sandboxStartupFailure(outcome.error, sandbox, workdir) ?? startupFailure(outcome.error)
  }
  if (outcome.kind === 'result') {
    releaseAbort()
    return await foregroundFrom(outcome.result)
  }
  if (exec.signal.aborted) {
    releaseAbort()
    await proc.result().catch(() => undefined)
    throw toolAborted()
  }

  let attached: NiuJobAttachment
  try {
    attached = startNiuJob(registry, args, exec, spec, sandbox, { ...options, existing: proc })
  } catch (error) {
    options.warn?.(`niu: job registration refused on timeout, running in the foreground with the timeout kill instead: ${String(error)}`)
    releaseAbort()
    proc.kill(`timed out after ${timeoutMs}ms`)
    let result
    try {
      result = await proc.result()
    } catch (waitError) {
      throw sandboxStartupFailure(waitError, sandbox, workdir) ?? startupFailure(waitError)
    }
    if (exec.signal.aborted || result.aborted) throw toolAborted()
    const settled = foregroundFacts({ ...result, timedOut: true }, sandbox.wrap, sandbox.policy, sandbox.support)
    return {
      kind: 'foreground',
      cwd: workdir,
      timeoutMs,
      ...settled.result,
      ...(settled.sandbox === undefined ? {} : { sandbox: settled.sandbox }),
    }
  }
  // The process now belongs to the job registry; later tool-call cancellation
  // must not bypass job ownership and kill a promoted background job.
  releaseAbort()

  const owner = exec.agent?.id
  const read = registry.read(attached.id, owner)
  const stderr = read.chunks
    .filter((chunk) => chunk.channel === 'stderr')
    .map((chunk) => chunk.text)
    .join('')
  let note = ''
  try {
    const facts = runningSandboxFacts(stderr, sandbox)
    if (facts !== undefined && sandbox.support !== undefined) note = sandbox.support.notes(facts).join('\n')
  } catch {
    // A sandbox note must never hide the promoted job's output.
  }
  return {
    kind: 'promoted',
    cwd: workdir,
    jobId: attached.id,
    timeoutMs,
    output: renderJobRead(ringDelta(read.chunks), read.lossy, read.job.output.spillPaths ?? [], note === '' ? [] : [note]),
  }
}
