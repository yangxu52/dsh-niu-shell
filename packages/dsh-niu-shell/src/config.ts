import z from '@deepseek-ai/schemastery'
import type { Volatile } from '@deepseek-ai/cordis'
import { CONFIG_FIELDS, CONFIG_FIELD_NAMES, DEFAULT_CONFIG, MAX_TIMER_MS, type NiuConfig } from './config-defaults.js'
import { validateConfig } from './config-validation.js'

export { DEFAULT_CONFIG, MAX_TIMER_MS }
export { validateConfig } from './config-validation.js'
export type { NiuConfig }

export type NiuConfigInput = { readonly [K in keyof NiuConfig]?: NiuConfig[K] | Volatile<NiuConfig[K]> }

export function liveConfig(input: NiuConfigInput): NiuConfig {
  const value = <K extends keyof NiuConfig>(key: K): NiuConfig[K] => {
    const raw = input[key]
    if (raw === undefined) return DEFAULT_CONFIG[key]
    if (typeof raw === 'object' && raw !== null && typeof (raw as Volatile<unknown>).get === 'function') {
      return (raw as Volatile<NiuConfig[K]>).get() as NiuConfig[K]
    }
    return raw as NiuConfig[K]
  }
  const view = {} as Record<keyof NiuConfig, unknown>
  for (const key of CONFIG_FIELD_NAMES) {
    Object.defineProperty(view, key, { enumerable: true, get: () => value(key) })
  }
  return view as unknown as NiuConfig
}

export function canRunInBackground(config: Pick<NiuConfig, 'enableRunInBackground'>, jobsAvailable: boolean): boolean {
  return config.enableRunInBackground !== false && jobsAvailable
}

export function canPromoteOnTimeout(config: Pick<NiuConfig, 'enableRunInBackground' | 'promoteOnTimeout'>, jobsAvailable: boolean): boolean {
  return canRunInBackground(config, jobsAvailable) && config.promoteOnTimeout
}

const BaseConfig = z.object({
  runtimePath: z.string().default(CONFIG_FIELDS.runtimePath.default).volatile(),
  defaultTimeoutMs: z
    .natural()
    .min(CONFIG_FIELDS.defaultTimeoutMs.min)
    .max(CONFIG_FIELDS.defaultTimeoutMs.max)
    .default(CONFIG_FIELDS.defaultTimeoutMs.default)
    .volatile(),
  maxTimeoutMs: z.natural().min(CONFIG_FIELDS.maxTimeoutMs.min).max(CONFIG_FIELDS.maxTimeoutMs.max).default(CONFIG_FIELDS.maxTimeoutMs.default).volatile(),
  outputTailBytes: z
    .natural()
    .min(CONFIG_FIELDS.outputTailBytes.min)
    .max(CONFIG_FIELDS.outputTailBytes.max)
    .default(CONFIG_FIELDS.outputTailBytes.default)
    .volatile(),
  outputSpillBytes: z
    .natural()
    .min(CONFIG_FIELDS.outputSpillBytes.min)
    .max(CONFIG_FIELDS.outputSpillBytes.max)
    .default(CONFIG_FIELDS.outputSpillBytes.default)
    .volatile(),
  terminateGraceMs: z
    .natural()
    .min(CONFIG_FIELDS.terminateGraceMs.min)
    .max(CONFIG_FIELDS.terminateGraceMs.max)
    .default(CONFIG_FIELDS.terminateGraceMs.default)
    .volatile(),
  enableRunInBackground: z.boolean().default(CONFIG_FIELDS.enableRunInBackground.default).volatile(),
  promoteOnTimeout: z.boolean().default(CONFIG_FIELDS.promoteOnTimeout.default).volatile(),
  promptGuidance: z.boolean().default(CONFIG_FIELDS.promptGuidance.default).volatile(),
})

// Cordis validates a plugin's Config through the Standard Schema protocol.
// Single-field rules live in the schema above; the cross-field rules reuse
// validateConfig so a settings write is rejected before it reaches the profile.
const standard = BaseConfig['~standard']
Object.defineProperty(BaseConfig, '~standard', {
  value: {
    ...standard,
    validate(value: unknown) {
      const result = standard.validate(value)
      if ('then' in result || 'issues' in result) return result
      try {
        validateConfig(liveConfig(result.value as NiuConfigInput))
        return result
      } catch (error) {
        return { issues: [{ message: error instanceof Error ? error.message : String(error) }] }
      }
    },
  },
})

export const Config = BaseConfig
