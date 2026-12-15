import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COMMAND_LINE_HEADROOM,
  MAX_COMMAND_CHARS,
  TOO_LONG_GUIDANCE,
  WINDOWS_COMMAND_LINE_MAX,
  assertCommandLineFits,
  commandLengthProblem,
  commandLineFits,
  commandLineLength,
  commandLineProblem,
} from '../../dist/process/command-line.js'

test('the command text budget is 32000 characters', () => {
  assert.equal(MAX_COMMAND_CHARS, 32000)
  assert.equal(commandLengthProblem('a'.repeat(MAX_COMMAND_CHARS)), undefined)
  assert.equal(commandLengthProblem('a'.repeat(MAX_COMMAND_CHARS + 1)), TOO_LONG_GUIDANCE)
  assert.match(TOO_LONG_GUIDANCE, /32000/)
})

test('commandLineLength and commandLineFits honor the Windows budget with headroom', () => {
  assert.equal(commandLineLength([]), 1)
  assert.equal(commandLineLength(['p']), 5)
  const budget = WINDOWS_COMMAND_LINE_MAX - COMMAND_LINE_HEADROOM
  const exact = { program: 'p', args: ['a'.repeat(budget - 8)] }
  assert.equal(commandLineLength([exact.program, ...exact.args]), budget)
  assert.equal(commandLineFits(exact), true)
  assert.equal(commandLineProblem(exact), undefined)
  assert.doesNotThrow(() => assertCommandLineFits(exact))

  const over = { program: 'p', args: ['a'.repeat(budget - 7)] }
  assert.equal(commandLineFits(over), false)
  assert.equal(commandLineProblem(over), TOO_LONG_GUIDANCE)
  assert.throws(() => assertCommandLineFits(over), /Command line too long/)
})

test('a sandbox wrapper prefix can push an otherwise valid command over the limit', () => {
  assert.equal(commandLineFits({ program: 'C:\\niu\\niu.exe', args: ['-c', 'a'.repeat(MAX_COMMAND_CHARS)] }), true)
  const padded = {
    program: 'C:\\very-long-wrapper-prefix-'.repeat(8) + 'runner.exe',
    args: ['--flag', 'b'.repeat(300), '--flag', 'c'.repeat(300), '-c', 'a'.repeat(MAX_COMMAND_CHARS)],
  }
  assert.equal(commandLineFits(padded), false)
  assert.equal(commandLineProblem(padded), TOO_LONG_GUIDANCE)
})
