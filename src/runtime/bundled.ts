import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readPayloadManifest, verifyPayloadBlobs } from './payload.js'
import type { LoadedPayload, PayloadEntry } from './payload.js'

export const BUNDLED_NIU_VERSION = '1.5.7'

export interface MaterializeOptions {
  readonly cacheRoot: string
  readonly linkFile?: (source: string, target: string) => void
}

export interface MaterializedRuntime {
  readonly executable: string
  readonly cacheRoot: string
  readonly cacheDir: string
  readonly manifestSha256: string
  readonly niuVersion: string
  readonly created: boolean
}

export interface BundledRuntimeOptions {
  readonly payloadDir?: string
  readonly env?: NodeJS.ProcessEnv
  readonly cacheRoots?: readonly string[]
  readonly linkFile?: (source: string, target: string) => void
}

export function defaultBundledPayloadDir(moduleUrl: string = import.meta.url): string {
  return fileURLToPath(new URL(`../../vendor/niu/${BUNDLED_NIU_VERSION}`, moduleUrl))
}

export function defaultCacheRoots(env: NodeJS.ProcessEnv = process.env, tempDirectory: string = tmpdir()): string[] {
  const roots: string[] = []
  const seen = new Set<string>()
  const add = (root: string) => {
    const key = root.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    roots.push(root)
  }
  const localAppData = env.LOCALAPPDATA?.trim()
  if (localAppData) add(join(localAppData, 'dsh-niu-shell'))
  add(join(tempDirectory, 'dsh-niu-shell'))
  return roots
}

function readyOf(cacheDir: string, manifestSha256: string): boolean {
  try {
    return readFileSync(join(cacheDir, '.ready'), 'utf8').trim() === manifestSha256
  } catch {
    return false
  }
}

function linkOrCopy(linkFile: (source: string, target: string) => void, source: string, target: string): void {
  try {
    linkFile(source, target)
  } catch {
    copyFileSync(source, target)
  }
}

function materializeEntries(payload: LoadedPayload, destination: string, linkFile: (source: string, target: string) => void): void {
  const groups = new Map<string, PayloadEntry[]>()
  for (const entry of payload.manifest.entries) {
    const group = groups.get(entry.blob)
    if (group) group.push(entry)
    else groups.set(entry.blob, [entry])
  }

  for (const [blob, entries] of groups) {
    const blobPath = join(payload.payloadDir, 'blobs', blob)
    const primary = entries[0]
    if (primary === undefined) continue
    const primaryPath = join(destination, ...primary.path.split('/'))
    mkdirSync(dirname(primaryPath), { recursive: true })
    linkOrCopy(linkFile, blobPath, primaryPath)

    for (const alias of entries.slice(1)) {
      const aliasPath = join(destination, ...alias.path.split('/'))
      mkdirSync(dirname(aliasPath), { recursive: true })
      linkOrCopy(linkFile, primaryPath, aliasPath)
    }
  }
}

export function materializePayload(payloadDir: string, options: MaterializeOptions): MaterializedRuntime {
  const payload = readPayloadManifest(payloadDir)
  const { manifest, manifestSha256 } = payload
  const runtimesDir = join(options.cacheRoot, 'runtimes')
  const cacheDir = join(runtimesDir, `${manifest.niuVersion}-${manifestSha256.slice(0, 16)}`)
  const executable = join(cacheDir, 'niu.exe')
  const base = { executable, cacheRoot: options.cacheRoot, cacheDir, manifestSha256, niuVersion: manifest.niuVersion }

  if (readyOf(cacheDir, manifestSha256)) {
    if (!existsSync(executable)) throw new Error(`Bundled niu cache at ${cacheDir} is missing niu.exe; remove that directory and retry`)
    return { ...base, created: false }
  }
  if (existsSync(cacheDir)) throw new Error(`Bundled niu cache directory at ${cacheDir} has no valid .ready marker; remove it and retry`)

  verifyPayloadBlobs(payload)
  mkdirSync(runtimesDir, { recursive: true })
  const tempDir = join(runtimesDir, `.tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
  mkdirSync(tempDir, { recursive: true })
  try {
    materializeEntries(payload, tempDir, options.linkFile ?? linkSync)
    writeFileSync(join(tempDir, '.ready'), `${manifestSha256}\n`, 'utf8')
    try {
      renameSync(tempDir, cacheDir)
      return { ...base, created: true }
    } catch (error) {
      if (!readyOf(cacheDir, manifestSha256)) throw error
      return { ...base, created: false }
    }
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
}

export function materializeBundledRuntime(options: BundledRuntimeOptions = {}): MaterializedRuntime {
  const payloadDir = options.payloadDir ?? defaultBundledPayloadDir()
  const roots = options.cacheRoots ?? defaultCacheRoots(options.env ?? process.env)
  if (roots.length === 0) throw new Error('No niu runtime cache directory is available')

  let lastError: unknown
  for (const cacheRoot of roots) {
    const perRoot: MaterializeOptions = options.linkFile ? { cacheRoot, linkFile: options.linkFile } : { cacheRoot }
    try {
      return materializePayload(payloadDir, perRoot)
    } catch (error) {
      lastError = error
    }
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError)
  throw new Error(`Unable to materialize bundled niu runtime in any cache directory (${roots.join(', ')}): ${detail}`, { cause: lastError })
}
