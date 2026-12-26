import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import type { OperationResult } from '../core/runtime/managed.js'
import { inspectCustomRuntime } from '../core/runtime/probe.js'
import { defaultConfigPath, loadConfig, patchConfig } from './config-store.js'
import { resolveRuntimeSnapshot, type SharedRuntimeState } from './runtime-state.js'

function statusText(state: SharedRuntimeState): string {
  const config = loadConfig()
  const embedded = state.managed.state()
  const snapshot = resolveRuntimeSnapshot(config.config, state.managed)
  const lines = [
    'niu runtime status',
    `  available: ${snapshot.kind === 'available' ? 'yes' : 'no'}`,
    `  installed: ${embedded.installed ? 'yes' : 'no'}`,
    `  current: ${embedded.version ?? '(none)'}`,
    `  latest: ${embedded.latest ?? '(unknown)'}`,
    `  source: ${embedded.source}`,
    `  lkg: ${embedded.lkgVersion}`,
    `  versions: ${embedded.versions.join(', ') || '(none)'}`,
    `  job: ${embedded.job === null ? 'none' : `${embedded.job.op} ${embedded.job.percent ?? 0}%`}`,
    `  executable: ${embedded.executable ?? '(none)'}`,
    `  runtimePath: ${config.config.runtimePath || '(unset)'}`,
    `  config: ${defaultConfigPath()}`,
  ]
  if (snapshot.kind === 'unavailable') lines.push(`  failure: ${snapshot.failure.detail}`)
  if (config.config.runtimePath !== '') {
    const custom = inspectCustomRuntime(config.config.runtimePath)
    lines.push(`  customRuntime: ${custom.status}${custom.version === undefined ? '' : ` ${custom.version}`}`)
  }
  return lines.join('\n')
}

function reportOperation(notify: (message: string, type?: 'info' | 'warning' | 'error') => void, verb: string, result: OperationResult): void {
  if (result.ok) {
    notify(`niu: ${verb}${result.version === undefined ? '' : ` ${result.version}`}`, 'info')
  } else {
    notify(`niu: ${verb} failed: ${result.error ?? 'unknown error'}`, 'error')
  }
}

export function registerNiuCommands(pi: ExtensionAPI, state: SharedRuntimeState, refresh: () => void): void {
  pi.registerCommand('niu', {
    description: 'Manage the niu runtime: status, install, update, source, version and path',
    handler: async (args, ctx) => {
      const tokens = args
        .trim()
        .split(/\s+/)
        .filter((token) => token.length > 0)
      const command = tokens[0] ?? 'status'
      const notify = ctx.ui.notify.bind(ctx.ui)

      try {
        if (command === 'status' || command === '') {
          notify(statusText(state), 'info')
          return
        }
        if (command === 'config') {
          const loaded = loadConfig()
          const text = `niu config: ${loaded.path}\n${JSON.stringify(loaded.config, null, 2)}`
          notify(loaded.issues.length === 0 ? text : `${text}\nissues: ${loaded.issues.join('; ')}`, loaded.issues.length === 0 ? 'info' : 'warning')
          return
        }
        if (command === 'check') {
          const result = await state.managed.check()
          if (result.ok) notify(`niu: latest ${result.latest ?? '(none reported)'}`, 'info')
          else notify(`niu: check failed: ${result.error ?? 'unknown error'}`, 'error')
          return
        }
        if (command === 'install') {
          const result = await state.managed.installLkg()
          reportOperation(notify, 'installed', result)
          if (result.ok) refresh()
          return
        }
        if (command === 'update') {
          if (ctx.hasUI) {
            const proceed = await ctx.ui.confirm('Update niu runtime?', 'Download and switch to the latest niu runtime?')
            if (!proceed) return
          }
          const result = await state.managed.update()
          reportOperation(notify, 'updated to', result)
          if (result.ok) refresh()
          return
        }
        if (command === 'source') {
          const source = tokens[1]
          if (source === undefined) throw new Error('usage: /niu source github|ghproxy')
          state.managed.setSource(source)
          notify(`niu: source is now ${state.managed.state().source}`, 'info')
          return
        }
        if (command === 'version') {
          if (tokens[1] === 'delete') {
            const version = tokens[2]
            if (version === undefined) throw new Error('usage: /niu version delete <version>')
            reportOperation(notify, 'deleted', state.managed.deleteVersion(version))
            refresh()
            return
          }
          const version = tokens[1]
          if (version === undefined) throw new Error('usage: /niu version <version>')
          reportOperation(notify, 'selected', state.managed.selectVersion(version))
          refresh()
          return
        }
        if (command === 'path') {
          const value = tokens.slice(1).join(' ')
          if (value === '') {
            notify(`niu: runtimePath ${loadConfig().config.runtimePath || '(unset)'}`, 'info')
            return
          }
          patchConfig(defaultConfigPath(), { runtimePath: value === '--clear' ? '' : value })
          refresh()
          notify(`niu: runtimePath set to ${value === '--clear' ? '(unset)' : value}`, 'info')
          return
        }
        notify(
          'niu commands: status | check | install | update | source <github|ghproxy> | version <v> | version delete <v> | path <path|--clear> | config',
          'info'
        )
      } catch (error) {
        notify(`niu: ${error instanceof Error ? error.message : String(error)}`, 'error')
      }
    },
  })
}
