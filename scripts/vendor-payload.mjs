#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { posix } from 'node:path'

const NIU_VERSION = '1.5.7'
const SCHEMA_VERSION = 1
const TARGET = 'win32-x64'
const BLOB_NAME = /^[0-9a-f]{64}$/
const VERSION_NAME = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,63}$/
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i
// eslint-disable-next-line no-control-regex -- reject control characters in Windows path segments
const INVALID_SEGMENT_CHAR = /[<>:"\\|?*\u0000-\u001f]/

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

function assertSafePath(relativePath) {
  if (relativePath.length === 0 || relativePath.includes('\\') || relativePath.includes(':')) {
    throw new Error(`unsafe source path ${JSON.stringify(relativePath)}`)
  }
  if (posix.normalize(relativePath) !== relativePath) throw new Error(`unsafe source path ${JSON.stringify(relativePath)}`)
  for (const segment of relativePath.split('/')) {
    if (segment.length === 0 || segment === '.' || segment === '..' || segment.endsWith(' ') || segment.endsWith('.')) {
      throw new Error(`unsafe source path ${JSON.stringify(relativePath)}`)
    }
    if (INVALID_SEGMENT_CHAR.test(segment) || WINDOWS_RESERVED_NAME.test(segment)) {
      throw new Error(`unsafe source path ${JSON.stringify(relativePath)}`)
    }
  }
}

function collectFiles(sourceRoot) {
  const entries = []
  const blobs = new Map()

  const visit = (directory, relativeDirectory) => {
    const children = readdirSync(directory, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name))
    for (const child of children) {
      const relativePath = relativeDirectory ? `${relativeDirectory}/${child.name}` : child.name
      assertSafePath(relativePath)
      const absolutePath = join(directory, child.name)
      const info = lstatSync(absolutePath)
      if (info.isSymbolicLink()) throw new Error(`symbolic links are not allowed in the niu distribution: ${relativePath}`)
      if (info.isDirectory()) {
        visit(absolutePath, relativePath)
        continue
      }
      if (!info.isFile()) throw new Error(`unsupported file type in the niu distribution: ${relativePath}`)

      const bytes = readFileSync(absolutePath)
      const blob = sha256Hex(bytes)
      const existing = blobs.get(blob)
      if (existing !== undefined && existing.length !== bytes.length) {
        throw new Error(`inconsistent content size for blob ${blob}`)
      }
      blobs.set(blob, bytes)
      entries.push({ path: relativePath, blob, size: bytes.length })
    }
  }

  visit(sourceRoot, '')
  entries.sort((a, b) => compare(a.path, b.path))
  return { entries, blobs }
}

function isInside(parent, candidate) {
  const rel = relative(parent, candidate)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function writePayload(outDir, entries, blobs) {
  const parent = dirname(outDir)
  mkdirSync(parent, { recursive: true })
  const tempDir = join(parent, `.vendor-payload-${process.pid}-${Date.now()}`)
  try {
    mkdirSync(join(tempDir, 'blobs'), { recursive: true })
    for (const blob of [...blobs.keys()].sort(compare)) {
      if (!BLOB_NAME.test(blob)) throw new Error(`internal error: invalid blob name ${blob}`)
      writeFileSync(join(tempDir, 'blobs', blob), blobs.get(blob))
    }
    const manifest = { schemaVersion: SCHEMA_VERSION, niuVersion: NIU_VERSION, target: TARGET, entries }
    writeFileSync(join(tempDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
    if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
    renameSync(tempDir, outDir)
  } catch (error) {
    rmSync(tempDir, { recursive: true, force: true })
    throw error
  }
}

function main(argv) {
  if (argv.length !== 2) throw new Error('usage: node scripts/vendor-payload.mjs <source-dir> <out-dir>')
  const sourceInput = resolve(argv[0])
  const outDir = resolve(argv[1])
  let sourceRoot
  try {
    sourceRoot = realpathSync(sourceInput)
  } catch (error) {
    throw new Error(`cannot resolve source directory ${sourceInput}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
  if (!lstatSync(sourceRoot).isDirectory()) throw new Error(`source path is not a directory: ${sourceRoot}`)
  if (isInside(sourceRoot, outDir)) throw new Error(`output directory must not be inside the source directory: ${outDir}`)
  if (!VERSION_NAME.test(NIU_VERSION)) throw new Error(`internal error: invalid niu version ${NIU_VERSION}`)

  const { entries, blobs } = collectFiles(sourceRoot)
  if (entries.length === 0) throw new Error(`source directory contains no files: ${sourceRoot}`)
  writePayload(outDir, entries, blobs)

  const uniqueBytes = [...blobs.values()].reduce((sum, bytes) => sum + bytes.length, 0)
  console.log(`Niubash ${NIU_VERSION} payload: ${entries.length} entries, ${blobs.size} blobs, ${uniqueBytes} unique bytes -> ${outDir}`)
}

try {
  main(process.argv.slice(2))
} catch (error) {
  console.error(`vendor-payload: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
