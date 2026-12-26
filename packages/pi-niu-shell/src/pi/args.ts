import type { NiuArgs } from '../core/contracts.js'
import { MAX_COMMAND_CHARS, TOO_LONG_GUIDANCE } from '../core/process/command-line.js'

const KNOWN_ARGUMENTS = new Set(['description', 'command', 'timeoutMs', 'workdir'])

export function validateArgs(input: unknown): asserts input is NiuArgs {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('invalid arguments: expected an object')
  }
  const args = input as Record<string, unknown>
  for (const key of Object.keys(args)) {
    if (!KNOWN_ARGUMENTS.has(key)) throw new Error(`unknown argument: ${key}`)
  }
  if (typeof args.command !== 'string' || args.command.trim().length === 0) {
    throw new Error('invalid command: expected a non-empty string')
  }
  if (typeof args.description !== 'string' || args.description.trim().length === 0) {
    throw new Error('invalid description: expected a non-empty string')
  }
  if (typeof args.timeoutMs !== 'undefined' && (typeof args.timeoutMs !== 'number' || !Number.isInteger(args.timeoutMs) || args.timeoutMs <= 0)) {
    throw new Error(`invalid timeoutMs: expected a positive integer, got ${JSON.stringify(args.timeoutMs)}`)
  }
  if (typeof args.workdir !== 'undefined' && (typeof args.workdir !== 'string' || args.workdir.trim().length === 0)) {
    throw new Error('invalid workdir: expected a non-empty string')
  }
  if (args.command.length > MAX_COMMAND_CHARS) throw new Error(TOO_LONG_GUIDANCE)
}
