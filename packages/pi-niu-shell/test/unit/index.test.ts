import assert from 'node:assert/strict'
import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent'
import { test } from 'vitest'
import piNiuShell from '@/index.js'

test('the extension registers the niu tool, commands and lifecycle handlers', () => {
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

  assert.equal(tools.length, 1)
  assert.equal(tools[0]?.name, 'niu')
  assert.equal(typeof tools[0]?.execute, 'function')
  assert.ok(commands.has('niu'))
  assert.ok(events.has('session_start'))
  assert.ok(events.has('session_shutdown'))
  assert.ok(events.has('before_agent_start'))
})
