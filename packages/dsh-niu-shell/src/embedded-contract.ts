export type DownloadSource = 'github' | 'ghproxy'

export const DOWNLOAD_SOURCES: readonly DownloadSource[] = ['github', 'ghproxy']

export interface EmbeddedJobInfo {
  readonly op: 'install' | 'update'
  readonly target?: string
  readonly percent?: number
}

export type CustomRuntimeStatus = 'ok' | 'unrunnable' | 'unknown-version'

export interface CustomRuntimeInfo {
  readonly status: CustomRuntimeStatus
  readonly version?: string
}

export interface EmbeddedState {
  readonly installed: boolean
  readonly version?: string
  readonly latest?: string
  readonly source: DownloadSource
  readonly lkgVersion: string
  readonly versions: readonly string[]
  readonly job: EmbeddedJobInfo | null
  readonly executable?: string
  readonly customRuntime?: CustomRuntimeInfo
}

/** Compare dotted version cores first; a prerelease sorts below the same release. */
export function compareVersions(a: string, b: string): number {
  const parse = (raw: string): { readonly core: readonly number[]; readonly pre: string } => {
    const text = raw.replace(/^v/i, '')
    const dash = text.indexOf('-')
    const core = dash === -1 ? text : text.slice(0, dash)
    const pre = dash === -1 ? '' : text.slice(dash + 1)
    return { core: core.split('.').map((part) => Number.parseInt(part, 10) || 0), pre }
  }
  const left = parse(a)
  const right = parse(b)
  const length = Math.max(left.core.length, right.core.length)
  for (let index = 0; index < length; index += 1) {
    const delta = (left.core[index] ?? 0) - (right.core[index] ?? 0)
    if (delta !== 0) return delta
  }
  if (left.pre === right.pre) return 0
  if (left.pre === '') return 1
  if (right.pre === '') return -1
  return left.pre < right.pre ? -1 : 1
}
