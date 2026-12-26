import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { basename } from 'node:path'
import type { CustomRuntimeInfo } from '../embedded-contract.js'

const PROBE_TIMEOUT_MS = 15_000
const VERSION_CORE = '\\d+\\.\\d+\\.\\d+(?:[+-][0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?'
const BANNER_PATTERN = new RegExp(`^Niubash\\s+v?(${VERSION_CORE})(?:\\s|$)`, 'm')
const METADATA_PATTERN = new RegExp(`^\\s*v?(${VERSION_CORE})\\s*$`)

interface CacheEntry {
  readonly mtimeMs: number
  readonly size: number
  readonly result: CustomRuntimeInfo
}

const cache = new Map<string, CacheEntry>()

/**
 * niu --version prints a multi-line banner that also contains rubash and
 * winuxcmd versions. Only match the anchored "Niubash x.y.z" banner prefix,
 * never a general semver search over the whole output; the PE version
 * resource is the fallback when the banner wording is unrecognised.
 */
export function parseNiuVersionOutput(output: string): string | undefined {
  return BANNER_PATTERN.exec(output)?.[1]
}

export function parsePinnedVersionMetadata(output: string): string | undefined {
  return METADATA_PATTERN.exec(output.trim())?.[1]
}

function readPeVersion(executable: string): string | undefined {
  if (process.platform !== 'win32') return undefined
  try {
    const script = '(Get-Item -LiteralPath $env:DSH_NIU_PROBE_PATH).VersionInfo.FileVersion'
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      env: { ...process.env, DSH_NIU_PROBE_PATH: executable },
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return parsePinnedVersionMetadata(output)
  } catch {
    return undefined
  }
}

function inspect(executable: string): CustomRuntimeInfo {
  let output: string
  try {
    output = execFileSync(executable, ['--version'], {
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT_MS,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return { status: 'unrunnable' }
  }
  const version = parseNiuVersionOutput(output) ?? readPeVersion(executable)
  return version === undefined ? { status: 'unknown-version' } : { status: 'ok', version }
}

/** Describe the configured custom runtime for display; never throws. */
export function inspectCustomRuntime(runtimePath: string): CustomRuntimeInfo {
  if (runtimePath.trim() === '') return { status: 'unrunnable' }
  const normalized = runtimePath.trim()
  let mtimeMs: number
  let size: number
  try {
    const info = statSync(normalized)
    if (!info.isFile() || basename(normalized).toLowerCase() !== 'niu.exe') return { status: 'unrunnable' }
    mtimeMs = info.mtimeMs
    size = info.size
  } catch {
    cache.delete(normalized)
    return { status: 'unrunnable' }
  }
  const cached = cache.get(normalized)
  if (cached !== undefined && cached.mtimeMs === mtimeMs && cached.size === size) return cached.result
  const result = inspect(normalized)
  cache.set(normalized, { mtimeMs, size, result })
  return result
}

/** Test seam: forget cached custom-runtime probes. */
export function clearCustomRuntimeProbeCache(): void {
  cache.clear()
}
