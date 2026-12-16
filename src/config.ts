import z from '@deepseek-ai/schemastery'
import { CONFIG_FIELDS, DEFAULT_CONFIG, MAX_TIMER_MS, NUMBER_CONFIG_FIELDS, type NiuConfig } from './config-defaults.js'

export { DEFAULT_CONFIG, MAX_TIMER_MS }
export type { NiuConfig }

export function canRunInBackground(config: Pick<NiuConfig, 'enableRunInBackground'>, jobsAvailable: boolean): boolean {
  return config.enableRunInBackground !== false && jobsAvailable
}

export function canPromoteOnTimeout(config: Pick<NiuConfig, 'enableRunInBackground' | 'promoteOnTimeout'>, jobsAvailable: boolean): boolean {
  return canRunInBackground(config, jobsAvailable) && config.promoteOnTimeout
}

export function validateConfig(config: NiuConfig): void {
  for (const key of NUMBER_CONFIG_FIELDS) {
    const field = CONFIG_FIELDS[key]
    const value = config[key]
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      throw new Error(`${key} (${value}) must be an integer between ${field.min} and ${field.max}`)
    }
  }
  if (config.defaultTimeoutMs > config.maxTimeoutMs) {
    throw new Error(`defaultTimeoutMs (${config.defaultTimeoutMs}) must not exceed maxTimeoutMs (${config.maxTimeoutMs})`)
  }
  if (config.outputSpillBytes < config.outputTailBytes) {
    throw new Error(`outputSpillBytes (${config.outputSpillBytes}) must be at least outputTailBytes (${config.outputTailBytes})`)
  }
}

const BaseConfig = z.object({
  runtimePath: z.string().default(CONFIG_FIELDS.runtimePath.default),
  defaultTimeoutMs: z.natural().min(CONFIG_FIELDS.defaultTimeoutMs.min).max(CONFIG_FIELDS.defaultTimeoutMs.max).default(CONFIG_FIELDS.defaultTimeoutMs.default),
  maxTimeoutMs: z.natural().min(CONFIG_FIELDS.maxTimeoutMs.min).max(CONFIG_FIELDS.maxTimeoutMs.max).default(CONFIG_FIELDS.maxTimeoutMs.default),
  outputTailBytes: z.natural().min(CONFIG_FIELDS.outputTailBytes.min).max(CONFIG_FIELDS.outputTailBytes.max).default(CONFIG_FIELDS.outputTailBytes.default),
  outputSpillBytes: z.natural().min(CONFIG_FIELDS.outputSpillBytes.min).max(CONFIG_FIELDS.outputSpillBytes.max).default(CONFIG_FIELDS.outputSpillBytes.default),
  terminateGraceMs: z.natural().min(CONFIG_FIELDS.terminateGraceMs.min).max(CONFIG_FIELDS.terminateGraceMs.max).default(CONFIG_FIELDS.terminateGraceMs.default),
  enableRunInBackground: z.boolean().default(CONFIG_FIELDS.enableRunInBackground.default),
  promoteOnTimeout: z.boolean().default(CONFIG_FIELDS.promoteOnTimeout.default),
  promptGuidance: z.boolean().default(CONFIG_FIELDS.promptGuidance.default),
})

export const Config = BaseConfig
