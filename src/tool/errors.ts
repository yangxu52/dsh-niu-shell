import { HarnessError } from '@deepseek-ai/dsh-llm'
import { subprocessSpawnFailure } from '@deepseek-ai/dsh-subprocess'
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools'
import { TOO_LONG_GUIDANCE } from '../process/command-line.js'

const NOT_STARTED_CODES = new Set(['ENOENT', 'EACCES', 'EPERM', 'EFTYPE', 'EINVAL', 'UNKNOWN'])

function guidanceFor(executable: string, permission: boolean): string {
  if (permission) {
    return (
      `Could not start niu.exe at ${executable}: permission denied. ` +
      'Check the file permissions and the plugin config runtimePath or bundled payload, then restart DSH.'
    )
  }
  return (
    `Could not start niu.exe at ${executable}: the file does not exist or cannot be executed. ` +
    'Check the plugin config runtimePath or bundled payload, then restart DSH.'
  )
}

export function describeStartupError(error: unknown, executable: string): Error {
  const source = error instanceof Error ? error : new Error(String(error))
  const message = source.message
  const rawCode = (source as unknown as { code?: unknown }).code
  const code = typeof rawCode === 'string' ? rawCode : undefined
  const syscall = (source as { syscall?: unknown }).syscall

  let guidance: string | undefined
  if (code === 'ENAMETOOLONG' || code === 'E2BIG' || message.includes('ENAMETOOLONG')) {
    guidance = TOO_LONG_GUIDANCE
  } else if (code !== undefined && NOT_STARTED_CODES.has(code) && (syscall === undefined || syscall === 'spawn' || String(syscall).startsWith('spawn '))) {
    guidance = guidanceFor(executable, code === 'EACCES' || code === 'EPERM')
  }
  if (guidance !== undefined) {
    const replacement = new Error(guidance, { cause: source }) as NodeJS.ErrnoException
    replacement.code = code
    return replacement
  }
  const classified = subprocessSpawnFailure(source, executable)
  return classified instanceof Error ? classified : source
}

export function toolAborted(): HarnessError {
  const error = new HarnessError('tool call aborted', TOOL_ABORTED)
  error.name = 'AbortError'
  return error
}
