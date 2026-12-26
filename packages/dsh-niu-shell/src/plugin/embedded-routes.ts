import type { IncomingMessage, ServerResponse } from 'node:http'
import type { CustomRuntimeInfo, EmbeddedState } from '../embedded-contract.js'
import type { ManagedRuntime, OperationResult } from '../runtime/managed.js'

export const EMBEDDED_API = '/api/dsh-niu-shell/embedded'

export interface WebServerLike {
  register(route: {
    readonly kind: 'prefix'
    readonly path: string
    readonly handler: (request: IncomingMessage, response: ServerResponse) => void | Promise<void>
  }): () => void
}

function json(response: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  response.end(body)
}

function failureMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Same-origin only: a cross-site page must not drive the runtime API. The
 * WebServer already requires an authenticated Peer; this adds the browser
 * origin/site boundary on top. Mutating calls also require JSON, which forces
 * a CORS preflight this route never answers.
 */
function trusted(request: IncomingMessage): boolean {
  const origin = request.headers.origin
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== request.headers.host) return false
    } catch {
      return false
    }
  }
  const site = request.headers['sec-fetch-site']
  if (site !== undefined && !['same-origin', 'none'].includes(site)) return false
  return true
}

async function readJson(request: IncomingMessage, limit = 16 * 1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += buffer.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(buffer)
  }
  if (size === 0) return {}
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('request body must be a JSON object')
  return value as Record<string, unknown>
}

export function registerEmbeddedRoutes(
  webServer: WebServerLike,
  runtime: ManagedRuntime,
  onChange: () => void,
  getCustomRuntime: () => CustomRuntimeInfo | undefined = () => undefined
): () => void {
  const snapshot = (): EmbeddedState => {
    const base = runtime.state()
    const customRuntime = getCustomRuntime()
    return customRuntime === undefined ? base : { ...base, customRuntime }
  }
  const resultPayload = (result: OperationResult): Record<string, unknown> => {
    if (result.ok) return { ok: true, state: snapshot() }
    if (result.cancelled === true) return { ok: true, cancelled: true, state: snapshot() }
    return { ok: false, error: result.error ?? 'operation failed', state: snapshot() }
  }
  const readBody = async (request: IncomingMessage, response: ServerResponse): Promise<Record<string, unknown> | undefined> => {
    try {
      return await readJson(request)
    } catch (error) {
      json(response, 400, { ok: false, error: failureMessage(error) })
      return undefined
    }
  }

  const handler = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!trusted(request)) return json(response, 403, { ok: false, error: 'forbidden' })
    const url = new URL(request.url ?? '/', 'http://localhost')
    const tail = url.pathname.slice(EMBEDDED_API.length) || '/'
    const method = request.method ?? 'GET'
    try {
      if (method === 'GET' && tail === '/state') return json(response, 200, { ok: true, state: snapshot() })
      if (method !== 'POST') return json(response, 404, { ok: false, error: 'not found' })
      if (
        !String(request.headers['content-type'] ?? '')
          .toLowerCase()
          .includes('application/json')
      ) {
        return json(response, 415, { ok: false, error: 'content-type must be application/json' })
      }
      if (tail === '/check') {
        const result = await runtime.check()
        return json(response, 200, result.ok ? { ok: true, state: snapshot() } : { ok: false, error: result.error ?? 'update check failed', state: snapshot() })
      }
      if (tail === '/source') {
        const body = await readBody(request, response)
        if (body === undefined) return
        try {
          runtime.setSource(body.source)
        } catch (error) {
          return json(response, 400, { ok: false, error: failureMessage(error), state: snapshot() })
        }
        return json(response, 200, { ok: true, state: snapshot() })
      }
      if (tail === '/version') {
        const body = await readBody(request, response)
        if (body === undefined) return
        const result = runtime.selectVersion(body.version)
        if (result.ok) onChange()
        return json(response, 200, resultPayload(result))
      }
      if (tail === '/version/delete') {
        const body = await readBody(request, response)
        if (body === undefined) return
        const result = runtime.deleteVersion(body.version)
        if (result.ok) onChange()
        return json(response, 200, resultPayload(result))
      }
      if (tail === '/update') {
        const result = await runtime.update()
        if (result.ok) onChange()
        return json(response, 200, resultPayload(result))
      }
      return json(response, 404, { ok: false, error: 'not found' })
    } catch (error) {
      if (!response.headersSent) json(response, 500, { ok: false, error: failureMessage(error) })
      else response.end()
    }
  }
  return webServer.register({ kind: 'prefix', path: EMBEDDED_API, handler })
}
