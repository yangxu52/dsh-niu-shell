import type { JobId, JobOutcome, JobRegistry, JobView } from '@deepseek-ai/dsh-jobs'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { MAX_TIMER_MS } from '../config-defaults.js'
import { toolAborted, type ForegroundResult, type NiuArgs, type PromotedResult } from '../contracts.js'
import { renderJobRead, ringDelta } from './render.js'
import { foregroundFacts, jobDetailNote, runningSandboxFacts, sandboxStartupFailure, spawnFailureNote } from '../sandbox/outcome.js'
import type { SandboxContext } from '../sandbox/policy.js'
import { launchProcess, type LaunchSpec, type ProcessHandle } from '../process/launch.js'
import { DEFAULT_TERMINATE_GRACE_MS } from '../process/terminate-tree.js'
import './kind.js'

const STOP_WAIT_HEADROOM_MS = 1000

export interface NiuJobAttachment {
  readonly id: JobId
  process(): ProcessHandle | undefined
  startError(): unknown
  stopped(): string | undefined
}

export interface NiuJobStartOptions {
  readonly launch?: (spec: LaunchSpec) => ProcessHandle
  readonly warn?: (message: string) => void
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
      try {
        proc = launch(spec)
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
      const active = proc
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

export async function waitNiuJob(
  registry: JobRegistry,
  attached: NiuJobAttachment,
  exec: ToolRunContext,
  workdir: string,
  timeoutMs: number,
  sandbox: SandboxContext,
  startupFailure: (error: unknown) => Error,
  terminateGraceMs: number = DEFAULT_TERMINATE_GRACE_MS,
  warn?: (message: string) => void
): Promise<ForegroundResult | PromotedResult> {
  const owner = exec.agent?.id
  const stop = async (reason: string): Promise<JobView> => {
    registry.kill(attached.id, owner, reason)
    const settleWaitMs = Math.min(Math.max(0, terminateGraceMs) + STOP_WAIT_HEADROOM_MS, MAX_TIMER_MS)
    const settled = await registry.wait(attached.id, settleWaitMs, owner)
    if (settled.status !== 'running' && settled.status !== 'stopping') registry.remove(attached.id, owner)
    return settled
  }
  const abortAfterWait = async (): Promise<never> => {
    try {
      await stop('tool call aborted')
    } catch (error) {
      warn?.(`niu: job cleanup after abort failed: ${String(error)}`)
    }
    throw toolAborted()
  }

  let view: JobView
  try {
    view = await registry.wait(attached.id, timeoutMs, owner, exec.signal)
  } catch (error) {
    if (!exec.signal.aborted) throw error
    return await abortAfterWait()
  }
  if (exec.signal.aborted) return await abortAfterWait()

  if (view.status === 'running' || view.status === 'stopping') {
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

  registry.remove(attached.id, owner)
  const proc = attached.process()
  if (proc === undefined) {
    const cause = attached.startError() ?? new Error(view.detail ?? 'niu job failed before the process started')
    throw sandboxStartupFailure(cause, sandbox, workdir) ?? startupFailure(cause)
  }
  let result
  try {
    result = await proc.result()
  } catch (error) {
    throw sandboxStartupFailure(error, sandbox, workdir) ?? startupFailure(error)
  }
  if (exec.signal.aborted || result.aborted) throw toolAborted()
  const settled = foregroundFacts(result, sandbox.wrap, sandbox.policy, sandbox.support)
  const stopped = attached.stopped()
  return {
    kind: 'foreground',
    cwd: workdir,
    timeoutMs,
    ...settled.result,
    ...(stopped === undefined ? {} : { stopped }),
    ...(settled.sandbox === undefined ? {} : { sandbox: settled.sandbox }),
  }
}
