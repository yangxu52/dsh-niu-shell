export const MAX_TIMER_MS = 2_147_483_647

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

export interface StringConfigField {
  readonly kind: 'string'
  readonly default: string
}

export interface NumberConfigField {
  readonly kind: 'number'
  readonly default: number
  readonly min: number
  readonly max: number
}

export interface BooleanConfigField {
  readonly kind: 'boolean'
  readonly default: boolean
}

export type ConfigField = StringConfigField | NumberConfigField | BooleanConfigField

export const CONFIG_FIELDS = {
  runtimePath: { kind: 'string', default: '' },
  defaultTimeoutMs: { kind: 'number', default: 120000, min: 1, max: MAX_TIMER_MS },
  maxTimeoutMs: { kind: 'number', default: 600000, min: 1, max: MAX_TIMER_MS },
  outputTailBytes: { kind: 'number', default: 64000, min: 1, max: Number.MAX_SAFE_INTEGER },
  outputSpillBytes: { kind: 'number', default: 67108864, min: 1, max: Number.MAX_SAFE_INTEGER },
  terminateGraceMs: { kind: 'number', default: 3000, min: 0, max: MAX_TIMER_MS },
  enableRunInBackground: { kind: 'boolean', default: true },
  promoteOnTimeout: { kind: 'boolean', default: true },
  promptGuidance: { kind: 'boolean', default: true },
} as const satisfies Record<keyof NiuConfig, ConfigField>

export type ConfigFieldName = keyof typeof CONFIG_FIELDS
export type NumberConfigFieldName = {
  [K in ConfigFieldName]: (typeof CONFIG_FIELDS)[K]['kind'] extends 'number' ? K : never
}[ConfigFieldName]
export type BooleanConfigFieldName = {
  [K in ConfigFieldName]: (typeof CONFIG_FIELDS)[K]['kind'] extends 'boolean' ? K : never
}[ConfigFieldName]

export const CONFIG_FIELD_NAMES = Object.keys(CONFIG_FIELDS) as ConfigFieldName[]
export const NUMBER_CONFIG_FIELDS = CONFIG_FIELD_NAMES.filter((key): key is NumberConfigFieldName => CONFIG_FIELDS[key].kind === 'number')
export const BOOLEAN_CONFIG_FIELDS = CONFIG_FIELD_NAMES.filter((key): key is BooleanConfigFieldName => CONFIG_FIELDS[key].kind === 'boolean')

export const DEFAULT_CONFIG: NiuConfig = {
  runtimePath: CONFIG_FIELDS.runtimePath.default,
  defaultTimeoutMs: CONFIG_FIELDS.defaultTimeoutMs.default,
  maxTimeoutMs: CONFIG_FIELDS.maxTimeoutMs.default,
  outputTailBytes: CONFIG_FIELDS.outputTailBytes.default,
  outputSpillBytes: CONFIG_FIELDS.outputSpillBytes.default,
  terminateGraceMs: CONFIG_FIELDS.terminateGraceMs.default,
  enableRunInBackground: CONFIG_FIELDS.enableRunInBackground.default,
  promoteOnTimeout: CONFIG_FIELDS.promoteOnTimeout.default,
  promptGuidance: CONFIG_FIELDS.promptGuidance.default,
}
