# pi-niu-shell

A [Pi](https://pi.dev) extension that adds a `niu` tool for running Bash commands on Windows x64 through a [Niubash](https://unixwin.dev) runtime managed by the extension. It is the Pi port of the host-independent parts of [dsh-niu-shell](../../packages/dsh-niu-shell).

## Features

- Native Windows GNU Bash 5.3 through `niu.exe`, without WSL, Git Bash, MSYS2 or Cygwin.
- Independent `niu` tool; the built-in `bash` tool is left untouched.
- Managed runtime: first session start installs the known-good runtime; `/niu` manages versions and updates.
- Foreground execution with timeout and process-tree termination.
- Output tail in memory plus spill files for large output.

## Compatibility

- Windows x64
- Pi `>=1.10.0`
- Node `^24.22.3 || >=26.13.1`

## Install

```sh
pi install npm:pi-niu-shell
```

From this repository (after `pnpm --filter pi-niu-shell build`):

```sh
pi -e ./packages/pi-niu-shell
```

On the first session start the extension installs the pinned known-good niu runtime into
`%LOCALAPPDATA%\pi-niu-shell\`. No settings UI is needed: configure through the JSON file below
or the `/niu` command.

## Tool

`niu` takes these arguments:

| argument      | required | description                                                    |
| ------------- | -------- | -------------------------------------------------------------- |
| `description` | yes      | Short description of the command (5-10 words, shown in the UI) |
| `command`     | yes      | Bash syntax, sent as one `-c` argument to `niu.exe`            |
| `timeoutMs`   | no       | Timeout in milliseconds; the configured default and cap apply  |
| `workdir`     | no       | Working directory; relative paths resolve from the session cwd |

The result contains stdout, stderr and the exit code. A non-zero exit is a normal
`[exit code: N]` result, not a tool error. On timeout the process tree is terminated.
Output keeps its tail in memory; a larger stream spills to a temporary file up to
`outputSpillBytes`, and a capped spill is reported as a saved prefix.

## Configuration

`~/.pi/agent/niu/config.json` (all fields optional):

| field                   | default    | meaning                                                                   |
| ----------------------- | ---------- | ------------------------------------------------------------------------- |
| `runtimePath`           | `''`       | Full path to a `niu.exe`; wins over the managed runtime, never falls back |
| `defaultTimeoutMs`      | `120000`   | Default foreground timeout                                                |
| `maxTimeoutMs`          | `600000`   | Upper bound for `timeoutMs`                                               |
| `outputTailBytes`       | `64000`    | Bytes kept in memory per output stream                                    |
| `outputSpillBytes`      | `67108864` | Spill file cap per output stream                                          |
| `terminateGraceMs`      | `3000`     | Grace period after asking the process tree to terminate                   |
| `promptGuidance`        | `true`     | Append the `niu` prompt section; `false` disables all prompt guidance     |
| `enableRunInBackground` | `true`     | Reserved for v2 background jobs; ignored by v1                            |
| `promoteOnTimeout`      | `true`     | Reserved for v2 background jobs; ignored by v1                            |

Validation: timer fields are integers in `0..2147483647` (`defaultTimeoutMs` and `maxTimeoutMs`
must be at least 1), byte fields are positive integers, and additionally
`defaultTimeoutMs <= maxTimeoutMs` and `outputSpillBytes >= outputTailBytes`. An invalid or
missing file falls back to the defaults with a warning.

## `/niu` command

| command                        | action                                                        |
| ------------------------------ | ------------------------------------------------------------- |
| `/niu` or `/niu status`        | Show runtime/version/source/executable/status and config path |
| `/niu check`                   | Query the latest release                                      |
| `/niu install`                 | Install the known-good runtime                                |
| `/niu update`                  | Confirm and switch to the latest release                      |
| `/niu source github\|ghproxy`  | Choose the download source                                    |
| `/niu version <v>`             | Switch to an installed version                                |
| `/niu version delete <v>`      | Delete an installed version                                   |
| `/niu path <path>` / `--clear` | Set or clear `runtimePath` in the config file                 |
| `/niu config`                  | Show the config file path and effective config                |

## Runtime management

Runtime resolution order: `runtimePath` → the managed runtime in
`%LOCALAPPDATA%\pi-niu-shell\` → an unavailable placeholder tool. An invalid `runtimePath`
is reported and never falls back to the managed runtime. When no runtime is installed,
`session_start` downloads the pinned LKG (v1.5.8), verifies its SHA-256, extracts it and
switches to it. `/niu update` only runs after confirmation.

## v1 limits

- Foreground execution only. Background jobs, `run_in_background` and `promoteOnTimeout`
  are planned for v2 (`enableRunInBackground` and `promoteOnTimeout` are accepted but inert).
- No sandbox or approval flow; isolation is up to the containing environment.
- No visual settings page; use the JSON config and `/niu` commands.
- Windows x64 only.

## Development

```sh
pnpm --filter pi-niu-shell run build
pnpm --filter pi-niu-shell run test
PI_NIU_IT=1 pnpm --filter pi-niu-shell exec vitest run test/integration/execute.test.ts
```

## License

[Apache License 2.0](./LICENSE)
