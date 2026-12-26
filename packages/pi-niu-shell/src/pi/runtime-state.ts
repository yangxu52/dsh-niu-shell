import type { NiuConfig } from '../core/config-defaults.js'
import { locateRuntime, type NiuRuntime } from '../core/runtime/locate.js'
import { createManagedRuntime, type ManagedRuntime } from '../core/runtime/managed.js'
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

export interface SharedRuntimeState {
  readonly managed: ManagedRuntime
  readonly timers: Set<NodeJS.Timeout>
  autoInstallRunning: boolean
  refresh: (() => void) | undefined
}

const SHARED_STATE_KEY = Symbol.for('pi-niu-shell.state')

export function getSharedRuntimeState(): SharedRuntimeState {
  const holder = globalThis as unknown as Record<symbol, SharedRuntimeState | undefined>
  const existing = holder[SHARED_STATE_KEY]
  if (existing !== undefined) return existing
  const created: SharedRuntimeState = {
    managed: createManagedRuntime(),
    timers: new Set(),
    autoInstallRunning: false,
    refresh: undefined,
  }
  holder[SHARED_STATE_KEY] = created
  return created
}
