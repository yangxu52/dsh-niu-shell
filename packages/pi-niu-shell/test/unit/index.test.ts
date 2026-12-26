import assert from 'node:assert/strict'
import type { ExtensionAPI, ToolDefinition } from '@earendil-works/pi-coding-agent'
import { test } from 'vitest'
import piNiuShell from '@/index.js'

test('the extension registers the niu tool', () => {
  const tools: ToolDefinition[] = []
  const pi = {
    registerTool(tool: ToolDefinition) {
      tools.push(tool)
    },
  } as unknown as ExtensionAPI

  piNiuShell(pi)

  assert.equal(tools.length, 1)
  assert.equal(tools[0]?.name, 'niu')
  assert.equal(typeof tools[0]?.execute, 'function')
})
