import assert from 'node:assert/strict'
import { test } from 'vitest'

test('release changelog template inserts TODO placeholders', async () => {
  const configUrl = new URL('../../../../.versionrc.mjs', import.meta.url).href
  const imported = (await import(configUrl)) as {
    default: { writerOpts: { template: (context: Record<string, unknown>) => string } }
  }
  const output = imported.default.writerOpts.template({
    headerPartial: () => '## fixture-version',
    noteGroups: [],
    commitGroups: [],
    commitPartial: () => '',
    footerPartial: () => '',
  })

  assert.match(output, /TODO:/)
})
