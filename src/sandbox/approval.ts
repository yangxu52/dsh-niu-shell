import type { EscalationApprover, SandboxExecutionPolicy, SandboxMode } from '@deepseek-ai/dsh-sandbox'
import { ToolArgsError } from '@deepseek-ai/dsh-tools'
import { TOOL_NAME, type NiuArgs } from '../contracts.js'
import type { ContextLike, SandboxHelpers, SandboxSupport } from './policy.js'

export interface ApprovalExecution {
  readonly agent?: { readonly session?: unknown } | undefined
  readonly callId: string
  readonly signal: AbortSignal
}

export async function approveRequestedMode(
  ctx: ContextLike,
  exec: ApprovalExecution,
  args: Pick<NiuArgs, 'sandbox_permissions' | 'justification'>,
  standing: SandboxExecutionPolicy | undefined,
  support: SandboxSupport | undefined
): Promise<SandboxMode | undefined> {
  const sandboxPermissions = args.sandbox_permissions
  const justification = sandboxPermissions === undefined && args.justification?.trim() === '' ? undefined : args.justification
  if (sandboxPermissions === undefined && justification === undefined) return undefined

  const h: SandboxHelpers | undefined = support?.h
  if (h === undefined) {
    throw new ToolArgsError(['sandbox_permissions and justification are not available in this composition (no sandboxing executor to escalate)'])
  }
  h.validateEscalationArgs(sandboxPermissions, justification)
  if (sandboxPermissions === undefined) return undefined
  if (sandboxPermissions === standing?.mode) return undefined
  if (standing === undefined || support === undefined || support.escalationModes.length === 0) {
    throw new h.SandboxEscalationError(
      'sandbox_permissions is not available in this composition (no sandboxPolicy to escalate from)',
      'SANDBOX_ESCALATION_UNAVAILABLE'
    )
  }
  type ApprovalAgent = NonNullable<ApprovalExecution['agent']>
  return await h.approveEscalation(
    {
      requestedMode: sandboxPermissions,
      justification: justification ?? '',
      effectiveMode: standing.mode,
      subject: 'command',
    },
    {
      approver: ctx.get('approval') as EscalationApprover<ApprovalAgent, string> | undefined,
      agent: exec.agent,
      callId: exec.callId,
      toolName: TOOL_NAME,
      signal: exec.signal,
    }
  )
}
