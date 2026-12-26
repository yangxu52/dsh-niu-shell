# dsh-niu-shell

[![Windows Support][windows-badge]][windows-link]
[![DSH Compatibility][dsh-badge]][dsh-link]
[![License][license-badge]][license-link]
[![NPM Version][npm-badge]][npm-link]

> 为 DeepSeek Harness（DSH）提供 Windows x64 平台原生的 `niu` Bash 执行工具。命令由 [Niubash](https://unixwin.dev)（GNU Bash 5.3，Windows 原生实现，无 MSYS 模拟层）提供，与 DSH 内置 `pwsh` 工具并行可用。首次加载插件会自动安装运行时，之后可在配置页检查更新、管理版本，或指定已有的 `niu.exe`。

## ✨ 特性

- **原生 Bash**：不依赖 WSL、Git Bash、MSYS2 或 Cygwin，无需预先安装 Bash；内置 Bash builtins、`winuxcmd` applets 及 Git、ripgrep。
- **运行时开箱即用**：首次加载自动下载并安装经过校验的内置运行时；之后可检查并确认更新、切换或删除已有版本。
- **进程隔离**：每次调用启动独立的 `niu.exe -c` 进程，命令作为单个参数传入，不经过 `cmd /c` 或 PowerShell 拼接。
- **沙箱兼容**：沿用 DSH 为内置 `pwsh` 提供的 Windows ACL 沙箱和权限升级审批。
- **后台任务**：支持前台执行、后台执行，以及前台超时后转入后台继续运行。
- **输出管理**：每个输出流在内存中保留尾部内容；大输出自动写入 spill 临时文件，避免占用内存。
- **配置页面**：在 DSH 插件详情页编辑全部配置项，保存后即时生效，无需重载插件。

## 兼容性

- 系统：仅支持 `Windows x64`
- DSH：`>=0.3.0-rc.1` 且 `<0.4.0`

## 🚀 安装与首次使用

在终端执行：

```sh
dsh plugin --profile web add dsh-niu-shell
```

也可以进入 DSH 的 **Plugins** 页面，点击 **Add plugin** 并输入 `dsh-niu-shell`。安装到其他 profile 时，替换 `--profile` 的值。

插件激活后会在后台准备内置运行时；完成后工具列表出现 `niu`，即可执行 Bash 命令：

```yaml
niu:
  description: List workspace files
  command: ls -la ./src
  workdir: ./workspace
  timeoutMs: 30000
```

> 每次调用都是独立进程；`cd`、环境变量和 shell 函数不会跨调用保留。工作目录通过 `workdir` 指定。

## ⚙️ 配置

在 **Plugins → dsh-niu-shell** 详情页中编辑。配置分为四组：**运行时配置**、**超时与后台任务**、**输出与终止**、**提示词**。所有字段均可省略，未配置时使用默认值；也可以直接在 profile 的 `cordis.patch.yml` 中配置。保存后无需重载插件。

### 运行时配置

- **当前版本**：显示当前生效的内置或自定义版本；未安装内置版本时显示「未安装」。自定义路径不可运行或无法确认版本时会显示对应状态。
- **版本选择**：下拉列出已安装的内置版本，选择后点击「保存」切换；当前版本不能删除，其他版本可删除。低于推荐版本会显示警告。
- **版本更新**：右侧选择下载源（官方源 GitHub 或经 gh-proxy 的镜像源）并操作；左侧显示状态。检查更新只查询，不会自动下载；发现新版本后点击「确认更新」才会下载并安装。更新期间按钮保持原位并禁用。
- **自定义 Niubash 路径**：填写 `niu.exe` **文件的完整路径**（不是所在目录）；留空使用内置运行时。该行沿用底部保存按钮，不单独保存。

### 配置项

| 字段                    | 默认值     | 说明                                                                                        |
| ----------------------- | ---------- | ------------------------------------------------------------------------------------------- |
| `runtimePath`           | `''`       | 自定义 `niu.exe` 完整路径；非空时优先于内置运行时，无效时不回退内置运行时，不展开环境变量   |
| `defaultTimeoutMs`      | `120000`   | 前台调用默认超时（毫秒）                                                                    |
| `maxTimeoutMs`          | `600000`   | 单次前台调用 `timeoutMs` 的上限；不影响后台任务运行时长                                     |
| `outputTailBytes`       | `64000`    | 每个输出流在内存中保留的尾部字节数                                                          |
| `outputSpillBytes`      | `67108864` | 每个输出流 spill 临时文件的大小上限（64 MiB）                                               |
| `terminateGraceMs`      | `3000`     | 终止进程树后的宽限期；到期再次强杀并销毁输出流                                              |
| `enableRunInBackground` | `true`     | jobs 服务可用时，启用 `run_in_background` 参数                                              |
| `promoteOnTimeout`      | `true`     | 后台执行可用时，前台超时后转入后台继续运行；设为 `false` 时超时终止整个进程树               |
| `promptGuidance`        | `true`     | 向 Agent 注入优先使用 `niu` 的系统提示；设为 `false` 时不注入任何相关提示（包括不可用提示） |

校验规则：计时字段为 `0..2147483647` 的整数（`defaultTimeoutMs`、`maxTimeoutMs` 至少为 1）；字节字段为正整数且不超过 `Number.MAX_SAFE_INTEGER`；同时要求 `defaultTimeoutMs <= maxTimeoutMs` 且 `outputSpillBytes >= outputTailBytes`。表单与 Host 使用同一套校验，非法值会被拒绝。

## 📦 运行时管理

运行时来源按以下优先级解析：

1. `runtimePath` 指定的 `niu.exe`；
2. 插件管理的内置运行时（位于 `%LOCALAPPDATA%\dsh-niu-shell\`）；
3. 两者都不可用时注册错误占位工具，并建议改用 `pwsh`。

插件不探测 `PATH`、系统已安装的 Niubash、Git Bash 或 WSL。

- **自动安装**：缺少内置运行时或当前内置版本低于推荐版本时，插件在后台下载并安装经过校验的推荐版本；失败会重试。自定义路径仍优先使用。升级不会自动发生，必须由用户确认。
- **下载源**：`官方源 · github` 直接访问 GitHub；`镜像源 · gh-proxy` 经 `https://gh-proxy.com/` 访问 GitHub。优先使用所选源，失败自动尝试另一源；选择保存在用户目录。
- **检查与更新**：检查更新只查询最新版本并记录提示。确认更新会下载并校验归档，解压并通过必要文件和自检后切换版本；目标版本已安装且有效时只切换，不重复下载；不会自作主张降级。更新成功后旧版本仍保留。
- **版本切换与删除**：只切换已安装且有效的版本；当前生效版本不能删除，其他版本可在下拉菜单中删除。安装、更新、切换或删除期间，其他变更操作会被拒绝。
- **自定义路径**：非空时优先使用该 `niu.exe`；内置运行时仍可管理并会继续自动安装，清空自定义路径后内置版本接管。自定义路径只显示能否运行及可识别的版本，不参与内置版本列表和更新。

## 🛠️ 工具行为

### 参数

| 参数                  | 类型    | 必填     | 说明                                                                            |
| --------------------- | ------- | -------- | ------------------------------------------------------------------------------- |
| `description`         | string  | 是       | 动作说明，用于工具卡片与后台任务标签                                            |
| `command`             | string  | 是       | 要执行的 Bash 命令，约 32000 字符上限；沙箱包装会占用部分 Windows 命令行配额    |
| `workdir`             | string  | 否       | 工作目录；相对路径按会话 cwd 解析，省略时使用会话 cwd                           |
| `timeoutMs`           | number  | 否       | 前台超时（毫秒）；实际值为 `min(timeoutMs ?? defaultTimeoutMs, maxTimeoutMs)`   |
| `run_in_background`   | boolean | 否       | 后台执行并立即返回 job id；需启用后台执行且存在 jobs 服务                       |
| `sandbox_permissions` | string  | 否       | 仅在宿主支持沙箱升级时可用；请求更高权限时需同时提供 `justification` 并通过审批 |
| `justification`       | string  | 条件必填 | 请求更高沙箱权限时的理由                                                        |

### 结果与超时

- 结果为前台执行、后台任务或超时转后台任务。非零退出码属于正常结果，不是工具错误。
- `stdout` / `stderr` 以 UTF-8 解码；内存只保留每个流的尾部，超出部分写入 spill 文件。达到 `outputSpillBytes` 上限后文件只保存前缀，并标记 `spillTruncated`。
- 后台任务不设超时，可通过 `job_output`、`job_kill` 管理。
- 前台调用可受 `timeoutMs` / `defaultTimeoutMs` / `maxTimeoutMs` 约束；后台执行不可用时，超时会终止整个进程树；`promoteOnTimeout` 可控制可用时是终止还是转入后台。
- 超时、取消和终止会尝试结束整个进程树；受 `terminateGraceMs` 约束。

### 沙箱

受限模式下，命令沿用 DSH 原生 Windows ACL 沙箱（`read-only`、`workspace-write` 等）。写入范围外内容会被拒绝并返回沙箱提示；受限模式不限制读取与网络。需要更高权限时按宿主规则申请并审批；无法确定策略时不会以未受限方式执行。

## ⚠️ 限制

- 仅支持 Windows x64；不提供 WSL、Git Bash、MSYS 或 PATH 回退。
- 不支持交互式 PTY、全屏 TUI 等需要终端的场景；`niu -c` 不加载 rc 文件或 shell 插件。
- `command` 受 Windows 命令行长度限制，长脚本应先写入文件再执行。
- spill 文件保留在系统临时目录，需手动清理；超过 `outputSpillBytes` 的输出无法从 spill 文件完整恢复。
- 进程树终止依赖系统 `taskkill.exe`；若不可用，回退方式可能无法结束全部子进程。
- Bash 中的 `/c/...`、`/tmp/...` 等路径与原生 Windows 程序看到的路径不同；传给原生程序前可用 `cygpath -w` 或 `$TEMP` 转换。
- 内置运行时下载需要访问 GitHub；官方源不可用时可切换到镜像源或使用 `runtimePath`。自动安装使用经过校验的推荐版本，更新才查询最新 Release；不支持直接安装任意历史版本。
- 受管运行时保存在用户目录，不随插件卸载自动删除；所有已安装版本会保留到用户手动删除非当前版本。

## 🧩 禁用、卸载与清理

禁用或卸载插件使用 DSH 插件管理即可。卸载不会删除 `%LOCALAPPDATA%\dsh-niu-shell\` 中的运行时；如需清理，请先完全退出 DSH 并确认没有 `niu` 进程，再删除该目录。

## 👨‍💻 开发

环境要求：Node.js `^24.22.3 || >=26.13.1`，pnpm `12.26.0`。

```sh
pnpm install
pnpm run build
pnpm run typecheck
pnpm test
$env:DSH_NIU_IT = '1'; pnpm test  # 含真实 niu 集成测试
pnpm run lint
pnpm run format:check
pnpm pack
```

构建同时生成 Host 入口 `dist/index.js` 与浏览器配置页 `dist/client.js`。

## 收录声明

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

## 📄 许可证

[Apache License 2.0](./LICENSE)

> Niubash 发行物的许可证与归属文件来自官方归档，安装后位于 `%LOCALAPPDATA%\dsh-niu-shell\versions\<version>\` 下的 `LICENSE` 与 `licenses/` 目录。

[windows-badge]: https://img.shields.io/badge/platform-Windows%20x64-0078D4?logo=windows&logoColor=white
[windows-link]: #兼容性
[dsh-badge]: https://img.shields.io/badge/DSH-0.3.x-4B8BBE
[dsh-link]: #兼容性
[license-badge]: https://img.shields.io/badge/license-Apache--2.0-blue
[license-link]: ./LICENSE
[npm-badge]: https://img.shields.io/npm/v/dsh-niu-shell
[npm-link]: https://www.npmjs.com/package/dsh-niu-shell
