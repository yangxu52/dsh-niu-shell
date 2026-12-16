# Changelog

## [0.1.1](https://github.com/yangxu52/dsh-niu-shell/compare/v0.1.0...v0.1.1) (2026-12-16)

**更新重点 Highlight**

本版本没有新增 `niu` 工具能力，主要完成工程化与发布流程：迁移到 pnpm 与 Vitest，接入 ESLint、Husky 和 commitlint，补充 GitHub Actions 测试与发布工作流，并调整 DSH 版本范围与 npm 包内容。

This release adds no new capabilities to the `niu` tool. It focuses on engineering and release workflows: moving to pnpm and Vitest, adopting ESLint, Husky, and commitlint, adding GitHub Actions test and release workflows, and refining the DSH version range and npm package contents.

- **工程化与测试 / Engineering and testing**: 使用 pnpm 管理依赖与脚本；用 Vitest 替换 `node:test`；接入 ESLint、Husky 与 commitlint，并通过 GitHub Actions 在 Windows 上运行测试与发布流程。
- **Engineering and testing**: Uses pnpm for dependencies and scripts, replaces `node:test` with Vitest, adopts ESLint, Husky, and commitlint, and runs the test and release workflows on Windows through GitHub Actions.
- **兼容与发布 / Compatibility and packaging**: DSH 引擎范围调整为 `>=0.3.0-rc.1 <=0.4.0`；精简 npm 发布包，仅保留运行时 `dist`、内置运行时与元数据文件。
- **Compatibility and packaging**: Adjusts the DSH engine range to `>=0.3.0-rc.1 <=0.4.0` and trims the npm package to the runtime `dist`, bundled runtime, and metadata files.

---

### Documentation

- document development requirements and commands ([b3c50e9](https://github.com/yangxu52/dsh-niu-shell/commit/b3c50e9fdfc5ed88ac93c01923d63b00b985ac51))
- regenerate changelog with bilingual summary ([42d7909](https://github.com/yangxu52/dsh-niu-shell/commit/42d79098d2a596488adb766213c07d08cf0dd8e7))

### Miscellaneous Chores

- template changelog highlight placeholders ([dcddb7e](https://github.com/yangxu52/dsh-niu-shell/commit/dcddb7e1851e3def405426dd9bd1ac35a2bcde52))
- refine DSH version range and package metadata ([26c9950](https://github.com/yangxu52/dsh-niu-shell/commit/26c9950a34f7f693c703c9e76563fd31da4942c4))
- set up pnpm, lint, hooks, and release workflow ([ed72f1f](https://github.com/yangxu52/dsh-niu-shell/commit/ed72f1f7519bc590fb082a44313d617c7f2eb3aa))

### Tests

- migrate from node:test to Vitest ([c3c8d58](https://github.com/yangxu52/dsh-niu-shell/commit/c3c8d581929ecd23e99ed5118f98c223fa756287))

## 0.1.0 (2026-12-16)

**更新重点 Highlight**

`dsh-niu-shell` 为 Windows x64 上的 DeepSeek Harness 提供 `niu` 工具：以单个 argv 元素调用 `niu.exe -c` 执行 bash 命令，内置完整 Niubash 1.5.7 运行时，并支持超时、后台任务、输出溢出落盘和宿主沙箱。

`dsh-niu-shell` adds the `niu` tool to DeepSeek Harness on Windows x64. It runs bash via `niu.exe -c` with the command passed as one argv element, embeds the complete Niubash 1.5.7 runtime, and supports timeouts, background jobs, output spill files, and the host sandbox.

- **内置运行时 / Bundled runtime**: 完整 Niubash 1.5.7（`niu.exe`、`winuxcmd`、`niugit`）在首次激活时校验并物化到 `%LOCALAPPDATA%\dsh-niu-shell`，回退 `%TEMP%\dsh-niu-shell`。
- **Bundled runtime**: Ships the complete Niubash 1.5.7 runtime, verified and materialized to `%LOCALAPPDATA%\dsh-niu-shell` on first activation, with a `%TEMP%\dsh-niu-shell` fallback.
- **执行与输出 / Execution and output**: 每次调用使用独立的 `niu.exe -c` 进程，支持 `workdir`、`timeoutMs`、`run_in_background` 与超时转后台；输出按 UTF-8 解码，内存保留尾部 64000 字节，溢出时写入完整 spill 文件（每流上限 64 MiB）；取消与超时通过 `taskkill /F /T /PID` 终止进程树。
- **Execution and output**: Each call uses a fresh `niu.exe -c` process with `workdir`, `timeoutMs`, `run_in_background`, and timeout promotion. Output is UTF-8; the last 64000 bytes stay in memory and overflow spills the full stream (64 MiB cap per stream). Cancellation and timeouts kill the process tree via `taskkill /F /T /PID`.
- **沙箱与宿主集成 / Sandbox and host integration**: 接入宿主沙箱与升级审批；`jobs` 服务存在时后台任务由 `job_output` 与 `job_kill` 管理。
- **Sandbox and host integration**: Integrates the host sandbox and escalation approval; background jobs are managed with `job_output` and `job_kill` when the `jobs` service is present.

---

### Features

- add bundled niu runtime and payload materializer ([b3f9cab](https://github.com/yangxu52/dsh-niu-shell/commit/b3f9cabbc233e9ba276f0ea0e0ace8d9c3928e59))
- add niu process execution layer ([a94241c](https://github.com/yangxu52/dsh-niu-shell/commit/a94241ce427d0d369ce257dcb07ec0af4727b182))
- add niu tool with sandbox and jobs integration ([b35a5e2](https://github.com/yangxu52/dsh-niu-shell/commit/b35a5e26da0b492c9e73b37ee74fa8de172bdf18))

### Documentation

- document niu usage and verification ([665c560](https://github.com/yangxu52/dsh-niu-shell/commit/665c5608f81bf2fb837d69b45ef51513511f1133))

### Miscellaneous Chores

- initialize repository ([d12fff3](https://github.com/yangxu52/dsh-niu-shell/commit/d12fff3b8ef0b14b8f8a052fb49a9cee6772c49d))
- scaffold dsh-niu-shell package ([42e10d7](https://github.com/yangxu52/dsh-niu-shell/commit/42e10d7eadb05a3b4c83e79c9d220e7779e5c55d))

### Tests

- retry Windows temp cleanup after process exit ([b02c71d](https://github.com/yangxu52/dsh-niu-shell/commit/b02c71d8c8753bf44ac5e0074d3dedb28878750a))
