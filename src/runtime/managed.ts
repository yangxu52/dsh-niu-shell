import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { compareVersions, type DownloadSource, type EmbeddedJobInfo, type EmbeddedState } from '../embedded-contract.js'
import type { NiuRuntime } from './locate.js'

const GITHUB_RELEASES_API = 'https://api.github.com/repos/unixwin/niubash/releases/latest'
const GITHUB_RELEASES_DOWNLOAD = 'https://github.com/unixwin/niubash/releases/download'
const GH_PROXY_PREFIX = 'https://gh-proxy.com/'
const ASSET_TARGET = 'win-x64'
const CHECK_TIMEOUT_MS = 15_000
const DOWNLOAD_IDLE_TIMEOUT_MS = 60_000
const EXTRACT_TIMEOUT_MS = 120_000
const VERIFY_TIMEOUT_MS = 60_000
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:[+-][0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/

/** Known-good version installed on first use even when the latest release cannot be reached. */
export const LKG_VERSION = '1.5.8'
const LKG_SHA256 = '256bd2f3a3f2ce9c6abfd2fa85f099ec02ac3bc17cfa4bc2ad7a0c50cedbac61'

export interface ManagedRuntimeOptions {
  readonly root?: string
  readonly env?: NodeJS.ProcessEnv
  readonly fetchImpl?: typeof fetch
  readonly extract?: (archive: string, destination: string) => void
  readonly verifyExecutable?: (executable: string) => void
  readonly platform?: string
  readonly arch?: string
  /** Test seam: override the pinned known-good archive identity. */
  readonly lkg?: { readonly version: string; readonly sha256: string }
}

export interface OperationResult {
  readonly ok: boolean
  readonly version?: string
  readonly error?: string
  readonly cancelled?: boolean
}

export interface CheckResult {
  readonly ok: boolean
  readonly latest?: string
  readonly error?: string
}

export interface ManagedRuntime {
  state(): EmbeddedState
  resolve(): NiuRuntime | undefined
  /** No usable built-in version exists, or the active one is older than the pinned LKG. */
  needsLkg(): boolean
  setSource(source: unknown): DownloadSource
  check(signal?: AbortSignal): Promise<CheckResult>
  installLkg(): Promise<OperationResult>
  update(): Promise<OperationResult>
  selectVersion(version: unknown): OperationResult
  deleteVersion(version: unknown): OperationResult
  cancel(): boolean
}

interface Meta {
  readonly source: DownloadSource
  readonly latest?: string
}

interface ActiveJob {
  readonly op: 'install' | 'update'
  readonly controller: AbortController
  target?: string | undefined
  percent?: number | undefined
}

export function defaultManagedRoot(env: NodeJS.ProcessEnv = process.env, tempDirectory: string = tmpdir()): string {
  const localAppData = env.LOCALAPPDATA?.trim()
  return localAppData ? join(localAppData, 'dsh-niu-shell') : join(tempDirectory, 'dsh-niu-shell')
}

function normalizeSource(value: unknown): DownloadSource {
  if (value === 'github' || value === 'ghproxy') return value
  throw new Error(`unsupported download source ${JSON.stringify(value)}`)
}

function candidateSources(preferred: DownloadSource): [DownloadSource, DownloadSource] {
  return preferred === 'github' ? ['github', 'ghproxy'] : ['ghproxy', 'github']
}

function sourcePrefix(source: DownloadSource): string {
  return source === 'ghproxy' ? GH_PROXY_PREFIX : ''
}

function releaseBase(source: DownloadSource, version: string): string {
  return `${sourcePrefix(source)}${GITHUB_RELEASES_DOWNLOAD}/v${version}`
}

function normalizeTag(value: unknown): string {
  if (typeof value !== 'string') throw new Error('GitHub release response has no tag_name')
  const version = value.trim().replace(/^v/i, '')
  if (!VERSION_PATTERN.test(version)) throw new Error(`unsupported niubash release tag ${JSON.stringify(value)}`)
  return version
}

function failureMessage(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  const cause = (error as { cause?: unknown }).cause
  if (cause instanceof Error && cause.message.length > 0 && cause.message !== error.message) return `${error.message}: ${cause.message}`
  return error.message
}

function aggregateFailure(errors: readonly string[]): Error {
  return new Error(`all download sources failed (${errors.join('; ')})`)
}

function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function parseChecksum(text: string, assetName: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line)
    if (match !== null && match[2] === assetName) return match[1]?.toLowerCase()
  }
  return undefined
}

function findLauncherDir(directory: string): string | undefined {
  if (existsSync(join(directory, 'niu.exe'))) return directory
  let entries: readonly { readonly name: string; isDirectory(): boolean }[]
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return undefined
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const candidate = join(directory, entry.name)
    if (existsSync(join(candidate, 'niu.exe'))) return candidate
  }
  return undefined
}

function defaultExtract(archive: string, destination: string): void {
  const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
  const systemTar = join(systemRoot, 'System32', 'tar.exe')
  let file: string
  let args: string[]
  let cwd: string | undefined
  if (existsSync(systemTar)) {
    file = systemTar
    args = ['-xzf', archive, '-C', destination]
  } else {
    // Relative names and cwd keep the drive letter out of argv: GNU tar reads
    // "C:\..." as a remote host and shells out to rsh.
    const base = dirname(archive)
    file = 'tar'
    args = ['-xzf', basename(archive), '-C', relative(base, destination)]
    cwd = base
  }
  try {
    execFileSync(file, args, { ...(cwd === undefined ? {} : { cwd }), timeout: EXTRACT_TIMEOUT_MS, windowsHide: true, stdio: 'pipe' })
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr
    const detail = stderr === undefined ? '' : String(stderr).trim().split(/\r?\n/).slice(0, 3).join(' | ')
    throw new Error(`failed to extract ${basename(archive)}${detail.length > 0 ? `: ${detail}` : ''}`, { cause: error })
  }
}

function defaultVerifyExecutable(executable: string): void {
  try {
    execFileSync(executable, ['-c', ':'], { timeout: VERIFY_TIMEOUT_MS, windowsHide: true, stdio: 'pipe' })
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr
    const detail = stderr === undefined ? '' : String(stderr).trim().split(/\r?\n/).slice(0, 3).join(' | ')
    throw new Error(`extracted niu failed its self-check${detail.length > 0 ? `: ${detail}` : ''}`, { cause: error })
  }
}

async function fetchLatest(source: DownloadSource, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<string> {
  const timeout = AbortSignal.timeout(CHECK_TIMEOUT_MS)
  const combined = signal === undefined ? timeout : AbortSignal.any([signal, timeout])
  let response: Response
  try {
    response = await fetchImpl(`${sourcePrefix(source)}${GITHUB_RELEASES_API}`, {
      signal: combined,
      redirect: 'follow',
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-niu-shell' },
    })
  } catch (error) {
    if (timeout.aborted && !(signal?.aborted ?? false)) throw new Error(`release check timed out after ${CHECK_TIMEOUT_MS} ms`, { cause: error })
    throw error
  }
  if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`)
  let body: unknown
  try {
    body = await response.json()
  } catch (error) {
    throw new Error('GitHub API returned invalid JSON', { cause: error })
  }
  const tag = typeof body === 'object' && body !== null ? (body as { tag_name?: unknown }).tag_name : undefined
  return normalizeTag(tag)
}

async function fetchLatestWithFallback(preferred: DownloadSource, fetchImpl: typeof fetch, signal?: AbortSignal): Promise<string> {
  const errors: string[] = []
  for (const source of candidateSources(preferred)) {
    if (signal?.aborted === true) throw new Error('cancelled')
    try {
      return await fetchLatest(source, fetchImpl, signal)
    } catch (error) {
      if (signal !== undefined && signal.aborted) throw error
      errors.push(`${source}: ${failureMessage(error)}`)
    }
  }
  throw aggregateFailure(errors)
}

async function fetchToFile(
  url: string,
  destination: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch,
  onProgress?: (received: number, total: number | null) => void
): Promise<void> {
  const controller = new AbortController()
  let timedOut = false
  let timer: NodeJS.Timeout | undefined
  const armIdleTimer = (): void => {
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, DOWNLOAD_IDLE_TIMEOUT_MS)
  }
  const abortFromCaller = (): void => controller.abort()
  if (signal.aborted) controller.abort()
  else signal.addEventListener('abort', abortFromCaller, { once: true })
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  let fd: number | undefined
  try {
    armIdleTimer()
    const response = await fetchImpl(url, { signal: controller.signal, redirect: 'follow', headers: { 'User-Agent': 'dsh-niu-shell' } })
    armIdleTimer()
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`)
    const lengthHeader = response.headers.get('content-length')
    const total = lengthHeader !== null && /^\d+$/.test(lengthHeader) ? Number(lengthHeader) : null
    if (response.body === null) throw new Error(`empty response body for ${url}`)
    reader = response.body.getReader()
    fd = openSync(destination, 'w')
    let received = 0
    for (;;) {
      armIdleTimer()
      const chunk = await reader.read()
      armIdleTimer()
      if (chunk.done) break
      const value = chunk.value
      if (value === undefined || value.byteLength === 0) continue
      writeSync(fd, value)
      received += value.byteLength
      onProgress?.(received, total)
    }
    if (total !== null && received !== total) throw new Error(`incomplete download: got ${received} of ${total} bytes`)
  } catch (error) {
    if (timedOut) throw new Error(`download timed out after ${DOWNLOAD_IDLE_TIMEOUT_MS} ms of inactivity`, { cause: error })
    throw error
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    signal.removeEventListener('abort', abortFromCaller)
    if (fd !== undefined) closeSync(fd)
    if (reader !== undefined) void reader.cancel().catch(() => {})
  }
}

function cleanupTempDirs(root: string): void {
  let names: string[]
  try {
    names = readdirSync(root)
  } catch {
    return
  }
  for (const name of names) {
    if (!name.startsWith('.tmp-')) continue
    try {
      rmSync(join(root, name), { recursive: true, force: true })
    } catch {
      // A leftover temp tree is harmless; the next start tries again.
    }
  }
}

// ponytail: one host process at a time is assumed to own the managed root. Two
// DSH processes sharing %LOCALAPPDATA% can race; add a lock file if that matters.
export function createManagedRuntime(options: ManagedRuntimeOptions = {}): ManagedRuntime {
  const env = options.env ?? process.env
  const root = options.root ?? defaultManagedRoot(env)
  const platform = options.platform ?? process.platform
  const arch = options.arch ?? process.arch
  const fetchImpl = options.fetchImpl ?? fetch
  const extract = options.extract ?? defaultExtract
  const verifyExecutable = options.verifyExecutable ?? defaultVerifyExecutable
  const lkgVersion = options.lkg?.version ?? LKG_VERSION
  const lkgSha256 = options.lkg?.sha256 ?? LKG_SHA256
  const lkgAsset = `niubash-v${lkgVersion}-${ASSET_TARGET}.tar.gz`
  const stateFile = join(root, 'state.json')
  const currentFile = join(root, 'current')
  const versionsRoot = join(root, 'versions')
  const versionDir = (version: string): string => join(versionsRoot, version)
  const executableOf = (version: string): string => join(versionDir(version), 'niu.exe')

  cleanupTempDirs(root)
  let job: ActiveJob | null = null

  const readMeta = (): Meta => {
    try {
      const raw: unknown = JSON.parse(readFileSync(stateFile, 'utf8'))
      if (typeof raw === 'object' && raw !== null) {
        const record = raw as { source?: unknown; latest?: unknown }
        const source: DownloadSource = record.source === 'ghproxy' ? 'ghproxy' : 'github'
        if (typeof record.latest === 'string' && VERSION_PATTERN.test(record.latest)) return { source, latest: record.latest }
        return { source }
      }
    } catch {
      // Missing or unreadable state falls back to defaults.
    }
    return { source: 'github' }
  }

  const writeMeta = (meta: Meta): void => {
    mkdirSync(root, { recursive: true })
    const temporary = join(root, `.state-${randomBytes(4).toString('hex')}`)
    writeFileSync(temporary, `${JSON.stringify(meta)}\n`, 'utf8')
    renameSync(temporary, stateFile)
  }
  // Drop legacy fields (such as the old autoInstallDisabled flag) on load.
  try {
    const raw: unknown = JSON.parse(readFileSync(stateFile, 'utf8'))
    if (typeof raw === 'object' && raw !== null && 'autoInstallDisabled' in raw) writeMeta(readMeta())
  } catch {
    // Missing or unreadable state falls back to defaults.
  }

  const isVersionUsable = (version: string): boolean => {
    if (!VERSION_PATTERN.test(version)) return false
    const directory = versionDir(version)
    if (!existsSync(join(directory, 'niu.exe'))) return false
    for (const required of ['winuxcmd/bin/bash.exe', 'winuxcmd/bin/sh.exe']) {
      if (!existsSync(join(directory, ...required.split('/')))) return false
    }
    return true
  }

  const listVersions = (): string[] => {
    let names: string[]
    try {
      names = readdirSync(versionsRoot)
    } catch {
      return []
    }
    return names.filter((name) => isVersionUsable(name)).sort((a, b) => compareVersions(b, a))
  }

  const currentVersion = (): string | undefined => {
    let pointer = ''
    try {
      pointer = readFileSync(currentFile, 'utf8').trim()
    } catch {
      // No pointer yet; fall through to the newest installed version.
    }
    if (isVersionUsable(pointer)) return pointer
    return listVersions()[0]
  }

  const setCurrent = (version: string): void => {
    mkdirSync(root, { recursive: true })
    const temporary = join(root, `.current-${randomBytes(4).toString('hex')}`)
    writeFileSync(temporary, version, 'utf8')
    renameSync(temporary, currentFile)
  }

  const publicJob = (): EmbeddedJobInfo | null =>
    job === null
      ? null
      : {
          op: job.op,
          ...(job.target === undefined ? {} : { target: job.target }),
          ...(job.percent === undefined ? {} : { percent: job.percent }),
        }

  const state = (): EmbeddedState => {
    const meta = readMeta()
    const version = currentVersion()
    return {
      installed: version !== undefined,
      ...(version === undefined ? {} : { version, executable: executableOf(version) }),
      ...(meta.latest === undefined ? {} : { latest: meta.latest }),
      source: meta.source,
      lkgVersion,
      versions: listVersions(),
      job: publicJob(),
    }
  }

  const reportProgress =
    (active: ActiveJob) =>
    (received: number, total: number | null): void => {
      if (total === null || total <= 0) return
      const percent = Math.min(100, Math.round((received / total) * 100))
      if (active.percent !== percent) active.percent = percent
    }

  const installArchive = async (archivePath: string, work: string, target: string, signal: AbortSignal): Promise<void> => {
    if (signal.aborted) throw new Error('cancelled')
    const extractDir = join(work, 'extract')
    mkdirSync(extractDir, { recursive: true })
    extract(archivePath, extractDir)
    if (signal.aborted) throw new Error('cancelled')
    const launcherDir = findLauncherDir(extractDir)
    if (launcherDir === undefined) throw new Error('archive did not contain niu.exe')
    for (const required of ['winuxcmd/bin/bash.exe', 'winuxcmd/bin/sh.exe']) {
      if (!existsSync(join(launcherDir, ...required.split('/')))) throw new Error(`extracted package is missing ${required}`)
    }
    verifyExecutable(join(launcherDir, 'niu.exe'))
    if (signal.aborted) throw new Error('cancelled')
    mkdirSync(versionsRoot, { recursive: true })
    const destination = versionDir(target)
    if (existsSync(destination)) rmSync(destination, { recursive: true, force: true })
    renameSync(launcherDir, destination)
  }

  const downloadLkg = async (active: ActiveJob): Promise<void> => {
    const preferred = readMeta().source
    const work = join(root, `.tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
    mkdirSync(work, { recursive: true })
    try {
      const archivePath = join(work, lkgAsset)
      const errors: string[] = []
      let downloaded = false
      for (const source of candidateSources(preferred)) {
        for (let attempt = 0; attempt < 2 && !downloaded; attempt += 1) {
          if (active.controller.signal.aborted) throw new Error('cancelled')
          active.percent = undefined
          try {
            await fetchToFile(`${releaseBase(source, lkgVersion)}/${lkgAsset}`, archivePath, active.controller.signal, fetchImpl, reportProgress(active))
            if (active.controller.signal.aborted) throw new Error('cancelled')
            if (sha256File(archivePath) !== lkgSha256) throw new Error(`SHA256 mismatch for ${lkgAsset}`)
            downloaded = true
          } catch (error) {
            if (active.controller.signal.aborted) throw error
            errors.push(`${source}: ${failureMessage(error)}`)
          }
        }
        if (downloaded) break
      }
      if (!downloaded) throw aggregateFailure(errors)
      await installArchive(archivePath, work, lkgVersion, active.controller.signal)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }

  const downloadLatest = async (target: string, preferred: DownloadSource, active: ActiveJob): Promise<void> => {
    const asset = `niubash-v${target}-${ASSET_TARGET}.tar.gz`
    const work = join(root, `.tmp-${process.pid}-${randomBytes(6).toString('hex')}`)
    mkdirSync(work, { recursive: true })
    try {
      const archivePath = join(work, asset)
      const errors: string[] = []
      let downloaded = false
      for (const source of candidateSources(preferred)) {
        for (let attempt = 0; attempt < 2 && !downloaded; attempt += 1) {
          if (active.controller.signal.aborted) throw new Error('cancelled')
          active.percent = undefined
          try {
            const base = releaseBase(source, target)
            const sumsPath = join(work, 'SHA256SUMS')
            await fetchToFile(`${base}/SHA256SUMS`, sumsPath, active.controller.signal, fetchImpl)
            const expected = parseChecksum(readFileSync(sumsPath, 'utf8'), asset)
            if (expected === undefined) throw new Error(`asset ${asset} is not listed in SHA256SUMS`)
            await fetchToFile(`${base}/${asset}`, archivePath, active.controller.signal, fetchImpl, reportProgress(active))
            if (active.controller.signal.aborted) throw new Error('cancelled')
            if (sha256File(archivePath) !== expected) throw new Error(`SHA256 mismatch for ${asset}`)
            downloaded = true
          } catch (error) {
            if (active.controller.signal.aborted) throw error
            errors.push(`${source}: ${failureMessage(error)}`)
          }
        }
        if (downloaded) break
      }
      if (!downloaded) throw aggregateFailure(errors)
      await installArchive(archivePath, work, target, active.controller.signal)
    } finally {
      rmSync(work, { recursive: true, force: true })
    }
  }

  const checkPlatform = (): string | undefined => (platform === 'win32' && arch === 'x64' ? undefined : `no niubash build for ${platform}/${arch}`)

  const installLkg = async (): Promise<OperationResult> => {
    if (job !== null) return { ok: false, error: 'another built-in niu operation is already running' }
    const unsupported = checkPlatform()
    if (unsupported !== undefined) return { ok: false, error: unsupported }
    const active: ActiveJob = { op: 'install', controller: new AbortController(), target: lkgVersion }
    job = active
    try {
      const current = currentVersion()
      if (current !== undefined && compareVersions(current, lkgVersion) >= 0) return { ok: true, version: current }
      if (!isVersionUsable(lkgVersion)) await downloadLkg(active)
      if (active.controller.signal.aborted) throw new Error('cancelled')
      setCurrent(lkgVersion)
      return { ok: true, version: lkgVersion }
    } catch (error) {
      if (active.controller.signal.aborted) return { ok: false, cancelled: true, error: 'cancelled' }
      return { ok: false, error: failureMessage(error) }
    } finally {
      if (job === active) job = null
    }
  }

  const update = async (): Promise<OperationResult> => {
    if (job !== null) return { ok: false, error: 'another built-in niu operation is already running' }
    const unsupported = checkPlatform()
    if (unsupported !== undefined) return { ok: false, error: unsupported }
    const preferred = readMeta().source
    const active: ActiveJob = { op: 'update', controller: new AbortController() }
    job = active
    try {
      const target = await fetchLatestWithFallback(preferred, fetchImpl, active.controller.signal)
      active.target = target
      const current = currentVersion()
      if (current !== undefined) {
        const order = compareVersions(target, current)
        if (order === 0) {
          try {
            writeMeta({ ...readMeta(), latest: target })
          } catch {
            // Recording the hint is best-effort; the installed runtime is unchanged.
          }
          return { ok: true, version: current }
        }
        if (order < 0) return { ok: false, error: `latest release v${target} is older than the installed v${current}` }
      }
      if (!isVersionUsable(target)) await downloadLatest(target, preferred, active)
      if (active.controller.signal.aborted) throw new Error('cancelled')
      setCurrent(target)
      try {
        writeMeta({ ...readMeta(), latest: target })
      } catch {
        // The switch already succeeded; a preference write failure must not report it as failed.
      }
      return { ok: true, version: target }
    } catch (error) {
      if (active.controller.signal.aborted) return { ok: false, cancelled: true, error: 'cancelled' }
      return { ok: false, error: failureMessage(error) }
    } finally {
      if (job === active) job = null
    }
  }

  return {
    state,
    resolve: () => {
      const version = currentVersion()
      return version === undefined ? undefined : { executable: executableOf(version), origin: 'managed', version }
    },
    needsLkg: () => {
      const current = currentVersion()
      return current === undefined || compareVersions(current, lkgVersion) < 0
    },
    setSource: (value) => {
      const source = normalizeSource(value)
      writeMeta({ ...readMeta(), source })
      return source
    },
    check: async (signal) => {
      const preferred = readMeta().source
      try {
        const latest = await fetchLatestWithFallback(preferred, fetchImpl, signal)
        try {
          writeMeta({ ...readMeta(), latest })
        } catch {
          // The result is still useful for this response even if persisting fails.
        }
        return { ok: true, latest }
      } catch (error) {
        if (signal?.aborted === true) return { ok: false, error: 'cancelled' }
        return { ok: false, error: failureMessage(error) }
      }
    },
    installLkg,
    update,
    selectVersion: (value) => {
      if (job !== null) return { ok: false, error: 'another built-in niu operation is already running' }
      if (typeof value !== 'string' || !VERSION_PATTERN.test(value)) return { ok: false, error: `invalid version ${JSON.stringify(value)}` }
      if (!isVersionUsable(value)) return { ok: false, error: `built-in niu v${value} is not installed` }
      try {
        setCurrent(value)
        return { ok: true, version: value }
      } catch (error) {
        return { ok: false, error: failureMessage(error) }
      }
    },
    deleteVersion: (value) => {
      if (job !== null) return { ok: false, error: 'another built-in niu operation is already running' }
      if (typeof value !== 'string' || !VERSION_PATTERN.test(value)) return { ok: false, error: `invalid version ${JSON.stringify(value)}` }
      if (currentVersion() === value) return { ok: false, error: 'cannot delete the active version' }
      if (!isVersionUsable(value)) return { ok: false, error: `built-in niu v${value} is not installed` }
      try {
        rmSync(versionDir(value), { recursive: true, force: true })
        return { ok: true }
      } catch (error) {
        return { ok: false, error: failureMessage(error) }
      }
    },
    cancel: () => {
      if (job === null) return false
      job.controller.abort()
      return true
    },
  }
}
