# dsh-niu-shell

[![Windows Support][windows-badge]][windows-link]
[![DSH Compatibility][dsh-badge]][dsh-link]
[![License][license-badge]][license-link]
[![NPM Version][npm-badge]][npm-link]

> 为 DeepSeek Harness（DSH）提供 Windows x64 平台原生的 `niu` Bash 执行工具。命令由随包内置的 [Niubash](https://unixwin.dev)（GNU Bash 5.3，Windows 原生实现，无 MSYS 模拟层）直接执行，与 DSH 内置 `pwsh` 工具并行可用。

## ✨ 核心特性

- **原生 Bash 环境**：基于 Niubash 的 Windows 原生 Bash 5.3，不依赖 WSL、Git Bash、MSYS2 或 Cygwin，无需额外安装运行时
- **进程级隔离**：每次调用启动独立 `niu.exe -c` 进程，命令作为单 argv 元素直接传入，不经过 `cmd /c`、PowerShell 外层拼接
- **沙箱权限控制**：与内置 `pwsh` 一致的 Windows ACL 沙箱，支持 workspace-write / read-only / danger-full-access 多级权限
- **后台任务体系**：支持前台同步执行、后台异步任务，前台超时可自动转后台继续运行
- **输出落盘机制**：大输出自动写入 spill 临时文件，内存仅保留尾部片段，避免日志溢出
- **完整生命周期管理**：支持进程树强制终止、超时控制、资源清理与运行时缓存复用

## 兼容性

- 系统：仅支持 `Windows x64`
- DSH 版本：`>=0.3.0-rc.1` 且 `<=0.4.0`（已在 `0.3.0-rc.2` 上完成验证）

## 🚀 快速开始

### 安装

#### 命令行安装

在 DSH 终端执行：

```
plugin_manager install_bundle target=dsh-niu-shell
```

#### 界面安装

进入 DSH **Plugins** 页面，点击 **Add plugin**，输入 `dsh-niu-shell` 完成安装。

### 首次使用

插件激活后，工具列表将出现 `niu`，Agent 可通过该工具执行 Bash 命令。调用示例：

```
niu:
  description: List workspace files
  command: ls -la ./src
  workdir: ./workspace
  timeoutMs: 30000
```

运行时日志将标注当前使用的运行时路径：

```
niu: using bundled runtime at C:\Users\<user>\AppData\Local\dsh-niu-shell\runtimes\<version>-<manifest-sha-prefix>\niu.exe (niu <version>)
```

> **说明**：每次调用为独立进程，`cd`、环境变量、函数定义不跨调用保留；工作目录通过 `workdir` 参数指定。

## ⚙️ 配置说明

以下配置项可在 DSH 插件配置中设置，**所有字段均可省略**，未配置时使用默认值。

| 字段                    | 默认值     | 说明                                                                                                        |
| ----------------------- | ---------- | ----------------------------------------------------------------------------------------------------------- |
| `runtimePath`           | `''`       | 显式指定 `niu.exe` 绝对路径；非空时为权威值，路径无效时注册错误占位工具，不回退到内置运行时，不展开环境变量 |
| `defaultTimeoutMs`      | `120000`   | 前台调用默认超时时间（毫秒）                                                                                |
| `maxTimeoutMs`          | `600000`   | 单次调用 `timeoutMs` 参数的上限                                                                             |
| `outputTailBytes`       | `64000`    | 每个输出流在内存中保留的尾部字节数                                                                          |
| `outputSpillBytes`      | `67108864` | 每个输出流 spill 临时文件的大小上限（64 MiB）                                                               |
| `terminateGraceMs`      | `3000`     | 终止进程树后的宽限期与管道排空时间                                                                          |
| `enableRunInBackground` | `true`     | 当环境存在 jobs 服务时，启用 `run_in_background` 参数                                                       |
| `promoteOnTimeout`      | `true`     | 前台超时且 jobs 可用时自动转入后台继续运行；设为 `false` 时直接终止进程树                                   |
| `promptGuidance`        | `true`     | 向 Agent 注入优先使用 `niu` 执行 Bash 类任务的提示段                                                        |

## 🛠️ 工具行为详解

### 调用参数

| 参数                  | 类型    | 必填     | 说明                                                                                                                        |
| --------------------- | ------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `description`         | string  | 是       | 动作说明（建议 5–10 词），用于工具卡片与后台任务标签                                                                        |
| `command`             | string  | 是       | Bash 命令文本，上限 32000 字符；Windows 命令行总上限 32767 字符，沙箱包装会占用部分配额                                     |
| `workdir`             | string  | 否       | 工作目录；相对路径按会话 cwd 解析，省略时使用会话 cwd                                                                       |
| `timeoutMs`           | number  | 否       | 超时时间（毫秒），正整数；省略时使用 `defaultTimeoutMs`，超过 `maxTimeoutMs` 时取上限；超时后行为由 `promoteOnTimeout` 决定 |
| `run_in_background`   | boolean | 否       | 仅 `enableRunInBackground` 为真且存在 jobs 服务时可用；立即返回 job id，不设超时                                            |
| `sandbox_permissions` | string  | 否       | 仅宿主支持沙箱升级时可用；请求更宽权限模式需配合 `justification` 并经宿主审批                                               |
| `justification`       | string  | 条件必填 | 与 `sandbox_permissions` 配合使用；请求更宽沙箱模式时必填，用于说明命令需要更高权限的理由                                   |

### 返回结果与输出格式

结构化结果分为三种类型：

- **前台执行**：`{ kind: 'foreground', cwd, exitCode, signal, timedOut, aborted, stopped?, timeoutMs, stdout, stderr, sandbox? }`
- **后台执行**：`{ kind: 'background', jobId, cwd }`
- **超时转后台**：`{ kind: 'promoted', jobId, cwd, timeoutMs, output }`

#### 输出流格式

`stdout` 与 `stderr` 均为 `{ text, truncated, spillPath? }` 结构，统一以 UTF-8 解码，与 Windows 控制台代码页无关：

- `truncated: true` 表示内存保留的尾部内容已被截断
- `spillPath` 指向该输出流的 spill 临时文件：从流开头写入，最多 `outputSpillBytes` 字节，超出部分不写入

模型可见标记与内置 `pwsh` 工具保持一致：

- `[exit code: N]` —— 仅非零退出时显示
- `[stderr]` —— 标准错误输出段
- `[output truncated; full output: <path>]` —— 输出截断提示
- `[timed out after Nms]` —— 前台超时标记
- `[stopped: <reason>]` —— 手动停止标记
- `[killed by signal: <signal>]` —— 信号终止标记
- `[sandbox: ...]` —— 沙箱权限提示
- `[still running after Nms; moved to background job <id>]` —— 超时转后台提示

> 非零退出码属于正常执行结果，不视为工具错误。

### 前台与后台行为

- 存在 jobs 服务时：
  - `run_in_background: true` 立即返回 job ID，无超时限制
  - `promoteOnTimeout: true`（默认）时，前台命令从启动起即纳入 job 管理，超时后继续运行，可通过 `job_output` 读取、`job_kill` 终止
- 不存在 jobs 服务时：
  - 超时直接终止整个进程树
  - 不提供 `run_in_background` 参数

### 终止与取消

取消（abort）与超时终止通过 `taskkill /F /T /PID` 终止整个进程树；`taskkill` 不可用时回退到 `child.kill()`。
`terminateGraceMs`（默认 3000ms）到期后强制结算资源，终止后清理 jobs 记录；被取消的调用抛出 `AbortError`，不返回成功结果。

## 📦 运行时机制

### 运行时来源优先级

运行时按以下顺序解析，命中即停止：

1. **显式配置**：非空的 `runtimePath`，必须指向已存在的 `niu.exe`；路径无效时注册错误占位工具，不回退内置运行时
2. **内置运行时**：随包附带的 niu 发行版，位于 `vendor/niu/<version>/`，由 `manifest.json` 与内容寻址 blob 组成

### 内置运行时物化逻辑

npm 安装无法保留硬链接，因此包内以 manifest + blob 形式存储运行时。插件激活时按 manifest 校验 blob（大小与 SHA-256），完成物化：

- 优先使用 `fs.linkSync` 创建硬链接，文件系统不支持时复制文件
- 为可执行文件与别名建立硬链接或复制，写入 `.ready` 标记后原子移动到目标目录
- 主目录：`%LOCALAPPDATA%\dsh-niu-shell\runtimes\<version>-<manifestSha256 前 16 位>\`
- 备选目录：`%TEMP%\dsh-niu-shell\runtimes\<version>-<manifestSha256 前 16 位>\`（LOCALAPPDATA 不可用时）

物化目录包含 `niu.exe`、`winuxcmd`、`niugit`、许可证等完整发行树。

- 首次激活执行一次校验与物化；同一卷使用硬链接，跨卷或不支持硬链接时复制（约 68 MB）
- 解析过程不检查 PATH、环境变量、系统已安装的 Git Bash / WSL
- 运行时不可用时，插件注册错误占位工具，提示段改为建议使用 `pwsh`

## 🔒 沙箱与权限审批

- 每次调用通过 `ctx.get('sandboxPolicy')` 解析当前会话策略；受限模式下，`niu.exe -c <command>` 的 argv 经 `ctx.get('sandbox').confine(...)` 包装
- 使用与内置 `pwsh` 相同的 DSH 原生 Windows ACL 沙箱接缝
  - `workspace-write`：允许写入工作区与私有临时目录，禁止工作区外写入；拒绝时返回 `denied` 事实与 `[sandbox: file access denied under workspace-write mode]` 标记
  - `read-only`：禁止写入工作区
  - Windows 平台沙箱执行强度为 `partial`：仅限制写入，不限制读取与网络访问
  - `danger-full-access`：不包装命令，不限制写盘；该模式下的行为不代表受限沙箱表现
- **Fail-Closed 原则**：组合中存在 sandbox 服务但无法解析策略，或受限策略缺少 sandbox 服务/helper 时，直接抛出错误，不执行未受限命令
- 权限升级请求：
  - 请求与当前模式相同的权限，不触发审批
  - 请求更宽权限模式必须提供 `justification`，并经 `ctx.approval` 审批；审批被拒绝则不执行命令
- 审批辅助逻辑与标记文案由宿主 `@deepseek-ai/dsh-sandbox` 提供，插件不自定义策略
- 结果中 `sandbox` 字段结构：`{ mode, denied, enforcement?, runnerFailed? }`

## ⚠️ 已知限制

- 仅支持 Windows x64 平台，其他系统不注册工具；不提供 WSL、Git Bash、MSYS 或 PATH 中 niu 的回退方案
- 不支持交互式 PTY、全屏 TUI、`ssh -t` 等交互场景
- `niu -c` 模式不加载 rc 文件与插件；需要初始化环境时，需在命令中显式 `source` 或设置 `NIU_ENV`
- `command` 长度上限约 32000 字符，沙箱包装后可用长度更短；长脚本建议先写入文件再执行
- 内存仅保留每个输出流的尾部内容；超出 `outputSpillBytes` 的部分不会写入 spill 文件
- spill 文件位于系统临时目录，前缀为 `dsh-niu-shell-`，区分 stdout 与 stderr；调用结束后保留，需手动清理
- 进程终止依赖系统 `taskkill`；若其不可用或被策略禁止，回退的 `child.kill()` 可能无法终止全部孙进程
- niu 路径语义与原生 Windows 程序存在差异：bash 内 `pwd` 返回 `/c/...` 格式，原生子进程收到 `C:\...` 格式；跨工具传递 `/tmp/...` 路径时需先通过 `cygpath -w` 转换，或使用 `$TEMP` 变量
- 运行时缓存不随插件卸载自动删除（硬链接可能与包内 payload 共用数据块），需手动清理

## 🧩 插件管理

### 禁用插件

禁用后工具注册、提示段与调用能力随插件释放，运行时缓存与 spill 文件保留，重新启用后可复用：

```
plugin_manager set_bundle target=dsh-niu-shell enabled=false
```

也可在 DSH Plugins 页面手动禁用。

### 卸载插件

```
plugin_manager remove_bundle target=dsh-niu-shell
```

卸载后重启 DSH 生效；本地源码目录不会被自动删除。

### 清理缓存

先确认 DSH 已完全退出且无 niu 进程在运行，再执行：

```
Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA 'dsh-niu-shell')
```

若运行时物化在备选目录，同时清理：

```
Remove-Item -Recurse -Force (Join-Path $env:TEMP 'dsh-niu-shell')
```

> 插件卸载通过官方插件管理命令完成，不建议直接编辑 profile 的 `package.json` 或 `cordis.patch.yml`。

## 👨‍💻 开发与测试

开发环境要求：

- Node.js：`^24.22.3 || >=26.13.1`
- pnpm：`12.26.0`

常用命令：

```
pnpm install          # 安装依赖
pnpm run build        # 构建项目
pnpm run typecheck    # 类型检查
pnpm test             # 运行单元测试（依次执行 build、typecheck、Vitest）
$env:DSH_NIU_IT = '1'; pnpm test  # 运行集成测试（使用真实 niu.exe）
pnpm run lint         # 代码检查
pnpm run format:check # 格式检查
pnpm pack             # 打包插件
```

## ❓ 常见问题 FAQ

### Q1：dsh-niu-shell 和 WSL / Git Bash / MSYS2 有什么区别？

A：核心区别在于**原生实现与无依赖**：

- Niubash 是 Windows 原生的 Bash 5.3 实现，没有 MSYS/Cygwin 模拟层，也不需要 WSL 虚拟机环境
- 不经过 WSL 或 MSYS/Cygwin 兼容层，直接使用 Windows 原生路径与进程语义
- 插件内置完整运行时，不依赖系统已安装的任何 Bash 环境，开箱即用

### Q2：可以使用系统已安装的 Niubash 吗？

A：可以。通过配置项 `runtimePath` 显式指定 `niu.exe` 的绝对路径即可。

> 注意：显式指定后，插件将直接使用该路径，**不会回退到内置运行时**；若路径无效，插件会注册错误占位工具。

### Q3：命令输出内容很大怎么办？

A：插件内置输出落盘机制：

- 内存默认仅保留每个流最后 64KB 内容（可通过 `outputTailBytes` 调整）
- 输出超过内存尾部阈值时，spill 临时文件会从流开头保存内容（默认上限 64MB，可通过 `outputSpillBytes` 调整；超出部分不写入）
- 输出截断时会返回 `[output truncated; full output: <path>]` 提示，可通过该路径查看已写入的 spill 文件
- 超大型输出建议直接在命令中重定向到文件

### Q4：如何申请更宽的沙箱权限？

A：调用时传入 `sandbox_permissions` 和 `justification` 参数：

- `sandbox_permissions` 指定目标权限模式
- `justification` 说明需要更高权限的理由
- 宿主会触发审批流程，审批通过后才会执行命令
- 若请求的权限与当前模式相同，不会触发审批

### Q5：插件卸载后，运行时缓存会自动删除吗？

A：不会自动删除。

- 卸载流程只移除插件包，不会自动删除缓存目录
- 运行时缓存使用硬链接与包内 payload 共享数据块；删除缓存中的文件不会损坏包内 payload
- 如需彻底清理，请参考「清理缓存」章节的命令手动执行
- 保留缓存的好处是重新安装插件时无需再次物化运行时，启用更快

### Q6：支持交互式命令或 TUI 程序吗？

A：不支持。

- 每次调用为一次性进程执行，不提供交互式 PTY 终端
- 无法运行 `vim`、`htop`、`ssh -t` 等需要全屏终端交互的程序
- 如需交互能力，请使用 DSH 内置的终端工具或 PowerShell 交互模式

### Q7：多次调用之间，cd 和环境变量会保留吗？

A：不会保留。

- 每次 `niu` 调用都会启动一个全新的独立进程
- `cd` 命令、环境变量、函数定义仅在单次调用内有效
- 如需持久化工作目录，请通过 `workdir` 参数指定
- 如需统一环境变量，请在每次命令开头显式 `source` 配置文件或设置变量

### Q8：前台命令超时后会怎么样？

A：取决于 `promoteOnTimeout` 配置：

- `true`（默认）：自动转入后台继续运行，返回 job ID，可后续通过 `job_output` 查看结果
- `false`：立即终止整个进程树，返回带 `timedOut: true` 的前台结果，显示 `[timed out after Nms]` 标记（不是工具错误）
- 仅当环境存在 jobs 服务时，才支持超时转后台功能

## 📄 许可证

[Apache License 2.0](./LICENSE)

> 内置 Niubash 发行物的许可证与归属文件随 payload 分发，物化后位于运行时目录的 `LICENSE` 与 `licenses/` 目录下。

[windows-badge]: https://img.shields.io/badge/platform-Windows%20x64-0078D4?logo=windows&logoColor=white
[windows-link]: #兼容性
[dsh-badge]: https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.1%20%3C%3D0.4.0-4B8BBE
[dsh-link]: #兼容性
[license-badge]: https://img.shields.io/badge/license-Apache--2.0-blue
[license-link]: ./LICENSE
[npm-badge]: https://img.shields.io/npm/v/dsh-niu-shell
[npm-link]: https://www.npmjs.com/package/dsh-niu-shell
