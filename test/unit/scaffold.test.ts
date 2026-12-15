import assert from 'node:assert/strict'
import test from 'node:test'
import { name } from '../../dist/index.js'

test('plugin exports its Cordis name', () => {
  assert.equal(name, 'niu')
})
