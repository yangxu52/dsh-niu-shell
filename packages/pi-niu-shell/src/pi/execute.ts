import type { NiuConfig } from '../core/config-defaults.js'
import type { ForegroundResult } from '../core/contracts.js'
import { commandLineProblem } from '../core/process/command-line.js'
import { buildEnv } from '../core/process/environment.js'
import { launchProcess, type LaunchSpec } from '../core/process/launch.js'
import { resolveWorkdir, workdirProblem } from '../core/process/workdir.js'
import type { NiuRuntime } from '../core/runtime/locate.js'
import { validateArgs } from './args.js'
import { describeStartupError } from './errors.js'

export interface ExecuteNiuContext {
  readonly cwd: string
  readonly signal?: AbortSignal
}

export interface ExecuteNiuOptions {
  readonly config: NiuConfig
  readonly runtime: NiuRuntime
}

function toolAborted(): Error {
  const error = new Error('tool call aborted')
  error.name = 'AbortError'
  return error
}

export async function executeNiu(options: ExecuteNiuOptions, rawArgs: unknown, context: ExecuteNiuContext): Promise<ForegroundResult> {
  const { config, runtime } = options
  validateArgs(rawArgs)
  const args = rawArgs
  const signal = context.signal

  if (signal?.aborted) throw toolAborted()

  const workdir = resolveWorkdir(args.workdir, context.cwd)
  const wdProblem = workdirProblem(workdir)
  if (wdProblem !== undefined) throw new Error(wdProblem)

  const argv = { program: runtime.executable, args: ['-c', args.command] }
  const lineProblem = commandLineProblem(argv)
  if (lineProblem !== undefined) throw new Error(lineProblem)

  const timeoutMs = Math.min(args.timeoutMs ?? config.defaultTimeoutMs, config.maxTimeoutMs)
  const baseSpec: LaunchSpec = {
    program: argv.program,
    args: argv.args,
    workdir,
    env: buildEnv(),
    outputTailBytes: config.outputTailBytes,
    outputSpillBytes: config.outputSpillBytes,
    terminateGraceMs: config.terminateGraceMs,
  }

  let proc
  try {
    proc = launchProcess({ ...baseSpec, timeoutMs, ...(signal === undefined ? {} : { signal }) })
  } catch (error) {
    throw describeStartupError(error, runtime.executable)
  }

  let result
  try {
    result = await proc.result()
  } catch (error) {
    throw describeStartupError(error, runtime.executable)
  }

  if (signal?.aborted || result.aborted) throw toolAborted()

  return {
    kind: 'foreground',
    cwd: workdir,
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    aborted: result.aborted,
    timeoutMs,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}
