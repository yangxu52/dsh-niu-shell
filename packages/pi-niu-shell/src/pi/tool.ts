import { defineTool } from '@earendil-works/pi-coding-agent'
import { Type } from 'typebox'
import type { NiuConfig } from '../core/config-defaults.js'
import { TOOL_NAME } from '../core/contracts.js'
import { renderForegroundResult } from '../core/render.js'
import { executeNiu } from './execute.js'
import { DESCRIPTION, PROMPT_SNIPPET, UNAVAILABLE_DESCRIPTION, unavailableMessage, type RuntimeFailure } from './prompt.js'
import type { RuntimeSnapshot } from './runtime-state.js'

export interface BuildNiuToolOptions {
  readonly getConfig: () => NiuConfig
  readonly getRuntime: () => RuntimeSnapshot
}

export const NIU_PARAMETERS = Type.Object({
  description: Type.String({
    description:
      'Clear, concise description of what this command does in active voice, ' +
      '5-10 words (shown in the UI). Examples: "ls" → "List files in current directory"; ' +
      '"git status" → "Show working tree status"; "npm test" → "Run the test suite".',
  }),
  command: Type.String({ description: 'The bash command to execute (bash syntax, not PowerShell).' }),
  timeoutMs: Type.Optional(
    Type.Number({
      description: 'Timeout in milliseconds. The executor applies its configured default and cap, and kills the command on expiry.',
    })
  ),
  workdir: Type.Optional(
    Type.String({ description: 'Working directory for this command. Defaults to the session working directory; a relative path is resolved against it.' })
  ),
})

export function buildNiuTool(options: BuildNiuToolOptions) {
  return defineTool({
    name: TOOL_NAME,
    label: 'Niu Bash',
    description: DESCRIPTION,
    promptSnippet: PROMPT_SNIPPET,
    parameters: NIU_PARAMETERS,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const snapshot = options.getRuntime()
      if (snapshot.kind === 'unavailable') throw new Error(unavailableMessage(snapshot.failure))
      const effectiveSignal = signal ?? ctx.signal
      const executionContext = effectiveSignal === undefined ? { cwd: ctx.cwd } : { cwd: ctx.cwd, signal: effectiveSignal }
      const result = await executeNiu({ config: options.getConfig(), runtime: snapshot.runtime }, params, executionContext)
      return {
        content: [{ type: 'text' as const, text: renderForegroundResult(result) }],
        details: result,
      }
    },
  })
}

export function buildUnavailableNiuTool(failure: RuntimeFailure) {
  return defineTool({
    name: TOOL_NAME,
    label: 'Niu Bash',
    description: UNAVAILABLE_DESCRIPTION,
    promptSnippet: PROMPT_SNIPPET,
    parameters: NIU_PARAMETERS,
    async execute() {
      throw new Error(unavailableMessage(failure))
    },
  })
}
