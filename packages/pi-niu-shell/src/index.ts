import type { ExtensionAPI } from '@earendil-works/pi-coding-agent'
import { compareVersions } from './core/embedded-contract.js'
import { LKG_VERSION } from './core/runtime/managed.js'
import { registerNiuCommands } from './pi/commands.js'
import { loadConfig } from './pi/config-store.js'
import { PROMPT_SECTION, UNAVAILABLE_SECTION } from './pi/prompt.js'
import { getSharedRuntimeState, resolveRuntimeSnapshot, type SharedRuntimeState } from './pi/runtime-state.js'
import { buildNiuTool, buildUnavailableNiuTool } from './pi/tool.js'

const AUTO_INSTALL_BACKOFF_MS = [1_000, 4_000, 15_000, 60_000, 300_000] as const

type Notify = (message: string, type?: 'info' | 'warning' | 'error') => void

function scheduleLkgInstall(state: SharedRuntimeState, notify: Notify, attempt: number): void {
  const delay = AUTO_INSTALL_BACKOFF_MS[Math.min(attempt, AUTO_INSTALL_BACKOFF_MS.length - 1)] ?? 300_000
  const timer = setTimeout(() => {
    state.timers.delete(timer)
    void attemptLkgInstall(state, notify, attempt + 1)
  }, delay)
  timer.unref?.()
  state.timers.add(timer)
}

async function attemptLkgInstall(state: SharedRuntimeState, notify: Notify, attempt: number): Promise<void> {
  const result = await state.managed.installLkg()
  if (result.cancelled === true) {
    state.autoInstallRunning = false
    return
  }
  if (result.ok) {
    state.autoInstallRunning = false
    notify(`niu: built-in runtime v${result.version ?? LKG_VERSION} installed automatically`, 'info')
    state.refresh?.()
    return
  }
  notify(`niu: automatic built-in runtime install failed: ${result.error ?? 'unknown error'}`, 'warning')
  scheduleLkgInstall(state, notify, attempt)
}

export default function piNiuShell(pi: ExtensionAPI): void {
  if (process.platform !== 'win32') return

  const state = getSharedRuntimeState()
  const currentSnapshot = () => resolveRuntimeSnapshot(loadConfig().config, state.managed)

  const registerCurrentTool = (): void => {
    const snapshot = currentSnapshot()
    if (snapshot.kind === 'available') {
      pi.registerTool(
        buildNiuTool({
          getConfig: () => loadConfig().config,
          getRuntime: currentSnapshot,
        })
      )
    } else {
      pi.registerTool(buildUnavailableNiuTool(snapshot.failure))
    }
  }

  state.refresh = registerCurrentTool
  registerCurrentTool()
  registerNiuCommands(pi, state, registerCurrentTool)

  pi.on('session_start', (_event, ctx) => {
    state.refresh = registerCurrentTool
    registerCurrentTool()
    if (state.managed.needsLkg()) {
      if (!state.autoInstallRunning) {
        state.autoInstallRunning = true
        void attemptLkgInstall(state, ctx.ui.notify.bind(ctx.ui), 0)
      }
      return
    }
    if (state.managed.resolve() !== undefined) {
      void state.managed
        .check()
        .then((result) => {
          if (!result.ok || result.latest === undefined) return
          const current = state.managed.state().version
          if (current !== undefined && compareVersions(result.latest, current) > 0) {
            ctx.ui.notify(`niu: update available: v${result.latest} (installed v${current}); run /niu update`, 'info')
          }
        })
        .catch(() => {})
    }
  })

  pi.on('session_shutdown', (event) => {
    if (event.reason === 'reload') return
    for (const timer of state.timers) clearTimeout(timer)
    state.timers.clear()
    state.autoInstallRunning = false
    state.managed.cancel()
    state.refresh = undefined
  })

  pi.on('before_agent_start', (event) => {
    const config = loadConfig().config
    if (config.promptGuidance === false) {
      delete event.systemPromptOptions.sections['niu']
      delete event.systemPromptOptions.toolSnippets['niu']
      return
    }
    const snapshot = resolveRuntimeSnapshot(config, state.managed)
    event.systemPromptOptions.sections['niu'] = snapshot.kind === 'available' ? PROMPT_SECTION : UNAVAILABLE_SECTION
  })
}
