import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent'
import { test } from 'vitest'
import piNiuShell from '@/index.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

interface PromptEvent {
  readonly systemPromptOptions: {
    readonly sections: Record<string, string>
    readonly toolSnippets: Record<string, string>
  }
}

function captureExtension() {
  const tools: ToolDefinition[] = []
  const commands = new Map<string, unknown>()
  const events = new Map<string, unknown>()
  const pi = {
    registerTool(tool: ToolDefinition) {
      tools.push(tool)
    },
    registerCommand(name: string, options: unknown) {
      commands.set(name, options)
    },
    on(name: string, handler: unknown) {
      events.set(name, handler)
      return () => {}
    },
  } as unknown as ExtensionAPI
  piNiuShell(pi)
  return { tools, commands, events }
}

test('the extension registers the niu tool, commands and lifecycle handlers', () => {
  const { tools, commands, events } = captureExtension()

  assert.equal(tools.length, 1)
  assert.equal(tools[0]?.name, 'niu')
  assert.equal(typeof tools[0]?.execute, 'function')
  assert.ok(commands.has('niu'))
  assert.ok(events.has('session_start'))
  assert.ok(events.has('session_shutdown'))
  assert.ok(events.has('before_agent_start'))
})

test('promptGuidance=false removes the niu section and tool snippet', () => {
  const dir = makeTempDir()
  const previous = process.env.PI_CODING_AGENT_DIR
  mkdirSync(join(dir, 'niu'), { recursive: true })
  writeFileSync(join(dir, 'niu', 'config.json'), JSON.stringify({ promptGuidance: false }), 'utf8')
  process.env.PI_CODING_AGENT_DIR = dir
  try {
    const { events } = captureExtension()
    const handler = events.get('before_agent_start') as (event: PromptEvent) => void
    const event = { systemPromptOptions: { sections: { niu: 'stale' }, toolSnippets: { niu: 'stale' } } }
    handler(event)
    assert.equal(event.systemPromptOptions.sections['niu'], undefined)
    assert.equal(event.systemPromptOptions.toolSnippets['niu'], undefined)
  } finally {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR
    else process.env.PI_CODING_AGENT_DIR = previous
    removeTempDir(dir)
  }
})
