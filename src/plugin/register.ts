import type { Context, Fiber } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { JobRegistry } from '@deepseek-ai/dsh-jobs'
import { liveConfig, validateConfig, type NiuConfig, type NiuConfigInput } from '../config.js'
import type { ExecuteNiuContext } from '../tool/execute.js'
import { buildNiuTool, buildUnavailableTool } from '../tool/define.js'
import { PROMPT_SECTION, SECTION_RETIREMENT, UNAVAILABLE_SECTION, type RuntimeFailure } from '../prompt.js'
import { missingSandboxHelpers, sandboxHelpers, sandboxSupport, type SandboxHelpers, type SandboxSupport } from '../sandbox/policy.js'
import { locateRuntime, type NiuRuntime } from '../runtime/locate.js'
import { createManagedRuntime, LKG_VERSION, type ManagedRuntimeOptions } from '../runtime/managed.js'
import { inspectCustomRuntime } from '../runtime/probe.js'
import { compareVersions, type CustomRuntimeInfo } from '../embedded-contract.js'
import type { WorkingDirectoryService } from '../process/workdir.js'
import { registerEmbeddedRoutes, type WebServerLike } from './embedded-routes.js'

export interface NiuPluginOptions {
  readonly loadHelpers?: () => Promise<SandboxHelpers>
  readonly embedded?: ManagedRuntimeOptions
  /** Check for a newer release on activation and only log a hint; never downloads. */
  readonly autoCheck?: boolean
  /** Install the known-good built-in version on activation when missing or older than LKG. */
  readonly autoInstall?: boolean
}

// Cordis 4.2 declares FiberState as an ambient const enum without a runtime
// export. Mirror the values with the Fiber state type so enum drift is a type error.
const FIBER_STATE_ACTIVE: Fiber['state'] = 2

export function applyNiu(ctx: Context, rawConfig: NiuConfigInput = {}, options: NiuPluginOptions = {}): void {
  if (process.platform !== 'win32') return
  const config: NiuConfig = liveConfig(rawConfig)
  validateConfig(config)
  const logger = ctx.logger
  const warn = (message: string): void => {
    logger?.warn?.(message)
  }
  const info = (message: string): void => {
    logger?.info?.(message)
  }
  const managed = createManagedRuntime(options.embedded)

  let runtime: NiuRuntime | undefined
  let failure: RuntimeFailure | undefined
  let customRuntime: CustomRuntimeInfo | undefined
  const resolveRuntime = (): void => {
    runtime = undefined
    failure = undefined
    customRuntime = config.runtimePath === '' ? undefined : inspectCustomRuntime(config.runtimePath)
    try {
      const resolved = locateRuntime({
        runtimePath: config.runtimePath,
        useManaged: () => managed.resolve(),
      })
      if (resolved === undefined) {
        failure = { detail: 'the built-in niu runtime is not installed; install it in the plugin settings or set runtimePath' }
      } else {
        runtime =
          resolved.origin === 'config' && customRuntime?.status === 'ok' && customRuntime.version !== undefined
            ? { ...resolved, version: customRuntime.version }
            : resolved
      }
    } catch (error) {
      failure = {
        detail: error instanceof Error ? error.message : String(error),
        ...(config.runtimePath === '' ? {} : { runtimePath: config.runtimePath }),
      }
    }

    if (runtime !== undefined) {
      const version = runtime.version === undefined ? '' : ` (niu ${runtime.version})`
      info(`niu: using ${runtime.origin} runtime at ${runtime.executable}${version}`)
    } else {
      warn(`niu: runtime unavailable: ${failure?.detail ?? 'unknown error'}`)
    }
  }
  resolveRuntime()

  let disposeSection: (() => void) | undefined
  const syncPromptSection = (): void => {
    disposeSection?.()
    disposeSection = undefined
    const sectionText = config.promptGuidance === false ? '' : runtime !== undefined ? PROMPT_SECTION : UNAVAILABLE_SECTION
    if (sectionText !== '') {
      disposeSection = ctx.systemPrompt.section({
        name: 'tool:niu',
        order: ctx.systemPrompt.getSectionOrder('TOOL_PWSH') + 5,
        text: sectionText,
        interpolate: false,
        retirement: SECTION_RETIREMENT,
      })
    }
  }
  syncPromptSection()

  const workingDirectory = ctx.get('workingDirectory') as WorkingDirectoryService
  const execCtx: ExecuteNiuContext = {
    get: (name) => ctx.get(name),
    logger: { warn },
    workingDirectory,
  }

  const buildDefinition = (support: SandboxSupport | undefined): ToolDefinition => {
    const jobs = ctx.get('jobs') as JobRegistry | undefined
    return runtime === undefined
      ? buildUnavailableTool({ failure: failure ?? { detail: 'unknown error' }, config, jobs, support })
      : buildNiuTool({ ctx: execCtx, config, runtime, jobs, support })
  }

  let disposeTool = (): void => {}
  let lastDefinition: ToolDefinition | undefined
  const install = (build: () => ToolDefinition): void => {
    let definition: ToolDefinition
    try {
      definition = build()
    } catch (error) {
      warn(`niu: tool definition failed: ${String(error)}`)
      return
    }
    const previous = lastDefinition
    try {
      disposeTool()
      disposeTool = () => {}
      lastDefinition = undefined
      disposeTool = ctx.tools.register(definition)
      lastDefinition = definition
    } catch (error) {
      warn(`niu: tool registration failed: ${String(error)}`)
      if (previous === undefined) return
      try {
        disposeTool = ctx.tools.register(previous)
        lastDefinition = previous
      } catch (restoreError) {
        warn(`niu: restoring the previous tool failed: ${String(restoreError)}`)
      }
    }
  }

  const loadHelpers = options.loadHelpers ?? sandboxHelpers
  const loadSupport = async (): Promise<SandboxSupport | undefined> => {
    let h: SandboxHelpers | undefined
    try {
      h = await loadHelpers()
    } catch (error) {
      warn(`niu: @deepseek-ai/dsh-sandbox is not loadable; sandbox support disabled: ${String(error)}`)
      return undefined
    }
    if (h === undefined) return undefined
    const missing = missingSandboxHelpers(h)
    if (missing.length > 0) {
      warn(`niu: @deepseek-ai/dsh-sandbox is missing required exports (${missing.join(', ')}); sandbox support disabled`)
      return undefined
    }
    return sandboxSupport(ctx, h)
  }

  let disposed = false
  let active = ctx.fiber.state === FIBER_STATE_ACTIVE
  let revision = 0
  let refreshing = false
  let queued = false
  let retryTimer: NodeJS.Timeout | undefined

  ctx.effect(
    () => () => {
      disposed = true
      if (retryTimer !== undefined) {
        clearTimeout(retryTimer)
        retryTimer = undefined
      }
      revision += 1
      managed.cancel()
      disposeSection?.()
      disposeSection = undefined
      disposeTool()
      disposeTool = () => {}
      lastDefinition = undefined
    },
    'niu: tool registration'
  )

  const refresh = (): void => {
    if (disposed) return
    revision += 1
    if (refreshing) {
      queued = true
      return
    }
    refreshing = true
    void (async () => {
      try {
        do {
          queued = false
          const mine = revision
          const support = await loadSupport()
          if (disposed) return
          if (mine !== revision) {
            if (active) queued = true
            continue
          }
          if (!active) continue
          install(() => buildDefinition(support))
        } while (queued && !disposed)
      } finally {
        refreshing = false
      }
    })()
  }

  ctx.on('internal/status', (fiber) => {
    if (fiber !== ctx.fiber) return
    const nextActive = fiber.state === FIBER_STATE_ACTIVE
    if (nextActive === active) return
    active = nextActive
    if (active) {
      refresh()
    } else {
      revision += 1
      queued = false
    }
  })

  // Register a usable definition synchronously while the fiber is still LOADING.
  install(() => buildDefinition(undefined))

  ctx.inject(['jobs'], (jobCtx) => {
    refresh()
    jobCtx.effect(
      () => () => {
        refresh()
      },
      'niu: job-backed registration'
    )
  })
  ctx.inject(['sandbox', 'sandboxPolicy'], (sandboxCtx) => {
    refresh()
    sandboxCtx.effect(
      () => () => {
        refresh()
      },
      'niu: sandbox-aware registration'
    )
  })
  refresh()

  const onVolatileUpdate = ctx.on as unknown as (name: string, listener: () => void) => () => void
  onVolatileUpdate('loader/volatile-update', () => {
    try {
      validateConfig(config)
    } catch (error) {
      warn(`niu: config update rejected: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    resolveRuntime()
    syncPromptSection()
    refresh()
  })

  const onRuntimeChange = (): void => {
    resolveRuntime()
    syncPromptSection()
    refresh()
  }
  ctx.inject(['webServer'], (webCtx) => {
    const webServer = ctx.get('webServer') as WebServerLike | undefined
    if (webServer === undefined) return
    webCtx.effect(() => registerEmbeddedRoutes(webServer, managed, onRuntimeChange, () => customRuntime), 'niu: built-in runtime routes')
  })

  const autoInstallBackoffMs = [1_000, 4_000, 15_000, 60_000, 300_000] as const
  const scheduleLkgInstall = (attempt: number): void => {
    if (disposed) return
    const delay = autoInstallBackoffMs[Math.min(attempt, autoInstallBackoffMs.length - 1)] ?? 300_000
    retryTimer = setTimeout(() => {
      retryTimer = undefined
      void attemptLkgInstall(attempt + 1)
    }, delay)
    retryTimer.unref?.()
  }
  const attemptLkgInstall = async (attempt: number): Promise<void> => {
    if (disposed) return
    const result = await managed.installLkg()
    if (disposed || result.cancelled === true) return
    if (result.ok) {
      info(`niu: built-in runtime v${result.version ?? LKG_VERSION} installed automatically`)
      onRuntimeChange()
      return
    }
    warn(`niu: automatic built-in runtime install failed: ${result.error ?? 'unknown error'}`)
    scheduleLkgInstall(attempt)
  }

  if (options.autoInstall === true && managed.needsLkg()) {
    info(`niu: built-in runtime is missing or older than v${LKG_VERSION}; installing the known-good version automatically`)
    void attemptLkgInstall(0)
  } else if (options.autoCheck === true && managed.resolve() !== undefined) {
    void managed.check().then((result) => {
      if (!result.ok || result.latest === undefined) return
      const current = managed.state().version
      if (current !== undefined && compareVersions(result.latest, current) > 0) {
        info(`niu: update available: v${result.latest} (installed v${current}); update from the plugin settings`)
      }
    })
  }
}
