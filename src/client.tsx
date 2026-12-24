import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { InjectFace, PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { buildOps, draftFromValue, formatByteSize, isOverridden, validateDraft, type NiuDraft, type NiuSetOp } from './client-logic.js'
import { CONFIG_FIELDS, CONFIG_FIELD_NAMES, type ConfigFieldName } from './config-defaults.js'
import { compareVersions, type DownloadSource, type EmbeddedState } from './embedded-contract.js'

const PACKAGE_NAME = 'dsh-niu-shell'
const ENTRY_ID = 'niu'

export const NS = 'niuShell.settings' as const

export type NiuSettingsLocaleKey =
  | 'summary'
  | 'groupEmbedded'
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
  | 'defaultValue'
  | 'defaultOn'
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
  | 'embeddedVersion'
  | 'embeddedSource'
  | 'embeddedSourceHint'
  | 'embeddedVersionSelect'
  | 'embeddedVersionSelectHint'
  | 'embeddedActions'
  | 'embeddedNotInstalled'
  | 'embeddedBuiltinSuffix'
  | 'embeddedCustomSuffix'
  | 'embeddedCustomUnrunnable'
  | 'embeddedCustomUnknownVersion'
  | 'embeddedSourceGithub'
  | 'embeddedSourceGhproxy'
  | 'embeddedCheck'
  | 'embeddedChecking'
  | 'embeddedConfirmUpdate'
  | 'embeddedUpdateFound'
  | 'embeddedUpToDate'
  | 'embeddedUpdatingPrefix'
  | 'embeddedCheckFailed'
  | 'embeddedUpdateFailedPrefix'
  | 'embeddedFailedSuffix'
  | 'embeddedOperationFailed'
  | 'embeddedSourceFailed'
  | 'embeddedDelete'
  | 'embeddedSelectFailed'
  | 'embeddedBelowLkgPrefix'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'niuShell.settings': NiuSettingsLocaleKey
  }
}

export const zh: Record<NiuSettingsLocaleKey, string> = {
  summary: 'Windows 上通过 Niubash 运行 bash 命令的 niu 工具。',
  groupEmbedded: '运行时配置',
  groupTimeout: '超时与后台任务',
  groupOutput: '输出与终止',
  groupPrompt: '提示词',
  runtimePath: '自定义 Niubash 路径',
  runtimePathHint: '填写 niu.exe 文件的完整路径。留空使用内置 Niubash。',
  runtimePathPlaceholder: '留空使用内置 niu',
  defaultTimeoutMs: '默认超时（毫秒）',
  defaultTimeoutMsHint: '未指定 timeoutMs 时的前台等待时长。',
  maxTimeoutMs: '最大超时（毫秒）',
  maxTimeoutMsHint: '前台等待上限。无法转入后台时，也是单次调用的超时上限。',
  outputTailBytes: '内存输出上限（字节）',
  outputTailBytesHint: '每个输出流的内存保留上限。超出时写入溢出文件。',
  outputSpillBytes: '溢出文件上限（字节）',
  outputSpillBytesHint: '每个输出流可写入溢出文件的最大字节数。',
  terminateGraceMs: '终止宽限期（毫秒）',
  terminateGraceMsHint: '请求终止后等待进程退出的时长。',
  enableRunInBackground: '允许后台任务',
  enableRunInBackgroundHint: '允许用 run_in_background 启动后台任务。',
  promoteOnTimeout: '超时后转入后台',
  promoteOnTimeoutHint: '环境支持时，前台命令超时后转入后台。关闭此项后，超时会终止进程树。',
  promptGuidance: '系统 Prompt 指引',
  promptGuidanceHint: '在系统 Prompt 中加入简要的工具选择指引「Windows 上默认用 niu，必要时才用 pwsh」。',
  overridden: '已自定义',
  defaultValue: '默认',
  defaultOn: '默认开启',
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
  embeddedVersion: '当前版本',
  embeddedSource: '下载源',
  embeddedSourceHint: '优先使用所选源，失败时自动尝试另一源。官方源为 github.com，镜像源经 gh-proxy.com 代理访问 GitHub。',
  embeddedVersionSelect: '版本选择',
  embeddedVersionSelectHint: '选择已安装的内置版本，点击「保存」后切换。警示图标表示该版本低于推荐版本。',
  embeddedActions: '版本更新',
  embeddedNotInstalled: '未安装',
  embeddedBuiltinSuffix: '（内置）',
  embeddedCustomSuffix: '（自定义）',
  embeddedCustomUnrunnable: '无法运行（自定义）',
  embeddedCustomUnknownVersion: '版本未知（自定义）',
  embeddedSourceGithub: '官方源 · github',
  embeddedSourceGhproxy: '镜像源 · gh-proxy',
  embeddedCheck: '检查更新',
  embeddedChecking: '正在检查…',
  embeddedConfirmUpdate: '确认更新',
  embeddedUpdateFound: '检测到新版本',
  embeddedUpToDate: '已是最新版本',
  embeddedUpdatingPrefix: '正在更新',
  embeddedCheckFailed: '检查更新失败：',
  embeddedUpdateFailedPrefix: '更新到',
  embeddedFailedSuffix: ' 失败：',
  embeddedOperationFailed: '操作失败：',
  embeddedSourceFailed: '切换下载源失败：',
  embeddedDelete: '删除',
  embeddedSelectFailed: '保存版本失败：',
  embeddedBelowLkgPrefix: '低于推荐版本',
}

export const en: Record<NiuSettingsLocaleKey, string> = {
  summary: 'The niu tool runs bash commands through Niubash on Windows.',
  groupEmbedded: 'Runtime',
  groupTimeout: 'Timeouts and background jobs',
  groupOutput: 'Output and termination',
  groupPrompt: 'Prompt',
  runtimePath: 'Custom Niubash path',
  runtimePathHint: 'Full path to the niu.exe file. Leave blank to use the built-in Niubash.',
  runtimePathPlaceholder: 'Leave empty to use built-in niu',
  defaultTimeoutMs: 'Default timeout (ms)',
  defaultTimeoutMsHint: 'Foreground wait time if timeoutMs is omitted.',
  maxTimeoutMs: 'Maximum timeout (ms)',
  maxTimeoutMsHint: 'Caps foreground wait time and, if the call cannot continue in the background, its timeout.',
  outputTailBytes: 'In-memory output limit (bytes)',
  outputTailBytesHint: 'Bytes kept in memory per output stream before writing to a spill file.',
  outputSpillBytes: 'Spill file limit (bytes)',
  outputSpillBytesHint: 'Maximum spill file size per output stream, in bytes.',
  terminateGraceMs: 'Termination grace period (ms)',
  terminateGraceMsHint: 'Time to wait for the process to exit after a termination request.',
  enableRunInBackground: 'Allow background jobs',
  enableRunInBackgroundHint: 'Allow background jobs via run_in_background.',
  promoteOnTimeout: 'Continue in background on timeout',
  promoteOnTimeoutHint: 'Continue timed-out commands in the background when supported. If disabled, a timeout terminates the process tree.',
  promptGuidance: 'System prompt guidance',
  promptGuidanceHint: 'Adds brief tool selection guidance to the system prompt: on Windows, use niu by default and pwsh only when needed.',
  overridden: 'Overridden',
  defaultValue: 'Default:',
  defaultOn: 'On by default',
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
  embeddedVersion: 'Current version',
  embeddedSource: 'Download source',
  embeddedSourceHint: 'The selected source is tried first, with automatic fallback. The official source is github.com. The mirror uses gh-proxy.com.',
  embeddedVersionSelect: 'Version',
  embeddedVersionSelectHint: 'Choose an installed built-in version and select Save to switch. A warning icon marks versions below the recommended version.',
  embeddedActions: 'Version update',
  embeddedNotInstalled: 'Not installed',
  embeddedBuiltinSuffix: ' (built-in)',
  embeddedCustomSuffix: ' (custom)',
  embeddedCustomUnrunnable: 'Cannot run (custom)',
  embeddedCustomUnknownVersion: 'Version unknown (custom)',
  embeddedSourceGithub: 'Official · github',
  embeddedSourceGhproxy: 'Mirror · gh-proxy',
  embeddedCheck: 'Check for updates',
  embeddedChecking: 'Checking…',
  embeddedConfirmUpdate: 'Confirm update',
  embeddedUpdateFound: 'New version',
  embeddedUpToDate: 'Up to date',
  embeddedUpdatingPrefix: 'Updating',
  embeddedCheckFailed: 'Update check failed: ',
  embeddedUpdateFailedPrefix: 'Update to',
  embeddedFailedSuffix: ' failed: ',
  embeddedOperationFailed: 'Operation failed: ',
  embeddedSourceFailed: 'Failed to change download source: ',
  embeddedDelete: 'Delete',
  embeddedSelectFailed: 'Failed to save version: ',
  embeddedBelowLkgPrefix: 'Below recommended version',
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
const SETTINGS_STYLES = `
  .niu-config {
    --niu-border: var(--dsw-alias-border-l2);
    --niu-surface: var(--dsw-alias-settings-card-fill);
    --niu-ink: var(--dsw-alias-label-primary);
    --niu-muted: var(--dsw-alias-label-secondary);
    --niu-accent: var(--dsw-alias-brand-primary);
    --niu-accent-ink: var(--dsw-alias-label-primary-foreground);
    --niu-error: var(--dsw-alias-state-error-primary);
    --niu-warning: light-dark(#92400e, #fbbf24);
    --niu-control: color-mix(in srgb, var(--niu-ink) 2%, var(--niu-surface));
    --niu-tint: color-mix(in srgb, var(--niu-ink) 4%, var(--niu-surface));
    --niu-raised: color-mix(in srgb, var(--niu-ink) 6%, var(--niu-surface));
    --niu-accent-tint: color-mix(in srgb, var(--niu-accent) 9%, var(--niu-surface));
    --niu-row-padding: 16px;
    --niu-control-width: 9rem;
    container-type: inline-size;
    min-width: 0;
    display: grid;
    gap: 24px;
    color: var(--niu-ink);
    font-size: 13px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }

  .niu-config .niu-card,
  .niu-config .niu-footer {
    min-width: 0;
    border: 1px solid var(--dsw-alias-settings-card-stroke);
    border-radius: var(--dsw-radius-xl);
    background: var(--niu-surface);
  }

  .niu-config .niu-section {
    display: grid;
    gap: 8px;
    min-width: 0;
  }

  .niu-config .niu-section-title {
    margin: 0;
    padding-inline: 2px;
    font-size: 14px;
    font-weight: 600;
    line-height: 1.4;
  }

  .niu-config .niu-card > * + * {
    border-top: 1px solid var(--niu-border);
  }

  .niu-config :is(.niu-runtime-row, .niu-field) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) min(var(--niu-control-width), 49%);
    align-items: center;
    min-width: 0;
    padding: 12px var(--niu-row-padding);
  }

  .niu-config .niu-runtime-row {
    column-gap: 10px;
    position: relative;
  }

  .niu-config .niu-runtime-row:focus-within {
    z-index: 2;
  }

  .niu-config .niu-runtime-heading {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    margin-bottom: 6px;
  }

  .niu-config .niu-runtime-action {
    grid-column: -2 / -1;
    grid-row: 2;
    width: 100%;
  }

  .niu-config .niu-runtime-status {
    display: block;
    max-width: 100%;
    margin: 0;
    color: var(--niu-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .niu-config .niu-runtime-status:empty {
    display: none;
  }

  .niu-config .niu-runtime-status:not(:empty) {
    margin-top: 6px;
  }

  .niu-config .niu-runtime-status[data-tone='update'] {
    display: block;
    margin-top: 2px;
    color: var(--niu-accent);
    font-weight: 600;
  }

  .niu-config .niu-runtime-status[data-tone='error'] {
    color: var(--niu-error);
  }

  .niu-config .niu-label {
    margin: 0;
    font-weight: 550;
  }

  .niu-config .niu-field-heading {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 2px 8px;
  }

  .niu-config .niu-field-default {
    color: var(--niu-muted);
    font-size: 12px;
    font-weight: 400;
  }

  .niu-config .niu-hint,
  .niu-config .niu-error,
  .niu-config .niu-footer-status {
    margin: 0;
    color: var(--niu-muted);
    font-size: 12px;
  }

  .niu-config .niu-error {
    color: var(--niu-error);
  }

  .niu-config :is(button, select, input) {
    box-sizing: border-box;
    font: inherit;
  }

  .niu-config :is(button, select, input, [tabindex]):focus-visible {
    outline: 2px solid var(--niu-accent);
    outline-offset: 2px;
    scroll-margin-bottom: 6rem;
  }

  .niu-config :is(button, select):enabled {
    cursor: pointer;
  }

  .niu-config :is(button, select, input):disabled {
    cursor: default;
  }

  .niu-config .niu-input,
  .niu-config .niu-select,
  .niu-config .niu-button {
    min-width: 0;
    min-height: 34px;
    border-radius: var(--dsw-radius-md);
    border: 1px solid var(--dsw-alias-border-l4);
    background: var(--niu-control);
    color: var(--niu-ink);
    padding: 5px 10px;
  }

  .niu-config .niu-input[aria-invalid='true'] {
    border-color: var(--niu-error);
  }

  .niu-config .niu-input::placeholder {
    color: var(--niu-muted);
    opacity: 1;
  }

  .niu-config :is(.niu-input, .niu-select, .niu-button):disabled {
    border-color: var(--niu-border);
    background: var(--niu-tint);
    color: var(--niu-muted);
  }

  .niu-config .niu-button {
    font-weight: 600;
    min-height: 36px;
  }

  .niu-config .niu-button:hover:enabled {
    background: var(--niu-tint);
    border-color: var(--niu-muted);
  }

  .niu-config .niu-primary:enabled {
    background: var(--niu-accent);
    border-color: transparent;
    color: var(--niu-accent-ink);
  }

  .niu-config .niu-primary:hover:enabled {
    background: color-mix(in srgb, var(--niu-accent) 86%, var(--niu-ink));
    border-color: transparent;
  }

  .niu-config .niu-runtime-control {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 20px;
    align-items: center;
    gap: 6px;
    width: min(100%, 12rem);
  }

  .niu-config .niu-version-picker {
    position: relative;
    min-width: 0;
  }

  .niu-config .niu-runtime-control .niu-select {
    width: 100%;
    min-height: 36px;
  }

  .niu-config .niu-help-icon {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    height: 20px;
    border-radius: 50%;
    color: var(--niu-muted);
    font-size: 15px;
    cursor: help;
  }

  .niu-config .niu-help-text {
    position: absolute;
    z-index: 2;
    top: calc(100% + 4px);
    inset-inline-start: 0;
    box-sizing: border-box;
    width: min(19rem, calc(100cqi - 2 * var(--niu-row-padding) - 2px));
    padding: 10px;
    border: 1px solid var(--niu-border);
    border-radius: var(--dsw-radius-md);
    background: var(--niu-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 12%);
    pointer-events: none;
    visibility: hidden;
  }

  .niu-config .niu-help-icon:is(:hover, :focus) + .niu-help-text {
    visibility: visible;
  }

  .niu-config .niu-version-trigger {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
    text-align: start;
    font-weight: 500;
  }

  .niu-config .niu-version-trigger .niu-version-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-variant-numeric: tabular-nums;
  }

  .niu-config .niu-version-trigger::after {
    content: '';
    flex: 0 0 6px;
    height: 6px;
    margin: 0 2px 3px;
    border-bottom: 1.5px solid currentColor;
    border-right: 1.5px solid currentColor;
    transform: rotate(45deg);
  }

  .niu-config .niu-version-trigger[aria-expanded='true'] {
    border-color: var(--niu-accent);
  }

  .niu-config .niu-version-menu {
    position: absolute;
    top: calc(100% + 4px);
    inset-inline-start: 0;
    z-index: 2;
    display: grid;
    gap: 2px;
    box-sizing: border-box;
    width: min(15rem, calc(100cqi - 2 * var(--niu-row-padding) - 2px));
    max-height: 15rem;
    overflow: auto;
    padding: 4px;
    border: 1px solid var(--niu-border);
    border-radius: var(--dsw-radius-md);
    background: var(--niu-raised);
    box-shadow: 0 4px 16px rgb(0 0 0 / 12%);
  }

  .niu-config .niu-version-option {
    display: flex;
    min-width: 0;
    gap: 4px;
  }

  .niu-config :is(.niu-version-option button, .niu-reset) {
    border: 0;
    background: transparent;
    color: var(--niu-muted);
    border-radius: var(--dsw-radius-sm);
  }

  .niu-config .niu-version-option button {
    padding: 6px 8px;
    min-height: 34px;
  }

  .niu-config .niu-version-option .niu-version-choice {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    color: var(--niu-ink);
    text-align: start;
    font-variant-numeric: tabular-nums;
  }

  .niu-config .niu-version-icon {
    display: inline-grid;
    place-items: center;
    flex: 0 0 16px;
    height: 16px;
  }

  .niu-config .niu-version-icon::before,
  .niu-config .niu-version-icon::after {
    box-sizing: border-box;
    grid-area: 1 / 1;
  }

  .niu-config .niu-version-icon[data-icon='check'] {
    color: var(--niu-accent);
  }

  .niu-config .niu-version-icon[data-icon='check']::before {
    content: '';
    width: 8px;
    height: 5px;
    border: solid currentColor;
    border-width: 0 0 1.5px 1.5px;
    transform: translateY(-1px) rotate(-45deg);
  }

  .niu-config .niu-version-icon[data-icon='warning'] {
    color: var(--niu-warning);
  }

  .niu-config .niu-version-icon[data-icon='warning']::before {
    content: '';
    width: 13px;
    height: 13px;
    border: 1.5px solid currentColor;
    border-radius: 50%;
  }

  .niu-config .niu-version-icon[data-icon='warning']::after {
    content: '';
    width: 1.5px;
    height: 7px;
    background: linear-gradient(currentColor 0 4px, transparent 4px 5.5px, currentColor 5.5px);
  }

  .niu-config .niu-version-choice[aria-current='true'] {
    font-weight: 600;
  }

  .niu-config .niu-version-choice[aria-pressed='true'] {
    background: var(--niu-accent-tint);
  }

  .niu-config :is(.niu-version-option button, .niu-reset):hover:enabled {
    background: var(--niu-tint);
    color: var(--niu-ink);
  }

  .niu-config .niu-version-option .niu-version-delete:hover:enabled {
    color: var(--niu-error);
  }

  .niu-config .niu-version-delete:disabled,
  .niu-config .niu-reset:disabled {
    opacity: 0.5;
  }

  .niu-config .niu-version-warning {
    color: var(--niu-warning);
  }

  .niu-config .niu-field {
    gap: 4px 16px;
  }

  .niu-config .niu-field-value {
    color: var(--niu-muted);
    text-align: end;
    font-variant-numeric: tabular-nums;
  }

  .niu-config :is(.niu-runtime-path, .niu-field-with-readout) .niu-field-heading,
  .niu-config .niu-field .niu-input-text,
  .niu-config .niu-field .niu-hint,
  .niu-config .niu-field .niu-error,
  .niu-config .niu-field .niu-field-meta {
    grid-column: 1 / -1;
  }

  .niu-config .niu-input-text {
    width: 100%;
    margin-top: 2px;
  }

  .niu-config .niu-input-text:not(:placeholder-shown) {
    font-family: monospace;
  }

  .niu-config .niu-input-number {
    width: 100%;
    text-align: end;
    font-variant-numeric: tabular-nums;
  }

  .niu-config .niu-field-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
  }

  .niu-config .niu-byte-readout {
    text-align: end;
    color: var(--niu-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .niu-config .niu-overridden {
    border-radius: var(--dsw-radius-sm);
    padding: 1px 6px;
    background: var(--niu-tint);
    color: var(--niu-muted);
    font-size: 12px;
  }

  .niu-config .niu-reset {
    padding: 2px 4px;
    font-size: 12px;
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .niu-config .niu-switch {
    display: inline-flex;
    align-items: center;
    justify-self: end;
    width: 40px;
    height: 24px;
    padding: 2px;
    border: 1px solid var(--dsw-alias-border-l4);
    border-radius: 999px;
    background: var(--dsw-alias-bg-layer-4);
    color: var(--dsw-alias-switch-thumb);
  }

  .niu-config .niu-switch[aria-checked='true'] {
    border-color: transparent;
    background: var(--niu-accent);
    color: var(--niu-accent-ink);
  }

  .niu-config .niu-switch:disabled {
    opacity: 0.5;
  }

  .niu-config .niu-switch::before {
    content: '';
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: currentColor;
    box-shadow: 0 1px 3px rgb(0 0 0 / 22%);
  }

  .niu-config .niu-switch[aria-checked='true']::before {
    transform: translateX(16px);
  }

  .niu-config .niu-footer {
    position: sticky;
    bottom: 0;
    z-index: 1;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding: 10px var(--niu-row-padding);
  }

  .niu-config .niu-footer[data-dirty='true'] {
    border-color: color-mix(in srgb, var(--niu-accent) 60%, var(--niu-surface));
    box-shadow: 0 -4px 16px rgb(0 0 0 / 8%);
  }

  .niu-config .niu-footer-status {
    flex: 1 1 12rem;
  }

  .niu-config .niu-footer-status:empty {
    flex-basis: 0;
  }

  .niu-config .niu-footer-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
  }

  @container (max-width: 24rem) {
    .niu-config .niu-runtime-control {
      grid-column: 1 / -1;
      margin-bottom: 8px;
    }

    .niu-config .niu-runtime-action {
      grid-row: 3;
    }
  }

  @container (min-width: 30rem) {
    .niu-config :is(.niu-runtime-row, .niu-runtime-path) {
      grid-template-columns: minmax(0, 1fr) min(12rem, 38%) var(--niu-control-width);
      column-gap: 10px;
    }

    .niu-config .niu-runtime-heading {
      grid-column: 1;
      margin-bottom: 0;
    }

    .niu-config .niu-runtime-action {
      grid-row: 1;
    }

    .niu-config .niu-runtime-path .niu-field-heading,
    .niu-config .niu-field .niu-hint {
      grid-column: 1;
    }

    .niu-config .niu-field :is(.niu-input, .niu-switch) {
      grid-column: 2;
      grid-row: 1 / 3;
      justify-self: end;
      margin-top: 0;
    }

    .niu-config .niu-runtime-path .niu-input-text {
      grid-column: 2 / -1;
    }

    .niu-config .niu-field-with-readout {
      grid-template-columns: minmax(0, 1fr) auto var(--niu-control-width);
      column-gap: 10px;
    }

    .niu-config .niu-field-with-readout .niu-field-heading {
      grid-column: 1;
    }

    .niu-config .niu-field-with-readout :is(.niu-byte-readout, .niu-input-number) {
      grid-row: 1 / 3;
    }

    .niu-config .niu-field-with-readout .niu-byte-readout {
      grid-column: 2;
      max-width: 10rem;
    }

    .niu-config .niu-field-with-readout .niu-input-number {
      grid-column: 3;
    }
  }
`

const EMBEDDED_API = '/api/dsh-niu-shell/embedded'

function embeddedApiBase(): string {
  try {
    const dir = new URL('.', document.baseURI).pathname
    return `${dir.replace(/\/$/, '')}${EMBEDDED_API}`
  } catch {
    return EMBEDDED_API
  }
}

interface EmbeddedApiResponse {
  readonly ok?: boolean
  readonly error?: string
  readonly state?: EmbeddedState
  readonly cancelled?: boolean
}

function errorText(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

function NiuSettingsSection(props: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-labelledby={props.id} className='niu-section'>
      <h3 id={props.id} className='niu-section-title'>
        {props.title}
      </h3>
      <div className='niu-card'>{props.children}</div>
    </section>
  )
}

function NiuHelpHint(props: { readonly id: string; readonly label: string; readonly children: string }) {
  return (
    <>
      <span tabIndex={0} role='img' className='niu-help-icon' aria-label={props.label} aria-describedby={props.id}>
        ⓘ
      </span>
      <p id={props.id} role='tooltip' className='niu-hint niu-help-text'>
        {props.children}
      </p>
    </>
  )
}

function EmbeddedRuntimeSection(props: { readonly runtimePathRow: ReactNode; readonly t: NiuPageT }) {
  const { runtimePathRow, t } = props
  const [state, setState] = useState<EmbeddedState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingUpdateTarget, setPendingUpdateTarget] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [changingSource, setChangingSource] = useState(false)
  const [savingVersion, setSavingVersion] = useState(false)
  const [deletingVersion, setDeletingVersion] = useState(false)
  const [selectedVersion, setSelectedVersion] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const versionTriggerRef = useRef<HTMLButtonElement>(null)
  const lastActiveVersion = useRef<string | undefined>(undefined)

  const applyState = (data: EmbeddedApiResponse): void => {
    if (data.state !== undefined) setState(data.state)
  }

  const readState = async (): Promise<void> => {
    try {
      const response = await fetch(`${embeddedApiBase()}/state`, { headers: { Accept: 'application/json' } })
      const data = (await response.json()) as EmbeddedApiResponse
      if (response.ok && data.ok !== false) applyState(data)
    } catch {
      // Polling failures keep the last known state.
    }
  }

  const post = async (path: string, body: unknown = {}): Promise<EmbeddedApiResponse> => {
    const response = await fetch(`${embeddedApiBase()}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await response.json().catch(() => ({}))) as EmbeddedApiResponse
    if (!response.ok || data.ok === false) throw new Error(data.error ?? `HTTP ${response.status}`)
    return data
  }

  useEffect(() => {
    void readState()
  }, [])

  const versionsKey = state?.versions.join('\u0000') ?? ''
  useEffect(() => {
    const active = state?.version
    const activeChanged = active !== lastActiveVersion.current
    lastActiveVersion.current = active
    setSelectedVersion((previous) => {
      if (active === undefined) return null
      if (previous === null || activeChanged) return active
      if (!state?.versions.includes(previous)) return active
      return previous
    })
  }, [state?.version, versionsKey])

  useEffect(() => {
    if (!menuOpen) return
    const selectedChoice = menuRef.current?.querySelector<HTMLButtonElement>('.niu-version-choice[aria-pressed="true"]')
    const firstChoice = menuRef.current?.querySelector<HTMLButtonElement>('.niu-version-choice')
    const initialChoice = selectedChoice ?? firstChoice
    initialChoice?.focus()
    const closeOutsideMenu = (event: Event): void => {
      if (menuRef.current !== null && !menuRef.current.contains(event.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', closeOutsideMenu)
    document.addEventListener('focusin', closeOutsideMenu)
    return () => {
      document.removeEventListener('pointerdown', closeOutsideMenu)
      document.removeEventListener('focusin', closeOutsideMenu)
    }
  }, [menuOpen])

  const job = state?.job ?? null
  const needsBootstrap = state !== null && (state.version === undefined || compareVersions(state.version, state.lkgVersion) < 0)
  const polling = pendingUpdateTarget !== null || job !== null || needsBootstrap
  useEffect(() => {
    if (!polling) return
    const timer = setInterval(() => {
      void readState()
    }, 400)
    return () => clearInterval(timer)
  }, [polling])

  const busy = pendingUpdateTarget !== null || job !== null
  const interactionsLocked = busy || checking || changingSource || savingVersion || deletingVersion
  const versionSelectDisabled = state === null || !state.installed || interactionsLocked
  const canSaveVersion =
    state !== null && !interactionsLocked && selectedVersion !== null && selectedVersion !== state.version && state.versions.includes(selectedVersion)

  const checkForUpdate = async (): Promise<void> => {
    setError(null)
    setChecking(true)
    try {
      applyState(await post('/check'))
    } catch (caught) {
      setError(`${t('embeddedCheckFailed')}${errorText(caught)}`)
    } finally {
      setChecking(false)
    }
  }

  const runUpdate = async (target: string): Promise<void> => {
    setError(null)
    setMenuOpen(false)
    setPendingUpdateTarget(target)
    try {
      applyState(await post('/update'))
    } catch (caught) {
      setError(`${t('embeddedUpdateFailedPrefix')} v${target}${t('embeddedFailedSuffix')}${errorText(caught)}`)
      void readState()
    } finally {
      setPendingUpdateTarget(null)
    }
  }

  const changeSource = async (source: DownloadSource): Promise<void> => {
    setError(null)
    setChangingSource(true)
    try {
      applyState(await post('/source', { source }))
    } catch (caught) {
      setError(`${t('embeddedSourceFailed')}${errorText(caught)}`)
    } finally {
      setChangingSource(false)
    }
  }

  const saveVersion = async (): Promise<void> => {
    if (selectedVersion === null || state === null || selectedVersion === state.version) return
    setError(null)
    setSavingVersion(true)
    try {
      applyState(await post('/version', { version: selectedVersion }))
      setMenuOpen(false)
    } catch (caught) {
      setError(`${t('embeddedSelectFailed')}${errorText(caught)}`)
    } finally {
      setSavingVersion(false)
    }
  }

  const deleteVersion = async (version: string): Promise<void> => {
    setError(null)
    setDeletingVersion(true)
    try {
      applyState(await post('/version/delete', { version }))
    } catch (caught) {
      setError(`${t('embeddedDelete')} v${version}${t('embeddedFailedSuffix')}${errorText(caught)}`)
    } finally {
      setDeletingVersion(false)
    }
  }

  const versionText =
    state === null
      ? '…'
      : state.customRuntime !== undefined
        ? state.customRuntime.status === 'ok' && state.customRuntime.version !== undefined
          ? `v${state.customRuntime.version}${t('embeddedCustomSuffix')}`
          : state.customRuntime.status === 'unrunnable'
            ? t('embeddedCustomUnrunnable')
            : t('embeddedCustomUnknownVersion')
        : state.installed
          ? `v${state.version}${t('embeddedBuiltinSuffix')}`
          : t('embeddedNotInstalled')

  const selectedBelowLkg = state !== null && selectedVersion !== null && compareVersions(selectedVersion, state.lkgVersion) < 0
  const isUpdating = pendingUpdateTarget !== null || job?.op === 'update'
  const autoProgress = job?.op === 'install' || needsBootstrap
  let statusText: string | null = null
  let statusIsError = false
  let rightAction: 'check' | 'confirm' = 'check'
  let rightDisabled: boolean
  if (state === null) {
    rightAction = 'check'
    rightDisabled = true
  } else if (checking) {
    statusText = t('embeddedChecking')
    rightAction = 'check'
    rightDisabled = true
  } else if (isUpdating) {
    const target = job?.target ?? pendingUpdateTarget ?? state.latest ?? '?'
    const percent = job?.percent === undefined ? '' : ` ${job.percent}%`
    statusText = `${t('embeddedUpdatingPrefix')} v${target}…${percent}`
    rightAction = 'confirm'
    rightDisabled = true
  } else if (autoProgress) {
    const target = job?.target ?? state.lkgVersion
    const percent = job?.percent === undefined ? '' : ` ${job.percent}%`
    statusText = `${t('embeddedUpdatingPrefix')} v${target}…${percent}`
    rightAction = 'check'
    rightDisabled = true
  } else {
    const hasUpdate = state.latest !== undefined && state.version !== undefined && compareVersions(state.latest, state.version) > 0
    if (error !== null) {
      statusText = error
      statusIsError = true
      rightAction = hasUpdate ? 'confirm' : 'check'
      rightDisabled = interactionsLocked
    } else if (hasUpdate) {
      statusText = `${t('embeddedUpdateFound')} v${state.latest}`
      rightAction = 'confirm'
      rightDisabled = interactionsLocked
    } else if (state.latest !== undefined && state.version !== undefined) {
      statusText = t('embeddedUpToDate')
      rightAction = 'check'
      rightDisabled = interactionsLocked
    } else {
      rightAction = 'check'
      rightDisabled = interactionsLocked
    }
  }
  const rightLabel = rightAction === 'confirm' ? t('embeddedConfirmUpdate') : t('embeddedCheck')
  const onRightClick = (): void => {
    if (rightAction === 'confirm') {
      if (state?.latest !== undefined) void runUpdate(state.latest)
    } else {
      void checkForUpdate()
    }
  }

  const statusTone = statusIsError ? 'error' : rightAction === 'confirm' && !isUpdating ? 'update' : undefined
  const status = (
    <span role={statusIsError ? 'alert' : 'status'} className='niu-runtime-status' data-tone={statusTone}>
      {statusText ?? ''}
    </span>
  )

  return (
    <NiuSettingsSection id='niu-group-embedded' title={t('groupEmbedded')}>
      <div className='niu-field'>
        <span className='niu-label'>{t('embeddedVersion')}</span>
        <span className='niu-field-value' role='status'>
          {versionText}
        </span>
      </div>
      <div className='niu-runtime-row'>
        <span id='niu-version-label' className='niu-label niu-runtime-heading'>
          {t('embeddedVersionSelect')}
        </span>
        <div className='niu-runtime-control'>
          <div
            ref={menuRef}
            className='niu-version-picker'
            onKeyDown={(event) => {
              if (!menuOpen || event.key !== 'Escape') return
              event.stopPropagation()
              setMenuOpen(false)
              versionTriggerRef.current?.focus()
            }}>
            <button
              ref={versionTriggerRef}
              type='button'
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? 'niu-runtime-versions' : undefined}
              aria-labelledby='niu-version-label niu-version-selection'
              title={selectedBelowLkg && state !== null ? `${t('embeddedBelowLkgPrefix')} v${state.lkgVersion}` : undefined}
              disabled={versionSelectDisabled}
              onClick={() => setMenuOpen((open) => !open)}
              className='niu-button niu-version-trigger'>
              {selectedBelowLkg && <span className='niu-version-icon' data-icon='warning' aria-hidden='true' />}
              <span id='niu-version-selection' className={selectedBelowLkg ? 'niu-version-text niu-version-warning' : 'niu-version-text'}>
                {selectedVersion === null ? t('embeddedNotInstalled') : `v${selectedVersion}`}
              </span>
            </button>
            {menuOpen && state !== null && state.versions.length > 0 && (
              <div id='niu-runtime-versions' role='group' aria-label={t('embeddedVersionSelect')} className='niu-version-menu'>
                {state.versions.map((version) => {
                  const active = version === state.version
                  const below = compareVersions(version, state.lkgVersion) < 0
                  const selected = selectedVersion === version
                  return (
                    <div key={version} className='niu-version-option'>
                      <button
                        type='button'
                        aria-pressed={selected}
                        aria-current={active || undefined}
                        title={below ? `${t('embeddedBelowLkgPrefix')} v${state.lkgVersion}` : undefined}
                        onClick={() => {
                          setSelectedVersion(version)
                          setMenuOpen(false)
                          versionTriggerRef.current?.focus()
                        }}
                        className='niu-version-choice'>
                        <span className='niu-version-icon' data-icon={below ? 'warning' : selected ? 'check' : undefined} aria-hidden='true' />
                        <span className={below ? 'niu-version-warning' : undefined}>v{version}</span>
                      </button>
                      {!active && (
                        <button
                          type='button'
                          aria-label={`${t('embeddedDelete')} v${version}`}
                          title={`${t('embeddedDelete')} v${version}`}
                          disabled={interactionsLocked}
                          onClick={() => void deleteVersion(version)}
                          className='niu-version-delete'>
                          🗑
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <NiuHelpHint id='niu-version-hint' label={t('embeddedVersionSelect')}>
            {t('embeddedVersionSelectHint')}
          </NiuHelpHint>
        </div>
        <button type='button' disabled={!canSaveVersion} onClick={() => void saveVersion()} className='niu-button niu-primary niu-runtime-action'>
          {t('save')}
        </button>
      </div>
      <div className='niu-runtime-row'>
        <div className='niu-runtime-heading'>
          <span className='niu-label'>{t('embeddedActions')}</span>
          {status}
        </div>
        <div className='niu-runtime-control'>
          <select
            aria-label={t('embeddedSource')}
            value={state?.source ?? 'github'}
            disabled={state === null || interactionsLocked}
            onChange={(event) => void changeSource(event.target.value as DownloadSource)}
            className='niu-select'>
            <option value='github'>{t('embeddedSourceGithub')}</option>
            <option value='ghproxy'>{t('embeddedSourceGhproxy')}</option>
          </select>
          <NiuHelpHint id='niu-source-hint' label={t('embeddedSource')}>
            {t('embeddedSourceHint')}
          </NiuHelpHint>
        </div>
        <button type='button' disabled={rightDisabled} onClick={onRightClick} className='niu-button niu-primary niu-runtime-action'>
          {rightLabel}
        </button>
      </div>
      {runtimePathRow}
    </NiuSettingsSection>
  )
}

function OverriddenControls(props: {
  readonly readOnly: boolean
  readonly overriddenLabel: string
  readonly resetLabel: string
  readonly onReset: () => void
}) {
  return (
    <>
      <span className='niu-overridden'>{props.overriddenLabel}</span>
      <button type='button' disabled={props.readOnly} onClick={props.onReset} className='niu-reset'>
        {props.resetLabel}
      </button>
    </>
  )
}

interface NiuFieldRowProps {
  readonly field: ConfigFieldName
  readonly label: string
  readonly hint: string
  readonly defaultLabel?: string | undefined
  readonly error?: string | undefined
  readonly overridden: boolean
  readonly overriddenLabel: string
  readonly resetLabel: string
  readonly readOnly: boolean
  readonly draft: string
  readonly placeholder?: string | undefined
  readonly byteReadout?: string | undefined
  readonly onChange: (text: string) => void
  readonly onReset: () => void
}

function NiuFieldRow(props: NiuFieldRowProps) {
  const { field, error, readOnly, byteReadout } = props
  const kind = CONFIG_FIELDS[field].kind
  const checked = props.draft === 'true'
  const controlId = `niu-config-${field}`
  const describedBy = [
    `${controlId}-hint`,
    props.defaultLabel === undefined ? '' : `${controlId}-default`,
    error === undefined ? '' : `${controlId}-error`,
    byteReadout === undefined ? '' : `${controlId}-bytes`,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={field === 'runtimePath' ? 'niu-field niu-runtime-path' : byteReadout === undefined ? 'niu-field' : 'niu-field niu-field-with-readout'}>
      <div className='niu-field-heading'>
        {kind === 'boolean' ? (
          <span id={`${controlId}-label`} className='niu-label'>
            {props.label}
          </span>
        ) : (
          <label htmlFor={controlId} className='niu-label'>
            {props.label}
          </label>
        )}
        {props.defaultLabel !== undefined && (
          <span id={`${controlId}-default`} className='niu-field-default'>
            {props.defaultLabel}
          </span>
        )}
      </div>
      {byteReadout !== undefined && (
        <span id={`${controlId}-bytes`} className='niu-byte-readout'>
          {byteReadout}
        </span>
      )}
      {kind === 'boolean' ? (
        <button
          id={controlId}
          type='button'
          role='switch'
          aria-checked={checked}
          aria-labelledby={`${controlId}-label`}
          aria-describedby={describedBy}
          disabled={readOnly}
          onClick={() => props.onChange(checked ? 'false' : 'true')}
          className='niu-switch'
        />
      ) : (
        <input
          id={controlId}
          type='text'
          inputMode={kind === 'number' ? 'numeric' : undefined}
          value={props.draft}
          placeholder={props.placeholder ?? ''}
          disabled={readOnly}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy}
          onChange={(event) => props.onChange(event.target.value)}
          className={kind === 'number' ? 'niu-input niu-input-number' : 'niu-input niu-input-text'}
        />
      )}
      <p id={`${controlId}-hint`} className='niu-hint'>
        {props.hint}
      </p>
      {error !== undefined && (
        <p id={`${controlId}-error`} role='alert' className='niu-error'>
          {error}
        </p>
      )}
      {props.overridden && (
        <div className='niu-field-meta'>
          <OverriddenControls readOnly={readOnly} overriddenLabel={props.overriddenLabel} resetLabel={props.resetLabel} onReset={props.onReset} />
        </div>
      )}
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

  const renderField = (field: ConfigFieldName): ReactNode => {
    if (field === 'promoteOnTimeout' && draft.enableRunInBackground !== 'true') return null
    const error = errors[field]
    const spec = CONFIG_FIELDS[field]
    const defaultLabel = spec.kind === 'number' ? `${t('defaultValue')} ${spec.default}` : spec.kind === 'boolean' ? t('defaultOn') : undefined
    const numericDraft = field === 'outputTailBytes' || field === 'outputSpillBytes' ? Number(draft[field]) : Number.NaN
    return (
      <NiuFieldRow
        key={field}
        field={field}
        label={t(FIELD_LABELS[field])}
        hint={t(FIELD_HINTS[field])}
        defaultLabel={defaultLabel}
        error={error === undefined ? undefined : t(error)}
        overridden={isOverridden(snapshot.user, field)}
        overriddenLabel={t('overridden')}
        resetLabel={t('reset')}
        readOnly={readOnly}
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
  }

  return (
    <div className='niu-config'>
      <style>{SETTINGS_STYLES}</style>
      {readOnly && (
        <p role='status' style={STATUS_STYLE}>
          {t('readOnly')}
        </p>
      )}
      <EmbeddedRuntimeSection runtimePathRow={renderField('runtimePath')} t={t} />
      {GROUPS.map((group) => (
        <NiuSettingsSection key={group.id} id={`niu-group-${group.id}`} title={t(group.title)}>
          {group.fields.map(renderField)}
        </NiuSettingsSection>
      ))}
      <div className='niu-footer' data-dirty={dirty}>
        <div role='status' className='niu-footer-status'>
          {dirty && phase === 'idle' && t('unsaved')}
          {phase === 'failed' && (
            <p role='alert' className='niu-error'>
              {t('saveFailed')}
            </p>
          )}
          {phase === 'rejected' && (
            <p role='alert' className='niu-error'>
              {t('saveRejected')}
            </p>
          )}
        </div>
        <div className='niu-footer-actions'>
          <button type='button' disabled={!dirty || readOnly || saving} onClick={discard} className='niu-button'>
            {t('discard')}
          </button>
          <button type='button' disabled={!dirty || hasErrors || readOnly || saving} onClick={() => void submit(ops)} className='niu-button niu-primary'>
            {saving ? t('saving') : t('save')}
          </button>
        </div>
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
