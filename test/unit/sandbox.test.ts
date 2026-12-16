import assert from 'node:assert/strict'
import { test } from 'vitest'
import * as sandboxModule from '@deepseek-ai/dsh-sandbox'
import { SandboxEscalationError, SandboxUnavailableError } from '@deepseek-ai/dsh-sandbox'
import type { ConfinedArgv, ConfinedSandboxMode, SandboxEscalationErrorCode, SandboxExecutionPolicy, SandboxMode } from '@deepseek-ai/dsh-sandbox'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { approveRequestedMode } from '@/sandbox/approval.js'
import { classifySettled, foregroundFacts, jobDetailNote, runningSandboxFacts, sandboxStartupFailure, spawnFailureNote } from '@/sandbox/outcome.js'
import { REQUIRED_HELPERS, confineArgv, missingSandboxHelpers, notesFor, runnerFailureMarker, sandboxSupport, standingPolicy } from '@/sandbox/policy.js'
import type { ContextLike, SandboxHelpers, SandboxSupport } from '@/sandbox/policy.js'
import type { ProcessResult } from '@/process/launch.js'

class FakeUnavailableError extends SandboxUnavailableError {
  constructor(mode: string, detail?: string) {
    super(mode as ConfinedSandboxMode, detail)
    this.message = `sandbox unavailable: ${mode}${detail === undefined ? '' : `: ${detail}`}`
  }
}

class FakeEscalationError extends SandboxEscalationError {
  constructor(message: string, code: string) {
    super(message, code as SandboxEscalationErrorCode)
  }
}

function makeHelpers(overrides: Partial<SandboxHelpers> = {}): SandboxHelpers {
  return {
    ESCALATION_TARGETS: ['workspace-write', 'danger-full-access'],
    sandboxDenialMarker: (mode) => `[sandbox: file access denied under ${mode} mode]`,
    escalationHintMarker: (subject) => `[sandbox escalation hint: ${subject}]`,
    classifyRunnerFailure: (_exitCode, stderr, rules) =>
      rules.some((rule) => rule.fatalSignatures.some((signature) => stderr.includes(signature))) ? { detail: 'runner failed' } : undefined,
    matchesSignature: (_exitCode, stderr, signatures) => signatures.some((signature) => stderr.includes(signature)),
    isRunnerSpawnFailure: (error, program, _workdir) => error instanceof Error && error.message.includes('runner spawn failed') && program === 'runner.exe',
    SandboxUnavailableError: FakeUnavailableError,
    SandboxEscalationError: FakeEscalationError,
    validateEscalationArgs: (sandboxPermissions, justification) => {
      if (sandboxPermissions !== undefined && (justification === undefined || justification.trim() === '')) {
        throw new Error('escalation justification required')
      }
      if (sandboxPermissions === undefined && justification !== undefined) {
        throw new Error('justification requires sandbox_permissions')
      }
    },
    approveEscalation: async (request) => request.requestedMode as SandboxMode,
    ...overrides,
  }
}

function supportWith(h: SandboxHelpers | undefined, available: boolean): SandboxSupport {
  const services = new Map<string, unknown>(
    available
      ? [
          ['sandbox', {}],
          ['sandboxPolicy', {}],
        ]
      : []
  )
  return sandboxSupport({ get: (name) => services.get(name) }, h)
}

function isolatedCtx(): ContextLike {
  return { get: () => undefined }
}

const policy: SandboxExecutionPolicy = { mode: 'workspace-write', workspaceRoot: 'C:\\workspace' }
const readOnlyPolicy: SandboxExecutionPolicy = { mode: 'read-only', workspaceRoot: 'C:\\workspace' }
const dangerPolicy: SandboxExecutionPolicy = { mode: 'danger-full-access', workspaceRoot: 'C:\\workspace' }
const wrap: ConfinedArgv = {
  argv: ['runner.exe', '--', 'C:\\niu.exe', '-c', 'echo hi'],
  enforcement: 'partial',
  denialSignatures: ['EACCES'],
  runnerFailureRules: [{ fatalSignatures: ['RUNNER_FAILED'] }],
}

function processResult(exitCode: number | null, stderr = '', stdout = ''): ProcessResult {
  return {
    exitCode,
    signal: null,
    timedOut: false,
    aborted: false,
    stdout: { text: stdout, truncated: false },
    stderr: { text: stderr, truncated: false },
  }
}

test('missingSandboxHelpers reports every missing seam export', () => {
  assert.equal(missingSandboxHelpers(makeHelpers()).length, 0)
  const missing = missingSandboxHelpers({})
  assert.deepEqual(missing.sort(), [...REQUIRED_HELPERS].sort())
  assert.deepEqual(missingSandboxHelpers({ ...makeHelpers(), matchesSignature: undefined }), ['matchesSignature'])
})

test('sandboxSupport exposes escalation modes and notes only with mounted services', () => {
  const support = supportWith(makeHelpers(), true)
  assert.equal(support.available, true)
  assert.deepEqual(support.escalationModes, ['workspace-write', 'danger-full-access'])
  assert.deepEqual(support.notes({ mode: 'workspace-write', denied: true }), [
    '[sandbox: file access denied under workspace-write mode]',
    '[sandbox escalation hint: command]',
  ])

  const withoutServices = supportWith(makeHelpers(), false)
  assert.equal(withoutServices.available, false)
  assert.deepEqual(withoutServices.escalationModes, [])
  assert.deepEqual(withoutServices.notes({ mode: 'workspace-write', denied: true }), ['[sandbox: file access denied under workspace-write mode]'])
})

test('notesFor prefers the runner-failure marker over a denial and emits nothing when allowed', () => {
  const h = makeHelpers()
  assert.deepEqual(notesFor({ mode: 'read-only', denied: true, runnerFailed: true }, h, ['workspace-write']), [runnerFailureMarker('read-only')])
  assert.deepEqual(notesFor({ mode: 'read-only', denied: false }, h, ['workspace-write']), [])
  assert.deepEqual(notesFor({ mode: 'read-only', denied: true }, h, []), ['[sandbox: file access denied under read-only mode]'])
})

test('standingPolicy resolves the agent session and tolerates no agent or resolver', () => {
  const agent = { session: { id: 'session-1' } }
  let seen: unknown
  const ctx: ContextLike = {
    get: (name) =>
      name === 'sandboxPolicy'
        ? {
            resolve: (scope: unknown) => {
              seen = scope
              return policy
            },
          }
        : undefined,
  }
  assert.equal(standingPolicy(ctx, agent), policy)
  assert.deepEqual(seen, { session: agent.session })
  assert.equal(standingPolicy(ctx, undefined), policy)
  assert.deepEqual(seen, {})
  assert.equal(standingPolicy(isolatedCtx(), agent), undefined)
})

test('confineArgv fails closed when the composition mounts an executor without a usable policy', async () => {
  const argv = ['C:\\niu.exe', '-c', 'echo hi']
  assert.equal(await confineArgv(isolatedCtx(), undefined, argv, undefined, undefined), undefined)
  await assert.rejects(
    confineArgv({ get: (name) => (name === 'sandbox' ? {} : undefined) }, undefined, argv, undefined, undefined),
    /refusing to run the command unconfined/
  )
  await assert.rejects(
    confineArgv(isolatedCtx(), undefined, argv, undefined, { ...supportWith(makeHelpers(), false), available: true }),
    /no longer composed; refusing to run the command unconfined/
  )
  assert.equal(await confineArgv({ get: () => undefined }, dangerPolicy, argv, undefined, undefined), undefined)
  await assert.rejects(confineArgv(isolatedCtx(), readOnlyPolicy, argv, undefined, undefined), /not loadable; refusing to run the command unconfined/)
  await assert.rejects(confineArgv(isolatedCtx(), policy, argv, undefined, supportWith(makeHelpers(), true)), /sandbox unavailable: workspace-write/)
})

test('confineArgv passes the exact argv, policy and signal to sandbox.confine', async () => {
  const argv = ['C:\\niu.exe', '-c', 'echo hi']
  const controller = new AbortController()
  let captured: { argv: readonly string[]; policy: unknown; signal: AbortSignal | undefined } | undefined
  const sandbox = {
    confine: async (seenArgv: readonly string[], seenPolicy: unknown, signal?: AbortSignal) => {
      captured = { argv: seenArgv, policy: seenPolicy, signal }
      return wrap
    },
  }
  const ctx: ContextLike = { get: (name) => (name === 'sandbox' ? sandbox : undefined) }
  const result = await confineArgv(ctx, policy, argv, controller.signal, supportWith(makeHelpers(), true))
  assert.equal(result, wrap)
  assert.ok(captured !== undefined)
  assert.deepEqual(captured.argv, argv)
  assert.equal(captured.policy, policy)
  assert.equal(captured.signal, controller.signal)
})

test('approveRequestedMode is a no-op without a request or for the effective mode', async () => {
  const exec = { callId: 'call-1', signal: new AbortController().signal }
  assert.equal(await approveRequestedMode(isolatedCtx(), exec, {}, policy, undefined), undefined)
  assert.equal(
    await approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write', justification: 'x' }, policy, supportWith(makeHelpers(), false)),
    undefined
  )
})

test('approveRequestedMode reports escalation fields as a ToolArgsError when no sandbox helpers exist', async () => {
  const exec = { callId: 'call-1', signal: new AbortController().signal }
  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write', justification: 'x' }, policy, undefined),
    (error: unknown) => error instanceof ToolArgsError && /not available in this composition/.test(error.message)
  )
})

test('approveRequestedMode validates justification pairing even for the effective mode', async () => {
  const exec = { callId: 'call-1', signal: new AbortController().signal }
  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write' }, policy, supportWith(makeHelpers(), false)),
    /escalation justification required/
  )
  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { justification: 'Need write' }, policy, supportWith(makeHelpers(), false)),
    /justification requires sandbox_permissions/
  )
})

test('approveRequestedMode rejects blank justifications instead of treating them as absent', async () => {
  const exec = { callId: 'call-blank', signal: new AbortController().signal }
  const realHelpers = sandboxModule as unknown as SandboxHelpers
  for (const justification of ['', '   ']) {
    await assert.rejects(
      approveRequestedMode(isolatedCtx(), exec, { justification }, policy, supportWith(makeHelpers(), false)),
      /justification requires sandbox_permissions/
    )
    await assert.rejects(
      approveRequestedMode(isolatedCtx(), exec, { justification }, policy, supportWith(realHelpers, true)),
      (error: unknown) =>
        error instanceof SandboxEscalationError &&
        (error as { code?: unknown }).code === 'SANDBOX_ESCALATION_INVALID_ARGUMENT' &&
        /justification is only valid together with sandbox_permissions/.test(error.message)
    )
    await assert.rejects(
      approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write', justification }, readOnlyPolicy, supportWith(realHelpers, true)),
      (error: unknown) =>
        error instanceof SandboxEscalationError &&
        (error as { code?: unknown }).code === 'SANDBOX_ESCALATION_INVALID_ARGUMENT' &&
        /expected a non-empty sentence/.test(error.message)
    )
  }
})

test('approveRequestedMode validates, escalates with the shared helper and returns the granted mode', async () => {
  const exec = { callId: 'call-1', signal: new AbortController().signal, agent: { session: {} } }
  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write', justification: 'Need write' }, readOnlyPolicy, undefined),
    (error: unknown) => error instanceof ToolArgsError && /not available in this composition/.test(error.message)
  )
  await assert.rejects(
    approveRequestedMode(
      isolatedCtx(),
      exec,
      { sandbox_permissions: 'workspace-write', justification: 'Need write' },
      readOnlyPolicy,
      supportWith(makeHelpers(), false)
    ),
    /no sandboxPolicy to escalate from/
  )
  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write' }, readOnlyPolicy, supportWith(makeHelpers(), true)),
    /escalation justification required/
  )

  let request: unknown
  let approval: unknown
  const approvalToken = { request: async () => 'allowed-once' }
  const ctx: ContextLike = { get: (name) => (name === 'approval' ? approvalToken : undefined) }
  const h = makeHelpers({
    approveEscalation: async (seenRequest, seenApproval) => {
      request = seenRequest
      approval = seenApproval
      return seenRequest.requestedMode as SandboxMode
    },
  })
  const granted = await approveRequestedMode(
    ctx,
    exec,
    { sandbox_permissions: 'workspace-write', justification: 'Need write' },
    readOnlyPolicy,
    supportWith(h, true)
  )
  assert.equal(granted, 'workspace-write')
  assert.deepEqual(request, {
    requestedMode: 'workspace-write',
    justification: 'Need write',
    effectiveMode: 'read-only',
    subject: 'command',
  })
  assert.deepEqual(approval, {
    approver: approvalToken,
    agent: exec.agent,
    callId: 'call-1',
    toolName: 'niu',
    signal: exec.signal,
  })
})

test('approveRequestedMode drives the real sandbox helper through grant, denial and unavailable outcomes', async () => {
  const realHelpers = sandboxModule as unknown as SandboxHelpers
  const support = supportWith(realHelpers, true)
  const controller = new AbortController()
  const exec = { callId: 'call-real', signal: controller.signal, agent: { session: {} } }
  const approvalRequesting = (outcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable') => {
    const seen: Array<Record<string, unknown>> = []
    const approval = {
      request: async (req: Record<string, unknown>) => {
        seen.push(req)
        return outcome
      },
    }
    return { ctx: { get: (name: string) => (name === 'approval' ? approval : undefined) } satisfies ContextLike, seen }
  }

  const grantedContext = approvalRequesting('allowed-once')
  assert.equal(
    await approveRequestedMode(
      grantedContext.ctx,
      exec,
      { sandbox_permissions: 'workspace-write', justification: 'Need to write a file' },
      readOnlyPolicy,
      support
    ),
    'workspace-write'
  )
  assert.equal(grantedContext.seen.length, 1)
  const request = grantedContext.seen[0]
  assert.equal(request?.toolName, 'niu')
  assert.equal(request?.callId, 'call-real')
  assert.equal(request?.agent, exec.agent)
  assert.equal(request?.signal, controller.signal)
  assert.match(String(request?.reason), /Need to write a file/)

  const cases = [
    ['rejected', 'SANDBOX_ESCALATION_REJECTED'],
    ['cancelled', 'SANDBOX_ESCALATION_CANCELLED'],
    ['unavailable', 'SANDBOX_ESCALATION_UNAVAILABLE'],
  ] as const
  for (const [outcome, code] of cases) {
    const { ctx } = approvalRequesting(outcome)
    await assert.rejects(
      approveRequestedMode(ctx, exec, { sandbox_permissions: 'workspace-write', justification: 'Need writes' }, readOnlyPolicy, support),
      (error: unknown) => error instanceof SandboxEscalationError && (error as { code?: unknown }).code === code
    )
  }

  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write', justification: 'Need writes' }, readOnlyPolicy, support),
    (error: unknown) =>
      error instanceof SandboxEscalationError &&
      (error as { code?: unknown }).code === 'SANDBOX_ESCALATION_UNAVAILABLE' &&
      /no approval service is composed/.test(error.message)
  )
  const noAgent = approvalRequesting('allowed-once')
  await assert.rejects(
    approveRequestedMode(
      noAgent.ctx,
      { callId: 'call-real', signal: controller.signal },
      { sandbox_permissions: 'workspace-write', justification: 'Need writes' },
      readOnlyPolicy,
      support
    ),
    (error: unknown) =>
      error instanceof SandboxEscalationError &&
      (error as { code?: unknown }).code === 'SANDBOX_ESCALATION_UNAVAILABLE' &&
      /no agent to route it through/.test(error.message)
  )
  await assert.rejects(
    approveRequestedMode(isolatedCtx(), exec, { sandbox_permissions: 'workspace-write' }, readOnlyPolicy, support),
    (error: unknown) =>
      error instanceof SandboxEscalationError &&
      (error as { code?: unknown }).code === 'SANDBOX_ESCALATION_INVALID_ARGUMENT' &&
      /requires a justification/.test(error.message)
  )

  const aborted = new AbortController()
  aborted.abort(new Error('stop now'))
  const cancelledAfterAbort = approvalRequesting('cancelled')
  await assert.rejects(
    approveRequestedMode(
      cancelledAfterAbort.ctx,
      { ...exec, signal: aborted.signal },
      { sandbox_permissions: 'workspace-write', justification: 'Need writes' },
      readOnlyPolicy,
      support
    ),
    /stop now/
  )
})

test('classifySettled reports denials, runner failures and unconfined facts', () => {
  const support = supportWith(makeHelpers(), true)
  assert.deepEqual(classifySettled(processResult(1, 'EACCES'), wrap, policy, support).sandbox, {
    mode: 'workspace-write',
    enforcement: 'partial',
    denied: true,
  })
  const failed = classifySettled(processResult(1, 'RUNNER_FAILED'), wrap, policy, support)
  assert.deepEqual(failed.sandbox, {
    mode: 'workspace-write',
    enforcement: 'partial',
    denied: false,
    runnerFailed: true,
  })
  assert.deepEqual(failed.runnerFailure, { detail: 'runner failed' })
  assert.deepEqual(classifySettled(processResult(0), undefined, policy, support), {
    sandbox: { mode: 'workspace-write', denied: false },
  })
  assert.deepEqual(classifySettled(processResult(0), undefined, undefined, support), {})
  assert.throws(() => foregroundFacts(processResult(1, 'RUNNER_FAILED'), wrap, policy, support), /sandbox unavailable: workspace-write: runner failed/)
  assert.equal(foregroundFacts(processResult(0), wrap, policy, support).sandbox?.denied, false)
})

test('runningSandboxFacts reports denial signatures observed before the exit status', () => {
  const support = supportWith(makeHelpers(), true)
  assert.deepEqual(runningSandboxFacts('echo EACCES', { wrap, policy, support }), {
    mode: 'workspace-write',
    enforcement: 'partial',
    denied: true,
  })
  assert.deepEqual(runningSandboxFacts('still working', { wrap, policy, support }), {
    mode: 'workspace-write',
    enforcement: 'partial',
    denied: false,
  })
  assert.deepEqual(runningSandboxFacts('EACCES', { wrap: undefined, policy, support }), {
    mode: 'workspace-write',
    denied: false,
  })
  assert.equal(runningSandboxFacts('EACCES', { wrap, policy, support: undefined }), undefined)
  assert.equal(runningSandboxFacts('EACCES', { wrap, policy: undefined, support }), undefined)
})

test('sandboxStartupFailure, jobDetailNote and spawnFailureNote classify runner failures consistently', () => {
  const support = supportWith(makeHelpers(), true)
  const sandbox = { wrap, policy, support }
  const runnerError = new Error('runner spawn failed')
  assert.ok(sandboxStartupFailure(runnerError, sandbox, 'C:\\workspace') instanceof FakeUnavailableError)
  assert.equal(sandboxStartupFailure(new Error('other'), sandbox, 'C:\\workspace'), undefined)
  assert.equal(sandboxStartupFailure(runnerError, { wrap: undefined, policy, support }, 'C:\\workspace'), undefined)
  assert.match(jobDetailNote(processResult(1, 'EACCES'), sandbox), /file access denied under workspace-write mode/)
  assert.match(jobDetailNote(processResult(1, 'EACCES'), sandbox), /escalation hint/)
  assert.equal(jobDetailNote(processResult(0), sandbox), '')
  assert.match(spawnFailureNote(runnerError, sandbox, 'C:\\workspace'), /sandbox runner itself failed/)
  assert.equal(spawnFailureNote(new Error('other'), sandbox, 'C:\\workspace'), '')
})
