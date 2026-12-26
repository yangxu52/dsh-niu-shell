import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'vitest'

const srcRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../src')
const forbiddenImports: Record<string, readonly string[]> = {
  jobs: ['tool/', 'plugin/', 'prompt.ts', 'index.ts'],
  sandbox: ['tool/', 'jobs/', 'plugin/', 'prompt.ts', 'index.ts'],
}

function sourceFiles(directory: string): string[] {
  return (readdirSync(directory, { recursive: true }) as string[]).filter((entry) => entry.endsWith('.ts')).map((entry) => join(directory, entry))
}

function relativeImports(file: string): string[] {
  const source = readFileSync(file, 'utf8')
  return [...source.matchAll(/\bfrom\s+'(\.[^']+)'/g)].map((match) => match[1]).filter((specifier): specifier is string => specifier !== undefined)
}

test('jobs and sandbox modules never import upper layers', () => {
  const violations: string[] = []
  for (const [layer, forbidden] of Object.entries(forbiddenImports)) {
    for (const file of sourceFiles(join(srcRoot, layer))) {
      for (const specifier of relativeImports(file)) {
        const target = relative(srcRoot, resolve(dirname(file), specifier))
          .split(sep)
          .join('/')
        if (forbidden.some((prefix) => target === prefix || target.startsWith(prefix))) {
          violations.push(`${relative(srcRoot, file).split(sep).join('/')} -> ${target}`)
        }
      }
    }
  }
  assert.deepEqual(violations, [])
})
