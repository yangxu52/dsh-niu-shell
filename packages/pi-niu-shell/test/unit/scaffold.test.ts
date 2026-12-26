import assert from 'node:assert/strict'
import { test } from 'vitest'
import piNiuShell from '@/index.js'

test('extension default export is a factory', () => {
  assert.equal(typeof piNiuShell, 'function')
})
