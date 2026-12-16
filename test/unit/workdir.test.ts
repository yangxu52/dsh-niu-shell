import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'vitest'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { DEFAULT_CONFIG } from '@/config.js'
import { resolveWorkdir, workdirProblem } from '@/process/workdir.js'
import type { WorkingDirectoryService } from '@/process/workdir.js'
import { executeNiu, type ExecuteNiuContext } from '@/tool/execute.js'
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

function executeContext(workingDirectory: WorkingDirectoryService): ExecuteNiuContext {
  return {
    get: (name) => (name === 'shellEnv' ? { collect: () => ({}) } : undefined),
    logger: {},
    workingDirectory,
  }
}

function runExec(agent?: { id: string }, signal = new AbortController().signal): ToolRunContext {
  return { callId: 'call-1', rootCallId: 'root-1', signal, ...(agent === undefined ? {} : { agent }) } as unknown as ToolRunContext
}

const runtime = { executable: process.execPath, origin: 'config' as const }

test('executeNiu asks workingDirectory.ensure for the session cwd', async () => {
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
    const ctx = executeContext(workingDirectory)
    const agent = { id: 'agent-1' }
    const result = await executeNiu(
      { ctx, config: DEFAULT_CONFIG, runtime, support: undefined },
      { description: 'Run in a subdirectory', command: 'exit 0', workdir: 'sub' },
      runExec(agent, controller.signal)
    )
    assert.equal(result.kind, 'foreground')
    assert.equal(result.cwd, join(session, 'sub'))
    assert.equal(calls, 1)
    assert.equal(seenAgent, agent)
    assert.equal(seenSignal, controller.signal)

    const fallback = await executeNiu(
      { ctx, config: DEFAULT_CONFIG, runtime, support: undefined },
      { description: 'Run in the process cwd', command: 'exit 0' },
      runExec(undefined, controller.signal)
    )
    assert.equal(fallback.cwd, process.cwd())
    assert.equal(calls, 1)
  } finally {
    removeTempDir(session)
  }
})

test('executeNiu rejects an unusable requested directory before spawning', async () => {
  const session = makeTempDir()
  const controller = new AbortController()
  try {
    const workingDirectory: WorkingDirectoryService = { ensure: async () => session }
    await assert.rejects(
      () =>
        executeNiu(
          { ctx: executeContext(workingDirectory), config: DEFAULT_CONFIG, runtime, support: undefined },
          { description: 'Run in a missing directory', command: 'exit 0', workdir: 'missing-subdir' },
          runExec({ id: 'agent-1' }, controller.signal)
        ),
      /working directory does not exist/
    )
  } finally {
    removeTempDir(session)
  }
})
