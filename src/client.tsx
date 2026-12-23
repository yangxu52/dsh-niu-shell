import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { buildOps, draftFromValue, formatByteSize, isOverridden, validateDraft, type NiuDraft, type NiuSetOp } from './client-logic.js'
import { CONFIG_FIELDS, CONFIG_FIELD_NAMES, type ConfigFieldName } from './config-defaults.js'

const PACKAGE_NAME = 'dsh-niu-shell'
const ENTRY_ID = 'niu'

export const NS = 'niuShell.settings' as const

export type NiuSettingsLocaleKey =
  | 'summary'
  | 'groupRuntime'
  | 'groupTimeout'
  | 'groupOutput'
  | 'groupPrompt'
  | 'runtimePath'
  | 'runtimePathHint'
  | 'runtimePathPlaceholder'
  | 'defaultTimeoutMs'
  | 'defaultTimeoutMsHint'
  | 'maxTimeoutMs'
  | 'maxTimeoutMsHint'
  | 'outputTailBytes'
  | 'outputTailBytesHint'
  | 'outputSpillBytes'
  | 'outputSpillBytesHint'
  | 'terminateGraceMs'
  | 'terminateGraceMsHint'
  | 'enableRunInBackground'
  | 'enableRunInBackgroundHint'
  | 'promoteOnTimeout'
  | 'promoteOnTimeoutHint'
  | 'promptGuidance'
  | 'promptGuidanceHint'
  | 'overridden'
  | 'reset'
  | 'invalidNumber'
  | 'defaultExceedsMax'
  | 'spillBelowTail'
  | 'promoteNeedsBackground'
  | 'loading'
  | 'readOnly'
  | 'unavailable'
  | 'save'
  | 'saving'
  | 'saveFailed'
  | 'saveRejected'
  | 'discard'
  | 'unsaved'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'niuShell.settings': NiuSettingsLocaleKey
  }
}

const zh: Record<NiuSettingsLocaleKey, string> = {
  summary: 'Windows 上通过 Niubash 运行 bash 命令的 niu 工具。',
  groupRuntime: '运行时',
  groupTimeout: '超时与后台任务',
  groupOutput: '输出与终止',
  groupPrompt: '提示词',
  runtimePath: '运行时路径',
  runtimePathHint: '填写后以该 niu.exe 为准；留空使用随包内置的 Niubash 运行时，不探测 PATH，也不读取环境变量。',
  runtimePathPlaceholder: '留空使用内置 Niubash',
  defaultTimeoutMs: '默认超时（毫秒）',
  defaultTimeoutMsHint: '未指定 timeoutMs 时的前台超时。默认值：120000。',
  maxTimeoutMs: '最大超时（毫秒）',
  maxTimeoutMsHint: '单次调用 timeoutMs 的上限。默认值：600000。',
  outputTailBytes: '内存输出上限（字节）',
  outputTailBytesHint: '每个输出流在内存中保留的字节数，超出后写入溢出文件。默认值：64000。',
  outputSpillBytes: '溢出文件上限（字节）',
  outputSpillBytesHint: '每个输出流写入溢出文件的字节上限。默认值：67108864。',
  terminateGraceMs: '终止等待时间（毫秒）',
  terminateGraceMsHint: '请求终止进程后等待其退出的时间。默认值：3000。',
  enableRunInBackground: '允许后台任务',
  enableRunInBackgroundHint: '是否开放 run_in_background 参数。默认开启。',
  promoteOnTimeout: '超时后转入后台',
  promoteOnTimeoutHint: '前台命令超时后继续作为后台任务运行。需要启用「允许后台任务」，且运行环境提供后台任务。默认开启；关闭后超时会终止进程树。',
  promptGuidance: '注入提示指引',
  promptGuidanceHint: '是否在系统提示中加入「Windows 上优先用 niu」的简短说明，约400字。默认开启。',
  overridden: '已自定义',
  reset: '恢复默认',
  invalidNumber: '请输入允许范围内的整数。',
  defaultExceedsMax: '默认超时不能超过最大超时。',
  spillBelowTail: '溢出文件上限不能小于内存输出上限。',
  promoteNeedsBackground: '需要先启用「允许后台任务」。',
  loading: '正在加载配置…',
  readOnly: '本部署的设置为只读。',
  unavailable: '该插件当前不可用，暂时无法编辑配置。',
  save: '保存',
  saving: '保存中…',
  saveFailed: '保存失败，请重试。',
  saveRejected: '保存被拒绝（配置可能已被其他页面修改）。',
  discard: '放弃修改',
  unsaved: '有未保存的更改',
}

const en: Record<NiuSettingsLocaleKey, string> = {
  summary: 'The niu tool runs bash commands through Niubash on Windows.',
  groupRuntime: 'Runtime',
  groupTimeout: 'Timeouts and background jobs',
  groupOutput: 'Output and termination',
  groupPrompt: 'Prompt',
  runtimePath: 'Runtime path',
  runtimePathHint:
    'When set, this niu.exe is used; leave empty to use the bundled Niubash runtime. PATH is not probed and environment variables are not expanded.',
  runtimePathPlaceholder: 'Leave empty to use the bundled Niubash',
  defaultTimeoutMs: 'Default timeout (ms)',
  defaultTimeoutMsHint: 'Foreground timeout when a call omits timeoutMs. Default: 120000.',
  maxTimeoutMs: 'Maximum timeout (ms)',
  maxTimeoutMsHint: 'Upper bound for per-call timeoutMs. Default: 600000.',
  outputTailBytes: 'In-memory output limit (bytes)',
  outputTailBytesHint: 'Bytes kept per output stream in memory before a spill file is used. Default: 64000.',
  outputSpillBytes: 'Spill file limit (bytes)',
  outputSpillBytesHint: 'Maximum bytes written per output stream to its spill file. Default: 67108864.',
  terminateGraceMs: 'Termination grace (ms)',
  terminateGraceMsHint: 'Time to wait for a process to exit after termination is requested. Default: 3000.',
  enableRunInBackground: 'Allow background jobs',
  enableRunInBackgroundHint: 'Whether the run_in_background parameter is exposed. Default: on.',
  promoteOnTimeout: 'Move timed-out commands to the background',
  promoteOnTimeoutHint:
    'Keep a timed-out foreground command running as a background job. Requires Allow background jobs and an environment that provides background jobs. Default: on; turn off to terminate the process tree on timeout.',
  promptGuidance: 'Inject prompt guidance',
  promptGuidanceHint: 'Whether to add a short preference for niu on Windows to the system prompt, about 400 characters. Default: on.',
  overridden: 'Overridden',
  reset: 'Reset to default',
  invalidNumber: 'Enter a whole number within the allowed range.',
  defaultExceedsMax: 'The default timeout cannot exceed the maximum timeout.',
  spillBelowTail: 'The spill file limit cannot be smaller than the in-memory output limit.',
  promoteNeedsBackground: 'Enable Allow background jobs first.',
  loading: 'Loading configuration…',
  readOnly: 'Settings are read-only in this deployment.',
  unavailable: 'This plugin is currently unavailable, so its configuration cannot be edited.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'Save failed. Try again.',
  saveRejected: 'The save was rejected (the configuration may have changed in another page).',
  discard: 'Discard changes',
  unsaved: 'Unsaved changes',
}

const FIELD_LABELS: Record<ConfigFieldName, NiuSettingsLocaleKey> = {
  runtimePath: 'runtimePath',
  defaultTimeoutMs: 'defaultTimeoutMs',
  maxTimeoutMs: 'maxTimeoutMs',
  outputTailBytes: 'outputTailBytes',
  outputSpillBytes: 'outputSpillBytes',
  terminateGraceMs: 'terminateGraceMs',
  enableRunInBackground: 'enableRunInBackground',
  promoteOnTimeout: 'promoteOnTimeout',
  promptGuidance: 'promptGuidance',
}

const FIELD_HINTS: Record<ConfigFieldName, NiuSettingsLocaleKey> = {
  runtimePath: 'runtimePathHint',
  defaultTimeoutMs: 'defaultTimeoutMsHint',
  maxTimeoutMs: 'maxTimeoutMsHint',
  outputTailBytes: 'outputTailBytesHint',
  outputSpillBytes: 'outputSpillBytesHint',
  terminateGraceMs: 'terminateGraceMsHint',
  enableRunInBackground: 'enableRunInBackgroundHint',
  promoteOnTimeout: 'promoteOnTimeoutHint',
  promptGuidance: 'promptGuidanceHint',
}

const GROUPS: readonly { readonly id: string; readonly title: NiuSettingsLocaleKey; readonly fields: readonly ConfigFieldName[] }[] = [
  { id: 'runtime', title: 'groupRuntime', fields: ['runtimePath'] },
  { id: 'timeouts', title: 'groupTimeout', fields: ['defaultTimeoutMs', 'maxTimeoutMs', 'enableRunInBackground', 'promoteOnTimeout'] },
  { id: 'output', title: 'groupOutput', fields: ['outputTailBytes', 'outputSpillBytes', 'terminateGraceMs'] },
  { id: 'prompt', title: 'groupPrompt', fields: ['promptGuidance'] },
]

interface NiuSettings {
  runtimePath?: string
  defaultTimeoutMs?: number
  maxTimeoutMs?: number
  outputTailBytes?: number
  outputSpillBytes?: number
  terminateGraceMs?: number
  enableRunInBackground?: boolean
  promoteOnTimeout?: boolean
  promptGuidance?: boolean
}

interface NiuConfigFace {
  readonly configForm: ConfigForm<NiuSettings>
}

type NiuConfigPageProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & InjectFace<NiuConfigFace>
type NiuPageT = TranslateNS<typeof NS>
type SavePhase = 'idle' | 'saving' | 'failed' | 'rejected'

const STATUS_STYLE: CSSProperties = { margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' }
const SECTION_STYLE: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }
const GROUP_TITLE_STYLE: CSSProperties = { margin: 0, fontSize: 13, fontWeight: 500, lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' }
const CARD_STYLE: CSSProperties = {
  border: '0.5px solid var(--dsw-alias-settings-card-stroke)',
  borderRadius: 'var(--dsw-radius-xl)',
  background: 'var(--dsw-alias-settings-card-fill)',
  minWidth: 0,
  padding: '0 16px',
}
const ROW_STYLE: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 0', minWidth: 0 }
const ROW_DIVIDER: CSSProperties = { borderTop: '0.5px solid var(--dsw-alias-border-l2)' }
const LABEL_STYLE: CSSProperties = { minWidth: 0, color: 'var(--dsw-alias-label-primary)', fontSize: 13, fontWeight: 500, lineHeight: 1.5 }
const HINT_STYLE: CSSProperties = { margin: 0, color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5 }
const ERROR_STYLE: CSSProperties = { margin: 0, color: 'var(--dsw-alias-state-error-primary)', fontSize: 12, lineHeight: 1.5 }
const BADGES_STYLE: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, flex: 'none' }
const OVERRIDDEN_STYLE: CSSProperties = {
  borderRadius: 'var(--dsw-radius-sm)',
  background: 'var(--dsw-alias-bg-layer-4)',
  color: 'var(--dsw-alias-label-secondary)',
  padding: '1px 6px',
  fontSize: 12,
  lineHeight: 1.5,
}
const RESET_STYLE: CSSProperties = {
  font: 'inherit',
  color: 'var(--dsw-alias-label-secondary)',
  cursor: 'pointer',
  background: 'none',
  border: 'none',
  padding: 0,
  fontSize: 12,
  lineHeight: 1.5,
}
const INPUT_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  border: '0.5px solid var(--dsw-alias-border-l4)',
  borderRadius: 'var(--dsw-radius-md)',
  background: 'var(--dsw-alias-bg-layer-3)',
  height: 34,
  font: 'inherit',
  color: 'var(--dsw-alias-label-primary)',
  padding: '0 12px',
  fontSize: 13,
  lineHeight: 1.5,
}
const SWITCH_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  border: 'none',
  borderRadius: 999,
  cursor: 'pointer',
  flex: 'none',
  width: 36,
  height: 20,
  padding: 2,
  display: 'inline-flex',
  alignItems: 'center',
}
const SWITCH_THUMB_STYLE: CSSProperties = {
  display: 'block',
  width: 16,
  height: 16,
  borderRadius: '50%',
  background: 'var(--dsw-alias-label-primary-foreground)',
  transition: 'transform .12s',
}
const FOOTER_STYLE: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, paddingTop: 16 }
const SAVE_STYLE: CSSProperties = {
  appearance: 'none',
  borderRadius: 'var(--dsw-radius-md)',
  font: 'inherit',
  cursor: 'pointer',
  background: 'var(--dsw-alias-label-primary)',
  color: 'var(--dsw-alias-bg-layer-3)',
  border: '1px solid transparent',
  padding: '5px 14px',
  fontSize: 13,
  lineHeight: 1.5,
}
const DISCARD_STYLE: CSSProperties = {
  appearance: 'none',
  borderRadius: 'var(--dsw-radius-md)',
  font: 'inherit',
  cursor: 'pointer',
  background: 'var(--dsw-alias-bg-layer-4)',
  color: 'var(--dsw-alias-label-primary)',
  border: '1px solid transparent',
  padding: '5px 14px',
  fontSize: 13,
  lineHeight: 1.5,
}

function OverriddenControls(props: {
  readonly readOnly: boolean
  readonly overriddenLabel: string
  readonly resetLabel: string
  readonly onReset: () => void
}) {
  return (
    <span style={BADGES_STYLE}>
      <span style={OVERRIDDEN_STYLE}>{props.overriddenLabel}</span>
      <button type='button' disabled={props.readOnly} onClick={props.onReset} style={RESET_STYLE}>
        {props.resetLabel}
      </button>
    </span>
  )
}

interface NiuFieldRowProps {
  readonly field: ConfigFieldName
  readonly label: string
  readonly hint: string
  readonly error?: string | undefined
  readonly overridden: boolean
  readonly overriddenLabel: string
  readonly resetLabel: string
  readonly readOnly: boolean
  readonly blocked: boolean
  readonly first: boolean
  readonly draft: string
  readonly placeholder?: string | undefined
  readonly byteReadout?: string | undefined
  readonly onChange: (text: string) => void
  readonly onReset: () => void
}

function NiuFieldRow(props: NiuFieldRowProps) {
  const { field, error, readOnly, blocked } = props
  const spec = CONFIG_FIELDS[field]
  const controlDisabled = readOnly || blocked
  const describedBy = `niu-config-${field}-hint${error === undefined ? '' : ` niu-config-${field}-error`}`
  const header = (
    <>
      {spec.kind === 'boolean' ? (
        <span id={`niu-config-${field}-label`} style={LABEL_STYLE}>
          {props.label}
        </span>
      ) : (
        <label id={`niu-config-${field}-label`} htmlFor={`niu-config-${field}`} style={LABEL_STYLE}>
          {props.label}
        </label>
      )}
      <p id={`niu-config-${field}-hint`} style={HINT_STYLE}>
        {props.hint}
      </p>
      {error !== undefined && (
        <p id={`niu-config-${field}-error`} role='alert' style={ERROR_STYLE}>
          {error}
        </p>
      )}
    </>
  )
  const overridden = props.overridden ? (
    <OverriddenControls readOnly={readOnly} overriddenLabel={props.overriddenLabel} resetLabel={props.resetLabel} onReset={props.onReset} />
  ) : null

  if (spec.kind === 'boolean') {
    const checked = props.draft === 'true'
    return (
      <div style={props.first ? ROW_STYLE : { ...ROW_STYLE, ...ROW_DIVIDER }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}>{header}</div>
          {overridden}
          <button
            id={`niu-config-${field}`}
            type='button'
            role='switch'
            aria-checked={checked}
            aria-labelledby={`niu-config-${field}-label`}
            aria-describedby={describedBy}
            disabled={controlDisabled}
            onClick={() => props.onChange(checked ? 'false' : 'true')}
            style={{
              ...SWITCH_STYLE,
              background: checked ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l3)',
              opacity: controlDisabled ? 0.5 : 1,
              cursor: controlDisabled ? 'default' : 'pointer',
            }}>
            <span
              style={{
                ...SWITCH_THUMB_STYLE,
                background: checked ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-switch-thumb)',
                transform: checked ? 'translateX(16px)' : 'translateX(0)',
              }}
            />
          </button>
        </div>
      </div>
    )
  }

  if (spec.kind === 'number') {
    return (
      <div style={props.first ? ROW_STYLE : { ...ROW_STYLE, ...ROW_DIVIDER }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}>{header}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 'none' }}>
            {overridden}
            {props.byteReadout !== undefined && (
              <span style={{ color: 'var(--dsw-alias-label-tertiary)', fontSize: 12, lineHeight: 1.5, whiteSpace: 'nowrap' }}>{props.byteReadout}</span>
            )}
            <input
              id={`niu-config-${field}`}
              type='text'
              inputMode='numeric'
              value={props.draft}
              placeholder={props.placeholder ?? ''}
              disabled={controlDisabled}
              aria-invalid={error !== undefined ? true : undefined}
              aria-describedby={describedBy}
              onChange={(event) => props.onChange(event.target.value)}
              style={{
                ...INPUT_STYLE,
                flex: 'none',
                width: 150,
                textAlign: 'right',
                borderColor: error !== undefined ? 'var(--dsw-alias-state-error-primary)' : undefined,
              }}
            />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div style={props.first ? ROW_STYLE : { ...ROW_STYLE, ...ROW_DIVIDER }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}>{header}</div>
        {overridden}
      </div>
      <input
        id={`niu-config-${field}`}
        type='text'
        value={props.draft}
        placeholder={props.placeholder ?? ''}
        disabled={controlDisabled}
        aria-invalid={error !== undefined ? true : undefined}
        aria-describedby={describedBy}
        onChange={(event) => props.onChange(event.target.value)}
        style={{ ...INPUT_STYLE, width: '100%', borderColor: error !== undefined ? 'var(--dsw-alias-state-error-primary)' : undefined }}
      />
    </div>
  )
}

interface NiuConfigFormProps {
  readonly form: ConfigForm<NiuSettings>
  readonly snapshot: ConfigFormSnapshot<NiuSettings>
  readonly t: NiuPageT
}

function NiuConfigForm(props: NiuConfigFormProps) {
  const { form, snapshot, t } = props
  const [draft, setDraft] = useState<NiuDraft>(() => draftFromValue(snapshot.value))
  const [baseRevision, setBaseRevision] = useState<number | undefined>(undefined)
  const [phase, setPhase] = useState<SavePhase>('idle')

  useEffect(() => {
    if (baseRevision === undefined) setDraft(draftFromValue(snapshot.value))
  }, [snapshot.revision, baseRevision])

  const errors = validateDraft(draft)
  const ops = buildOps(draft, snapshot.value, snapshot.user)
  const initial = draftFromValue(snapshot.value)
  const dirty = CONFIG_FIELD_NAMES.some((field) => draft[field] !== initial[field])
  const hasErrors = Object.keys(errors).length > 0
  const readOnly = !snapshot.writable
  const backgroundEnabled = draft.enableRunInBackground === 'true'
  const saving = phase === 'saving'

  const edit = (field: ConfigFieldName, text: string): void => {
    if (baseRevision === undefined || phase === 'rejected' || phase === 'failed') setBaseRevision(snapshot.revision)
    setDraft((previous) => ({ ...previous, [field]: text }))
    setPhase('idle')
  }

  const discard = (): void => {
    setDraft(initial)
    setBaseRevision(undefined)
    setPhase('idle')
  }

  const submit = async (submitted: readonly NiuSetOp[]): Promise<void> => {
    if (readOnly || saving || submitted.length === 0) return
    setPhase('saving')
    try {
      const accepted = await form.mutate(submitted, baseRevision ?? snapshot.revision)
      if (accepted) {
        setBaseRevision(undefined)
        setPhase('idle')
      } else {
        setPhase('rejected')
      }
    } catch {
      setPhase('failed')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {readOnly && (
        <p role='status' style={STATUS_STYLE}>
          {t('readOnly')}
        </p>
      )}
      {GROUPS.map((group) => (
        <section key={group.id} aria-labelledby={`niu-group-${group.id}`} style={SECTION_STYLE}>
          <h3 id={`niu-group-${group.id}`} style={GROUP_TITLE_STYLE}>
            {t(group.title)}
          </h3>
          <div style={CARD_STYLE}>
            {group.fields.map((field, index) => {
              const promoteBlocked = field === 'promoteOnTimeout' && !backgroundEnabled
              const error = errors[field]
              const hint = promoteBlocked ? `${t(FIELD_HINTS[field])} ${t('promoteNeedsBackground')}` : t(FIELD_HINTS[field])
              const numericDraft = field === 'outputTailBytes' || field === 'outputSpillBytes' ? Number(draft[field]) : Number.NaN
              return (
                <NiuFieldRow
                  key={field}
                  field={field}
                  first={index === 0}
                  label={t(FIELD_LABELS[field])}
                  hint={hint}
                  error={error === undefined ? undefined : t(error)}
                  overridden={isOverridden(snapshot.user, field)}
                  overriddenLabel={t('overridden')}
                  resetLabel={t('reset')}
                  readOnly={readOnly}
                  blocked={promoteBlocked}
                  draft={draft[field]}
                  placeholder={field === 'runtimePath' ? t('runtimePathPlaceholder') : undefined}
                  byteReadout={
                    field === 'outputTailBytes' || field === 'outputSpillBytes'
                      ? `≈ ${formatByteSize(Number.isFinite(numericDraft) && numericDraft > 0 ? numericDraft : 0)}`
                      : undefined
                  }
                  onChange={(text) => edit(field, text)}
                  onReset={() => void submit([{ op: 'unset', path: [field] }])}
                />
              )
            })}
          </div>
        </section>
      ))}
      <div style={FOOTER_STYLE}>
        <div role='status' style={{ flex: 1, minWidth: 0 }}>
          {dirty && phase === 'idle' && <span style={STATUS_STYLE}>{t('unsaved')}</span>}
          {phase === 'failed' && (
            <p role='alert' style={ERROR_STYLE}>
              {t('saveFailed')}
            </p>
          )}
          {phase === 'rejected' && (
            <p role='alert' style={ERROR_STYLE}>
              {t('saveRejected')}
            </p>
          )}
        </div>
        <button
          type='button'
          disabled={!dirty || readOnly || saving}
          onClick={discard}
          style={{ ...DISCARD_STYLE, opacity: !dirty || readOnly || saving ? 0.4 : 1, cursor: !dirty || readOnly || saving ? 'default' : 'pointer' }}>
          {t('discard')}
        </button>
        <button
          type='button'
          disabled={!dirty || hasErrors || readOnly || saving}
          onClick={() => void submit(ops)}
          style={{
            ...SAVE_STYLE,
            opacity: !dirty || hasErrors || readOnly || saving ? 0.4 : 1,
            cursor: !dirty || hasErrors || readOnly || saving ? 'default' : 'pointer',
          }}>
          {saving ? t('saving') : t('save')}
        </button>
      </div>
    </div>
  )
}

export function NiuConfigPage(props: NiuConfigPageProps) {
  const { configForm, t } = props
  const snapshot = useSyncExternalStore(
    (onChange) => configForm.subscribe(onChange),
    () => configForm.getSnapshot()
  )
  if (props.view === 'summary') return <span>{t('summary')}</span>
  if (snapshot.status === 'loading') {
    return (
      <p role='status' style={STATUS_STYLE}>
        {t('loading')}
      </p>
    )
  }
  if (snapshot.status === 'unavailable' || snapshot.value === undefined) {
    return (
      <p role='status' style={STATUS_STYLE}>
        {t('unavailable')}
      </p>
    )
  }
  return <NiuConfigForm form={configForm} snapshot={snapshot} t={t} />
}

export const inject = ['slots', 'locale', 'configForms']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-niu-shell: locale dictionaries')
  const form = ctx.configForms.get<NiuSettings>(ENTRY_ID)
  ctx.effect(
    () =>
      ctx.configForms.whileServed([ENTRY_ID], () =>
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: PACKAGE_NAME,
              locale: NS,
              inject: (): NiuConfigFace => ({ configForm: form }),
            },
            NiuConfigPage
          )
        )
      ),
    'dsh-niu-shell: configuration page'
  )
}
