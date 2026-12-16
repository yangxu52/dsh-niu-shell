import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { DEFAULT_CONFIG, validateConfig, type NiuConfig } from '../config.js'
import type { ExecuteNiuContext } from '../tool/execute.js'
import { buildNiuTool, buildUnavailableTool } from '../tool/define.js'
import { PROMPT_SECTION, SECTION_RETIREMENT, UNAVAILABLE_SECTION, type RuntimeFailure } from '../prompt.js'
import { missingSandboxHelpers, sandboxHelpers, sandboxSupport, type SandboxSupport } from '../sandbox/policy.js'
import { locateRuntime, type NiuRuntime } from '../runtime/locate.js'
import { materializeBundledRuntime } from '../runtime/bundled.js'
import type { WorkingDirectoryService } from '../process/workdir.js'

const FIBER_STATE_LOADING = 1
const FIBER_STATE_ACTIVE = 2

export function applyNiu(ctx: Context, rawConfig: Partial<NiuConfig> = {}): void {
  if (process.platform !== 'win32') return
  const config: NiuConfig = { ...DEFAULT_CONFIG, ...rawConfig }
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

  const sectionText = config.promptGuidance === false ? '' : runtime !== undefined ? PROMPT_SECTION : UNAVAILABLE_SECTION
  if (sectionText !== '') {
    ctx.systemPrompt.section({
      name: 'tool:niu',
      order: ctx.systemPrompt.getSectionOrder('TOOL_PWSH') + 5,
      text: sectionText,
      interpolate: false,
      retirement: SECTION_RETIREMENT,
    })
  }

  const workingDirectory = ctx.get('workingDirectory') as WorkingDirectoryService
  const execCtx: ExecuteNiuContext = {
    get: (name) => ctx.get(name),
    logger: { warn },
    workingDirectory,
  }

  let disposeTool = (): void => {}
  let lastDefinition: ToolDefinition | undefined
  let epoch = 0
  const active = (): boolean => ctx.fiber.state === FIBER_STATE_ACTIVE
  const registrationWindow = (): boolean => {
    const state = ctx.fiber.state
    return state === FIBER_STATE_LOADING || state === FIBER_STATE_ACTIVE
  }

  const install = (build: () => ToolDefinition): void => {
    let definition: ToolDefinition
    try {
      definition = build()
    } catch (error) {
      warn(`niu: tool definition failed: ${String(error)}`)
      return
    }
    try {
      disposeTool()
      disposeTool = ctx.tools.register(definition)
      lastDefinition = definition
    } catch (error) {
      warn(`niu: tool registration failed: ${String(error)}`)
      if (lastDefinition === undefined) return
      try {
        disposeTool = ctx.tools.register(lastDefinition)
      } catch (restoreError) {
        warn(`niu: restoring the previous tool failed: ${String(restoreError)}`)
      }
    }
  }

  const loadSupport = async (): Promise<SandboxSupport | undefined> => {
    const h = await sandboxHelpers().catch((error: unknown) => {
      warn(`niu: @deepseek-ai/dsh-sandbox is not loadable; sandbox support disabled: ${String(error)}`)
      return undefined
    })
    if (h === undefined) return undefined
    const missing = missingSandboxHelpers(h)
    if (missing.length > 0) {
      warn(`niu: @deepseek-ai/dsh-sandbox is missing required exports (${missing.join(', ')}); sandbox support disabled`)
      return undefined
    }
    return sandboxSupport(ctx, h)
  }

  const refresh = (): void => {
    const mine = ++epoch
    if (runtime === undefined) {
      if (!registrationWindow()) return
      const unavailable = failure ?? { detail: 'unknown error' }
      const finishUnavailable = (support: SandboxSupport | undefined): void => {
        if (mine !== epoch || !registrationWindow()) return
        install(() => buildUnavailableTool({ failure: unavailable, config, jobs: ctx.get('jobs'), support }))
      }
      void loadSupport().then(finishUnavailable, (error: unknown) => {
        warn(`niu: sandbox support unavailable: ${String(error)}`)
        finishUnavailable(undefined)
      })
      return
    }
    void loadSupport().then(
      (support) => {
        if (mine !== epoch || !active() || runtime === undefined) return
        install(() =>
          buildNiuTool({
            ctx: execCtx,
            config,
            runtime,
            jobs: ctx.get('jobs'),
            support,
          })
        )
      },
      (error: unknown) => warn(`niu: sandbox support unavailable: ${String(error)}`)
    )
  }

  ctx.effect(
    () => () => {
      disposeTool()
    },
    'niu: tool registration'
  )

  ctx.inject(['jobs'], (jobCtx) => {
    refresh()
    jobCtx.effect(
      () => () => {
        if (active()) refresh()
      },
      'niu: job-backed registration'
    )
  })
  ctx.inject(['sandbox', 'sandboxPolicy'], (sandboxCtx) => {
    refresh()
    sandboxCtx.effect(
      () => () => {
        if (active()) refresh()
      },
      'niu: sandbox-aware registration'
    )
  })
  refresh()
}
