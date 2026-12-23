import type { Context, Fiber } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import type { JobRegistry } from '@deepseek-ai/dsh-jobs'
import { liveConfig, validateConfig, type NiuConfig, type NiuConfigInput } from '../config.js'
import type { ExecuteNiuContext } from '../tool/execute.js'
import { buildNiuTool, buildUnavailableTool } from '../tool/define.js'
import { PROMPT_SECTION, SECTION_RETIREMENT, UNAVAILABLE_SECTION, type RuntimeFailure } from '../prompt.js'
import { missingSandboxHelpers, sandboxHelpers, sandboxSupport, type SandboxHelpers, type SandboxSupport } from '../sandbox/policy.js'
import { locateRuntime, type NiuRuntime } from '../runtime/locate.js'
import { materializeBundledRuntime } from '../runtime/bundled.js'
import type { WorkingDirectoryService } from '../process/workdir.js'

export interface NiuPluginOptions {
  readonly loadHelpers?: () => Promise<SandboxHelpers>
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

  let runtime: NiuRuntime | undefined
  let failure: RuntimeFailure | undefined
  const resolveRuntime = (): void => {
    runtime = undefined
    failure = undefined
    try {
      runtime = locateRuntime({
        runtimePath: config.runtimePath,
        useBundled: () => {
          const materialized = materializeBundledRuntime()
          return {
            executable: materialized.executable,
            origin: 'bundled',
            version: materialized.niuVersion,
          }
        },
      })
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

  ctx.effect(
    () => () => {
      disposed = true
      revision += 1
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
}
