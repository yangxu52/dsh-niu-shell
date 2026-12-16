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

export const Config = z.object({
  runtimePath: z.string().default(''),
  defaultTimeoutMs: z.natural().min(1).default(120000),
  maxTimeoutMs: z.natural().min(1).default(600000),
  outputTailBytes: z.natural().min(1).default(64000),
  outputSpillBytes: z.natural().min(1).default(67108864),
  terminateGraceMs: z.natural().default(3000),
  enableRunInBackground: z.boolean().default(true),
  promoteOnTimeout: z.boolean().default(true),
  promptGuidance: z.boolean().default(true),
})
