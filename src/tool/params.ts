import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { MAX_COMMAND_CHARS, TOO_LONG_GUIDANCE } from '../process/command-line.js'

export interface NiuArgs {
  readonly description: string
  readonly command: string
  readonly timeoutMs?: number
  readonly workdir?: string
  readonly run_in_background?: boolean
  readonly sandbox_permissions?: string
  readonly justification?: string
}

const KNOWN_ARGUMENTS = new Set(['description', 'command', 'timeoutMs', 'workdir', 'run_in_background', 'sandbox_permissions', 'justification'])

export function validateArgs(input: unknown): asserts input is NiuArgs {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new ToolArgsError(['invalid arguments: expected an object'])
  }
  const args = input as Record<string, unknown>
  for (const key of Object.keys(args)) {
    if (!KNOWN_ARGUMENTS.has(key)) throw new ToolArgsError([`unknown argument: ${key}`])
  }
  if (typeof args.command !== 'string' || args.command.trim().length === 0) {
    throw new ToolArgsError(['invalid command: expected a non-empty string'])
  }
  if (typeof args.description !== 'string' || args.description.trim().length === 0) {
    throw new ToolArgsError(['invalid description: expected a non-empty string'])
  }
  if (typeof args.timeoutMs !== 'undefined' && (typeof args.timeoutMs !== 'number' || !Number.isInteger(args.timeoutMs) || args.timeoutMs <= 0)) {
    throw new ToolArgsError([`invalid timeoutMs: expected a positive integer, got ${JSON.stringify(args.timeoutMs)}`])
  }
  if (typeof args.workdir !== 'undefined' && (typeof args.workdir !== 'string' || args.workdir.trim().length === 0)) {
    throw new ToolArgsError(['invalid workdir: expected a non-empty string'])
  }
  if (typeof args.run_in_background !== 'undefined' && typeof args.run_in_background !== 'boolean') {
    throw new ToolArgsError(['invalid run_in_background: expected a boolean'])
  }
  if (typeof args.sandbox_permissions !== 'undefined' && typeof args.sandbox_permissions !== 'string') {
    throw new ToolArgsError(['invalid sandbox_permissions: expected a string'])
  }
  if (typeof args.justification !== 'undefined' && typeof args.justification !== 'string') {
    throw new ToolArgsError(['invalid justification: expected a string'])
  }
  if (args.command.length > MAX_COMMAND_CHARS) throw new ToolArgsError([TOO_LONG_GUIDANCE])
}
