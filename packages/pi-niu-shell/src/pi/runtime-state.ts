import type { NiuConfig } from '../core/config-defaults.js'
import { locateRuntime, type NiuRuntime } from '../core/runtime/locate.js'
import type { ManagedRuntime } from '../core/runtime/managed.js'
import type { RuntimeFailure } from './prompt.js'

export type RuntimeSnapshot = { readonly kind: 'available'; readonly runtime: NiuRuntime } | { readonly kind: 'unavailable'; readonly failure: RuntimeFailure }

export function resolveRuntimeSnapshot(config: NiuConfig, managed: ManagedRuntime): RuntimeSnapshot {
  try {
    const runtime = locateRuntime({
      runtimePath: config.runtimePath,
      useManaged: () => managed.resolve(),
    })
    if (runtime === undefined) {
      return {
        kind: 'unavailable',
        failure: { detail: 'the built-in niu runtime is not installed; run /niu install or set runtimePath' },
      }
    }
    return { kind: 'available', runtime }
  } catch (error) {
    return {
      kind: 'unavailable',
      failure: {
        detail: error instanceof Error ? error.message : String(error),
        ...(config.runtimePath === '' ? {} : { runtimePath: config.runtimePath }),
      },
    }
  }
}
