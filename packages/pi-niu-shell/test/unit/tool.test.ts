import assert from 'node:assert/strict'
import { test } from 'vitest'
import { DEFAULT_CONFIG } from '@/core/config-defaults.js'
import type { ExtensionToolContext } from '@earendil-works/pi-coding-agent'
import { NIU_PARAMETERS, buildNiuTool, buildUnavailableNiuTool } from '@/pi/tool.js'

const unavailable = { kind: 'unavailable' as const, failure: { detail: 'no runtime' } }

function fakeContext(): ExtensionToolContext {
  return { cwd: process.cwd(), signal: undefined } as unknown as ExtensionToolContext
}

test('the niu parameter schema exposes the v1 argument names', () => {
  const keys = Object.keys(NIU_PARAMETERS.properties)
  assert.deepEqual(keys.sort(), ['command', 'description', 'timeoutMs', 'workdir'])
})

test('buildNiuTool reports the unavailable runtime message from execute', async () => {
  const tool = buildNiuTool({ getConfig: () => DEFAULT_CONFIG, getRuntime: () => unavailable })
  await assert.rejects(tool.execute('call-1', { description: 'Say hi', command: 'echo hi' }, undefined, undefined, fakeContext()), /niu runtime is unavailable/)
})

test('buildUnavailableNiuTool throws the same unavailable message', async () => {
  const tool = buildUnavailableNiuTool({ detail: 'no runtime' })
  await assert.rejects(tool.execute('call-1', { description: 'Say hi', command: 'echo hi' }, undefined, undefined, fakeContext()), /niu runtime is unavailable/)
})

test('the tool advertises a prompt snippet and description', () => {
  const tool = buildNiuTool({ getConfig: () => DEFAULT_CONFIG, getRuntime: () => unavailable })
  assert.equal(tool.name, 'niu')
  assert.equal(tool.promptSnippet, 'Run a Bash command with niu (Windows Niubash runtime)')
  assert.match(tool.description, /niu\.exe -c/)
})
