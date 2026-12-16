import { MAX_COMMAND_CHARS } from './process/command-line.js'

export const TOOL_NAME = 'niu'

export const DESCRIPTION =
  'Execute a bash command with niu, a native Windows GNU Bash 5.3 runtime without a PTY. ' +
  'On this Windows host, niu is the default shell tool for bash-like command-line work: pipelines, loops, scripts, Unix tools, git, builds and tests. ' +
  'Use pwsh only for PowerShell-specific tasks. Each call is a fresh process in the session working directory: ' +
  'cd, export and shell functions do not persist, and rc files or plugins do not load — pass workdir instead of cd. ' +
  'Returns stdout and stderr; long output is truncated to its tail, and the complete output is saved to a reported file up to the spill limit (a capped spill is reported as a saved prefix, not the full output). ' +
  'Non-zero exits are reported as `[exit code: N]` results, not tool errors. ' +
  'POSIX paths such as `/c/...` and Windows-native paths are accepted; pwd prints `/c/...` while native children receive ' +
  '`C:\\...`, so do not compare path strings with the command input. Common Unix tools, git and rg resolve to the bundled ' +
  `Windows-native builds; use full executable paths for stock tools. A command is limited to about ${MAX_COMMAND_CHARS} ` +
  'characters; write longer scripts to a file and run that file. Commands may run under a DSH file sandbox; a blocked ' +
  'operation is reported as `[sandbox: file access denied under <mode> mode]`, a policy denial: do not retry another way. ' +
  '`/tmp` is shell-only: native code and DSH read/grep/glob/edit do not translate it (they see `<current drive>:\\tmp`); ' +
  'run `cygpath -w /tmp/...` or use `$TEMP` for a native path. Provide `description` before `command` in the arguments.'

export const PROMPT_SECTION = [
  '## Shell choice (niu)',
  'On this Windows host, use `niu` as the default shell tool. Use it for bash syntax, pipes, loops, scripts, Unix tooling, git, builds, tests, and other command-line work that does not specifically require PowerShell. Call `pwsh` only when the task needs PowerShell itself (.NET, registry, services, CIM/WMI, remoting); do not choose `pwsh` merely to launch git, node, pnpm, rg, or a POSIX script.',
  'Pass the whole script as `command`; do not wrap it in `bash -lc`. Each call starts a fresh process, so pass `workdir` instead of relying on `cd` to persist.',
].join('\n')

export const UNAVAILABLE_DESCRIPTION =
  'Unavailable: the niu runtime could not be located or materialized, so this tool cannot run commands. ' +
  'Every call fails with the checked paths and how to recover. Use the pwsh tool until the niu runtime is available.'

export const UNAVAILABLE_SECTION = [
  '## Shell choice (niu unavailable)',
  'The niu tool is unavailable on this host because its runtime could not be located or materialized: do not call it; use the pwsh tool for shell work until the niu runtime is fixed.',
].join('\n')

export const SECTION_RETIREMENT = 'The niu tool is no longer available on this host; use the pwsh tool for shell work instead.'

export interface RuntimeFailure {
  readonly detail: string
  readonly runtimePath?: string
}

export function unavailableMessage(failure: RuntimeFailure): string {
  const lines = ['The niu runtime is unavailable, so the niu tool cannot run commands.']
  if (failure.runtimePath) lines.push(`Configured runtimePath: ${failure.runtimePath}`)
  lines.push(`Details: ${failure.detail}`)
  lines.push(
    'Fix the runtimePath setting or restore the bundled payload (reinstall the plugin if it is damaged), then restart DSH or reload the plugin. Use the pwsh tool until niu is available.'
  )
  return lines.join('\n')
}
