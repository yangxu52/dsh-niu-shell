import assert from 'node:assert/strict'
import { test } from 'vitest'
import { name } from '@/index.js'

test('plugin exports its Cordis name', () => {
  assert.equal(name, 'niu')
})
