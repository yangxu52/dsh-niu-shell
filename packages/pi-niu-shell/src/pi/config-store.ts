import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { getAgentDir } from '@earendil-works/pi-coding-agent'
import { CONFIG_FIELDS, CONFIG_FIELD_NAMES, DEFAULT_CONFIG, type NiuConfig } from '../core/config-defaults.js'
import { configIssues } from '../core/config-validation.js'

export function defaultConfigPath(agentDir: string = getAgentDir()): string {
  return join(agentDir, 'niu', 'config.json')
}

export interface LoadedConfig {
  readonly config: NiuConfig
  readonly path: string
  readonly issues: readonly string[]
}

export interface ParsedConfig {
  readonly config: NiuConfig
  readonly issues: readonly string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseConfig(raw: unknown): ParsedConfig {
  if (!isRecord(raw)) return { config: DEFAULT_CONFIG, issues: ['config must be a JSON object'] }

  const candidate: Record<string, unknown> = { ...DEFAULT_CONFIG }
  const issues: string[] = []
  for (const key of CONFIG_FIELD_NAMES) {
    if (!Object.hasOwn(raw, key)) continue
    const value = raw[key]
    const kind = CONFIG_FIELDS[key].kind
    if (typeof value !== kind) {
      issues.push(`${key} must be a ${kind}, got ${JSON.stringify(value)}`)
      continue
    }
    candidate[key] = value
  }
  if (issues.length > 0) return { config: DEFAULT_CONFIG, issues }

  const config = candidate as unknown as NiuConfig
  for (const issue of configIssues(config)) issues.push(issue.message)
  if (issues.length > 0) return { config: DEFAULT_CONFIG, issues }
  return { config, issues: [] }
}

export function loadConfig(path: string = defaultConfigPath()): LoadedConfig {
  if (!existsSync(path)) return { config: DEFAULT_CONFIG, path, issues: [] }
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { config: DEFAULT_CONFIG, path, issues: [`could not read config ${path}: ${detail}`] }
  }
  try {
    return { path, ...parseConfig(JSON.parse(text)) }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { config: DEFAULT_CONFIG, path, issues: [`invalid config JSON in ${path}: ${detail}`] }
  }
}

export function saveConfig(path: string, config: NiuConfig): void {
  const issue = configIssues(config)[0]
  if (issue !== undefined) throw new Error(issue.message)
  mkdirSync(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, 'utf8')
  renameSync(temporary, path)
}

export function patchConfig(path: string, patch: Partial<NiuConfig>): NiuConfig {
  const next = { ...loadConfig(path).config, ...patch }
  saveConfig(path, next)
  return next
}
