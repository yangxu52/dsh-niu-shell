import assert from 'node:assert/strict'
import { test } from 'vitest'
import { renderJobRead, ringDelta } from '@/jobs/render.js'
import { renderForegroundResult, renderPromoted } from '@/tool/render.js'
import type { ForegroundResult } from '@/contracts.js'

function foreground(overrides: Partial<ForegroundResult> = {}): ForegroundResult {
  return {
    kind: 'foreground',
    cwd: 'C:\\work',
    exitCode: 0,
    signal: null,
    timedOut: false,
    aborted: false,
    timeoutMs: 120000,
    stdout: { text: 'hi', truncated: false },
    stderr: { text: '', truncated: false },
    ...overrides,
  }
}

test('renderForegroundResult shows stdout and only marks non-zero exits', () => {
  assert.equal(renderForegroundResult(foreground()), 'hi')
  assert.equal(renderForegroundResult(foreground({ exitCode: 7 })), 'hi\n[exit code: 7]')
  assert.equal(renderForegroundResult(foreground({ stdout: { text: '', truncated: false } })), '(no output)')
})

test('renderForegroundResult separates stderr and keeps a trailing stdout newline', () => {
  const result = foreground({
    exitCode: 3,
    stdout: { text: 'out\n', truncated: false },
    stderr: { text: 'err', truncated: false },
  })
  assert.equal(renderForegroundResult(result), 'out\n[stderr]\nerr\n[exit code: 3]')
})

test('renderForegroundResult appends truncated spill notices to their own stream', () => {
  const result = foreground({
    exitCode: 7,
    stdout: { text: 'tail', truncated: true, spillPath: 'C:\\tmp\\out.txt' },
    stderr: { text: 'err-tail', truncated: true, spillPath: 'C:\\tmp\\err.txt' },
  })
  assert.equal(
    renderForegroundResult(result),
    'tail\n[output truncated; full output: C:\\tmp\\out.txt]\n[stderr]\nerr-tail\n[output truncated; full output: C:\\tmp\\err.txt]\n[exit code: 7]'
  )
  assert.equal(
    renderForegroundResult(foreground({ stdout: { text: 'tail', truncated: true }, exitCode: 1 })),
    'tail\n[output truncated; full output: (unavailable)]\n[exit code: 1]'
  )
})

test('renderForegroundResult never calls a capped spill the full output', () => {
  const result = foreground({
    stdout: { text: 'tail', truncated: true, spillPath: 'C:\\tmp\\out.txt', spillTruncated: true, spillBytes: 6 },
    stderr: { text: 'err-tail', truncated: true, spillPath: 'C:\\tmp\\err.txt', spillTruncated: true, spillBytes: 4 },
  })
  assert.equal(
    renderForegroundResult(result),
    'tail\n[output truncated; saved first 6 bytes to: C:\\tmp\\out.txt]\n[stderr]\nerr-tail\n[output truncated; saved first 4 bytes to: C:\\tmp\\err.txt]'
  )
  assert.equal(
    renderForegroundResult(foreground({ stdout: { text: 'tail', truncated: true, spillPath: 'C:\\tmp\\out.txt', spillTruncated: true } })),
    'tail\n[output truncated; saved a partial prefix to: C:\\tmp\\out.txt]'
  )
})

test('renderForegroundResult reports timeout, stop and signal before exit status', () => {
  const result = foreground({
    exitCode: null,
    signal: 'SIGKILL',
    timedOut: true,
    stopped: 'killed',
    timeoutMs: 1000,
    stdout: { text: '', truncated: false },
  })
  assert.equal(renderForegroundResult(result), '(no output)\n[timed out after 1000ms]\n[stopped: killed]\n[killed by signal: SIGKILL]')
  assert.equal(renderForegroundResult(foreground({ exitCode: 1, signal: null, stopped: 'test' })), 'hi\n[stopped: test]\n[exit code: 1]')
})

test('renderForegroundResult never emits an exit code marker when the exit code is unknown', () => {
  assert.equal(
    renderForegroundResult(foreground({ exitCode: null, signal: null, timedOut: true, timeoutMs: 1000, stdout: { text: '', truncated: false } })),
    '(no output)\n[timed out after 1000ms]'
  )
  assert.equal(
    renderForegroundResult(foreground({ exitCode: null, signal: null, stopped: 'killed', stdout: { text: '', truncated: false } })),
    '(no output)\n[stopped: killed]'
  )
})

test('renderForegroundResult puts sandbox notes first', () => {
  const result = foreground({ exitCode: 1, stdout: { text: '', truncated: false } })
  assert.equal(
    renderForegroundResult(result, ['[sandbox: file access denied under workspace-write mode]']),
    '(no output)\n[sandbox: file access denied under workspace-write mode]\n[exit code: 1]'
  )
})

test('renderPromoted keeps partial output and names the job', () => {
  assert.equal(
    renderPromoted({ output: 'partial', timeoutMs: 1000, jobId: 'niu-abc' }),
    'partial\n[still running after 1000ms; moved to background job niu-abc]'
  )
  assert.equal(renderPromoted({ output: '', timeoutMs: 1000, jobId: 'niu-abc' }), '[still running after 1000ms; moved to background job niu-abc]')
  assert.equal(
    renderPromoted({ output: 'partial\n', timeoutMs: 1000, jobId: 'niu-abc' }),
    'partial\n[still running after 1000ms; moved to background job niu-abc]'
  )
})

test('ringDelta concatenates stdout before a labelled stderr section', () => {
  assert.equal(
    ringDelta([
      { channel: 'stdout', text: 'a' },
      { channel: 'stderr', text: 'b' },
      { channel: 'stdout', text: 'c' },
    ]),
    'ac\n[stderr]\nb'
  )
  assert.equal(ringDelta([{ channel: 'stderr', text: 'only-error' }]), '[stderr]\nonly-error')
  assert.equal(ringDelta([{ text: 'untagged' }]), 'untagged')
  assert.equal(
    ringDelta([
      { channel: 'stdout', text: 'ok\n' },
      { channel: 'stderr', text: 'e' },
    ]),
    'ok\n[stderr]\ne'
  )
})

test('renderJobRead appends a loss notice only for a lossy read', () => {
  assert.equal(renderJobRead('abc', false, []), 'abc')
  assert.equal(
    renderJobRead('abc', true, ['C:\\tmp\\a.txt']),
    'abc\n[some output was dropped from memory; output saved so far: C:\\tmp\\a.txt (may be incomplete when the job ends)]'
  )
  assert.equal(renderJobRead('abc', true, []), 'abc\n[some output was dropped from memory; no complete output file is available]')
  assert.equal(
    renderJobRead('', true, ['C:\\a', 'C:\\b']),
    '[some output was dropped from memory; output saved so far: C:\\a, C:\\b (may be incomplete when the job ends)]'
  )
})

test('renderJobRead appends sandbox notes after the loss notice', () => {
  const notes = ['[sandbox: file access denied under workspace-write mode]', '[sandbox escalation hint: command]']
  assert.equal(renderJobRead('abc', false, [], notes), `abc\n${notes.join('\n')}`)
  assert.equal(renderJobRead('abc\n', false, [], notes), `abc\n${notes.join('\n')}`)
  assert.equal(renderJobRead('', true, [], notes), `[some output was dropped from memory; no complete output file is available]\n${notes.join('\n')}`)
})
