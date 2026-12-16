import type { JobRegistry } from '@deepseek-ai/dsh-jobs'
import { ToolArgsError, ToolContextUnavailableError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { canPromoteOnTimeout, type NiuConfig } from '../config.js'
import { startNiuJob, waitNiuJob } from '../jobs/background.js'
import { commandLineProblem } from '../process/command-line.js'
import { buildEnv } from '../process/environment.js'
import { launchProcess, type LaunchSpec, type ProcessHandle } from '../process/launch.js'
import { resolveWorkdir, workdirProblem, type WorkingDirectoryService } from '../process/workdir.js'
import type { NiuRuntime } from '../runtime/locate.js'
import { approveRequestedMode } from '../sandbox/approval.js'
import { foregroundFacts, sandboxStartupFailure } from '../sandbox/outcome.js'
import { confineArgv, standingPolicy, type ContextLike, type SandboxSupport } from '../sandbox/policy.js'
import { toolAborted } from '../contracts.js'
import { describeStartupError } from './errors.js'
import { validateArgs } from './params.js'
import type { NiuResultValue } from './schema.js'

export interface ExecuteNiuContext extends ContextLike {
  readonly logger?: { warn?(message: string): void }
  readonly workingDirectory: WorkingDirectoryService
}

export interface ExecuteNiuOptions {
  readonly ctx: ExecuteNiuContext
  readonly config: NiuConfig
  readonly runtime: NiuRuntime
  readonly support: SandboxSupport | undefined
}

interface ShellEnvService {
  collect(exec: ToolRunContext): NodeJS.ProcessEnv | undefined
}

function errorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown; name?: unknown }
    if (typeof record.code === 'string') return record.code
    if (typeof record.name === 'string') return record.name
  }
  return 'Error'
}

export async function executeNiu(options: ExecuteNiuOptions, rawArgs: unknown, exec: ToolRunContext): Promise<NiuResultValue> {
  const { ctx, config, runtime, support } = options
  validateArgs(rawArgs)
  const args = rawArgs
  const jobs = ctx.get('jobs') as JobRegistry | undefined

  if (args.run_in_background === true) {
    if (!config.enableRunInBackground) {
      throw new ToolArgsError(['run_in_background is disabled for this deployment (enableRunInBackground: false)'])
    }
    if (jobs === undefined) {
      throw new ToolContextUnavailableError('background jobs unavailable: load @deepseek-ai/dsh-jobs and @deepseek-ai/dsh-tool-jobs')
    }
  }
  const escalationAdvertised = (support?.escalationModes.length ?? 0) > 0
  if (!escalationAdvertised && (args.sandbox_permissions !== undefined || args.justification !== undefined)) {
    throw new ToolArgsError(['sandbox_permissions and justification are not available in this composition (no sandboxing executor to escalate)'])
  }

  const standing = standingPolicy(ctx, exec.agent)
  if (exec.signal.aborted) throw toolAborted()
  const sessionCwd = exec.agent === undefined ? process.cwd() : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
  const workdir = resolveWorkdir(args.workdir, sessionCwd)
  const wdProblem = workdirProblem(workdir)
  if (wdProblem !== undefined) throw new ToolArgsError([wdProblem])

  const warnSandboxFailure = (stage: string, mode: string | undefined, error: unknown): void => {
    ctx.logger?.warn?.(`niu: ${stage} failed (mode: ${mode ?? 'none'}, code: ${errorCode(error)}, callId: ${exec.callId ?? 'unknown'})`)
  }
  let approved
  try {
    approved = await approveRequestedMode(ctx, exec, args, standing, support)
  } catch (error) {
    warnSandboxFailure('escalation approval', standing?.mode, error)
    throw error
  }
  const policy = approved === undefined ? standing : standing === undefined ? undefined : { ...standing, mode: approved }
  let wrap
  try {
    wrap = await confineArgv(ctx, policy, [runtime.executable, '-c', args.command], exec.signal, support)
  } catch (error) {
    warnSandboxFailure('sandbox confine', policy?.mode, error)
    throw error
  }

  let command: { program: string; args: string[] }
  if (wrap === undefined) {
    command = { program: runtime.executable, args: ['-c', args.command] }
  } else {
    const [program, ...rest] = wrap.argv
    if (program === undefined) throw new Error('niu: the sandbox returned an empty argv')
    command = { program, args: rest }
  }
  const lineProblem = commandLineProblem(command)
  if (lineProblem !== undefined) throw new ToolArgsError([lineProblem])

  const timeoutMs = Math.min(args.timeoutMs ?? config.defaultTimeoutMs, config.maxTimeoutMs)
  const sandbox = { wrap, policy, support }
  const shellEnv = (ctx.get('shellEnv') as ShellEnvService | undefined)?.collect(exec)
  const baseSpec = {
    program: command.program,
    args: command.args,
    workdir,
    env: buildEnv(shellEnv),
    outputTailBytes: config.outputTailBytes,
    outputSpillBytes: config.outputSpillBytes,
    terminateGraceMs: config.terminateGraceMs,
  } satisfies LaunchSpec
  const jobOptions = { warn: (message: string): void => ctx.logger?.warn?.(message) }

  if (args.run_in_background === true) {
    if (exec.signal.aborted) throw toolAborted()
    if (jobs === undefined) {
      throw new ToolContextUnavailableError('background jobs unavailable: load @deepseek-ai/dsh-jobs and @deepseek-ai/dsh-tool-jobs')
    }
    const started = startNiuJob(jobs, args, exec, { ...baseSpec, timeoutMs: 0 }, sandbox, jobOptions)
    return { kind: 'background', jobId: started.id, cwd: workdir }
  }

  if (jobs !== undefined && canPromoteOnTimeout(config, true)) {
    let attached
    try {
      attached = startNiuJob(jobs, args, exec, { ...baseSpec, timeoutMs: 0 }, sandbox, jobOptions)
    } catch (error) {
      ctx.logger?.warn?.(`niu: job registration refused, running in the foreground with the timeout kill instead: ${String(error)}`)
    }
    if (attached !== undefined) {
      return waitNiuJob(
        jobs,
        attached,
        exec,
        workdir,
        timeoutMs,
        sandbox,
        (error) => describeStartupError(error, runtime.executable),
        config.terminateGraceMs,
        jobOptions.warn
      )
    }
  }

  let proc: ProcessHandle
  try {
    proc = launchProcess({ ...baseSpec, timeoutMs, signal: exec.signal })
  } catch (error) {
    throw sandboxStartupFailure(error, sandbox, workdir) ?? describeStartupError(error, runtime.executable)
  }
  let result
  try {
    result = await proc.result()
  } catch (error) {
    throw sandboxStartupFailure(error, sandbox, workdir) ?? describeStartupError(error, runtime.executable)
  }
  if (exec.signal.aborted || result.aborted) throw toolAborted()
  const settled = foregroundFacts(result, wrap, policy, support)
  return {
    kind: 'foreground',
    cwd: workdir,
    timeoutMs,
    ...settled.result,
    ...(settled.sandbox === undefined ? {} : { sandbox: settled.sandbox }),
  }
}
