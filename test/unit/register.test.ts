import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { applyNiu } from '@/plugin/register.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

interface FakeContext {
  readonly ctx: Context
  readonly logs: string[]
  readonly tools: Map<string, ToolDefinition>
  readonly sections: PromptSection[]
  dispose(): void
}

function makeFakeContext(root: string, extraServices: Record<string, unknown> = {}): FakeContext {
  const logs: string[] = []
  const tools = new Map<string, ToolDefinition>()
  const sections: PromptSection[] = []
  const disposers: Array<() => void> = []
  const services = new Map<string, unknown>([
    ['workingDirectory', { ensure: async () => root }],
    ['shellEnv', { collect: () => ({}) }],
    ...Object.entries(extraServices),
  ])
  const ctx = {
    logger: {
      warn: (message: string) => logs.push(`warn:${message}`),
      info: (message: string) => logs.push(`info:${message}`),
    },
    fiber: { state: 2 },
    get: (name: string) => services.get(name),
    tools: {
      register: (definition: ToolDefinition) => {
        tools.set(definition.name, definition)
        return () => {
          if (tools.get(definition.name) === definition) tools.delete(definition.name)
        }
      },
    },
    systemPrompt: {
      getSectionOrder: () => 1000,
      section: (section: PromptSection) => {
        sections.push(section)
        return () => {}
      },
    },
    effect: (execute: () => unknown) => {
      const disposer = execute()
      if (typeof disposer === 'function') disposers.push(disposer as () => void)
      return () => {}
    },
    inject: () => () => {},
  } as unknown as Context
  return {
    ctx,
    logs,
    tools,
    sections,
    dispose: () => {
      for (const disposer of disposers.splice(0)) disposer()
    },
  }
}

async function waitForTool(fake: FakeContext, name: string, timeoutMs = 5000): Promise<ToolDefinition> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const definition = fake.tools.get(name)
    if (definition !== undefined) return definition
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`tool ${name} was not registered; logs:\n${fake.logs.join('\n')}`)
}

test('applyNiu registers niu, adds the preference section and disposes the tool cleanly', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root)
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable })
    const definition = await waitForTool(fake, 'niu')
    assert.equal(definition.name, 'niu')
    assert.match(definition.description, /native Windows GNU Bash 5\.3/)

    const parameters = definition.parameters as {
      properties?: Record<string, unknown>
      required?: readonly string[]
    }
    assert.ok(parameters.properties?.command !== undefined)
    assert.ok(parameters.properties?.description !== undefined)
    assert.ok(parameters.properties?.timeoutMs !== undefined)
    assert.ok(parameters.properties?.workdir !== undefined)
    assert.equal(parameters.properties?.run_in_background, undefined)
    assert.equal(parameters.properties?.sandbox_permissions, undefined)
    assert.deepEqual([...(parameters.required ?? [])].sort(), ['command', 'description'])

    assert.equal(fake.sections.length, 1)
    assert.equal(fake.sections[0]?.name, 'tool:niu')
    assert.equal(fake.sections[0]?.order, 1005)
    assert.equal(fake.sections[0]?.interpolate, false)
    assert.match(String(fake.sections[0]?.text), /Shell choice \(niu\)/)
    assert.match(String(fake.sections[0]?.text), /niu is the default shell tool/)
    assert.match(definition.description, /niu is the default shell tool/)
    assert.ok(
      fake.logs.some((line) => line.startsWith('info:niu: using config runtime at ') && line.includes(executable)),
      fake.logs.join('\n')
    )

    assert.deepEqual(definition.presentCall?.({ command: 'echo hi', description: 'Say hi' }), {
      card: 'terminal',
      title: 'echo hi',
      description: 'Say hi',
    })
    const presented = definition.presentResult?.(
      { command: 'echo hi', description: 'Say hi' },
      { content: [{ type: 'text', text: 'hi\n[exit code: 7]' }], isError: false }
    )
    assert.equal(presented?.card, 'terminal')
    if (presented?.card === 'terminal') assert.equal(presented.exitCode, 7)

    const timedOut = definition.presentResult?.(
      { command: 'sleep 5', description: 'Sleep' },
      { content: [{ type: 'text', text: '(no output)\n[timed out after 1000ms]' }], isError: false }
    )
    assert.equal(timedOut?.card, 'terminal')
    if (timedOut?.card === 'terminal') {
      assert.equal(timedOut.exitCode, undefined)
      assert.equal(timedOut.output, '(no output)\n[timed out after 1000ms]')
    }

    fake.dispose()
    assert.equal(fake.tools.size, 0)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('tool description and prompt section agree on the default-shell wording', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root)
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable })
    const definition = await waitForTool(fake, 'niu')
    const wording =
      'On this Windows host, niu is the default shell tool for bash-like command-line work: pipelines, loops, scripts, Unix tools, git, builds and tests.'
    assert.ok(definition.description.includes(wording), definition.description)
    assert.ok(String(fake.sections[0]?.text).includes(wording), String(fake.sections[0]?.text))
    fake.dispose()
    assert.equal(fake.tools.size, 0)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('promptGuidance=false suppresses every prompt section', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  try {
    const ready = makeFakeContext(root)
    try {
      const executable = join(root, 'niu.exe')
      writeFileSync(executable, 'MZ')
      applyNiu(ready.ctx, { runtimePath: executable, promptGuidance: false })
      const definition = await waitForTool(ready, 'niu')
      assert.match(definition.description, /niu is the default shell tool/)
      assert.equal(ready.sections.length, 0)
      ready.dispose()
      assert.equal(ready.tools.size, 0)
    } finally {
      ready.dispose()
    }

    const missing = makeFakeContext(root)
    try {
      applyNiu(missing.ctx, { runtimePath: join(root, 'missing-dir', 'niu.exe'), promptGuidance: false })
      const definition = await waitForTool(missing, 'niu')
      assert.match(definition.description, /Unavailable: the niu runtime could not be located/)
      assert.equal(missing.sections.length, 0)
      missing.dispose()
      assert.equal(missing.tools.size, 0)
    } finally {
      missing.dispose()
    }
  } finally {
    removeTempDir(root)
  }
})

test('unavailable tool advertises the same parameters as the ready tool', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const services = { jobs: {}, sandbox: {}, sandboxPolicy: {} }
  const ready = makeFakeContext(root, services)
  const unavailable = makeFakeContext(root, services)
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(ready.ctx, { runtimePath: executable })
    applyNiu(unavailable.ctx, { runtimePath: join(root, 'missing-dir', 'niu.exe') })
    const readyTool = await waitForTool(ready, 'niu')
    const missingTool = await waitForTool(unavailable, 'niu')

    assert.deepEqual(missingTool.parameters, readyTool.parameters)
    const properties = (missingTool.parameters as { properties?: Record<string, unknown> }).properties
    assert.ok(properties?.run_in_background !== undefined)
    assert.ok(properties?.sandbox_permissions !== undefined)

    const args = { command: 'echo hi', description: 'Say hi' }
    assert.deepEqual(missingTool.presentCall?.(args), readyTool.presentCall?.(args))
    assert.equal(missingTool.presentCall?.(args)?.card, 'terminal')
    const failed = missingTool.presentResult?.(args, {
      content: [{ type: 'text', text: 'The niu runtime is unavailable, so the niu tool cannot run commands.' }],
      isError: true,
    })
    assert.equal(failed?.card, 'generic')

    ready.dispose()
    unavailable.dispose()
    assert.equal(ready.tools.size, 0)
    assert.equal(unavailable.tools.size, 0)
  } finally {
    ready.dispose()
    unavailable.dispose()
    removeTempDir(root)
  }
})

test('applyNiu registers a failing stub for an invalid runtimePath and never silently uses the bundled runtime', async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root)
  try {
    const missing = join(root, 'missing-dir', 'niu.exe')
    applyNiu(fake.ctx, { runtimePath: missing })
    const definition = await waitForTool(fake, 'niu')
    assert.match(definition.description, /Unavailable: the niu runtime could not be located or materialized/)
    assert.equal(fake.sections.length, 1)
    assert.match(String(fake.sections[0]?.text), /niu unavailable/)
    assert.ok(
      fake.logs.some((line) => line.startsWith('warn:niu: runtime unavailable:') && line.includes('niu runtimePath is not accessible')),
      fake.logs.join('\n')
    )
    assert.ok(!fake.logs.some((line) => line.includes('using bundled runtime')), fake.logs.join('\n'))
    await assert.rejects(
      definition.execute({ description: 'Say hi', command: 'echo hi' }, {
        callId: 'call-1',
        rootCallId: 'call-1',
        signal: new AbortController().signal,
      } as never),
      /The niu runtime is unavailable/
    )
    fake.dispose()
    assert.equal(fake.tools.size, 0)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})
