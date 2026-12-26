import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { createManagedRuntime, defaultManagedRoot, LKG_VERSION } from '@/core/runtime/managed.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

interface ReleaseFixture {
  readonly tag: string
  readonly version: string
  readonly asset: string
  readonly archive: Buffer
  readonly sums: string
}

test('defaultManagedRoot places managed files directly under the app data directory', () => {
  assert.equal(defaultManagedRoot({ LOCALAPPDATA: 'C:\\Users\\test\\AppData\\Local' }, 'C:\\Temp'), 'C:\\Users\\test\\AppData\\Local\\pi-niu-shell')
  assert.equal(defaultManagedRoot({}, 'C:\\Temp'), 'C:\\Temp\\pi-niu-shell')
})

function makeRelease(tag: string, options: { readonly badSum?: boolean; readonly archiveText?: string } = {}): ReleaseFixture {
  const version = tag.replace(/^v/i, '')
  const asset = `niubash-v${version}-win-x64.tar.gz`
  const archive = Buffer.from(options.archiveText ?? `ARCHIVE:${tag}`, 'utf8')
  const hash = createHash('sha256').update(archive).digest('hex')
  return { tag, version, asset, archive, sums: `${options.badSum === true ? '0'.repeat(64) : hash}  ${asset}\n` }
}

function hashOf(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

function writeExtractedTree(destination: string, folder: string, version: string): void {
  const root = join(destination, folder)
  mkdirSync(join(root, 'winuxcmd', 'bin'), { recursive: true })
  writeFileSync(join(root, 'niu.exe'), `exe-${version}`, 'utf8')
  writeFileSync(join(root, 'winuxcmd', 'bin', 'bash.exe'), 'bash', 'utf8')
  writeFileSync(join(root, 'winuxcmd', 'bin', 'sh.exe'), 'sh', 'utf8')
}

function installFixture(root: string, version: string, active = true): void {
  mkdirSync(join(root, 'versions'), { recursive: true })
  writeExtractedTree(join(root, 'versions'), version, version)
  if (active) writeFileSync(join(root, 'current'), version, 'utf8')
}

function makeFetch(
  latest: () => string,
  releases: Map<string, ReleaseFixture>,
  requests: string[],
  options: {
    readonly stallArchive?: boolean | (() => boolean)
    readonly fail?: (url: string, count: number) => boolean
  } = {}
): typeof fetch {
  const counts = new Map<string, number>()
  const impl = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    requests.push(url)
    const count = (counts.get(url) ?? 0) + 1
    counts.set(url, count)
    if (options.fail?.(url, count) === true) return new Response('source failed', { status: 502 })
    if (url.endsWith('/releases/latest')) {
      return new Response(JSON.stringify({ tag_name: latest() }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    const match = /\/v([^/]+)\/([^/]+)$/.exec(url)
    const fixture = match === null ? undefined : releases.get(match[1] ?? '')
    if (fixture === undefined) return new Response('not found', { status: 404 })
    if (match?.[2] === 'SHA256SUMS') return new Response(fixture.sums, { status: 200 })
    if (match?.[2] !== fixture.asset) return new Response('not found', { status: 404 })
    const shouldStall = typeof options.stallArchive === 'function' ? options.stallArchive() : options.stallArchive === true
    if (shouldStall) {
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal
        if (signal === null || signal === undefined) return
        if (signal.aborted) {
          reject(new DOMException('The operation was aborted', 'AbortError'))
          return
        }
        signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted', 'AbortError')), { once: true })
      })
    }
    return new Response(new Uint8Array(fixture.archive), {
      status: 200,
      headers: { 'content-length': String(fixture.archive.length) },
    })
  }
  return impl as typeof fetch
}

function tempDirs(root: string): string[] {
  return existsSync(root) ? readdirSync(root).filter((name) => name.startsWith('.tmp-')) : []
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('condition not reached in time')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const lkgRelease = makeRelease('v1.5.8')
const lkgOverride = { version: LKG_VERSION, sha256: hashOf(lkgRelease.archive) }
const lkgReleases = new Map([[lkgRelease.version, lkgRelease]])

test('a fresh managed root needs the pinned LKG version and reports installed versions', () => {
  const root = makeTempDir()
  try {
    const runtime = createManagedRuntime({ root, fetchImpl: makeFetch(() => 'v1.5.9', new Map(), []) })
    assert.equal(runtime.resolve(), undefined)
    assert.equal(runtime.needsLkg(), true)
    assert.deepEqual(runtime.state(), {
      installed: false,
      source: 'github',
      lkgVersion: LKG_VERSION,
      versions: [],
      job: null,
    })
  } finally {
    removeTempDir(root)
  }
})

test('installLkg downloads the pinned archive directly without querying latest or SHA256SUMS and keeps latest unset', async () => {
  const root = makeTempDir()
  try {
    const requests: string[] = []
    const extracted: string[] = []
    const verified: string[] = []
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', lkgReleases, requests),
      extract: (archive, destination) => {
        extracted.push(readFileSync(archive, 'utf8'))
        writeExtractedTree(destination, 'niubash-v1.5.8-win-x64', '1.5.8')
      },
      verifyExecutable: (executable) => {
        verified.push(executable)
        assert.equal(readFileSync(executable, 'utf8'), 'exe-1.5.8')
      },
    })

    assert.deepEqual(await runtime.installLkg(), { ok: true, version: '1.5.8' })
    assert.deepEqual(extracted, ['ARCHIVE:v1.5.8'])
    assert.equal(verified.length, 1)
    assert.ok(verified[0]?.endsWith(join('niubash-v1.5.8-win-x64', 'niu.exe')))
    assert.deepEqual(requests, ['https://github.com/unixwin/niubash/releases/download/v1.5.8/niubash-v1.5.8-win-x64.tar.gz'])
    assert.deepEqual(runtime.resolve(), {
      executable: join(root, 'versions', '1.5.8', 'niu.exe'),
      origin: 'managed',
      version: '1.5.8',
    })
    assert.equal(runtime.needsLkg(), false)
    assert.deepEqual(runtime.state(), {
      installed: true,
      version: '1.5.8',
      executable: join(root, 'versions', '1.5.8', 'niu.exe'),
      source: 'github',
      lkgVersion: '1.5.8',
      versions: ['1.5.8'],
      job: null,
    })
    assert.equal(existsSync(join(root, 'state.json')), false, 'LKG install must not record a latest release hint')
    assert.equal(readFileSync(join(root, 'current'), 'utf8'), '1.5.8')
    assert.deepEqual(tempDirs(root), [])
  } finally {
    removeTempDir(root)
  }
})

test('an installed version older than LKG is upgraded to LKG and retained in the version list', async () => {
  const root = makeTempDir()
  try {
    installFixture(root, '1.5.7')
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', lkgReleases, []),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.8-win-x64', '1.5.8'),
      verifyExecutable: () => {},
    })
    assert.equal(runtime.needsLkg(), true)
    assert.deepEqual(await runtime.installLkg(), { ok: true, version: '1.5.8' })
    assert.equal(runtime.state().version, '1.5.8')
    assert.deepEqual(runtime.state().versions, ['1.5.8', '1.5.7'])
    assert.equal(runtime.needsLkg(), false)
    assert.equal(readFileSync(join(root, 'versions', '1.5.7', 'niu.exe'), 'utf8'), 'exe-1.5.7')
  } finally {
    removeTempDir(root)
  }
})

test('a version at or above LKG does not trigger LKG installation or any network request', async () => {
  const root = makeTempDir()
  try {
    installFixture(root, '1.5.9')
    const requests: string[] = []
    const runtime = createManagedRuntime({
      root,
      fetchImpl: makeFetch(() => 'v1.5.10', new Map(), requests),
      extract: () => assert.fail('must not extract'),
    })
    assert.equal(runtime.needsLkg(), false)
    assert.deepEqual(await runtime.installLkg(), { ok: true, version: '1.5.9' })
    assert.deepEqual(requests, [])
    assert.equal(runtime.state().version, '1.5.9')
  } finally {
    removeTempDir(root)
  }
})

test('check records latest, update installs it, and save/delete switch and remove non-active versions', async () => {
  const root = makeTempDir()
  try {
    installFixture(root, '1.5.8')
    const releases = new Map([
      ['1.5.8', lkgRelease],
      ['1.5.9', makeRelease('v1.5.9')],
    ])
    let latest = 'v1.5.8'
    const requests: string[] = []
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => latest, releases, requests),
      extract: (_archive, destination) => writeExtractedTree(destination, `niubash-${latest}-win-x64`, latest.slice(1)),
      verifyExecutable: () => {},
    })

    latest = 'v1.5.9'
    assert.deepEqual(await runtime.check(), { ok: true, latest: '1.5.9' })
    assert.equal(runtime.state().version, '1.5.8')
    assert.equal(runtime.state().latest, '1.5.9')
    assert.equal(existsSync(join(root, 'versions', '1.5.9')), false, 'check must not download')
    assert.ok(!requests.some((url) => url.endsWith('SHA256SUMS')))

    assert.deepEqual(await runtime.update(), { ok: true, version: '1.5.9' })
    assert.equal(runtime.state().version, '1.5.9')
    assert.equal(runtime.state().latest, '1.5.9')
    assert.deepEqual(runtime.state().versions, ['1.5.9', '1.5.8'])
    assert.ok(requests.some((url) => url.endsWith('/v1.5.9/SHA256SUMS')))
    assert.ok(requests.some((url) => url.endsWith('/v1.5.9/niubash-v1.5.9-win-x64.tar.gz')))

    assert.match(runtime.deleteVersion('1.5.9').error ?? '', /active version/)
    assert.deepEqual(runtime.selectVersion('1.5.8'), { ok: true, version: '1.5.8' })
    assert.equal(runtime.state().version, '1.5.8')
    assert.equal(runtime.state().latest, '1.5.9')
    assert.equal(runtime.needsLkg(), false)

    assert.match(runtime.deleteVersion('1.5.8').error ?? '', /active version/)
    assert.deepEqual(runtime.deleteVersion('1.5.9'), { ok: true })
    assert.deepEqual(runtime.state().versions, ['1.5.8'])
    assert.equal(existsSync(join(root, 'versions', '1.5.9')), false)
    assert.match(runtime.selectVersion('1.5.9').error ?? '', /not installed/)
    assert.match(runtime.deleteVersion('../1.5.8').error ?? '', /invalid version/)

    // A version that is already on disk is selected again without another download.
    latest = 'v1.5.8'
    const archiveRequests = (): number => requests.filter((url) => url.endsWith('.tar.gz')).length
    const before = archiveRequests()
    installFixture(root, '1.5.9', false)
    assert.deepEqual(runtime.selectVersion('1.5.9'), { ok: true, version: '1.5.9' })
    assert.equal(archiveRequests(), before)
  } finally {
    removeTempDir(root)
  }
})

test('preferred source failure falls back to the other source without changing the saved preference', async () => {
  const root = makeTempDir()
  try {
    // First GitHub attempt fails; the retry succeeds via the mirror.
    const requests: string[] = []
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', lkgReleases, requests, {
        fail: (url) => url.startsWith('https://github.com/'),
      }),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.8-win-x64', '1.5.8'),
      verifyExecutable: () => {},
    })
    assert.deepEqual(await runtime.installLkg(), { ok: true, version: '1.5.8' })
    assert.equal(runtime.state().source, 'github')
    assert.equal(requests[0]?.startsWith('https://github.com/'), true)
    assert.equal(requests[2]?.startsWith('https://gh-proxy.com/https://github.com/'), true)
    assert.ok(requests.every((url) => !url.endsWith('SHA256SUMS') && !url.endsWith('/releases/latest')))
  } finally {
    removeTempDir(root)
  }
})

test('preferred mirror is used first and falls back to GitHub for API and downloads', async () => {
  const root = makeTempDir()
  try {
    const release = makeRelease('v1.5.8')
    const releases = new Map([[release.version, release]])
    const requests: string[] = []
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.8', releases, requests),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.8-win-x64', '1.5.8'),
      verifyExecutable: () => {},
    })
    assert.equal(runtime.setSource('ghproxy'), 'ghproxy')
    assert.throws(() => runtime.setSource('mirror'), /unsupported download source/)
    assert.equal(runtime.state().source, 'ghproxy')
    assert.equal((await runtime.check()).ok, true)
    assert.equal((await runtime.installLkg()).ok, true)
    assert.ok(requests.every((url) => url.startsWith('https://gh-proxy.com/https://')))
    assert.ok(requests.some((url) => url.includes('/api.github.com/') && url.endsWith('/releases/latest')))
    assert.ok(requests.some((url) => url.includes('/github.com/unixwin/niubash/releases/download/v1.5.8/niubash-v1.5.8-win-x64.tar.gz')))
    assert.ok(
      requests.every((url) => !url.endsWith('SHA256SUMS')),
      'LKG install uses its embedded checksum'
    )
    assert.equal(JSON.parse(readFileSync(join(root, 'state.json'), 'utf8')).source, 'ghproxy')
  } finally {
    removeTempDir(root)
  }
})

test('checksum mismatch on every source fails the update and keeps the current version', async () => {
  const root = makeTempDir()
  try {
    installFixture(root, '1.5.8')
    const releases = new Map([
      ['1.5.8', lkgRelease],
      ['1.5.9', makeRelease('v1.5.9', { badSum: true })],
    ])
    const requests: string[] = []
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', releases, requests),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.9-win-x64', '1.5.9'),
      verifyExecutable: () => {},
    })
    const result = await runtime.update()
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /all download sources failed/)
    assert.match(result.error ?? '', /SHA256 mismatch/)
    assert.equal(runtime.state().version, '1.5.8')
    assert.equal(existsSync(join(root, 'versions', '1.5.9')), false)
    assert.deepEqual(tempDirs(root), [])
    // Two attempts per source.
    assert.equal(requests.filter((url) => url.endsWith('/v1.5.9/niubash-v1.5.9-win-x64.tar.gz')).length, 4)
  } finally {
    removeTempDir(root)
  }
})

test('a failed self-check never replaces the current version', async () => {
  const root = makeTempDir()
  try {
    installFixture(root, '1.5.8')
    const releases = new Map([
      ['1.5.8', lkgRelease],
      ['1.5.9', makeRelease('v1.5.9')],
    ])
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', releases, []),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.9-win-x64', '1.5.9'),
      verifyExecutable: () => {
        throw new Error('extracted niu failed its self-check')
      },
    })
    const result = await runtime.update()
    assert.equal(result.ok, false)
    assert.match(result.error ?? '', /self-check/)
    assert.equal(runtime.state().version, '1.5.8')
    assert.equal(existsSync(join(root, 'versions', '1.5.9')), false)
    assert.deepEqual(tempDirs(root), [])
  } finally {
    removeTempDir(root)
  }
})

test('cancel aborts an in-flight update, cleans up and leaves the current version untouched', async () => {
  const root = makeTempDir()
  try {
    installFixture(root, '1.5.8')
    const releases = new Map([
      ['1.5.8', lkgRelease],
      ['1.5.9', makeRelease('v1.5.9')],
    ])
    const requests: string[] = []
    let stall = false
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', releases, requests, { stallArchive: () => stall }),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.9-win-x64', '1.5.9'),
      verifyExecutable: () => {},
    })
    stall = true
    const pending = runtime.update()
    await waitFor(() => requests.filter((url) => url.endsWith('.tar.gz')).length === 1)
    assert.equal(runtime.state().job?.op, 'update')
    assert.equal(runtime.state().job?.target, '1.5.9')
    assert.equal(runtime.cancel(), true)
    assert.deepEqual(await pending, { ok: false, cancelled: true, error: 'cancelled' })
    assert.equal(runtime.state().version, '1.5.8')
    assert.equal(runtime.state().job, null)
    assert.equal(existsSync(join(root, 'versions', '1.5.9')), false)
    assert.deepEqual(tempDirs(root), [])
  } finally {
    removeTempDir(root)
  }
})

test('mutating operations are rejected while another one is running', async () => {
  const root = makeTempDir()
  try {
    const releases = new Map([['1.5.8', lkgRelease]])
    const requests: string[] = []
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.8', releases, requests, { stallArchive: true }),
      extract: () => {},
      verifyExecutable: () => {},
    })
    const pending = runtime.installLkg()
    await waitFor(() => requests.length > 0)
    assert.match((await runtime.installLkg()).error ?? '', /already running/)
    assert.match(runtime.selectVersion('1.5.8').error ?? '', /already running/)
    assert.match(runtime.deleteVersion('1.5.8').error ?? '', /already running/)
    assert.equal(runtime.cancel(), true)
    assert.equal((await pending).cancelled, true)
  } finally {
    removeTempDir(root)
  }
})

test('legacy removed state no longer suppresses LKG installation and state.json keeps only source and latest', async () => {
  const root = makeTempDir()
  try {
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'state.json'), JSON.stringify({ source: 'ghproxy', autoInstallDisabled: true }))
    const runtime = createManagedRuntime({
      root,
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', lkgReleases, []),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.8-win-x64', '1.5.8'),
      verifyExecutable: () => {},
    })
    assert.equal(runtime.needsLkg(), true)
    assert.equal((await runtime.installLkg()).ok, true)
    assert.deepEqual(JSON.parse(readFileSync(join(root, 'state.json'), 'utf8')), { source: 'ghproxy' })

    // Deleting the active version is rejected; manually clearing the directory triggers LKG again.
    const activeDelete = runtime.deleteVersion('1.5.8')
    assert.equal(activeDelete.ok, false)
    const reloaded = createManagedRuntime({
      root: join(root, 'absent'),
      lkg: lkgOverride,
      fetchImpl: makeFetch(() => 'v1.5.9', lkgReleases, []),
      extract: (_archive, destination) => writeExtractedTree(destination, 'niubash-v1.5.8-win-x64', '1.5.8'),
      verifyExecutable: () => {},
    })
    assert.equal(reloaded.needsLkg(), true)
  } finally {
    removeTempDir(root)
  }
})

test('default extraction uses the system tar and preserves hard links', async (context) => {
  const systemRoot = process.env.SystemRoot ?? process.env.windir ?? 'C:\\Windows'
  const tar = join(systemRoot, 'System32', 'tar.exe')
  if (process.platform !== 'win32' || !existsSync(tar)) {
    context.skip('Windows system tar.exe is unavailable')
    return
  }
  const root = makeTempDir()
  try {
    const source = join(root, 'source')
    const tree = join(source, 'niubash-v1.5.8-win-x64')
    mkdirSync(join(tree, 'winuxcmd', 'bin'), { recursive: true })
    mkdirSync(join(tree, 'winuxcmd', 'usr', 'bin'), { recursive: true })
    writeFileSync(join(tree, 'niu.exe'), 'exe', 'utf8')
    writeFileSync(join(tree, 'winuxcmd', 'bin', 'bash.exe'), 'bash', 'utf8')
    writeFileSync(join(tree, 'winuxcmd', 'bin', 'sh.exe'), 'sh', 'utf8')
    writeFileSync(join(tree, 'winuxcmd', 'usr', 'bin', 'a'), 'shared', 'utf8')
    linkSync(join(tree, 'winuxcmd', 'usr', 'bin', 'a'), join(tree, 'winuxcmd', 'usr', 'bin', 'b'))

    const archivePath = join(root, 'niubash-v1.5.8-win-x64.tar.gz')
    execFileSync(tar, ['-czf', archivePath, '-C', source, 'niubash-v1.5.8-win-x64'])
    const archive = readFileSync(archivePath)
    const asset = 'niubash-v1.5.8-win-x64.tar.gz'
    const sums = `${hashOf(archive)}  ${asset}\n`
    const releases = new Map([['1.5.8', { tag: 'v1.5.8', version: '1.5.8', asset, archive, sums } satisfies ReleaseFixture]])

    const runtime = createManagedRuntime({
      root: join(root, 'managed'),
      lkg: { version: '1.5.8', sha256: hashOf(archive) },
      fetchImpl: makeFetch(() => 'v1.5.8', releases, []),
      verifyExecutable: () => {},
    })
    assert.deepEqual(await runtime.installLkg(), { ok: true, version: '1.5.8' })
    const installed = join(root, 'managed', 'versions', '1.5.8')
    assert.equal(readFileSync(join(installed, 'niu.exe'), 'utf8'), 'exe')
    const aliasA = join(installed, 'winuxcmd', 'usr', 'bin', 'a')
    const aliasB = join(installed, 'winuxcmd', 'usr', 'bin', 'b')
    assert.equal(readFileSync(aliasA, 'utf8'), 'shared')
    assert.equal(readFileSync(aliasB, 'utf8'), 'shared')
    assert.ok(statSync(aliasA).nlink >= 2, 'hard link count must survive extraction')
  } finally {
    removeTempDir(root)
  }
})
