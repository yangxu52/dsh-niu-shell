import assert from 'node:assert/strict'
import { test } from 'vitest'
import { DESCRIPTION, PROMPT_SECTION, UNAVAILABLE_DESCRIPTION, UNAVAILABLE_SECTION, unavailableMessage } from '@/pi/prompt.js'

test('prompt guidance points at Pi built-in bash only for niu unavailability', () => {
  for (const text of [DESCRIPTION, PROMPT_SECTION, UNAVAILABLE_DESCRIPTION, UNAVAILABLE_SECTION, unavailableMessage({ detail: 'x' })]) {
    assert.doesNotMatch(text, /pwsh|PowerShell tool/i)
  }
  assert.match(PROMPT_SECTION, /Use the built-in `bash` tool only when `niu` is unavailable; do not use it as a generic command launcher\./)
  assert.doesNotMatch(PROMPT_SECTION, /Git Bash/)
  assert.match(UNAVAILABLE_SECTION, /use the built-in `bash` tool for shell work/)
})
