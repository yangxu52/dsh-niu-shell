import { MAX_COMMAND_CHARS } from './process/command-line.js'

export const DESCRIPTION = [
  'Execute a Bash command or script with `niu`, a native Windows GNU Bash 5.3 runtime without a PTY. ' +
    'Pass the whole script in `command`; it is sent as one argument to `niu.exe -c`, not through `bash -lc`.',
  'Each call starts a fresh process in the session working directory, or in `workdir` when provided. ' +
    'For the default directory, omit `workdir` and do not prefix the command with `cd <session-directory> && ...`; run it directly. ' +
    '`workdir` is only for starting in another existing, accessible directory (relative paths resolve from the session directory; ' +
    'absolute paths are accepted), is validated before launch, and is reported as `cwd`. ' +
    'Use `cd` only within one command to change directories for subsequent commands; it may enter a directory created earlier ' +
    'in that command, but `cd`, `export`, and shell functions do not persist across calls, and rc files or plugins do not load.',
  'The runtime provides Bash builtins and bundled `winuxcmd` applets; Git and ripgrep are also bundled as separate native tools. ' +
    'Use `command -v <name>` to check availability or `compgen -c` to list command names exposed by Bash. ' +
    'Other executables invoked by name depend on the inherited host `PATH`; do not assume they are bundled.',
  'Returns stdout, stderr, and the exit code; non-zero exits are normal `[exit code: N]` results, not tool errors. ' +
    'Long output retains its tail in the result; spill files hold output up to the configured spill limit, and a capped spill ' +
    'is reported as a saved prefix, not the complete output. ' +
    'Timeouts use the configured default unless overridden; requested timeouts above the configured maximum are clamped. ' +
    'On timeout, the command moves to a background job only when background execution and timeout promotion are enabled and ' +
    'a jobs service is available; otherwise its process tree is terminated.',
  'POSIX paths such as `/c/...` and Windows-native paths are accepted; `pwd` prints `/c/...` while native children receive ' +
    '`C:\\...`, so do not compare path strings literally with the command input. `/tmp` is shell-only: native code and DSH ' +
    'read/grep/glob/edit see `<current drive>:\\tmp`; use `cygpath -w /tmp/...` or `$TEMP` when passing a path to native ' +
    'programs. A `[sandbox: file access denied under <mode> mode]` result is a policy denial: do not work around it. ' +
    'If the result explicitly offers an escalation path, retry the same command once through that path; otherwise do not retry. ' +
    `Commands are limited to about ${MAX_COMMAND_CHARS} characters; write longer scripts to a file and run that file. ` +
    'Provide `description` before `command` in the arguments.',
].join('\n\n')

export const PROMPT_SECTION = [
  '## Shell choice (niu)',
  'When the `niu` tool is available to the current agent, use it by default for bash-like command-line work on this Windows host: pipelines, loops, scripts, Unix utilities, git, builds and tests. Use `pwsh` only when the task specifically requires PowerShell semantics or APIs (for example, .NET, registry, services, CIM/WMI, remoting); do not use it merely as a generic command launcher.',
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
