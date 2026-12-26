import { CONFIG_FIELDS, CONFIG_FIELD_NAMES, type ConfigFieldName, type NiuConfig } from './config-defaults.js'
import { configIssues } from './config-validation.js'

export type NiuDraft = Record<ConfigFieldName, string>
export type NiuFieldError = 'invalidNumber' | 'defaultExceedsMax' | 'spillBelowTail'
export type NiuSetOp =
  { readonly op: 'set'; readonly path: string[]; readonly value: string | number | boolean } | { readonly op: 'unset'; readonly path: string[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isOverridden(user: unknown, field: ConfigFieldName): boolean {
  return isRecord(user) && Object.prototype.hasOwnProperty.call(user, field)
}

export function draftFromValue(value: unknown): NiuDraft {
  const record = isRecord(value) ? value : {}
  const draft = {} as NiuDraft
  for (const field of CONFIG_FIELD_NAMES) {
    const raw = record[field] ?? CONFIG_FIELDS[field].default
    draft[field] = typeof raw === 'boolean' ? (raw ? 'true' : 'false') : String(raw)
  }
  return draft
}

function parseField(field: ConfigFieldName, text: string): string | number | boolean | undefined {
  const spec = CONFIG_FIELDS[field]
  if (spec.kind === 'boolean') return text === 'true' ? true : text === 'false' ? false : undefined
  if (spec.kind === 'number') {
    if (!/^\d+$/.test(text)) return undefined
    const value = Number(text)
    return Number.isSafeInteger(value) && value >= spec.min && value <= spec.max ? value : undefined
  }
  return text
}

export function validateDraft(draft: NiuDraft): Partial<Record<ConfigFieldName, NiuFieldError>> {
  const errors: Partial<Record<ConfigFieldName, NiuFieldError>> = {}
  const candidate = {} as Record<ConfigFieldName, unknown>
  for (const field of CONFIG_FIELD_NAMES) {
    const spec = CONFIG_FIELDS[field]
    const text = draft[field].trim()
    if (spec.kind === 'string') {
      candidate[field] = text
      continue
    }
    const value = parseField(field, text)
    if (value === undefined) {
      errors[field] = 'invalidNumber'
      candidate[field] = spec.default
    } else {
      candidate[field] = value
    }
  }
  if (Object.keys(errors).length > 0) return errors
  for (const issue of configIssues(candidate as unknown as NiuConfig)) {
    if (errors[issue.field] !== undefined) continue
    errors[issue.field] = issue.field === 'defaultTimeoutMs' ? 'defaultExceedsMax' : issue.field === 'outputSpillBytes' ? 'spillBelowTail' : 'invalidNumber'
  }
  return errors
}

export function buildOps(draft: NiuDraft, value: unknown, user: unknown): NiuSetOp[] {
  const record = isRecord(value) ? value : {}
  const ops: NiuSetOp[] = []
  for (const field of CONFIG_FIELD_NAMES) {
    const spec = CONFIG_FIELDS[field]
    const text = draft[field].trim()
    if (spec.kind === 'string' && text === '') {
      if (isOverridden(user, field)) ops.push({ op: 'unset', path: [field] })
      continue
    }
    const parsed = parseField(field, text)
    if (parsed === undefined) continue
    if (parsed !== (record[field] ?? spec.default)) ops.push({ op: 'set', path: [field], value: parsed })
  }
  return ops
}

export function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${bytes} B`
}

/** The runtime row shows automatic install progress only when no version exists or an install job is running. */
export function isRuntimeAutoInstalling(version: string | undefined, job: { readonly op: 'install' | 'update' } | null | undefined): boolean {
  return job?.op === 'install' || version === undefined
}
