import { statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

export interface WorkingDirectoryService {
  ensure(agent: unknown, signal: AbortSignal): Promise<string>
}

export interface ResolveExecutionWorkdirOptions {
  readonly workingDirectory: WorkingDirectoryService
  readonly agent?: unknown
  readonly signal: AbortSignal
  readonly requested?: string | undefined
}

export function workdirProblem(workdir: string): string | undefined {
  let stats
  try {
    stats = statSync(workdir)
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (code === 'ENOENT') return `working directory does not exist: ${workdir}`
    if (code === 'EACCES' || code === 'EPERM') return `working directory is not accessible: ${workdir}`
    return `working directory cannot be used: ${workdir} (${String(code ?? 'unknown error')})`
  }
  if (!stats.isDirectory()) return `workdir is not a directory: ${workdir}`
  return undefined
}

export function resolveWorkdir(requested: string | undefined, sessionCwd: string): string {
  if (requested === undefined) return sessionCwd
  if (!isAbsolute(requested)) return resolve(sessionCwd, requested)
  return requested
}

export function assertWorkdirUsable(workdir: string): void {
  const problem = workdirProblem(workdir)
  if (problem !== undefined) throw new Error(problem)
}

export async function resolveExecutionWorkdir(options: ResolveExecutionWorkdirOptions): Promise<string> {
  const sessionCwd = options.agent === undefined ? process.cwd() : await options.workingDirectory.ensure(options.agent, options.signal)
  const workdir = resolveWorkdir(options.requested, sessionCwd)
  assertWorkdirUsable(workdir)
  return workdir
}
