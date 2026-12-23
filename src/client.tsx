import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import { SettingsForm, SettingsFormModel, SettingsValueField, Switch, Tag, settingsTextField } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  SettingsFieldSpec,
  SettingsFieldState,
  SettingsFormActions,
  SettingsFormLabels,
  SettingsFormShell,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'

const PACKAGE_NAME = 'dsh-niu-shell'
const ENTRY_ID = 'niu'

export const NS = 'niuShell.settings' as const

export type NiuSettingsLocaleKey =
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
  | 'readOnly'
  | 'unavailable'
  | 'save'
  | 'saving'
  | 'saveFailed'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'niuShell.settings': NiuSettingsLocaleKey
  }
}

const zh: Record<NiuSettingsLocaleKey, string> = {
  runtimePath: '运行时路径',
  runtimePathHint: '显式指定 niu.exe 的路径；设置后不再使用内置运行时，留空则使用随包内置的 Niubash 运行时。',
  runtimePathPlaceholder: '留空使用内置运行时',
  defaultTimeoutMs: '默认超时（毫秒）',
  defaultTimeoutMsHint: '调用未指定 timeoutMs 时的前台超时。默认值：120000。',
  maxTimeoutMs: '最大超时（毫秒）',
  maxTimeoutMsHint: '单次调用 timeoutMs 的上限。默认值：600000。',
  outputTailBytes: '单流内存输出上限（字节）',
  outputTailBytesHint: '每个输出流在内存中保留的字节数，超出后写入溢出文件。默认值：64000。',
  outputSpillBytes: '单流溢出文件上限（字节）',
  outputSpillBytesHint: '每个输出流写入溢出文件的字节上限。默认值：67108864。',
  terminateGraceMs: '终止等待时间（毫秒）',
  terminateGraceMsHint: '请求终止进程后等待其退出的时间。默认值：3000。',
  enableRunInBackground: '允许后台任务',
  enableRunInBackgroundHint: '提供 run_in_background 参数。默认开启。',
  promoteOnTimeout: '超时后转入后台',
  promoteOnTimeoutHint: '前台命令超时后继续作为后台任务运行。默认开启；关闭后超时会终止进程树。',
  promptGuidance: '注入提示指引',
  promptGuidanceHint: '在系统提示中加入优先使用 niu 的简短说明。默认开启。',
  overridden: '已覆盖',
  reset: '恢复默认',
  invalidNumber: '请输入允许范围内的整数。',
  readOnly: '本部署的设置为只读。',
  unavailable: '该插件当前未加载，暂时无法编辑配置。',
  save: '保存',
  saving: '保存中…',
  saveFailed: '本部署没有接受这些值，已保留供你修改。',
}

const en: Record<NiuSettingsLocaleKey, string> = {
  runtimePath: 'Runtime path',
  runtimePathHint: 'Explicit path to niu.exe. When set, the bundled runtime is not used; leave empty to use the bundled Niubash runtime.',
  runtimePathPlaceholder: 'Leave empty to use the bundled runtime',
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
  enableRunInBackgroundHint: 'Expose the run_in_background parameter. Default: on.',
  promoteOnTimeout: 'Move timed-out commands to the background',
  promoteOnTimeoutHint: 'Keep a timed-out foreground command running as a background job. Default: on; turn off to terminate the process tree on timeout.',
  promptGuidance: 'Inject prompt guidance',
  promptGuidanceHint: 'Add a short preference for niu to the system prompt. Default: on.',
  overridden: 'Overridden',
  reset: 'Reset to default',
  invalidNumber: 'Enter a whole number within the allowed range.',
  readOnly: 'Settings are read-only in this deployment.',
  unavailable: 'This plugin is not loaded, so its settings cannot be edited right now.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were kept for you to correct.',
}

const FIELD_NAMES = [
  'runtimePath',
  'defaultTimeoutMs',
  'maxTimeoutMs',
  'outputTailBytes',
  'outputSpillBytes',
  'terminateGraceMs',
  'enableRunInBackground',
  'promoteOnTimeout',
  'promptGuidance',
] as const

type FieldName = (typeof FIELD_NAMES)[number]
type BooleanFieldName = 'enableRunInBackground' | 'promoteOnTimeout' | 'promptGuidance'
type NumberFieldName = Exclude<FieldName, 'runtimePath' | BooleanFieldName>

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

const NUMBER_FIELDS: Record<NumberFieldName, number> = {
  defaultTimeoutMs: 1,
  maxTimeoutMs: 1,
  outputTailBytes: 1,
  outputSpillBytes: 1,
  terminateGraceMs: 0,
}

const BOOLEAN_DEFAULTS: Record<BooleanFieldName, boolean> = {
  enableRunInBackground: true,
  promoteOnTimeout: true,
  promptGuidance: true,
}

const NUMBER_FIELD_NAMES = Object.keys(NUMBER_FIELDS) as NumberFieldName[]
const BOOLEAN_FIELD_NAMES = Object.keys(BOOLEAN_DEFAULTS) as BooleanFieldName[]

const FIELD_LABELS: Record<FieldName, NiuSettingsLocaleKey> = {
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

const FIELD_HINTS: Record<FieldName, NiuSettingsLocaleKey> = {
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

function wholeNumberField(field: NumberFieldName, minimum: number): SettingsFieldSpec {
  return {
    field,
    format: (value) => (typeof value === 'number' ? String(value) : ''),
    parse: (text) => {
      const trimmed = text.trim()
      if (trimmed === '') return { kind: 'clear' }
      if (!/^\d+$/.test(trimmed)) return undefined
      const value = Number(trimmed)
      return Number.isSafeInteger(value) && value >= minimum ? { kind: 'set', value } : undefined
    },
  }
}

function booleanField(field: BooleanFieldName): SettingsFieldSpec {
  return {
    field,
    format: (value) => String(typeof value === 'boolean' ? value : BOOLEAN_DEFAULTS[field]),
    parse: (text) => (text === 'true' ? { kind: 'set', value: true } : text === 'false' ? { kind: 'set', value: false } : undefined),
  }
}

function fieldSpecs(): SettingsFieldSpec[] {
  return [
    settingsTextField('runtimePath'),
    ...NUMBER_FIELD_NAMES.map((field) => wholeNumberField(field, NUMBER_FIELDS[field])),
    ...BOOLEAN_FIELD_NAMES.map(booleanField),
  ]
}

interface NiuFormState extends SettingsFormShell {
  readonly fields: Record<FieldName, SettingsFieldState>
}

interface NiuConfigFace extends SettingsFormActions {
  readonly hooks: {
    readonly settingsForm: SnapshotStore<NiuFormState>
  }
}

type NiuConfigPageProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & InjectFace<NiuConfigFace>

function formLabels(t: TranslateNS<typeof NS>): SettingsFormLabels {
  return {
    unavailable: t('unavailable'),
    readOnly: t('readOnly'),
    saveFailed: t('saveFailed'),
    save: t('save'),
    saving: t('saving'),
  }
}

interface BooleanRowProps {
  readonly field: BooleanFieldName
  readonly label: string
  readonly hint: string
  readonly state: SettingsFieldState
  readonly disabled: boolean
  readonly overriddenLabel: string
  readonly resetLabel: string
  readonly onEdit: (text: string) => void
  readonly onReset: () => void
}

function BooleanRow(props: BooleanRowProps) {
  const checked = props.state.text === 'true'
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        padding: '12px 0',
        borderTop: '0.5px solid var(--dsw-alias-border-l2)',
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div id={`niu-config-${props.field}-label`} style={{ fontSize: 13, fontWeight: 500, lineHeight: 1.5, color: 'var(--dsw-alias-label-primary)' }}>
            {props.label}
          </div>
          <p id={`niu-config-${props.field}-hint`} style={{ margin: '2px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' }}>
            {props.hint}
          </p>
        </div>
        {props.state.overridden && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Tag tone='neutral'>{props.overriddenLabel}</Tag>
            <button
              type='button'
              disabled={props.disabled}
              onClick={props.onReset}
              style={{
                border: 'none',
                background: 'none',
                padding: 0,
                font: 'inherit',
                fontSize: 12,
                lineHeight: 1.5,
                color: 'var(--dsw-alias-label-secondary)',
                cursor: props.disabled ? 'default' : 'pointer',
              }}>
              {props.resetLabel}
            </button>
          </span>
        )}
        <Switch
          checked={checked}
          label={props.label}
          disabled={props.disabled}
          describedBy={`niu-config-${props.field}-hint`}
          onChange={(next) => props.onEdit(next ? 'true' : 'false')}
        />
      </div>
    </div>
  )
}

export function NiuConfigPage(props: NiuConfigPageProps) {
  const { t, edit, resetField } = props
  const state = props.useSettingsForm((snapshot) => snapshot)
  const disabled = !state.writable

  const renderField = (field: FieldName) => {
    const label = t(FIELD_LABELS[field])
    const hint = t(FIELD_HINTS[field])
    const fieldState = state.fields[field]
    if (field === 'runtimePath') {
      return (
        <SettingsValueField
          key={field}
          id={`niu-config-${field}`}
          label={label}
          hint={hint}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          invalidLabel={t('invalidNumber')}
          disabled={disabled}
          placeholder={t('runtimePathPlaceholder')}
          {...fieldState}
          onEdit={(text) => edit(field, text)}
          onReset={() => resetField(field)}
        />
      )
    }
    if (field in NUMBER_FIELDS) {
      return (
        <SettingsValueField
          key={field}
          id={`niu-config-${field}`}
          label={label}
          hint={hint}
          overriddenLabel={t('overridden')}
          resetLabel={t('reset')}
          invalidLabel={t('invalidNumber')}
          numeric
          disabled={disabled}
          {...fieldState}
          onEdit={(text) => edit(field, text)}
          onReset={() => resetField(field)}
        />
      )
    }
    return (
      <BooleanRow
        key={field}
        field={field as BooleanFieldName}
        label={label}
        hint={hint}
        state={fieldState}
        disabled={disabled}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        onEdit={(text) => edit(field, text)}
        onReset={() => resetField(field)}
      />
    )
  }

  return (
    <SettingsForm labels={formLabels(t)} state={state} onSave={props.save} onDiscard={props.discard}>
      {FIELD_NAMES.map(renderField)}
    </SettingsForm>
  )
}

export const inject = ['slots', 'locale', 'configForms']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-niu-shell: locale dictionaries')

  const form = new SettingsFormModel<NiuSettings>(ctx.configForms.get<NiuSettings>(ENTRY_ID), fieldSpecs())
  const store = form.bind((): NiuFormState => {
    const fields = {} as Record<FieldName, SettingsFieldState>
    for (const field of FIELD_NAMES) fields[field] = form.field(field)
    return { ...form.shell(), fields }
  })
  const actions = form.actions()

  ctx.effect(() => () => form.dispose(), 'dsh-niu-shell: settings form')
  ctx.effect(
    () =>
      ctx.configForms.whileServed([ENTRY_ID], () =>
        ctx.slots.inject('plugins.bundle.config', () =>
          ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: PACKAGE_NAME,
              locale: NS,
              inject: (): NiuConfigFace => ({
                hooks: { settingsForm: store },
                ...actions,
              }),
            },
            NiuConfigPage
          )
        )
      ),
    'dsh-niu-shell: configuration page'
  )
}
