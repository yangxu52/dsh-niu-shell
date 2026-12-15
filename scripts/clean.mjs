import { rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

for (const dir of ['dist', 'test-dist']) {
  rmSync(join(root, dir), { recursive: true, force: true })
}
