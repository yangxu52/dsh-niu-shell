import assert from 'node:assert/strict'
import { test } from 'vitest'
import { compareVersions } from '@/core/embedded-contract.js'

test('compareVersions compares numerically and sorts prereleases below releases', () => {
  assert.ok(compareVersions('1.10.0', '1.9.0') > 0)
  assert.equal(compareVersions('v1.5.8', '1.5.8'), 0)
  assert.ok(compareVersions('1.5.8', '1.5.8-rc.1') > 0)
  assert.ok(compareVersions('1.5.8-rc.1', '1.5.8-beta.1') > 0)
})

test('compareVersions treats missing numeric parts as zero', () => {
  assert.equal(compareVersions('1.5.8', '1.5.8.0'), 0)
  assert.ok(compareVersions('1.5.9', '1.5.8.9') > 0)
})
