import type { ForegroundResult, PromotedResult, StreamOutput } from './types.js'

function streamText(output: StreamOutput): string {
  if (!output.truncated) return output.text
  const path = output.spillPath
  if (path !== undefined && output.spillTruncated === true) {
    const saved = output.spillBytes === undefined ? 'a partial prefix' : `first ${output.spillBytes} bytes`
    return `${output.text}\n[output truncated; saved ${saved} to: ${path}]`
  }
  return `${output.text}\n[output truncated; full output: ${path ?? '(unavailable)'}]`
}

export function renderForegroundResult(result: ForegroundResult, notes: readonly string[] = []): string {
  const out = streamText(result.stdout)
  const err = streamText(result.stderr)

  let body = out
  if (err.length > 0) {
    if (body.length > 0 && !body.endsWith('\n')) body += '\n'
    body += `[stderr]\n${err}`
  }
  if (body.length === 0) body = '(no output)'

  const markers = [...notes]
  if (result.timedOut) markers.push(`[timed out after ${result.timeoutMs}ms]`)
  if (result.stopped !== undefined) markers.push(`[stopped: ${result.stopped}]`)
  if (result.signal !== null) {
    markers.push(`[killed by signal: ${result.signal}]`)
  } else if (typeof result.exitCode === 'number' && result.exitCode !== 0) {
    markers.push(`[exit code: ${result.exitCode}]`)
  }
  if (markers.length === 0) return body

  if (!body.endsWith('\n')) body += '\n'
  return body + markers.join('\n')
}

export function renderPromoted(promoted: Pick<PromotedResult, 'output' | 'timeoutMs' | 'jobId'>): string {
  const body = promoted.output.length > 0 ? (promoted.output.endsWith('\n') ? promoted.output : `${promoted.output}\n`) : ''
  return `${body}[still running after ${promoted.timeoutMs}ms; moved to background job ${promoted.jobId}]`
}

export function ringDelta(chunks: readonly { readonly channel?: string; readonly text: string }[]): string {
  const out = chunks
    .filter((chunk) => chunk.channel !== 'stderr')
    .map((chunk) => chunk.text)
    .join('')
  const err = chunks
    .filter((chunk) => chunk.channel === 'stderr')
    .map((chunk) => chunk.text)
    .join('')
  const separator = out.length > 0 && !out.endsWith('\n') ? '\n' : ''
  return out + (err.length > 0 ? `${separator}[stderr]\n${err}` : '')
}

export function renderJobRead(delta: string, lossy: boolean, spillPaths: readonly string[], notes: readonly string[] = []): string {
  const notices: string[] = []
  if (lossy) {
    notices.push(`[some output was dropped from memory; full output: ${spillPaths.length > 0 ? spillPaths.join(', ') : '(unavailable)'}]`)
  }
  notices.push(...notes)
  if (notices.length === 0) return delta
  const separator = delta.length > 0 && !delta.endsWith('\n') ? '\n' : ''
  return `${delta}${separator}${notices.join('\n')}`
}
