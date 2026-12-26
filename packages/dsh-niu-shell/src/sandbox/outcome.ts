import type { ConfinedArgv, ConfinedSandboxMode, SandboxExecutionPolicy } from '@deepseek-ai/dsh-sandbox'
import type { ProcessResult } from '../process/launch.js'
import type { SandboxContext, SandboxHelpers, SandboxSupport } from './policy.js'
import type { SandboxFacts } from './types.js'

export interface SettledFacts {
  readonly sandbox?: SandboxFacts
  readonly runnerFailure?: { readonly detail: string }
}

export function classifySettled(
  result: ProcessResult,
  wrap: ConfinedArgv | undefined,
  policy: SandboxExecutionPolicy | undefined,
  support: SandboxSupport | undefined
): SettledFacts {
  if (wrap === undefined) {
    if (policy === undefined) return {}
    return { sandbox: { mode: policy.mode, denied: false } }
  }
  const h = support?.h
  if (h === undefined || policy === undefined) return {}
  const base = { mode: policy.mode, enforcement: wrap.enforcement }
  const runnerFailure = h.classifyRunnerFailure(result.exitCode, result.stderr.text, wrap.runnerFailureRules)
  if (runnerFailure !== undefined) {
    return { sandbox: { ...base, denied: false, runnerFailed: true }, runnerFailure }
  }
  const denied = h.matchesSignature(result.exitCode, result.stderr.text, wrap.denialSignatures)
  return { sandbox: { ...base, denied } }
}

/**
 * Sandbox facts observable while a promoted job is still running. Exit-status
 * dependent runner failures cannot be classified yet; denial diagnostics that
 * already reached stderr are reported so promoted output carries the same
 * marker and escalation hint as settled results.
 */
export function runningSandboxFacts(stderr: string, sandbox: SandboxContext): SandboxFacts | undefined {
  const { wrap, policy, support } = sandbox
  if (wrap === undefined) return policy === undefined ? undefined : { mode: policy.mode, denied: false }
  if (support?.h === undefined || policy === undefined) return undefined
  const lowered = stderr.toLowerCase()
  const denied = wrap.denialSignatures.some((signature) => lowered.includes(signature.toLowerCase()))
  return { mode: policy.mode, enforcement: wrap.enforcement, denied }
}

export function foregroundFacts(
  result: ProcessResult,
  wrap: ConfinedArgv | undefined,
  policy: SandboxExecutionPolicy | undefined,
  support: SandboxSupport | undefined
): { readonly result: ProcessResult; readonly sandbox?: SandboxFacts } {
  const settled = classifySettled(result, wrap, policy, support)
  const h = support?.h
  if (settled.runnerFailure !== undefined && h !== undefined && policy !== undefined) {
    throw new h.SandboxUnavailableError(policy.mode as ConfinedSandboxMode, settled.runnerFailure.detail)
  }
  if (settled.sandbox === undefined) return { result }
  return { result, sandbox: settled.sandbox }
}

export function sandboxStartupFailure(error: unknown, sandbox: SandboxContext, workdir: string): Error | undefined {
  const { wrap, policy, support } = sandbox
  const h: SandboxHelpers | undefined = support?.h
  if (wrap === undefined || h === undefined || policy === undefined) return undefined
  if (!h.isRunnerSpawnFailure(error, wrap.argv[0], workdir)) return undefined
  return new h.SandboxUnavailableError(policy.mode as ConfinedSandboxMode, String(error))
}

export function jobDetailNote(result: ProcessResult, sandbox: SandboxContext): string {
  const facts = classifySettled(result, sandbox.wrap, sandbox.policy, sandbox.support).sandbox
  if (facts === undefined || sandbox.support === undefined || sandbox.support.h === undefined) return ''
  return sandbox.support.notes(facts).join(' ')
}

export function spawnFailureNote(error: unknown, sandbox: SandboxContext, workdir: string): string {
  const { wrap, policy, support } = sandbox
  const h = support?.h
  if (wrap === undefined || h === undefined || policy === undefined || support === undefined) return ''
  if (!h.isRunnerSpawnFailure(error, wrap.argv[0], workdir)) return ''
  return support.notes({ mode: policy.mode, denied: false, enforcement: wrap.enforcement, runnerFailed: true }).join(' ')
}
