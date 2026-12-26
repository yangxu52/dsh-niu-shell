# Changelog

## [0.3.2](https://github.com/yangxu52/dsh-niu-shell/compare/dsh-niu-shell@0.3.1...dsh-niu-shell@0.3.2) (2026-12-26)

**更新重点 Highlight**

本版本修复短前台 niu 命令被显示为后台任务的问题；现在只有到达超时且仍在运行的命令才会转入后台，短命令保持前台执行。

This release fixes short foreground niu commands appearing as background jobs; only commands still running at timeout are promoted, while quick commands stay in the foreground.

- **前台任务显示 / Foreground jobs**: 短前台命令不再注册为后台任务，超时仍在运行的命令才会转入后台。
- **Foreground jobs**: Short foreground commands are no longer registered as background jobs; only commands still running at timeout are promoted.

---

### Bug Fixes

- avoid registering short foreground niu commands as jobs ([234c2fa](https://github.com/yangxu52/dsh-niu-shell/commit/234c2fad1dfffdeb7d82231998c2d0c66a83544e))

### Miscellaneous Chores

- move the plugin package to packages/dsh-niu-shell ([6654b77](https://github.com/yangxu52/dsh-niu-shell/commit/6654b77cec19544475263cfb93e752ff2c8e08c5))

## [0.3.1](https://github.com/yangxu52/dsh-niu-shell/compare/v0.3.0...v0.3.1) (2026-12-25)

**更新重点 Highlight**

本版本修复配置页在手动切换到低于推荐版本的已安装版本后，误显示推荐版本自动安装进度的问题；现在仅在实际缺少运行时或安装任务进行中时显示进度。

This release fixes the settings page showing false automatic-install progress after switching to an installed version older than the recommended one; progress now appears only when no runtime is installed or an installation is actually running.

- **更新状态 / Update status**: 手动选择较旧版本后不再误报「正在更新推荐版本」；实际有安装任务时仍显示进度，有可用更新时仍可确认更新。
- **Update status**: Selecting an older installed version no longer shows false "updating to recommended version" progress; real install jobs still show progress and available updates can still be confirmed.

---

### Bug Fixes

- stop false auto-install progress for older versions ([9779d13](https://github.com/yangxu52/dsh-niu-shell/commit/9779d13459f48cfbac9c0e67353f4ccc10a7c1b5))

## [0.3.0](https://github.com/yangxu52/dsh-niu-shell/compare/v0.2.2...v0.3.0) (2026-12-25)

**更新重点 Highlight**

本版本将 niu 运行时改为由插件按需下载和管理：不再随插件包分发，首次加载时自动安装推荐版本，之后可在配置页检查更新、切换或删除已安装版本，也可以指定已有的 `niu.exe`。升级后首次使用需要联网下载运行时。

This release moves the niu runtime to plugin-managed downloads: it is no longer bundled with the plugin, is installed automatically on first load, and can be checked for updates, switched, or deleted from the settings page; an existing `niu.exe` can also be specified. An internet connection is required for the first runtime installation after upgrading.

- **运行时按需管理 / Managed runtime**: 插件不再内置运行时；首次加载自动下载并校验推荐版本，更新由用户确认，已安装版本保留到你手动删除。
- **Managed runtime**: The plugin no longer bundles a runtime; the recommended version is downloaded and verified automatically on first load, updates require your confirmation, and installed versions stay until you delete them manually.
- **运行时配置 / Runtime settings**: 配置页提供当前版本、版本选择、检查与确认更新、下载源和自定义 `niu.exe` 路径；切换或删除版本后即时生效。
- **Runtime settings**: The settings page provides the current version, version selection, check and confirm update, download source, and a custom `niu.exe` path; version switches and deletions take effect immediately.
- **升级提示 / Upgrade note**: 升级后首次使用需要联网下载运行时；自动安装不可用时，可切换下载源或填写已有的 `niu.exe` 路径。
- **Upgrade note**: The first use after upgrading requires internet access to download the runtime; if automatic installation is unavailable, switch the download source or specify an existing `niu.exe` path.

---

### ⚠ BREAKING CHANGES

- **replace bundled niu payload with managed runtime**

### Features

- replace bundled niu payload with managed runtime ([42b518d](https://github.com/yangxu52/dsh-niu-shell/commit/42b518dc9e2ba179270eaef3596d5ca78191d014))
- redesign runtime configuration UI ([85a83b4](https://github.com/yangxu52/dsh-niu-shell/commit/85a83b4e8ad254e8a4e46928aefbd94e99d7f150))

### Documentation

- rewrite runtime and configuration documentation ([cdf5610](https://github.com/yangxu52/dsh-niu-shell/commit/cdf5610ecea439d59ca462e2e7f7aeb0aa37490d))

### Miscellaneous Chores

- bump [@deepseek-ai](https://github.com/deepseek-ai) dependencies to 0.3.0-rc.5 ([a99c029](https://github.com/yangxu52/dsh-niu-shell/commit/a99c0291438a8dcebe35869749d003e3fee00c18))
- restrict DSH compatibility to 0.3x, 0.4.x ([4d1542c](https://github.com/yangxu52/dsh-niu-shell/commit/4d1542ce014a96c476dfd4f69b4129de452abdd0))
- update non-major dependencies ([e8ce01b](https://github.com/yangxu52/dsh-niu-shell/commit/e8ce01b2e4cca8054eeff8435eb63fd6cbfa5781))

## [0.2.2](https://github.com/yangxu52/dsh-niu-shell/compare/v0.2.1...v0.2.2) (2026-12-24)

**更新重点 Highlight**

本版本为 dsh-niu-shell 增加插件配置页面：可在 DSH 的 Plugins → dsh-niu-shell 详情页直接编辑全部配置项，保存后即时生效，无需重载插件。

This release adds a plugin configuration page for dsh-niu-shell: edit every setting directly from Plugins → dsh-niu-shell in DSH, with changes taking effect immediately without reloading the plugin.

- **配置页面 / Configuration page**: 在插件详情页直接编辑全部配置项，按运行时、超时与后台任务、输出与终止、提示词分组展示，支持默认值提示与恢复默认。
- **Configuration page**: Edit all settings directly in the plugin detail page, grouped into Runtime, Timeouts and background jobs, Output and termination, and Prompt, with default hints and reset-to-default.
- **校验与即时生效 / Validation and live updates**: 保存后即时生效，无需重载插件；越界值和不合法组合会被校验拦截。
- **Validation and live updates**: Changes take effect immediately without reloading the plugin; out-of-range values and invalid combinations are rejected by validation.

---

### Features

- add plugin configuration page ([1ed1126](https://github.com/yangxu52/dsh-niu-shell/commit/1ed112625f5a7986c79251f0ff4f5979e78b8b33))
- group the config form and share validation rules ([1467410](https://github.com/yangxu52/dsh-niu-shell/commit/146741003d24cf4d1255e8282246e87e9b4889b2))

### Bug Fixes

- make config fields volatile for settings forms ([78b6709](https://github.com/yangxu52/dsh-niu-shell/commit/78b67097cdba51f0e19411c6d64a97c3d331c4c5))

### Documentation

- add plugin market submission notice and CLI install command ([33883ac](https://github.com/yangxu52/dsh-niu-shell/commit/33883ac3da952fa06e5f164a72166fb88557595f))

## [0.2.1](https://github.com/yangxu52/dsh-niu-shell/compare/v0.2.0...v0.2.1) (2026-12-18)

**更新重点 Highlight**

本版本重写 `niu` 的工具描述与系统提示段：明确每次调用已在会话工作目录（或 `workdir`）启动，避免重复 `cd`，补充 Bash 内建命令、`winuxcmd` applet、Git/ripgrep 及外部 `PATH` 的发现边界，并保留超时、spill、路径与沙箱等执行契约。同时将 DSH 兼容范围收紧到 0.3.x（`>=0.3.0-rc.1 <0.4.0`），开发依赖迁入 pnpm catalog 并升至 0.3.0-rc.3，pnpm 升至 12.29.0。

This release rewrites the `niu` tool description and system prompt section: each call already starts in the session working directory (or `workdir`), redundant leading `cd` is discouraged, and command discovery covers Bash builtins, bundled `winuxcmd` applets, Git/ripgrep, and the external `PATH` boundary. The contract for timeouts, spill output, paths, and sandbox escalation is retained. DSH compatibility is narrowed to the 0.3.x line (`>=0.3.0-rc.1 <0.4.0`), development dependencies move into the pnpm catalog with a 0.3.0-rc.3 bump, and pnpm is upgraded to 12.29.0.

- **提示词与执行契约 / Prompt and execution contract**: 系统提示段只保留带可用性条件的默认 Shell 选择；工具描述统一说明 `workdir`/`cd`、命令发现、输出与 spill、超时、路径与沙箱升级等执行契约。
- **Prompt and execution contract**: The system section keeps only the conditional default-shell choice; the tool description covers `workdir`/`cd`, command discovery, output and spill, timeouts, paths, and sandbox escalation.
- **兼容性与工具链 / Compatibility and toolchain**: DSH 兼容范围收紧为 `>=0.3.0-rc.1 <0.4.0`；`@deepseek-ai/*` 开发依赖迁入 pnpm catalog 并升级到 0.3.0-rc.3（Cordis 4.2.1、Schemastery 3.20.1），pnpm 升至 12.29.0。
- **Compatibility and toolchain**: DSH support is narrowed to `>=0.3.0-rc.1 <0.4.0`; `@deepseek-ai/*` dev dependencies move into the pnpm catalog and upgrade to 0.3.0-rc.3 (Cordis 4.2.1, Schemastery 3.20.1), with pnpm 12.29.0.

---

### Features

- refine niu shell prompt guidance ([a251534](https://github.com/yangxu52/dsh-niu-shell/commit/a251534dbc9e964200dca9be85ad09f5ef92fde0))

### Bug Fixes

- restrict DSH compatibility to 0.3.x prerelease lines ([2e026b7](https://github.com/yangxu52/dsh-niu-shell/commit/2e026b72a6b9d013328178e7f831ec0d7cc669b8))

### Miscellaneous Chores

- bump [@deepseek-ai](https://github.com/deepseek-ai) dependencies to 0.3.0-rc.3 ([9608086](https://github.com/yangxu52/dsh-niu-shell/commit/9608086bca007e66ffcf165e26ded10e23c18a27))
- bump pnpm to 12.29.0 ([5758f07](https://github.com/yangxu52/dsh-niu-shell/commit/5758f071087ea282d7679861c27567e41e4345ea))
- manage [@deepseek-ai](https://github.com/deepseek-ai) dependencies with pnpm catalog ([a25cdbf](https://github.com/yangxu52/dsh-niu-shell/commit/a25cdbfb0093da43c6e4c7d73687cfbea3f89173))

## [0.2.0](https://github.com/yangxu52/dsh-niu-shell/compare/v0.1.1...v0.2.0) (2026-12-16)

**更新重点 Highlight**

本版本不改变工具名与主要参数契约，重点完成执行可靠性加固：强化 `niu` 作为默认 shell 工具的提示词，修正超时、取消与进程树终止语义，收紧后台任务与沙箱审批边界，修正输出 spill 与 UTF-8 解码，并补充真实 jobs registry 集成测试和双轮评审修复。

This release keeps the tool name and main argument contract unchanged and focuses on execution hardening: stronger guidance for using `niu` as the default shell tool, corrected timeout, cancellation and process-tree termination semantics, tighter background-job and sandbox-approval boundaries, accurate spill and UTF-8 output handling, real jobs-registry integration tests, and fixes from two review rounds.

- **命令执行与输出 / Execution and output**: 关闭后台时超时不再转入后台；取消等待受宿主定时器上限约束，清理失败记录 warning，终止宽限期满再次强杀并销毁输出流；spill 达上限时标记为部分前缀，跨读取边界的 UTF-8 字符保持完整，未知退出状态不再显示成功状态；启动错误交由宿主分类为工具错误。
- **Execution and output**: Timeouts no longer promote to background jobs when background execution is disabled; post-abort waits respect the host timer limit, cleanup failures are logged as warnings, and grace expiry forces a second kill and destroys output streams; capped spills are reported as partial prefixes, UTF-8 sequences stay intact across reads, unknown exit status no longer appears successful, and startup failures are classified as tool errors through the host contract.
- **沙箱、后台与生命周期 / Sandbox, jobs and lifecycle**: 升级参数在未广告组合与空白 justification 下被正确拒绝；超时转后台结果保留沙箱拒绝提示；工具注册遵循 LOADING 到 ACTIVE 的生命周期，注册失败回滚，依赖方向恢复为 tool 指向 jobs/sandbox；占位工具与正常工具保持相同参数面与呈现。
- **Sandbox, jobs and lifecycle**: Escalation fields are rejected when unadvertised and blank justifications are validated; promoted results keep sandbox denial notes; tool registration follows the LOADING-to-ACTIVE lifecycle with rollback on registration failure, dependency direction is restored to tool → jobs/sandbox, and the unavailable-runtime tool keeps the same parameters and presentation as the ready tool.

---

### Features

- strengthen niu shell guidance ([8f470e4](https://github.com/yangxu52/dsh-niu-shell/commit/8f470e42739350d54caf873661ee5ba5da7352b0))

### Bug Fixes

- align unavailable tool parameters and presentation ([ec7e8a8](https://github.com/yangxu52/dsh-niu-shell/commit/ec7e8a85a2e5c77a129131d52bdb70f69c81634a))
- bound timer settings and validate cross-field config limits ([18b0709](https://github.com/yangxu52/dsh-niu-shell/commit/18b07097db433e7a83bfea881fe6d87aea110915))
- carry sandbox notes into promoted job results ([291b925](https://github.com/yangxu52/dsh-niu-shell/commit/291b925cb0dcf7370d3e4320f73e89abed37087f))
- classify job outcomes from the recorded exit status ([82fb53c](https://github.com/yangxu52/dsh-niu-shell/commit/82fb53c74b74fe41c5f4cebd1dcf6dd04d34f999))
- classify startup errors and bound abort cleanup ([87edd78](https://github.com/yangxu52/dsh-niu-shell/commit/87edd788f3ca45e2a24aa7567c2b90e0a68e588f))
- classify unadvertised argument errors as tool argument errors ([14d1f34](https://github.com/yangxu52/dsh-niu-shell/commit/14d1f343c38e3a6e37742a5e6b46bb2aff68f403))
- disable timeout promotion when background execution is disabled ([69e35b3](https://github.com/yangxu52/dsh-niu-shell/commit/69e35b3f8a540e780108b9ce9e2bdf1bd9578fa1))
- harden abort cleanup, escalation validation and running-job output ([3566445](https://github.com/yangxu52/dsh-niu-shell/commit/3566445e23d58ce31ccc658c848016fe650a3122))
- harden tree termination and grace cleanup ([f27735c](https://github.com/yangxu52/dsh-niu-shell/commit/f27735c5d7d69b9e07fa3e998d2a0afd39019537))
- keep split UTF-8 sequences intact across reads ([ae8d119](https://github.com/yangxu52/dsh-niu-shell/commit/ae8d1197aea08bbd5fc58f912930ec268d199a92))
- make tool registration follow the fiber lifecycle ([a7c1c81](https://github.com/yangxu52/dsh-niu-shell/commit/a7c1c8134fff3caf642099fa9be047956fe99fd2))
- preserve the ABORTED code on cancelled tool calls ([5b87dd9](https://github.com/yangxu52/dsh-niu-shell/commit/5b87dd9b0f436fcba437df8ff76346b6da531889))
- remove partial spill files after write failures ([bdb6170](https://github.com/yangxu52/dsh-niu-shell/commit/bdb6170771e29185e876a89aa327bd446e55a94c))
- report capped spills as partial output ([1a68f52](https://github.com/yangxu52/dsh-niu-shell/commit/1a68f52c9ebc8b75ceb793c8bbf720dcc4de289a))
- report unknown exit status without a success pill ([9b8041c](https://github.com/yangxu52/dsh-niu-shell/commit/9b8041c88862a4fdc3400a093aed7fd93983b4b8))
- unify shell guidance and honor promptGuidance everywhere ([59be412](https://github.com/yangxu52/dsh-niu-shell/commit/59be412ed37eef973e11649d4a8752947e0eab45))

### Documentation

- add architecture overview ([71aa0c1](https://github.com/yangxu52/dsh-niu-shell/commit/71aa0c1b77c43dc889a1003f22042413d6b62ca6))
- align README and architecture with the hardened behavior ([2a7d623](https://github.com/yangxu52/dsh-niu-shell/commit/2a7d623d09ebdc333f5a41de4f9e19cd8e9386d7))

### Code Refactoring

- derive configuration defaults from a single field table ([f6c4637](https://github.com/yangxu52/dsh-niu-shell/commit/f6c4637cc3c9732576c1ac47b17f5b96aa48f2d7))
- restore tool to jobs and sandbox dependency direction ([de0e6b2](https://github.com/yangxu52/dsh-niu-shell/commit/de0e6b23ad3776f07917018b7d68ec4843c300a4))
- tighten result, sandbox helper and process types ([137a574](https://github.com/yangxu52/dsh-niu-shell/commit/137a5742c55219e61f76f581b4dbbf7ca2566549))

### Tests

- cover tool definitions, real job registry and runtime edge cases ([fd01ff3](https://github.com/yangxu52/dsh-niu-shell/commit/fd01ff3a822c237007ec060e8d55204f7e98ed35))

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
