import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'

export const PAYLOAD_SCHEMA_VERSION = 1
export const PAYLOAD_TARGET = 'win32-x64'

export interface PayloadEntry {
  readonly path: string
  readonly blob: string
  readonly size: number
}

export interface PayloadManifest {
  readonly schemaVersion: typeof PAYLOAD_SCHEMA_VERSION
  readonly niuVersion: string
  readonly target: typeof PAYLOAD_TARGET
  readonly entries: readonly PayloadEntry[]
}

export interface LoadedPayload {
  readonly payloadDir: string
  readonly manifest: PayloadManifest
  readonly manifestSha256: string
}

const BLOB_NAME = /^[0-9a-f]{64}$/
const NIUVERSION_NAME = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
// eslint-disable-next-line no-control-regex -- reject control characters in Windows path segments
const INVALID_SEGMENT_CHAR = /[<>:"\\|?*\u0000-\u001f]/

function invalid(message: string): never {
  throw new Error(`Invalid niu payload manifest: ${message}`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex')
}

export function assertSafePayloadPath(relativePath: string): void {
  if (typeof relativePath !== 'string' || relativePath.length === 0) invalid('entry path must be a non-empty string')
  if (relativePath.includes('\\') || relativePath.includes(':')) invalid(`unsafe entry path ${JSON.stringify(relativePath)}`)
  if (posix.normalize(relativePath) !== relativePath) invalid(`unsafe entry path ${JSON.stringify(relativePath)}`)

  for (const segment of relativePath.split('/')) {
    if (segment.length === 0 || segment === '.' || segment === '..') {
      invalid(`unsafe entry path ${JSON.stringify(relativePath)}`)
    }
    if (segment.endsWith(' ') || segment.endsWith('.')) {
      invalid(`unsafe entry path ${JSON.stringify(relativePath)}`)
    }
    if (INVALID_SEGMENT_CHAR.test(segment) || WINDOWS_RESERVED_NAME.test(segment)) {
      invalid(`unsafe entry path ${JSON.stringify(relativePath)}`)
    }
  }
}

export function validatePayloadManifest(value: unknown): PayloadManifest {
  if (!isRecord(value)) invalid('manifest must be a JSON object')

  if (value.schemaVersion !== PAYLOAD_SCHEMA_VERSION) invalid(`unsupported schemaVersion ${String(value.schemaVersion)}`)
  if (typeof value.niuVersion !== 'string' || !NIUVERSION_NAME.test(value.niuVersion) || value.niuVersion === '.' || value.niuVersion === '..') {
    invalid('niuVersion must be a safe version name')
  }
  if (value.target !== PAYLOAD_TARGET) invalid(`unsupported target ${String(value.target)}`)
  if (!Array.isArray(value.entries) || value.entries.length === 0) invalid('entries must be a non-empty array')

  const seen = new Set<string>()
  const entries: PayloadEntry[] = []
  for (const [index, raw] of value.entries.entries()) {
    if (!isRecord(raw)) invalid(`entry ${index} must be an object`)
    if (typeof raw.path !== 'string') invalid(`entry ${index} path must be a string`)
    assertSafePayloadPath(raw.path)
    if (typeof raw.blob !== 'string' || !BLOB_NAME.test(raw.blob)) invalid(`entry ${index} has an invalid blob digest`)
    if (typeof raw.size !== 'number' || !Number.isSafeInteger(raw.size) || raw.size < 0) invalid(`entry ${index} has an invalid size`)

    const key = raw.path.toLowerCase()
    if (seen.has(key)) invalid(`duplicate entry path ${JSON.stringify(raw.path)}`)
    seen.add(key)
    entries.push({ path: raw.path, blob: raw.blob, size: raw.size })
  }

  return {
    schemaVersion: PAYLOAD_SCHEMA_VERSION,
    niuVersion: value.niuVersion,
    target: PAYLOAD_TARGET,
    entries,
  }
}

export function readPayloadManifest(payloadDir: string): LoadedPayload {
  const manifestPath = join(payloadDir, 'manifest.json')
  let bytes: Buffer
  try {
    bytes = readFileSync(manifestPath)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`Cannot read niu payload manifest at ${manifestPath}: ${detail}`, { cause: error })
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(bytes.toString('utf8'))
  } catch (error) {
    throw new Error(`Invalid niu payload manifest at ${manifestPath}: not valid JSON`, { cause: error })
  }

  const manifest = validatePayloadManifest(parsed)
  return { payloadDir, manifest, manifestSha256: sha256Hex(bytes) }
}

export function verifyPayloadBlobs(payload: LoadedPayload): void {
  const sizes = new Map<string, number>()
  for (const entry of payload.manifest.entries) {
    const known = sizes.get(entry.blob)
    if (known !== undefined && known !== entry.size) {
      throw new Error(`Invalid niu payload: blob ${entry.blob} is referenced with conflicting sizes`)
    }
    sizes.set(entry.blob, entry.size)
  }

  for (const [blob, expectedSize] of sizes) {
    const blobPath = join(payload.payloadDir, 'blobs', blob)
    let info
    try {
      info = statSync(blobPath)
    } catch (error) {
      throw new Error(`Invalid niu payload: missing blob ${blob} at ${blobPath}`, { cause: error })
    }
    if (!info.isFile()) throw new Error(`Invalid niu payload: blob ${blob} at ${blobPath} is not a file`)
    if (info.size !== expectedSize) {
      throw new Error(`Invalid niu payload: size mismatch for blob ${blob}: expected ${expectedSize}, got ${info.size}`)
    }
    let digest: string
    try {
      digest = sha256Hex(readFileSync(blobPath))
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new Error(`Cannot read niu payload blob ${blob} at ${blobPath}: ${detail}`, { cause: error })
    }
    if (digest !== blob) throw new Error(`Invalid niu payload: sha256 mismatch for blob ${blob}: got ${digest}`)
  }
}
