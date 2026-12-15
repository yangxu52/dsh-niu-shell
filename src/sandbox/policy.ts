import type { ConfinedArgv, RunnerFailureRule, SandboxExecutionPolicy, SandboxMode, SandboxPolicy, SandboxProvider } from '@deepseek-ai/dsh-sandbox'
import type { SandboxFacts } from '../tool/types.js'

export interface ContextLike {
  get(name: string): unknown
}

export interface SandboxPolicyResolver {
  resolve(scope: { session?: unknown }): SandboxExecutionPolicy | undefined
}

export interface EscalationRequestLike {
  readonly requestedMode: string
  readonly justification: string
  readonly effectiveMode: string
  readonly subject: string
}

export interface EscalationApprovalLike {
  readonly approver: unknown
  readonly agent: unknown
  readonly callId: string
  readonly toolName: string
  readonly signal?: AbortSignal | undefined
}

export interface SandboxHelpers {
  readonly ESCALATION_TARGETS: readonly SandboxMode[]
  sandboxDenialMarker(mode: string): string
  escalationHintMarker(subject: string): string
  classifyRunnerFailure(exitCode: number | null, stderr: string, rules: readonly RunnerFailureRule[]): { readonly detail: string } | undefined
  matchesSignature(exitCode: number | null, stderr: string, signatures: readonly string[]): boolean
  isRunnerSpawnFailure(error: unknown, runnerProgram: string | undefined, workdir: string): boolean
  readonly SandboxUnavailableError: new (mode: string, detail?: string) => Error
  readonly SandboxEscalationError: new (message: string, code: string) => Error
  validateEscalationArgs(sandboxPermissions: string | undefined, justification: string | undefined): void
  approveEscalation(request: EscalationRequestLike, approval: EscalationApprovalLike): Promise<SandboxMode>
  sandboxPermissionsDescription?(subject: string): string
}

export interface SandboxSupport {
  readonly h: SandboxHelpers | undefined
  readonly available: boolean
  readonly escalationModes: readonly SandboxMode[]
  notes(sandbox: SandboxFacts): string[]
}

export interface SandboxContext {
  readonly wrap: ConfinedArgv | undefined
  readonly policy: SandboxExecutionPolicy | undefined
  readonly support: SandboxSupport | undefined
}

const REQUIRED_HELPER_FUNCTIONS = [
  'sandboxDenialMarker',
  'escalationHintMarker',
  'classifyRunnerFailure',
  'matchesSignature',
  'isRunnerSpawnFailure',
  'validateEscalationArgs',
  'approveEscalation',
] as const

const REQUIRED_HELPER_CONSTRUCTORS = ['SandboxUnavailableError', 'SandboxEscalationError'] as const

export const REQUIRED_HELPERS = ['ESCALATION_TARGETS', ...REQUIRED_HELPER_FUNCTIONS, ...REQUIRED_HELPER_CONSTRUCTORS] as const

let helpersPromise: Promise<SandboxHelpers> | undefined

export function sandboxHelpers(): Promise<SandboxHelpers> {
  if (helpersPromise === undefined) {
    helpersPromise = import('@deepseek-ai/dsh-sandbox').then((module) => module as unknown as SandboxHelpers)
    helpersPromise.catch(() => {
      helpersPromise = undefined
    })
  }
  return helpersPromise
}

export function missingSandboxHelpers(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [...REQUIRED_HELPERS]
  const record = value as Record<string, unknown>
  const missing: string[] = []
  if (!Array.isArray(record['ESCALATION_TARGETS'])) missing.push('ESCALATION_TARGETS')
  for (const name of REQUIRED_HELPER_FUNCTIONS) {
    if (typeof record[name] !== 'function') missing.push(name)
  }
  for (const name of REQUIRED_HELPER_CONSTRUCTORS) {
    if (typeof record[name] !== 'function') missing.push(name)
  }
  return missing
}

export function runnerFailureMarker(mode: string): string {
  return `[sandbox: the sandbox runner itself failed under ${mode} mode — the command did not run; this is a sandbox problem, not a command failure]`
}

export function standingPolicy(ctx: ContextLike, agent: { readonly session?: unknown } | undefined): SandboxExecutionPolicy | undefined {
  const resolver = ctx.get('sandboxPolicy') as SandboxPolicyResolver | undefined
  return resolver?.resolve(agent === undefined ? {} : { session: agent.session })
}

export function notesFor(facts: SandboxFacts, h: SandboxHelpers, escalationModes: readonly string[]): string[] {
  if (facts.runnerFailed === true) return [runnerFailureMarker(facts.mode)]
  if (!facts.denied) return []
  const notes = [h.sandboxDenialMarker(facts.mode)]
  if (escalationModes.length > 0) notes.push(h.escalationHintMarker('command'))
  return notes
}

export function sandboxSupport(ctx: ContextLike, h: SandboxHelpers | undefined): SandboxSupport {
  if (h === undefined || missingSandboxHelpers(h).length > 0) {
    return {
      h: undefined,
      available: ctx.get('sandbox') !== undefined && ctx.get('sandboxPolicy') !== undefined,
      escalationModes: [],
      notes: () => [],
    }
  }
  const available = ctx.get('sandbox') !== undefined && ctx.get('sandboxPolicy') !== undefined
  const escalationModes = available ? [...h.ESCALATION_TARGETS] : []
  return {
    h,
    available,
    escalationModes,
    notes: (facts) => notesFor(facts, h, escalationModes),
  }
}

export async function confineArgv(
  ctx: ContextLike,
  policy: SandboxExecutionPolicy | undefined,
  argv: readonly string[],
  signal: AbortSignal | undefined,
  support: SandboxSupport | undefined
): Promise<ConfinedArgv | undefined> {
  if (policy === undefined) {
    if (ctx.get('sandbox') !== undefined) {
      throw new Error('niu: this composition mounts ctx.sandbox without ctx.sandboxPolicy; refusing to run the command unconfined')
    }
    if (support?.available === true) {
      throw new Error('niu: the sandbox services this tool was registered under are no longer composed; refusing to run the command unconfined')
    }
    return undefined
  }
  if (policy.mode === 'danger-full-access') return undefined

  const h = support?.h
  if (h === undefined) {
    throw new Error(`niu: "${policy.mode}" sandbox is requested but @deepseek-ai/dsh-sandbox is not loadable; refusing to run the command unconfined`)
  }
  const sandbox = ctx.get('sandbox') as SandboxProvider | undefined
  if (sandbox === undefined) throw new h.SandboxUnavailableError(policy.mode)
  return await sandbox.confine(argv, policy as SandboxPolicy, signal)
}
