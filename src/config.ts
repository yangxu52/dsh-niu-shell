import z from '@deepseek-ai/schemastery'

export interface NiuConfig {
  readonly runtimePath: string
  readonly defaultTimeoutMs: number
  readonly maxTimeoutMs: number
  readonly outputTailBytes: number
  readonly outputSpillBytes: number
  readonly terminateGraceMs: number
  readonly enableRunInBackground: boolean
  readonly promoteOnTimeout: boolean
  readonly promptGuidance: boolean
}

export const DEFAULT_CONFIG: NiuConfig = {
  runtimePath: '',
  defaultTimeoutMs: 120000,
  maxTimeoutMs: 600000,
  outputTailBytes: 64000,
  outputSpillBytes: 67108864,
  terminateGraceMs: 3000,
  enableRunInBackground: true,
  promoteOnTimeout: true,
  promptGuidance: true,
}

export function canRunInBackground(config: Pick<NiuConfig, 'enableRunInBackground'>, jobsAvailable: boolean): boolean {
  return config.enableRunInBackground !== false && jobsAvailable
}

export function canPromoteOnTimeout(config: Pick<NiuConfig, 'enableRunInBackground' | 'promoteOnTimeout'>, jobsAvailable: boolean): boolean {
  return canRunInBackground(config, jobsAvailable) && config.promoteOnTimeout
}

export const MAX_TIMER_MS = 2_147_483_647

export function validateConfig(config: NiuConfig): void {
  for (const key of ['defaultTimeoutMs', 'maxTimeoutMs', 'terminateGraceMs'] as const) {
    const value = config[key]
    if (!Number.isInteger(value) || value < 0 || value > MAX_TIMER_MS) {
      throw new Error(`${key} (${value}) must be an integer between 0 and ${MAX_TIMER_MS}`)
    }
  }
  if (config.defaultTimeoutMs < 1 || config.maxTimeoutMs < 1) {
    throw new Error('defaultTimeoutMs and maxTimeoutMs must be positive integers')
  }
  if (config.defaultTimeoutMs > config.maxTimeoutMs) {
    throw new Error(`defaultTimeoutMs (${config.defaultTimeoutMs}) must not exceed maxTimeoutMs (${config.maxTimeoutMs})`)
  }
  if (config.outputSpillBytes < config.outputTailBytes) {
    throw new Error(`outputSpillBytes (${config.outputSpillBytes}) must be at least outputTailBytes (${config.outputTailBytes})`)
  }
}

const BaseConfig = z.object({
  runtimePath: z.string().default(''),
  defaultTimeoutMs: z.natural().min(1).max(MAX_TIMER_MS).default(120000),
  maxTimeoutMs: z.natural().min(1).max(MAX_TIMER_MS).default(600000),
  outputTailBytes: z.natural().min(1).default(64000),
  outputSpillBytes: z.natural().min(1).default(67108864),
  terminateGraceMs: z.natural().max(MAX_TIMER_MS).default(3000),
  enableRunInBackground: z.boolean().default(true),
  promoteOnTimeout: z.boolean().default(true),
  promptGuidance: z.boolean().default(true),
})

export const Config = BaseConfig
