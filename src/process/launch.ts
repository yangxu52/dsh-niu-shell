import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_OUTPUT_SPILL_BYTES, DEFAULT_OUTPUT_TAIL_BYTES, OutputStreamBuffer, type OutputRead, type OutputTail } from './output.js'
import { DEFAULT_TERMINATE_GRACE_MS, createTreeTerminator, type TreeTerminator } from './terminate-tree.js'
import { workdirProblem } from './workdir.js'

export interface LaunchSpec {
  readonly program: string
  readonly args: readonly string[]
  readonly workdir: string
  readonly env: NodeJS.ProcessEnv
  readonly timeoutMs?: number
  readonly signal?: AbortSignal
  readonly outputTailBytes?: number
  readonly outputSpillBytes?: number
  readonly terminateGraceMs?: number
}

export interface ProcessResult {
  readonly exitCode: number | null
  readonly signal: NodeJS.Signals | null
  readonly timedOut: boolean
  readonly aborted: boolean
  readonly stdout: OutputTail
  readonly stderr: OutputTail
}

export interface ProcessHandle {
  readonly child: ChildProcess
  readonly done: Promise<void>
  readonly observed: {
    readonly stdout: { readFrom(fromByte: number): OutputRead }
    readonly stderr: { readFrom(fromByte: number): OutputRead }
  }
  wasKilled(): boolean
  killReason(): string | undefined
  spawnError(): Error | undefined
  kill(reason: string): void
  result(): Promise<ProcessResult>
}

interface LaunchState {
  exitCode: number | null
  signal: NodeJS.Signals | null
  timedOut: boolean
  aborted: boolean
  spawnError: Error | undefined
  closed: boolean
}

export function launchProcess(spec: LaunchSpec): ProcessHandle {
  const problem = workdirProblem(spec.workdir)
  if (problem !== undefined) throw new Error(problem)

  const timeoutMs = spec.timeoutMs ?? 0
  const outputTailBytes = spec.outputTailBytes ?? DEFAULT_OUTPUT_TAIL_BYTES
  const outputSpillBytes = spec.outputSpillBytes ?? DEFAULT_OUTPUT_SPILL_BYTES
  const graceMs = spec.terminateGraceMs ?? DEFAULT_TERMINATE_GRACE_MS
  const tag = randomBytes(6).toString('hex')
  const stdout = new OutputStreamBuffer({
    tailBytes: outputTailBytes,
    spillBytes: outputSpillBytes,
    spillPath: join(tmpdir(), `dsh-niu-shell-${tag}-stdout.txt`),
  })
  const stderr = new OutputStreamBuffer({
    tailBytes: outputTailBytes,
    spillBytes: outputSpillBytes,
    spillPath: join(tmpdir(), `dsh-niu-shell-${tag}-stderr.txt`),
  })

  const state: LaunchState = {
    exitCode: null,
    signal: null,
    timedOut: false,
    aborted: false,
    spawnError: undefined,
    closed: false,
  }

  const child = spawn(spec.program, [...spec.args], {
    cwd: spec.workdir,
    env: spec.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  if (child.stdout === null || child.stderr === null) {
    child.kill()
    throw new Error('failed to open child output pipes')
  }

  let deadlineTimer: NodeJS.Timeout | undefined
  let onAbort: (() => void) | undefined
  let terminator: TreeTerminator | undefined
  let resolveDone!: () => void
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve
  })

  const settle = (): void => {
    if (state.closed) return
    state.closed = true
    if (deadlineTimer !== undefined) {
      clearTimeout(deadlineTimer)
      deadlineTimer = undefined
    }
    terminator?.dispose()
    if (spec.signal !== undefined && onAbort !== undefined) spec.signal.removeEventListener('abort', onAbort)
    stdout.close()
    stderr.close()
    resolveDone()
  }

  child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk))
  child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk))
  child.on('error', (error) => {
    if (state.spawnError === undefined) state.spawnError = error
    settle()
  })
  child.on('exit', (code, signal) => {
    state.exitCode = code
    state.signal = signal
  })
  child.on('close', settle)

  terminator = createTreeTerminator({ child, graceMs, onGrace: settle })
  const activeTerminator = terminator

  if (timeoutMs > 0) {
    deadlineTimer = setTimeout(() => {
      if (state.closed) return
      state.timedOut = true
      activeTerminator.kill(`timed out after ${timeoutMs}ms`)
    }, timeoutMs)
    deadlineTimer.unref?.()
  }

  if (spec.signal !== undefined) {
    const signal = spec.signal
    if (signal.aborted) {
      state.aborted = true
      activeTerminator.kill('tool call aborted')
    } else {
      onAbort = (): void => {
        state.aborted = true
        activeTerminator.kill('tool call aborted')
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
  }

  return {
    child,
    done,
    observed: {
      stdout: { readFrom: (fromByte) => stdout.readFrom(fromByte) },
      stderr: { readFrom: (fromByte) => stderr.readFrom(fromByte) },
    },
    wasKilled: () => activeTerminator.wasKilled(),
    killReason: () => activeTerminator.killReason(),
    spawnError: () => state.spawnError,
    kill: (reason) => activeTerminator.kill(reason),
    result: async () => {
      await done
      if (state.spawnError !== undefined) throw state.spawnError
      return {
        exitCode: state.exitCode,
        signal: state.signal,
        timedOut: state.timedOut,
        aborted: state.aborted,
        stdout: stdout.tail(),
        stderr: stderr.tail(),
      }
    },
  }
}
