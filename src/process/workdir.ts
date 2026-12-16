import { statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

export interface WorkingDirectoryService {
  ensure(agent: unknown, signal: AbortSignal): Promise<string>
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
