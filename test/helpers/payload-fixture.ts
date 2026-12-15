import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface FixtureManifestEntry {
  path: string
  blob: string
  size: number
}

export interface FixtureManifest {
  schemaVersion: number
  niuVersion: string
  target: string
  entries: FixtureManifestEntry[]
}

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex')
}

export function writeFixturePayload(
  rootDir: string,
  files: Record<string, string | Buffer>,
  options: { niuVersion?: string; target?: string } = {}
): FixtureManifest {
  const entries: FixtureManifestEntry[] = []
  const blobs = new Map<string, Buffer>()

  for (const [path, content] of Object.entries(files)) {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
    const blob = sha256Hex(bytes)
    entries.push({ path, blob, size: bytes.length })
    blobs.set(blob, bytes)
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))

  mkdirSync(join(rootDir, 'blobs'), { recursive: true })
  for (const [blob, bytes] of blobs) writeFileSync(join(rootDir, 'blobs', blob), bytes)

  const manifest: FixtureManifest = {
    schemaVersion: 1,
    niuVersion: options.niuVersion ?? '1.5.7',
    target: options.target ?? 'win32-x64',
    entries,
  }
  writeFileSync(join(rootDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}
