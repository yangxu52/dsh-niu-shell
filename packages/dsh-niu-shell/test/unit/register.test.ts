import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import * as sandboxModule from '@deepseek-ai/dsh-sandbox'
import type { PromptSection } from '@deepseek-ai/dsh-system-prompt'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { applyNiu } from '@/plugin/register.js'
import type { SandboxHelpers } from '@/sandbox/policy.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

interface FakeContext {
  readonly ctx: Context
  readonly logs: string[]
  readonly tools: Map<string, ToolDefinition>
  readonly sections: PromptSection[]
  setState(state: number): void
  setServices(patch: Record<string, unknown | undefined>): void
  failNextRegisters(count?: number): void
  dispose(): void
}

interface FakeInjectRecord {
  readonly deps: readonly string[]
  readonly callback: (child: { effect: (execute: () => unknown) => () => void }) => void
  readonly cleanups: Array<() => void>
  active: boolean
}

function makeFakeContext(root: string, extraServices: Record<string, unknown> = {}, initialState = 2): FakeContext {
  const logs: string[] = []
  const tools = new Map<string, ToolDefinition>()
  const sections: PromptSection[] = []
  const disposers: Array<() => void> = []
  const injects: FakeInjectRecord[] = []
  const statusListeners = new Set<(fiber: unknown, oldState: number) => void>()
  const fiber = { state: initialState }
  let failuresRemaining = 0
  const services = new Map<string, unknown>([
    ['workingDirectory', { ensure: async () => root }],
    ['shellEnv', { collect: () => ({}) }],
    ...Object.entries(extraServices),
  ])
  const depsAvailable = (record: FakeInjectRecord): boolean => record.deps.every((name) => services.has(name))
  const childContext = (record: FakeInjectRecord): { effect: (execute: () => unknown) => () => void } => ({
    effect: (execute) => {
      const disposer = execute()
      if (typeof disposer === 'function') record.cleanups.push(disposer as () => void)
      return () => {}
    },
  })
  const deactivate = (record: FakeInjectRecord): void => {
    if (!record.active) return
    record.active = false
    for (const cleanup of record.cleanups.splice(0).reverse()) cleanup()
  }
  const syncInjections = (): void => {
    for (const record of injects) {
      if (record.active && !depsAvailable(record)) deactivate(record)
    }
    for (const record of injects) {
      if (!record.active && depsAvailable(record)) {
        record.active = true
        record.callback(childContext(record))
      }
    }
  }
  const ctx = {
    logger: {
      warn: (message: string) => logs.push(`warn:${message}`),
      info: (message: string) => logs.push(`info:${message}`),
    },
    fiber,
    get: (name: string) => services.get(name),
    tools: {
      register: (definition: ToolDefinition) => {
        if (failuresRemaining > 0) {
          failuresRemaining -= 1
          throw new Error('register boom')
        }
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
    on: (name: string, listener: (fiber: unknown, oldState: number) => void) => {
      if (name === 'internal/status') statusListeners.add(listener)
      return () => {
        statusListeners.delete(listener)
      }
    },
    inject: (deps: string[], callback: FakeInjectRecord['callback']) => {
      const record: FakeInjectRecord = { deps: [...deps], callback, cleanups: [], active: false }
      injects.push(record)
      syncInjections()
      return () => {
        deactivate(record)
        const index = injects.indexOf(record)
        if (index >= 0) injects.splice(index, 1)
      }
    },
  } as unknown as Context
  return {
    ctx,
    logs,
    tools,
    sections,
    setState: (state) => {
      const previous = fiber.state
      if (previous === state) return
      fiber.state = state
      for (const listener of [...statusListeners]) listener(fiber, previous)
    },
    setServices: (patch) => {
      for (const [name, value] of Object.entries(patch)) {
        if (value === undefined) services.delete(name)
        else services.set(name, value)
      }
      syncInjections()
    },
    failNextRegisters: (count = 1) => {
      failuresRemaining = count
    },
    dispose: () => {
      for (const disposer of disposers.splice(0)) disposer()
      for (const record of [...injects].reverse()) deactivate(record)
      injects.length = 0
      statusListeners.clear()
    },
  }
}

function toolParameters(definition: ToolDefinition): Record<string, unknown> {
  return (definition.parameters as { properties?: Record<string, unknown> }).properties ?? {}
}

async function waitForTool(
  fake: FakeContext,
  name: string,
  accept: (definition: ToolDefinition) => boolean = () => true,
  timeoutMs = 5000
): Promise<ToolDefinition> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const definition = fake.tools.get(name)
    if (definition !== undefined && accept(definition)) return definition
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail(`tool ${name} was not registered; logs:\n${fake.logs.join('\n')}`)
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  assert.fail('condition was not reached in time')
}

const sandboxHelpers: SandboxHelpers = sandboxModule

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const fakeLkgArchive = Buffer.from('ARCHIVE:v1.5.8', 'utf8')
const fakeLkg = { version: '1.5.8', sha256: createHash('sha256').update(fakeLkgArchive).digest('hex') }

function fakeReleaseFetch(requests: string[]): typeof fetch {
  const archive = fakeLkgArchive
  const asset = 'niubash-v1.5.8-win-x64.tar.gz'
  const hash = createHash('sha256').update(archive).digest('hex')
  const impl = async (input: Parameters<typeof fetch>[0], _init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    requests.push(url)
    if (url.endsWith('/releases/latest')) {
      return new Response(JSON.stringify({ tag_name: 'v1.5.8' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (url.endsWith('/v1.5.8/SHA256SUMS')) return new Response(`${hash}  ${asset}\n`, { status: 200 })
    if (url.endsWith(`/v1.5.8/${asset}`)) {
      return new Response(new Uint8Array(archive), { status: 200, headers: { 'content-length': String(archive.length) } })
    }
    return new Response('not found', { status: 404 })
  }
  return impl as typeof fetch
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
    assert.match(String(fake.sections[0]?.text), /When the `niu` tool is available to the current agent/)
    assert.match(String(fake.sections[0]?.text), /use it by default for bash-like command-line work/)
    assert.doesNotMatch(definition.description, /default shell tool/)
    assert.ok(definition.description.includes('do not prefix the command with `cd <session-directory> && ...`'))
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

test('tool description owns execution contract while the prompt section owns shell choice', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root)
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable })
    const definition = await waitForTool(fake, 'niu')
    const section = String(fake.sections[0]?.text)
    assert.match(section, /When the `niu` tool is available to the current agent/)
    assert.match(section, /use it by default for bash-like command-line work/)
    assert.doesNotMatch(section, /bash -lc|workdir/)
    assert.doesNotMatch(definition.description, /default shell tool/)
    assert.ok(definition.description.includes('do not prefix the command with `cd <session-directory> && ...`'))
    assert.match(definition.description, /change directories for subsequent commands/)
    assert.match(definition.description, /Timeouts use the configured default unless overridden/)
    assert.match(definition.description, /retry the same command once through that path; otherwise do not retry/)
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
      assert.match(definition.description, /native Windows GNU Bash 5\.3/)
      assert.doesNotMatch(definition.description, /default shell tool/)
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
      assert.match(definition.description, /Unavailable: the niu runtime is not installed or could not be located/)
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
    const wantEscalation = (definition: ToolDefinition): boolean => toolParameters(definition).sandbox_permissions !== undefined
    const readyTool = await waitForTool(ready, 'niu', wantEscalation)
    const missingTool = await waitForTool(unavailable, 'niu', wantEscalation)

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

test('applyNiu registers a failing stub for an invalid runtimePath and never silently uses the managed runtime', async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root)
  try {
    const missing = join(root, 'missing-dir', 'niu.exe')
    applyNiu(fake.ctx, { runtimePath: missing })
    const definition = await waitForTool(fake, 'niu')
    assert.match(definition.description, /Unavailable: the niu runtime is not installed or could not be located/)
    assert.equal(fake.sections.length, 1)
    assert.match(String(fake.sections[0]?.text), /niu unavailable/)
    assert.ok(
      fake.logs.some((line) => line.startsWith('warn:niu: runtime unavailable:') && line.includes('niu runtimePath is not accessible')),
      fake.logs.join('\n')
    )
    assert.ok(!fake.logs.some((line) => line.includes('using managed runtime')), fake.logs.join('\n'))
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

test('registers a baseline definition during LOADING and upgrades it after ACTIVE', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root, { jobs: {}, sandbox: {}, sandboxPolicy: {} }, 1)
  const loaded = deferred<SandboxHelpers>()
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable }, { loadHelpers: () => loaded.promise })

    const baseline = fake.tools.get('niu')
    assert.ok(baseline)
    assert.ok(toolParameters(baseline).run_in_background !== undefined)
    assert.equal(toolParameters(baseline).sandbox_permissions, undefined)

    loaded.resolve(sandboxHelpers)
    await flush()
    assert.equal(fake.tools.get('niu'), baseline, 'the tool must not upgrade before the fiber is ACTIVE')

    fake.setState(2)
    await flush()
    const upgraded = fake.tools.get('niu')
    assert.ok(upgraded)
    assert.notEqual(upgraded, baseline)
    assert.ok(toolParameters(upgraded).sandbox_permissions !== undefined)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('refresh cancels a stale sandbox-helper load', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root, { jobs: {}, sandbox: {}, sandboxPolicy: {} })
  const first = deferred<SandboxHelpers>()
  const second = deferred<SandboxHelpers>()
  let calls = 0
  const load = (): Promise<SandboxHelpers> => {
    calls += 1
    if (calls === 1) return first.promise
    if (calls === 2) return second.promise
    throw new Error(`unexpected helper load ${calls}`)
  }
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable }, { loadHelpers: load })
    const baseline = fake.tools.get('niu')
    assert.ok(baseline)
    assert.equal(calls, 1)

    fake.setServices({ jobs: undefined })
    first.resolve(sandboxHelpers)
    await flush()
    assert.equal(calls, 2)
    assert.equal(fake.tools.get('niu'), baseline, 'the stale helper load must not install a definition')

    second.resolve(sandboxHelpers)
    await flush()
    const upgraded = fake.tools.get('niu')
    assert.ok(upgraded)
    assert.notEqual(upgraded, baseline)
    assert.ok(toolParameters(upgraded).sandbox_permissions !== undefined)
    assert.equal(toolParameters(upgraded).run_in_background, undefined)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('tools.register failure restores the previous definition', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root, { jobs: {}, sandbox: {}, sandboxPolicy: {} })
  const loaded = deferred<SandboxHelpers>()
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable }, { loadHelpers: () => loaded.promise })
    const baseline = fake.tools.get('niu')
    assert.ok(baseline)

    fake.failNextRegisters(1)
    loaded.resolve(sandboxHelpers)
    await flush()
    assert.equal(fake.tools.get('niu'), baseline)
    assert.ok(
      fake.logs.some((line) => line.includes('tool registration failed: Error: register boom')),
      fake.logs.join('\n')
    )

    fake.setServices({ jobs: undefined })
    await flush()
    const recovered = fake.tools.get('niu')
    assert.ok(recovered)
    assert.notEqual(recovered, baseline)
    assert.equal(toolParameters(recovered).run_in_background, undefined)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('dispose prevents a pending refresh from registering a tool', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root, { jobs: {}, sandbox: {}, sandboxPolicy: {} })
  const loaded = deferred<SandboxHelpers>()
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable }, { loadHelpers: () => loaded.promise })
    assert.ok(fake.tools.get('niu') !== undefined)
    fake.dispose()
    assert.equal(fake.tools.size, 0)

    loaded.resolve(sandboxHelpers)
    await flush()
    assert.equal(fake.tools.size, 0)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('sandbox helper load failure falls back to a tool without escalation', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root, { jobs: {}, sandbox: {}, sandboxPolicy: {} })
  const loaded = deferred<SandboxHelpers>()
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable }, { loadHelpers: () => loaded.promise })
    loaded.reject(new Error('helpers unavailable'))
    await flush()

    const definition = fake.tools.get('niu')
    assert.ok(definition)
    assert.equal(toolParameters(definition).sandbox_permissions, undefined)
    assert.ok(toolParameters(definition).run_in_background !== undefined)
    assert.ok(
      fake.logs.some((line) => line.includes('sandbox support disabled') && line.includes('helpers unavailable')),
      fake.logs.join('\n')
    )
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('jobs and sandbox capability changes re-register the tool', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const fake = makeFakeContext(root, { jobs: {}, sandbox: {}, sandboxPolicy: {} })
  try {
    const executable = join(root, 'niu.exe')
    writeFileSync(executable, 'MZ')
    applyNiu(fake.ctx, { runtimePath: executable }, { loadHelpers: () => Promise.resolve(sandboxHelpers) })
    const initial = await waitForTool(fake, 'niu', (definition) => toolParameters(definition).sandbox_permissions !== undefined)
    assert.ok(toolParameters(initial).run_in_background !== undefined)

    fake.setServices({ jobs: undefined })
    await flush()
    const withoutJobs = fake.tools.get('niu')
    assert.ok(withoutJobs)
    assert.notEqual(withoutJobs, initial)
    assert.equal(toolParameters(withoutJobs).run_in_background, undefined)
    assert.ok(toolParameters(withoutJobs).sandbox_permissions !== undefined)

    fake.setServices({ sandbox: undefined, sandboxPolicy: undefined })
    await flush()
    const withoutSandbox = fake.tools.get('niu')
    assert.ok(withoutSandbox)
    assert.notEqual(withoutSandbox, withoutJobs)
    assert.equal(toolParameters(withoutSandbox).sandbox_permissions, undefined)

    fake.setServices({ jobs: {}, sandbox: {}, sandboxPolicy: {} })
    const restored = await waitForTool(
      fake,
      'niu',
      (definition) => toolParameters(definition).sandbox_permissions !== undefined && toolParameters(definition).run_in_background !== undefined
    )
    assert.notEqual(restored, withoutSandbox)
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

function writeManagedVersion(managedRoot: string, version: string): void {
  const directory = join(managedRoot, 'versions', version)
  mkdirSync(join(directory, 'winuxcmd', 'bin'), { recursive: true })
  writeFileSync(join(directory, 'niu.exe'), 'MZ')
  writeFileSync(join(directory, 'winuxcmd', 'bin', 'bash.exe'), 'bash')
  writeFileSync(join(directory, 'winuxcmd', 'bin', 'sh.exe'), 'sh')
}

test('managed runtime state registers a usable tool and the version route updates the active managed version', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const managedRoot = join(root, 'managed')
  writeManagedVersion(managedRoot, '1.5.8')
  writeManagedVersion(managedRoot, '1.5.9')
  writeFileSync(join(managedRoot, 'current'), '1.5.9')
  type Route = {
    readonly kind: string
    readonly path: string
    readonly handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>
  }
  let route: Route | undefined
  let routeDisposed = false
  const webServer = {
    register: (candidate: Route) => {
      route = candidate
      return () => {
        routeDisposed = true
      }
    },
  }
  const fake = makeFakeContext(root, { webServer })
  try {
    applyNiu(fake.ctx, {}, { loadHelpers: () => Promise.resolve(sandboxHelpers), embedded: { root: managedRoot } })
    const ready = await waitForTool(fake, 'niu')
    assert.match(ready.description, /native Windows GNU Bash 5\.3/)
    assert.ok(
      fake.logs.some((line) => line.startsWith('info:niu: using managed runtime at ') && line.includes(join(managedRoot, 'versions', '1.5.9', 'niu.exe'))),
      fake.logs.join('\n')
    )
    assert.equal(fake.sections.length, 1)
    assert.match(String(fake.sections[0]?.text), /Shell choice \(niu\)/)
    assert.ok(route)
    assert.equal(route.kind, 'prefix')
    assert.equal(route.path, '/api/dsh-niu-shell/embedded')

    const payload = Buffer.from(JSON.stringify({ version: '1.5.8' }), 'utf8')
    const request = Readable.from([payload]) as unknown as IncomingMessage
    Object.assign(request, {
      method: 'POST',
      url: '/api/dsh-niu-shell/embedded/version',
      headers: { host: '127.0.0.1:15211', 'content-type': 'application/json', 'content-length': String(payload.length) },
    })
    let status = 0
    let body = ''
    const response = {
      writeHead(nextStatus: number) {
        status = nextStatus
      },
      end(chunk?: unknown) {
        if (chunk !== undefined) body += String(chunk)
      },
    } as unknown as ServerResponse
    await route.handler(request, response)
    assert.equal(status, 200)
    assert.equal((JSON.parse(body) as { ok?: boolean }).ok, true)
    assert.equal(readFileSync(join(managedRoot, 'current'), 'utf8'), '1.5.8')
    const nextDefinition = await waitForTool(
      fake,
      'niu',
      (definition) => definition !== ready && definition.description.includes('native Windows GNU Bash 5.3')
    )
    assert.match(nextDefinition.description, /native Windows GNU Bash 5\.3/)
    assert.ok(
      fake.logs.some((line) => line.startsWith('info:niu: using managed runtime at ') && line.includes(join(managedRoot, 'versions', '1.5.8', 'niu.exe'))),
      fake.logs.join('\n')
    )

    fake.dispose()
    assert.equal(routeDisposed, true, 'disposing the plugin must release the web route')
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('activation auto-installs the built-in runtime when missing and flips the tool to ready', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const managedRoot = join(root, 'managed')
  const requests: string[] = []
  const fake = makeFakeContext(root)
  try {
    applyNiu(
      fake.ctx,
      {},
      {
        loadHelpers: () => Promise.resolve(sandboxHelpers),
        autoInstall: true,
        autoCheck: true,
        embedded: {
          root: managedRoot,
          lkg: fakeLkg,
          fetchImpl: fakeReleaseFetch(requests),
          extract: (_archive, destination) => {
            const tree = join(destination, 'niubash-v1.5.8-win-x64')
            mkdirSync(join(tree, 'winuxcmd', 'bin'), { recursive: true })
            writeFileSync(join(tree, 'niu.exe'), 'MZ')
            writeFileSync(join(tree, 'winuxcmd', 'bin', 'bash.exe'), 'bash')
            writeFileSync(join(tree, 'winuxcmd', 'bin', 'sh.exe'), 'sh')
          },
          verifyExecutable: () => {},
        },
      }
    )

    const ready = await waitForTool(fake, 'niu', (definition) => /native Windows GNU Bash 5\.3/.test(definition.description))
    assert.match(ready.description, /native Windows GNU Bash 5\.3/)
    assert.equal(existsSync(join(managedRoot, 'current')), true)
    assert.equal(existsSync(join(managedRoot, 'versions', '1.5.8', 'niu.exe')), true)
    assert.ok(
      fake.logs.some((line) => line.includes('built-in runtime v1.5.8 installed automatically')),
      fake.logs.join('\n')
    )
    assert.ok(
      fake.logs.some((line) => line.startsWith('info:niu: using managed runtime at ') && line.includes(join(managedRoot, 'versions', '1.5.8', 'niu.exe'))),
      fake.logs.join('\n')
    )
    assert.deepEqual(requests, ['https://github.com/unixwin/niubash/releases/download/v1.5.8/niubash-v1.5.8-win-x64.tar.gz'])
    assert.equal(
      fake.logs.some((line) => line.includes('/releases/latest')),
      false
    )
    assert.equal(existsSync(join(managedRoot, 'state.json')), false, 'LKG installation must not record a latest hint')
    fake.dispose()
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})

test('activation upgrades a version older than LKG even when runtimePath is set and ignores the legacy removal flag', { timeout: 10000 }, async () => {
  const root = makeTempDir()
  const managedRoot = join(root, 'managed')
  writeManagedVersion(managedRoot, '1.5.7')
  writeFileSync(join(managedRoot, 'current'), '1.5.7')
  writeFileSync(join(managedRoot, 'state.json'), JSON.stringify({ source: 'github', autoInstallDisabled: true }))
  const customDir = join(root, 'custom')
  mkdirSync(customDir, { recursive: true })
  const custom = join(customDir, 'niu.exe')
  writeFileSync(custom, 'MZ')
  const requests: string[] = []
  const fake = makeFakeContext(root)
  try {
    applyNiu(
      fake.ctx,
      { runtimePath: custom },
      {
        loadHelpers: () => Promise.resolve(sandboxHelpers),
        autoInstall: true,
        autoCheck: true,
        embedded: {
          root: managedRoot,
          lkg: fakeLkg,
          fetchImpl: fakeReleaseFetch(requests),
          extract: (_archive, destination) => {
            const tree = join(destination, 'niubash-v1.5.8-win-x64')
            mkdirSync(join(tree, 'winuxcmd', 'bin'), { recursive: true })
            writeFileSync(join(tree, 'niu.exe'), 'MZ')
            writeFileSync(join(tree, 'winuxcmd', 'bin', 'bash.exe'), 'bash')
            writeFileSync(join(tree, 'winuxcmd', 'bin', 'sh.exe'), 'sh')
          },
          verifyExecutable: () => {},
        },
      }
    )
    await waitForTool(fake, 'niu', (definition) => definition.description.includes('native Windows GNU Bash 5.3'))
    await waitFor(() => fake.logs.some((line) => line.includes('built-in runtime v1.5.8 installed automatically')), 5000)
    assert.equal(readFileSync(join(managedRoot, 'current'), 'utf8'), '1.5.8')
    assert.equal(existsSync(join(managedRoot, 'versions', '1.5.7', 'niu.exe')), true)
    assert.deepEqual(requests, ['https://github.com/unixwin/niubash/releases/download/v1.5.8/niubash-v1.5.8-win-x64.tar.gz'])
    assert.equal(JSON.parse(readFileSync(join(managedRoot, 'state.json'), 'utf8')).autoInstallDisabled, undefined)
    assert.ok(
      fake.logs.some((line) => line.startsWith('info:niu: using config runtime at ') && line.includes(custom)),
      fake.logs.join('\n')
    )
    fake.dispose()
  } finally {
    fake.dispose()
    removeTempDir(root)
  }
})
