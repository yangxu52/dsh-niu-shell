import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { createManagedRuntime } from './core/runtime/managed.js'
import { loadConfig } from './pi/config-store.js'
import { resolveRuntimeSnapshot } from './pi/runtime-state.js'
import { buildNiuTool } from './pi/tool.js'

export default function piNiuShell(pi: ExtensionAPI): void {
  if (process.platform !== 'win32') return

  const managed = createManagedRuntime()
  pi.registerTool(
    buildNiuTool({
      getConfig: () => loadConfig().config,
      getRuntime: () => {
        const config = loadConfig().config
        return resolveRuntimeSnapshot(config, managed)
      },
    })
  )
}
