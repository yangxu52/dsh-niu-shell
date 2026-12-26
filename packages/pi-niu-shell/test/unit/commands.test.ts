import assert from 'node:assert/strict'
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent'
import { test } from 'vitest'
import { createManagedRuntime } from '@/core/runtime/managed.js'
import { registerNiuCommands } from '@/pi/commands.js'
import type { SharedRuntimeState } from '@/pi/runtime-state.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

interface CapturedCommand {
  readonly description?: string
  readonly handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>
}

function capture() {
  let command: CapturedCommand | undefined
  const pi = {
    registerCommand(name: string, options: CapturedCommand) {
      assert.equal(name, 'niu')
      command = options
    },
  } as unknown as ExtensionAPI
  return {
    pi,
    get command() {
      return command
    },
  }
}

function context() {
  const messages: string[] = []
  const ctx = {
    hasUI: false,
    ui: {
      notify(message: string) {
        messages.push(message)
      },
    },
  } as unknown as ExtensionCommandContext
  return { ctx, messages }
}

function state(managed: SharedRuntimeState['managed']): SharedRuntimeState {
  return { managed, timers: new Set(), autoInstallRunning: false, refresh: undefined }
}

test('registerNiuCommands registers the niu command with a handler', () => {
  const captured = capture()
  const managed = createManagedRuntime({ root: makeTempDir() })
  registerNiuCommands(captured.pi, state(managed), () => {})
  assert.ok(captured.command !== undefined)
  assert.match(captured.command.description ?? '', /niu runtime/)
})

test('niu status reports runtime state and niu source changes the download source', async () => {
  const dir = makeTempDir()
  try {
    const managed = createManagedRuntime({ root: dir })
    const captured = capture()
    registerNiuCommands(captured.pi, state(managed), () => {})
    const { ctx, messages } = context()
    await captured.command!.handler('status', ctx)
    assert.match(messages[0] ?? '', /niu runtime status/)
    await captured.command!.handler('source ghproxy', ctx)
    assert.equal(managed.state().source, 'ghproxy')
    assert.match(messages.at(-1) ?? '', /ghproxy/)
  } finally {
    removeTempDir(dir)
  }
})
