import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { resolveExecutionWorkdir, resolveWorkdir, workdirProblem } from '../../dist/process/workdir.js'
import type { WorkingDirectoryService } from '../../dist/process/workdir.js'
import { makeTempDir, removeTempDir } from '../helpers/temp.js'

test('workdirProblem reports missing directories, non-directories and usable directories', () => {
  const root = makeTempDir()
  try {
    assert.equal(workdirProblem(root), undefined)
    assert.match(workdirProblem(join(root, 'missing')) ?? '', /working directory does not exist/)
    const file = join(root, 'file.txt')
    writeFileSync(file, 'x', 'utf8')
    assert.match(workdirProblem(file) ?? '', /workdir is not a directory/)
  } finally {
    removeTempDir(root)
  }
})

test('resolveWorkdir resolves relative overrides against the session cwd', () => {
  const session = makeTempDir()
  try {
    assert.equal(resolveWorkdir(undefined, session), session)
    assert.equal(resolveWorkdir('sub', session), resolve(session, 'sub'))
    const absolute = join(session, 'absolute')
    assert.equal(resolveWorkdir(absolute, session), absolute)
  } finally {
    removeTempDir(session)
  }
})

test('resolveExecutionWorkdir asks workingDirectory.ensure for the session cwd', async () => {
  const session = makeTempDir()
  const controller = new AbortController()
  let calls = 0
  let seenAgent: unknown
  let seenSignal: AbortSignal | undefined
  try {
    mkdirSync(join(session, 'sub'))
    const workingDirectory: WorkingDirectoryService = {
      ensure: async (agent, signal) => {
        calls += 1
        seenAgent = agent
        seenSignal = signal
        return session
      },
    }
    const agent = { id: 'agent-1' }
    const resolved = await resolveExecutionWorkdir({
      workingDirectory,
      agent,
      signal: controller.signal,
      requested: 'sub',
    })
    assert.equal(resolved, join(session, 'sub'))
    assert.equal(calls, 1)
    assert.equal(seenAgent, agent)
    assert.equal(seenSignal, controller.signal)

    const fallback = await resolveExecutionWorkdir({ workingDirectory, signal: controller.signal })
    assert.equal(fallback, process.cwd())
    assert.equal(calls, 1)
  } finally {
    removeTempDir(session)
  }
})

test('resolveExecutionWorkdir rejects an unusable requested directory', async () => {
  const session = makeTempDir()
  const controller = new AbortController()
  try {
    const workingDirectory: WorkingDirectoryService = { ensure: async () => session }
    await assert.rejects(
      () =>
        resolveExecutionWorkdir({
          workingDirectory,
          agent: { id: 'agent-1' },
          signal: controller.signal,
          requested: 'missing-subdir',
        }),
      /working directory does not exist/
    )
  } finally {
    removeTempDir(session)
  }
})
