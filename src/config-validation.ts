import { CONFIG_FIELDS, NUMBER_CONFIG_FIELDS, type NiuConfig, type NumberConfigFieldName } from './config-defaults.js'

export interface ConfigIssue {
  readonly field: NumberConfigFieldName
  readonly message: string
}

export function configIssues(config: NiuConfig): ConfigIssue[] {
  const issues: ConfigIssue[] = []
  for (const key of NUMBER_CONFIG_FIELDS) {
    const field = CONFIG_FIELDS[key]
    const value = config[key]
    if (!Number.isInteger(value) || value < field.min || value > field.max) {
      issues.push({ field: key, message: `${key} (${value}) must be an integer between ${field.min} and ${field.max}` })
    }
  }
  if (config.defaultTimeoutMs > config.maxTimeoutMs) {
    issues.push({
      field: 'defaultTimeoutMs',
      message: `defaultTimeoutMs (${config.defaultTimeoutMs}) must not exceed maxTimeoutMs (${config.maxTimeoutMs})`,
    })
  }
  if (config.outputSpillBytes < config.outputTailBytes) {
    issues.push({
      field: 'outputSpillBytes',
      message: `outputSpillBytes (${config.outputSpillBytes}) must be at least outputTailBytes (${config.outputTailBytes})`,
    })
  }
  return issues
}

export function validateConfig(config: NiuConfig): void {
  const issue = configIssues(config)[0]
  if (issue !== undefined) throw new Error(issue.message)
}
