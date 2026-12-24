import assert from 'node:assert/strict'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'
import { test } from 'vitest'
import { EMBEDDED_API, registerEmbeddedRoutes, type WebServerLike } from '@/plugin/embedded-routes.js'
import type { ManagedRuntime, OperationResult } from '@/runtime/managed.js'
import type { CustomRuntimeInfo, EmbeddedState, DownloadSource } from '@/embedded-contract.js'

function makeRequest(method: string, path: string, options: { readonly body?: unknown; readonly headers?: Record<string, string> } = {}): IncomingMessage {
  const payload = options.body === undefined ? undefined : JSON.stringify(options.body)
  const stream = Readable.from(payload === undefined ? [] : [Buffer.from(payload, 'utf8')])
  Object.assign(stream, {
    method,
    url: `${EMBEDDED_API}${path}`,
    headers: {
      host: '127.0.0.1:15211',
      ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) }),
      ...options.headers,
    },
  })
  return stream as unknown as IncomingMessage
}

function makeResponse(): { readonly response: ServerResponse; read(): { status: number; body: Record<string, unknown> } } {
  let status = 0
  let text = ''
  let headersSent = false
  const response = {
    get headersSent() {
      return headersSent
    },
    writeHead(nextStatus: number) {
      status = nextStatus
      headersSent = true
      return this
    },
    end(chunk?: unknown) {
      if (chunk !== undefined) text += String(chunk)
    },
  }
  return {
    response: response as unknown as ServerResponse,
    read: () => ({ status, body: text.length === 0 ? {} : (JSON.parse(text) as Record<string, unknown>) }),
  }
}

interface Harness {
  readonly calls: string[]
  readonly route: Parameters<WebServerLike['register']>[0]
}

function makeHarness(initial: Partial<EmbeddedState> = {}, customRuntime?: CustomRuntimeInfo): Harness {
  const calls: string[] = []
  let state: EmbeddedState = { installed: false, source: 'github', lkgVersion: '1.5.8', versions: [], job: null, ...initial }
  const runtime: ManagedRuntime = {
    state: () => ({ ...state }),
    resolve: () => undefined,
    needsLkg: () => !state.installed || state.version === undefined,
    setSource: (value): DownloadSource => {
      calls.push(`source:${String(value)}`)
      if (value !== 'github' && value !== 'ghproxy') throw new Error(`unsupported download source ${JSON.stringify(value)}`)
      state = { ...state, source: value }
      return value
    },
    check: async () => {
      calls.push('check')
      state = { ...state, latest: '1.5.8' }
      return { ok: true, latest: '1.5.8' }
    },
    installLkg: async (): Promise<OperationResult> => {
      calls.push('installLkg')
      state = { ...state, installed: true, version: '1.5.8', versions: ['1.5.8'] }
      return { ok: true, version: '1.5.8' }
    },
    update: async (): Promise<OperationResult> => {
      calls.push('update')
      state = { ...state, installed: true, version: '1.5.9', latest: '1.5.9', versions: ['1.5.9', '1.5.8'] }
      return { ok: true, version: '1.5.9' }
    },
    selectVersion: (version): OperationResult => {
      calls.push(`select:${String(version)}`)
      if (version !== '1.5.8') return { ok: false, error: 'built-in niu v1.5.7 is not installed' }
      state = { ...state, version: '1.5.8' }
      return { ok: true, version: '1.5.8' }
    },
    deleteVersion: (version): OperationResult => {
      calls.push(`delete:${String(version)}`)
      if (version === state.version) return { ok: false, error: 'cannot delete the active version' }
      if (version !== '1.5.9') return { ok: false, error: 'built-in niu v1.5.9 is not installed' }
      state = { ...state, versions: state.versions.filter((item) => item !== '1.5.9') }
      return { ok: true }
    },
    cancel: () => {
      calls.push('cancel')
      return false
    },
  }
  let routeRef: Parameters<WebServerLike['register']>[0] | undefined
  const webServer: WebServerLike = {
    register: (route) => {
      routeRef = route
      return () => {}
    },
  }
  registerEmbeddedRoutes(
    webServer,
    runtime,
    () => {
      calls.push('change')
    },
    () => customRuntime
  )
  assert.ok(routeRef)
  return {
    calls,
    route: routeRef,
  }
}

async function call(route: Harness['route'], request: IncomingMessage): Promise<{ status: number; body: Record<string, unknown> }> {
  const { response, read } = makeResponse()
  await route.handler(request, response)
  return read()
}

test('routes expose state and require JSON for mutations', async () => {
  const h = makeHarness()
  assert.equal(h.route.kind, 'prefix')
  assert.equal(h.route.path, EMBEDDED_API)

  const state = await call(h.route, makeRequest('GET', '/state'))
  assert.equal(state.status, 200)
  assert.equal(state.body.ok, true)
  assert.deepEqual(state.body.state, { installed: false, source: 'github', lkgVersion: '1.5.8', versions: [], job: null })

  const notJson = await call(h.route, makeRequest('POST', '/install'))
  assert.equal(notJson.status, 415)
  assert.equal(notJson.body.ok, false)
  assert.deepEqual(h.calls, [])
})

test('update, version save and version delete invoke onChange; check and source changes do not', async () => {
  const h = makeHarness()
  const install = await call(h.route, makeRequest('POST', '/install', { body: {} }))
  assert.equal(install.status, 404, 'there is no user-facing install route')

  const check = await call(h.route, makeRequest('POST', '/check', { body: {} }))
  assert.equal(check.status, 200)
  assert.equal(check.body.ok, true)
  assert.equal((check.body.state as EmbeddedState).latest, '1.5.8')
  assert.equal(h.calls.at(-1), 'check', 'checking does not refresh the tool')

  const badSource = await call(h.route, makeRequest('POST', '/source', { body: { source: 'mirror' } }))
  assert.equal(badSource.status, 400)
  assert.equal(badSource.body.ok, false)
  assert.match(String(badSource.body.error), /unsupported download source/)

  const source = await call(h.route, makeRequest('POST', '/source', { body: { source: 'ghproxy' } }))
  assert.equal(source.status, 200)
  assert.equal((source.body.state as EmbeddedState).source, 'ghproxy')

  const update = await call(h.route, makeRequest('POST', '/update', { body: {} }))
  assert.equal(update.status, 200)
  assert.equal(update.body.ok, true)
  assert.deepEqual(h.calls.slice(-2), ['update', 'change'])
  assert.deepEqual((update.body.state as EmbeddedState).versions, ['1.5.9', '1.5.8'])

  const activeDelete = await call(h.route, makeRequest('POST', '/version/delete', { body: { version: '1.5.9' } }))
  assert.equal(activeDelete.status, 200)
  assert.equal(activeDelete.body.ok, false)
  assert.match(String(activeDelete.body.error), /active version/)

  const select = await call(h.route, makeRequest('POST', '/version', { body: { version: '1.5.8' } }))
  assert.equal(select.status, 200)
  assert.equal(select.body.ok, true)
  assert.equal((select.body.state as EmbeddedState).version, '1.5.8')
  assert.equal(h.calls.at(-1), 'change')

  const remove = await call(h.route, makeRequest('POST', '/version/delete', { body: { version: '1.5.9' } }))
  assert.equal(remove.status, 200)
  assert.equal(remove.body.ok, true)
  assert.deepEqual((remove.body.state as EmbeddedState).versions, ['1.5.8'])
  assert.equal(h.calls.at(-1), 'change')
  for (const path of ['/cancel', '/remove', '/rollback', '/install']) {
    const missing = await call(h.route, makeRequest('POST', path, { body: {} }))
    assert.equal(missing.status, 404)
  }
})

test('state includes the custom runtime display status when provided', async () => {
  const custom: CustomRuntimeInfo = { status: 'unrunnable' }
  const h = makeHarness({ installed: true, version: '1.5.8', versions: ['1.5.8'] }, custom)
  const state = await call(h.route, makeRequest('GET', '/state'))
  assert.deepEqual((state.body.state as EmbeddedState).customRuntime, custom)
})

test('routes reject cross-origin requests and unknown paths', async () => {
  const h = makeHarness()
  const crossOrigin = await call(h.route, makeRequest('GET', '/state', { headers: { origin: 'https://evil.example' } }))
  assert.equal(crossOrigin.status, 403)
  const crossSite = await call(h.route, makeRequest('GET', '/state', { headers: { 'sec-fetch-site': 'cross-site' } }))
  assert.equal(crossSite.status, 403)
  const sameOrigin = await call(h.route, makeRequest('GET', '/state', { headers: { origin: 'http://127.0.0.1:15211', 'sec-fetch-site': 'same-origin' } }))
  assert.equal(sameOrigin.status, 200)

  const unknown = await call(h.route, makeRequest('GET', '/nope'))
  assert.equal(unknown.status, 404)
  const wrongMethod = await call(h.route, makeRequest('POST', '/state', { body: {} }))
  assert.equal(wrongMethod.status, 404)
})
