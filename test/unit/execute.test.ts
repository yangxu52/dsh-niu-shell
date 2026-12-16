import assert from 'node:assert/strict'
import { test } from 'vitest'
import { ToolArgsError, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { DEFAULT_CONFIG } from '@/config.js'
import type { NiuRuntime } from '@/runtime/locate.js'
import { executeNiu, type ExecuteNiuContext } from '@/tool/execute.js'

const runtime: NiuRuntime = { executable: 'C:\\niu\\niu.exe', origin: 'config' }

function context(): ExecuteNiuContext {
  return {
    get: (name: string) => (name === 'shellEnv' ? { collect: () => ({}) } : undefined),
    logger: {},
    workingDirectory: { ensure: async () => process.cwd() },
  }
}

function exec(signal = new AbortController().signal): ToolRunContext {
  return { callId: 'call-1', rootCallId: 'root-1', signal } as unknown as ToolRunContext
}

test('executeNiu rejects an argv that exceeds the command-line budget after quoting', async () => {
  const command = '"'.repeat(32000)
  await assert.rejects(
    executeNiu({ ctx: context(), config: DEFAULT_CONFIG, runtime, support: undefined }, { description: 'Too many quotes', command }, exec()),
    (error: unknown) => error instanceof ToolArgsError && /Command line too long/.test(error.message)
  )
})

test('run_in_background=true is rejected with ToolArgsError when disabled', async () => {
  await assert.rejects(
    executeNiu(
      { ctx: context(), config: { ...DEFAULT_CONFIG, enableRunInBackground: false }, runtime, support: undefined },
      { description: 'Run in the background', command: 'echo hi', run_in_background: true },
      exec()
    ),
    (error: unknown) => error instanceof ToolArgsError && /run_in_background is disabled for this deployment/.test(error.message)
  )
})

test('unadvertised escalation fields are rejected with ToolArgsError', async () => {
  await assert.rejects(
    executeNiu(
      { ctx: context(), config: DEFAULT_CONFIG, runtime, support: undefined },
      { description: 'Escalate', command: 'echo hi', sandbox_permissions: 'workspace-write', justification: 'Need writes' },
      exec()
    ),
    (error: unknown) => error instanceof ToolArgsError && /not available in this composition/.test(error.message)
  )
})
