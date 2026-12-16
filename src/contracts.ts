import { HarnessError } from '@deepseek-ai/dsh-llm'
import { TOOL_ABORTED } from '@deepseek-ai/dsh-tools'
import type { SandboxFacts } from './sandbox/types.js'

export const TOOL_NAME = 'niu'

export interface NiuArgs {
  readonly description: string
  readonly command: string
  readonly timeoutMs?: number
  readonly workdir?: string
  readonly run_in_background?: boolean
  readonly sandbox_permissions?: string
  readonly justification?: string
}

export interface StreamOutput {
  readonly text: string
  readonly truncated: boolean
  /** Present when a spill file was written; partial when `spillTruncated` is true. */
  readonly spillPath?: string
  readonly spillTruncated?: boolean
  readonly spillBytes?: number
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

export function toolAborted(): HarnessError {
  const error = new HarnessError('tool call aborted', TOOL_ABORTED)
  error.name = 'AbortError'
  return error
}
