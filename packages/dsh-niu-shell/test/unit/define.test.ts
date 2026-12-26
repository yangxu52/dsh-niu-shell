import assert from 'node:assert/strict'
import { test } from 'vitest'
import type { JobRegistry } from '@deepseek-ai/dsh-jobs'
import { DEFAULT_CONFIG, type NiuConfig } from '@/config.js'
import type { NiuRuntime } from '@/runtime/locate.js'
import type { SandboxSupport } from '@/sandbox/policy.js'
import { buildNiuTool, buildUnavailableTool } from '@/tool/define.js'
import type { ExecuteNiuContext } from '@/tool/execute.js'
import type { NiuResultValue } from '@/tool/schema.js'

const runtime: NiuRuntime = { executable: 'C:\\niu\\niu.exe', origin: 'config' }
const jobs = {} as JobRegistry

function context(): ExecuteNiuContext {
  return {
    get: (name: string) => (name === 'shellEnv' ? { collect: () => ({}) } : undefined),
    logger: {},
    workingDirectory: { ensure: async () => process.cwd() },
  }
}

function support(
  escalationModes: SandboxSupport['escalationModes'] = ['workspace-write', 'danger-full-access'],
  notes: SandboxSupport['notes'] = () => []
): SandboxSupport {
  return { h: undefined, available: escalationModes.length > 0, escalationModes, notes }
}

type ParameterProperties = Record<string, { enum?: readonly string[]; description?: string }>

function properties(definition: ReturnType<typeof buildNiuTool>): ParameterProperties {
  return (definition.parameters as { properties?: ParameterProperties }).properties ?? {}
}

function tool(config: NiuConfig = DEFAULT_CONFIG, registry: JobRegistry | undefined = undefined, sandbox: SandboxSupport | undefined = undefined) {
  return buildNiuTool({ ctx: context(), config, runtime, jobs: registry, support: sandbox })
}

function render(definition: ReturnType<typeof buildNiuTool>, args: unknown, result: NiuResultValue): string {
  const value = result as unknown as Parameters<typeof definition.output.render>[1]
  const blocks = definition.output.render(args, value)
  const block = blocks[0]
  assert.equal(block?.type, 'text')
  return block.type === 'text' ? block.text : ''
}

function presentationMeta(definition: ReturnType<typeof buildNiuTool>, args: unknown, result: NiuResultValue) {
  const value = result as unknown as Parameters<typeof definition.output.render>[1]
  return definition.output.presentationMeta?.(args, value)
}

test('tool parameters advertise optional capabilities only when the composition provides them', () => {
  const bare = tool()
  assert.deepEqual(Object.keys(properties(bare)).sort(), ['command', 'description', 'timeoutMs', 'workdir'])
  assert.match(properties(bare).timeoutMs?.description ?? '', /kills the command on expiry/)

  const background = tool(DEFAULT_CONFIG, jobs)
  assert.ok(background.parameters !== undefined)
  assert.ok(properties(background).run_in_background !== undefined)
  assert.equal(properties(background).sandbox_permissions, undefined)
  assert.match(properties(background).timeoutMs?.description ?? '', /moves to the background as a job instead of being killed/)

  const noBackground = tool({ ...DEFAULT_CONFIG, enableRunInBackground: false }, jobs)
  assert.equal(properties(noBackground).run_in_background, undefined)
  assert.match(properties(noBackground).timeoutMs?.description ?? '', /kills the command on expiry/)

  const noPromotion = tool({ ...DEFAULT_CONFIG, promoteOnTimeout: false }, jobs)
  assert.ok(properties(noPromotion).run_in_background !== undefined)
  assert.match(properties(noPromotion).timeoutMs?.description ?? '', /kills the command on expiry/)

  const sandboxed = tool(DEFAULT_CONFIG, undefined, support())
  assert.equal(properties(sandboxed).run_in_background, undefined)
  assert.deepEqual(properties(sandboxed).sandbox_permissions?.enum, ['workspace-write', 'danger-full-access'])
  assert.ok(properties(sandboxed).justification !== undefined)

  const full = tool(DEFAULT_CONFIG, jobs, support())
  assert.ok(properties(full).run_in_background !== undefined)
  assert.deepEqual(properties(full).sandbox_permissions?.enum, ['workspace-write', 'danger-full-access'])
})

test('the unavailable tool keeps the same parameter surface and fails with the runtime details', async () => {
  const ready = tool(DEFAULT_CONFIG, jobs, support())
  const unavailable = buildUnavailableTool({
    failure: { detail: 'executable not found', runtimePath: 'C:\\missing\\niu.exe' },
    config: DEFAULT_CONFIG,
    jobs,
    support: support(),
  })
  assert.deepEqual(unavailable.parameters, ready.parameters)
  await assert.rejects(
    unavailable.execute({ description: 'Run niu', command: 'echo hi' }, {} as never),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes('Configured runtimePath: C:\\missing\\niu.exe') &&
      error.message.includes('Details: executable not found')
  )
})

test('presentCall distinguishes terminal and background execute cards', () => {
  const definition = tool()
  assert.deepEqual(definition.presentCall?.({ description: 'Say hi', command: 'echo hi' }), {
    card: 'terminal',
    title: 'echo hi',
    description: 'Say hi',
  })
  assert.deepEqual(definition.presentCall?.({ description: 'List files', command: 'ls', workdir: 'sub' }), {
    card: 'terminal',
    title: 'ls',
    description: 'List files',
    cwd: 'sub',
  })
  assert.deepEqual(definition.presentCall?.({ description: 'Wait', command: 'sleep 5', run_in_background: true }), {
    card: 'generic',
    title: 'sleep 5',
    kind: 'execute',
    rawInput: 'sleep 5',
    content: [{ type: 'text', text: 'Wait' }],
  })
})

test('presentResult only reports an exit status for successful terminal output with a status marker', () => {
  const definition = tool()
  const args = { description: 'Exit seven', command: 'exit 7' }
  const nonZero = definition.presentResult?.(args, { content: [{ type: 'text', text: 'oops\n[exit code: 7]' }], isError: false })
  assert.equal(nonZero?.card, 'terminal')
  if (nonZero?.card === 'terminal') {
    assert.equal(nonZero.exitCode, 7)
    assert.equal(nonZero.output, 'oops')
  }

  const unknown = definition.presentResult?.(args, {
    content: [{ type: 'text', text: '(no output)\n[timed out after 1000ms]' }],
    isError: false,
  })
  assert.equal(unknown?.card, 'terminal')
  if (unknown?.card === 'terminal') {
    assert.equal(unknown.exitCode, undefined)
    assert.equal(unknown.output, '(no output)\n[timed out after 1000ms]')
  }

  const nullMarker = definition.presentResult?.(args, {
    content: [{ type: 'text', text: '(no output)\n[exit code: null]' }],
    isError: false,
  })
  assert.equal(nullMarker?.card, 'terminal')
  if (nullMarker?.card === 'terminal') assert.equal(nullMarker.exitCode, undefined)

  const killed = definition.presentResult?.(args, {
    content: [{ type: 'text', text: 'stopped\n[killed by signal: SIGKILL]' }],
    isError: false,
  })
  assert.equal(killed?.card, 'terminal')
  if (killed?.card === 'terminal') assert.equal(killed.exitCode, undefined)

  const multiBlock = definition.presentResult?.(args, {
    content: [
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ],
    isError: false,
  })
  assert.equal(multiBlock, undefined)
})

test('presentResult uses a generic console card for background, promoted and error results', () => {
  const definition = tool()
  const background = definition.presentResult?.(
    { description: 'Wait', command: 'sleep 5', run_in_background: true },
    { content: [{ type: 'text', text: 'started background job niu-1' }], isError: false, meta: { kind: 'background' } }
  )
  assert.equal(background?.card, 'generic')
  if (background?.card === 'generic') {
    const content = background.content
    assert.ok(content !== undefined)
    assert.equal(content[0]?.type, 'text')
    if (content[0]?.type === 'text') assert.match(content[0].text, /```console\nstarted background job niu-1\n```/)
  }

  const promoted = definition.presentResult?.(
    { description: 'Slow', command: 'sleep 5' },
    { content: [{ type: 'text', text: '[still running after 1000ms; moved to background job niu-2]' }], isError: false, meta: { kind: 'promoted' } }
  )
  assert.equal(promoted?.card, 'generic')

  const failed = definition.presentResult?.(
    { description: 'Bad', command: 'exit 1' },
    { content: [{ type: 'text', text: 'Error: boom' }], isError: true, meta: { kind: 'foreground' } }
  )
  assert.equal(failed?.card, 'generic')
})

test('output render appends sandbox notes only to foreground results and presentation metadata keeps the result kind', () => {
  const seen: unknown[] = []
  const notes = (facts: Parameters<SandboxSupport['notes']>[0]): string[] => {
    seen.push(facts)
    return ['[sandbox: file access denied under workspace-write mode]', '[sandbox escalation hint: command]']
  }
  const definition = tool(DEFAULT_CONFIG, jobs, support(undefined, notes))
  const foreground: NiuResultValue = {
    kind: 'foreground',
    cwd: 'C:\\work',
    exitCode: 1,
    signal: null,
    timedOut: false,
    aborted: false,
    timeoutMs: 1000,
    stdout: { text: 'out', truncated: false },
    stderr: { text: 'err', truncated: false },
    sandbox: { mode: 'workspace-write', enforcement: 'partial', denied: true },
  }
  const args = { description: 'Denied', command: 'touch ../x' }
  const text = render(definition, args, foreground)
  assert.match(text, /out/)
  assert.match(text, /\[sandbox: file access denied under workspace-write mode\]/)
  assert.match(text, /\[sandbox escalation hint: command\]/)
  assert.deepEqual(seen, [{ mode: 'workspace-write', enforcement: 'partial', denied: true }])
  assert.deepEqual(presentationMeta(definition, args, foreground), { cwd: 'C:\\work', kind: 'foreground' })

  const background: NiuResultValue = { kind: 'background', jobId: 'niu-1', cwd: 'C:\\work' }
  assert.equal(render(definition, { description: 'Run', command: 'sleep 5', run_in_background: true }, background), 'started background job niu-1')
  assert.deepEqual(presentationMeta(definition, {}, background), { cwd: 'C:\\work', kind: 'background' })

  const promoted: NiuResultValue = { kind: 'promoted', cwd: 'C:\\work', jobId: 'niu-2', timeoutMs: 1000, output: 'still running' }
  assert.match(render(definition, args, promoted), /niu-2/)
  assert.deepEqual(presentationMeta(definition, args, promoted), { cwd: 'C:\\work', kind: 'promoted' })
  assert.equal(seen.length, 1)
})
