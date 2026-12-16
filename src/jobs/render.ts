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
    notices.push(
      spillPaths.length > 0
        ? `[some output was dropped from memory; output saved so far: ${spillPaths.join(', ')} (may be incomplete when the job ends)]`
        : '[some output was dropped from memory; no complete output file is available]'
    )
  }
  notices.push(...notes)
  if (notices.length === 0) return delta
  const separator = delta.length > 0 && !delta.endsWith('\n') ? '\n' : ''
  return `${delta}${separator}${notices.join('\n')}`
}
