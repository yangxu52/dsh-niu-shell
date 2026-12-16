export interface StreamOutput {
  readonly text: string
  readonly truncated: boolean
  /** Present when a spill file was written; partial when `spillTruncated` is true. */
  readonly spillPath?: string
  readonly spillTruncated?: boolean
  readonly spillBytes?: number
}

export interface SandboxFacts {
  readonly mode: string
  readonly denied: boolean
  readonly enforcement?: string
  readonly runnerFailed?: boolean
}

export interface ForegroundResult {
  readonly kind: 'foreground'
  readonly cwd: string
  readonly exitCode: number | null
  readonly signal: string | null
  readonly timedOut: boolean
  readonly aborted: boolean
  readonly stopped?: string
  readonly timeoutMs: number
  readonly stdout: StreamOutput
  readonly stderr: StreamOutput
  readonly sandbox?: SandboxFacts
}

export interface BackgroundResult {
  readonly kind: 'background'
  readonly jobId: string
  readonly cwd: string
}

export interface PromotedResult {
  readonly kind: 'promoted'
  readonly cwd: string
  readonly jobId: string
  readonly timeoutMs: number
  readonly output: string
}

export type NiuResult = ForegroundResult | BackgroundResult | PromotedResult
