import { defineTool, type ParameterSchemaSpec } from '@deepseek-ai/dsh-tools'
import { parseExitStatus } from '@deepseek-ai/dsh-shell'
import { canPromoteOnTimeout, canRunInBackground, type NiuConfig } from '../config.js'
import { executeNiu, type ExecuteNiuContext } from './execute.js'
import { renderForegroundResult, renderPromoted } from './render.js'
import { DESCRIPTION, TOOL_NAME, UNAVAILABLE_DESCRIPTION, unavailableMessage, type RuntimeFailure } from '../prompt.js'
import { OUTPUT_SCHEMA, type NiuResultValue } from './schema.js'
import type { NiuArgs } from './params.js'
import type { NiuRuntime } from '../runtime/locate.js'
import type { SandboxSupport } from '../sandbox/policy.js'

const SANDBOX_PERMISSIONS_DESCRIPTION =
  'The narrowest wider sandbox mode for a one-shot retry of the exact command the sandbox just denied; ' + 'the retry asks the user for approval.'

function parameters(
  background: boolean,
  promote: boolean,
  escalationModes: readonly string[] = [],
  permissionDescription: string = SANDBOX_PERMISSIONS_DESCRIPTION
): ParameterSchemaSpec {
  return {
    description: {
      type: 'string',
      required: true,
      description:
        'Clear, concise description of what this command does in active voice, ' +
        '5-10 words (shown in the UI). Examples: "ls" → "List files in current directory"; ' +
        '"git status" → "Show working tree status"; "npm test" → "Run the test suite".',
    },
    command: { type: 'string', required: true, description: 'The bash command to execute (bash syntax, not PowerShell).' },
    timeoutMs: {
      type: 'number',
      description: promote
        ? 'Timeout in milliseconds. The executor applies its configured default and cap; on expiry the command moves to the background as a job instead of being killed.'
        : 'Timeout in milliseconds. The executor applies its configured default and cap, and kills the command on expiry.',
    },
    workdir: {
      type: 'string',
      description: 'Working directory for this command. Defaults to the session workspace; a relative path is resolved against it.',
    },
    ...(background
      ? {
          run_in_background: {
            type: 'boolean' as const,
            description: 'Run in the background and return a job id immediately (collect with job_output, stop with job_kill). No timeout applies.',
          },
        }
      : {}),
    ...(escalationModes.length > 0
      ? {
          sandbox_permissions: {
            type: 'string' as const,
            enum: [...escalationModes],
            description: permissionDescription,
          },
          justification: {
            type: 'string' as const,
            description:
              "Required with sandbox_permissions: one sentence for the user explaining why this exact command needs the wider access. Use the language of the user's current request.",
          },
        }
      : {}),
  }
}

export interface BuildNiuToolOptions {
  readonly ctx: ExecuteNiuContext
  readonly config: NiuConfig
  readonly runtime: NiuRuntime
  readonly jobs: unknown
  readonly support: SandboxSupport | undefined
}

export function buildNiuTool(options: BuildNiuToolOptions) {
  const { ctx, config, runtime, support } = options
  const jobsAvailable = options.jobs !== undefined
  const background = canRunInBackground(config, jobsAvailable)
  const promote = canPromoteOnTimeout(config, jobsAvailable)
  const permissionDescription = support?.h?.sandboxPermissionsDescription?.('command') ?? SANDBOX_PERMISSIONS_DESCRIPTION

  return defineTool({
    name: TOOL_NAME,
    description: DESCRIPTION,
    parameters: parameters(background, promote, support?.escalationModes ?? [], permissionDescription),
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [
        {
          type: 'text',
          text:
            value.kind === 'background'
              ? `started background job ${value.jobId}`
              : value.kind === 'promoted'
                ? renderPromoted(value)
                : renderForegroundResult(value, support === undefined || value.sandbox === undefined ? [] : support.notes(value.sandbox)),
        },
      ],
      presentationMeta: (_args, value) => ({ cwd: value.cwd, kind: value.kind }),
    },
    async execute(args, exec) {
      return (await executeNiu({ ctx, config, runtime, support }, args, exec)) as NiuResultValue
    },
    presentCall(rawArgs) {
      const args = rawArgs as unknown as NiuArgs
      if (args.run_in_background === true) {
        return {
          card: 'generic',
          title: args.command,
          kind: 'execute',
          rawInput: args.command,
          content: [{ type: 'text', text: args.description }],
        }
      }
      return {
        card: 'terminal',
        title: args.command,
        description: args.description,
        ...(args.workdir !== undefined ? { cwd: args.workdir } : {}),
      }
    },
    presentResult(rawArgs, result) {
      const block = result.content.length === 1 ? result.content[0] : undefined
      if (block === undefined || block.type !== 'text') return undefined
      const raw = block.text
      const args = rawArgs as unknown as NiuArgs
      const isBackground = args.run_in_background === true
      const legacyValue = (result as { readonly value?: { readonly kind?: unknown } }).value
      const metaKind =
        typeof result.meta === 'object' && result.meta !== null && !Array.isArray(result.meta) ? (result.meta as { readonly kind?: unknown }).kind : undefined
      const isPromoted = metaKind === 'promoted' || legacyValue?.kind === 'promoted'
      if (isBackground || isPromoted || result.isError) {
        return {
          card: 'generic',
          content: [{ type: 'text', text: `\`\`\`console\n${raw.replace(/\n+$/, '')}\n\`\`\`` }],
        }
      }
      const hasStatus = /\n(?:\[exit code: \d+\]|\[killed by signal: [^\]\n]+\])$/.test(raw)
      if (!hasStatus) return { card: 'terminal', output: raw }
      const { body, ...exit } = parseExitStatus(raw)
      return { card: 'terminal', output: body, ...exit }
    },
  })
}

export function buildUnavailableTool(failure: RuntimeFailure) {
  return defineTool({
    name: TOOL_NAME,
    description: UNAVAILABLE_DESCRIPTION,
    parameters: parameters(false, false, []),
    output: {
      schema: OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: value.kind === 'foreground' ? renderForegroundResult(value) : '' }],
      presentationMeta: (_args, value) => ({ cwd: value.cwd, kind: value.kind }),
    },
    async execute() {
      throw new Error(unavailableMessage(failure))
    },
  })
}
