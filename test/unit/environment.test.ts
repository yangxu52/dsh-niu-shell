import assert from 'node:assert/strict'
import test from 'node:test'
import { buildEnv } from '../../dist/process/environment.js'

test('buildEnv strips ambient DSH_* names and sets the terminal defaults', () => {
  const base = {
    PATH: 'C:\\bin',
    KEEP_ME: 'yes',
    DSH_AMBIENT: 'secret',
    DSH_OTHER: 'also-secret',
    DSHX: 'not-a-dsh-name',
  }
  const env = buildEnv(undefined, base)
  assert.equal(env.PATH, 'C:\\bin')
  assert.equal(env.KEEP_ME, 'yes')
  assert.equal(env.DSHX, 'not-a-dsh-name')
  assert.equal(Object.hasOwn(env, 'DSH_AMBIENT'), false)
  assert.equal(Object.hasOwn(env, 'DSH_OTHER'), false)
  assert.equal(env.TERM, 'dumb')
  assert.equal(env.NO_COLOR, '1')
  assert.equal(env.PAGER, 'cat')
  assert.equal(env.GIT_PAGER, 'cat')
  assert.equal(base.DSH_AMBIENT, 'secret')
})

test('buildEnv applies the managed shellEnv snapshot last', () => {
  const base = { PATH: 'C:\\bin', DSH_AMBIENT: 'secret' }
  const env = buildEnv({ DSH_AMBIENT: 'managed', DSH_SESSION: 'session-1', TERM: 'xterm', EXTRA: 'snapshot' }, base)
  assert.equal(env.DSH_AMBIENT, 'managed')
  assert.equal(env.DSH_SESSION, 'session-1')
  assert.equal(env.EXTRA, 'snapshot')
  assert.equal(env.TERM, 'xterm')
  assert.equal(env.NO_COLOR, '1')
  assert.equal(env.PAGER, 'cat')
  assert.equal(env.GIT_PAGER, 'cat')
  assert.equal(base.DSH_AMBIENT, 'secret')
})

test('buildEnv returns a fresh object each time', () => {
  const base = { PATH: 'C:\\bin' }
  const first = buildEnv(undefined, base)
  const second = buildEnv(undefined, base)
  assert.notEqual(first, second)
  first.PATH = 'changed'
  assert.equal(second.PATH, 'C:\\bin')
  assert.equal(base.PATH, 'C:\\bin')
})
