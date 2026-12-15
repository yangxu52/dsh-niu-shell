# dsh-niu-shell

为 DeepSeek Harness（DSH）提供 Windows x64 上的 `niu` 工具。命令由随包内置的 [Niubash](https://unixwin.dev)（GNU Bash 5.3，Windows 原生实现，无 MSYS 层）执行，与内置 `pwsh` 工具并存。

适用版本：DSH `^0.3.0-rc.2`（已在 `0.3.0-rc.2` 上验证），Windows x64。插件不修改 DSH 安装目录，仅通过 profile 的 bundle 机制挂载。

## 安装

从 npm 安装（发布后）：

```text
plugin_manager install_bundle target=dsh-niu-shell
```

也可以通过 Plugins 页面的 **Add plugin** 并填写 `dsh-niu-shell` 安装。本地目录可通过 `plugin_manager install_bundle target=<绝对路径>` 或 **Add plugin → local directory** 安装。本地目录以链接方式加入 profile；源码变更后需重新构建，并通过插件管理操作重新加载。

插件激活后，工具列表包含 `niu`，日志记录所用运行时，例如：

```text
niu: using bundled runtime at C:\Users\<user>\AppData\Local\dsh-niu-shell\runtimes\1.5.7-<manifest-sha-prefix>\niu.exe (niu 1.5.7)
```

## 工具行为

每次调用启动一个独立的 `niu.exe -c <command>` 进程。`command` 作为单个 argv 元素直接传给 niu，不进行外层 shell 拼接，不经过 `cmd /c`、PowerShell 或 WSL。`cd`、环境变量和函数不跨调用保留；工作目录通过 `workdir` 指定。

### 参数

| 参数                                   | 类型          | 说明                                                                                              |
| -------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------- |
| `description`                          | string，必填  | 动作说明（建议 5–10 个词），用于工具卡片与后台任务标签。                                          |
| `command`                              | string，必填  | bash 命令文本；上限 32000 字符。Windows 命令行总上限为 32767 字符，沙箱包装前缀占用部分配额。     |
| `workdir`                              | string，可选  | 工作目录。相对路径按会话 cwd 解析；省略时使用会话 cwd。                                           |
| `timeoutMs`                            | 正整数，可选  | 省略时使用 `defaultTimeoutMs`，超过 `maxTimeoutMs` 时取上限。组合中存在 jobs 服务时默认转入后台。 |
| `run_in_background`                    | boolean，可选 | 仅在 `enableRunInBackground` 为真且组合中存在 jobs 服务时提供。立即返回 job id，不设超时。        |
| `sandbox_permissions`、`justification` | 可选          | 仅在宿主提供沙箱升级能力时出现；请求更宽的沙箱模式需填写 `justification` 并经宿主审批。           |

### 结果与呈现

- 结构化结果包含三种类型：前台 `{ kind: 'foreground', cwd, exitCode, signal, timedOut, aborted, stopped?, timeoutMs, stdout, stderr, sandbox? }`、后台 `{ kind: 'background', jobId, cwd }`、超时转后台 `{ kind: 'promoted', jobId, cwd, timeoutMs, output }`。
- `stdout` 与 `stderr` 分别为 `{ text, truncated, spillPath? }`，以 UTF-8 解码，与 Windows 控制台代码页无关。每个输出流在内存保留尾部（默认 64000 字节）；`truncated: true` 表示内存尾部被截断，`spillPath` 指向包含该流开头至 `outputSpillBytes`（默认 64 MiB）上限的完整输出文件。
- 模型可见文本采用与内置 `pwsh` 工具一致的标记：`[exit code: N]`（仅非零退出）、`[stderr]` 段、`[output truncated; full output: <path>]`、`[timed out after Nms]`、`[stopped: <reason>]`、`[killed by signal: <signal>]` 与 `[sandbox: ...]`。超时转后台显示 `[still running after Nms; moved to background job <id>]`。非零退出是正常结果，不是工具错误。
- 组合中存在 jobs 服务时，`run_in_background: true` 立即返回 job id；`promoteOnTimeout: true`（默认）时前台命令从启动起即为 job，超时后继续运行，可通过 `job_output` 读取，通过 `job_kill` 终止。组合中不存在 jobs 服务时，超时直接终止进程树，且不提供 `run_in_background` 参数。
- 取消（abort）与超时终止通过 `taskkill /F /T /PID` 终止整个进程树，`taskkill` 失败时回退到 `child.kill()`。`terminateGraceMs`（默认 3000）到期后强制结算。终止后清理 jobs 记录；被取消的调用抛出 AbortError，不返回成功结果。

## 配置

所有字段均可省略，配置位于插件行的 `config` 中。

| 键                      | 默认       | 说明                                                                                |
| ----------------------- | ---------- | ----------------------------------------------------------------------------------- |
| `runtimePath`           | `''`       | 显式 `niu.exe` 绝对路径；非空时为权威值，无效即失败，不退回内置，也不展开环境变量。 |
| `defaultTimeoutMs`      | `120000`   | 前台默认超时（毫秒）。                                                              |
| `maxTimeoutMs`          | `600000`   | 单次调用 `timeoutMs` 的上限。                                                       |
| `outputTailBytes`       | `64000`    | 每个输出流在内存保留的尾部字节数。                                                  |
| `outputSpillBytes`      | `67108864` | 每个输出流 spill 文件的上限（64 MiB）。                                             |
| `terminateGraceMs`      | `3000`     | 终止进程树后的宽限与管道排空时间。                                                  |
| `enableRunInBackground` | `true`     | 组合中存在 jobs 服务时提供 `run_in_background` 参数。                               |
| `promoteOnTimeout`      | `true`     | 前台超时且 jobs 可用时转入后台继续运行；设为 `false` 时终止进程树。                 |
| `promptGuidance`        | `true`     | 注入优先使用 `niu` 执行 bash 类工作的简短提示段。                                   |

## 运行时解析与内置 payload

运行时来源按以下顺序确定：

1. 非空的 `runtimePath`：必须指向已存在的 `niu.exe` 文件。路径无效时注册返回错误说明的占位工具，不退回内置运行时。
2. 随包内置的 niu 1.5.7：位于 `vendor/niu/1.5.7/`，由 `manifest.json` 与内容寻址的 `blobs/<sha256>` 组成。

npm 安装无法保留硬链接，因此包内以 manifest 与 blob 保存运行时，不使用 postinstall。插件激活时按 manifest 校验 blob（大小与 SHA-256），为每种唯一内容创建第一个文件（优先 `fs.linkSync` 硬链接，失败时复制），再为别名建立硬链接或复制，写入 `.ready` 标记后以原子改名移动到：

```text
%LOCALAPPDATA%\dsh-niu-shell\runtimes\1.5.7-<manifestSha256 前 16 位>\
%TEMP%\dsh-niu-shell\runtimes\1.5.7-<manifestSha256 前 16 位>\   # LOCALAPPDATA 不可用时
```

物化目录包含 `niu.exe`、`winuxcmd`、`niugit`、许可证等完整发行树。首次激活执行一次校验与物化；同一卷使用硬链接，跨卷或文件系统不支持硬链接时复制约 68 MB。解析过程不检查 PATH、环境变量、标准安装目录、Git Bash 或 WSL。运行时不可用时，插件注册返回恢复说明的错误占位工具，提示段改为建议使用 `pwsh`。

## 沙箱与审批

- 每次调用通过 `ctx.get('sandboxPolicy')` 解析当前会话策略。受限模式下，`niu.exe -c <command>` 的 argv 经 `ctx.get('sandbox').confine(...)` 包装；沙箱实现与内置 `pwsh` 相同，均为 DSH 的 Windows ACL 沙箱接缝。
- `workspace-write` 允许写工作区与私有临时目录，拒绝工作区外写入；结果包含 `denied` 事实与 `[sandbox: file access denied under workspace-write mode]` 标记。`read-only` 禁止写入工作区。Windows 上该沙箱的 `enforcement` 为 `partial`，仅限制写入，不限制读取与网络。
- `danger-full-access` 会话不包装命令，不限制写盘；该模式下的执行结果不用于说明受限沙箱的行为。
- 组合中存在 sandbox 服务但无法解析策略，或受限策略缺少 sandbox 服务或 helper 时，按 fail-closed 处理：抛出错误，不执行未受限命令。
- 调用请求 `sandbox_permissions` 时，与当前模式相同则不触发审批；更宽模式需要 `justification`，并经 `ctx.approval` 审批。审批被拒绝或失败时不执行命令。审批辅助函数与标记文案由宿主 `@deepseek-ai/dsh-sandbox` 提供，插件不自定义策略。
- 结果中的 `sandbox` 事实为 `{ mode, denied, enforcement?, runnerFailed? }`。

## 已知限制

- 仅支持 Windows x64；其他平台不注册工具。不提供 WSL、Git Bash、MSYS 或 PATH 中 niu 的回退；不支持交互式 PTY、全屏 TUI、`ssh -t` 等。`niu -c` 不加载 rc 与插件；需要初始化时，在命令中显式 `source` 或设置 `NIU_ENV`。
- `command` 长度上限约 32000 字符，经沙箱包装后的可用长度更短；长脚本需写入文件后执行。
- 内存只保留每个输出流的尾部；超出 `outputSpillBytes` 的内容不写入 spill 文件。
- spill 文件位于系统临时目录，名称包含 `dsh-niu-shell-` 并区分 stdout 与 stderr；文件在调用结束后保留，不再需要时可手动清理。
- 终止依赖系统 `taskkill`；若其不可用或被策略禁止，回退的 `child.kill()` 可能无法终止全部孙进程。
- niu 的路径语义与原生程序存在差异：bash 中 `pwd` 常见 `/c/...`，原生子进程收到 `C:\...`。跨工具传递 `/tmp/...` 时须先通过 `cygpath -w` 转换，或使用 `$TEMP`。
- 运行时缓存不随插件卸载自动删除，因为硬链接可能与包内 payload 共用数据块。清理步骤见下文。

## 禁用、卸载与回滚

禁用插件可停用工具并恢复安装前的工具集：在 Plugins 页面禁用 `dsh-niu-shell`，或执行：

```text
plugin_manager set_bundle target=dsh-niu-shell enabled=false
```

禁用后，工具注册、提示段与工具调用随插件释放。运行时缓存与 spill 文件保留，可在重新启用后复用。

移除插件：

```text
plugin_manager remove_bundle target=dsh-niu-shell
```

移除后重启 DSH。本地源码目录不会被删除。如需清理缓存，先确认 DSH 已退出且没有 niu 进程，再执行：

```powershell
Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA 'dsh-niu-shell')
```

若 `%LOCALAPPDATA%` 不可用而物化到备选位置，清理 `Join-Path $env:TEMP 'dsh-niu-shell'`。插件卸载通过上述插件管理操作完成，不直接编辑 profile 的 `package.json` 或 `cordis.patch.yml`。

## 开发与测试

```powershell
npm install
npm test
$env:DSH_NIU_IT = '1'; node --test 'test-dist/integration/*.test.js'   # 需先由 npm test 构建 test-dist
npm run format:check
npm pack --dry-run
```

`npm test` 执行构建、类型检查与单元测试。集成测试默认跳过；设置 `DSH_NIU_IT=1` 后，使用真实 `niu.exe` 运行，覆盖 exitCode、UTF-8、pnpm 垫片、引号、workdir、超时终止、abort、truncated/spill、后台任务与超时转后台。DSH 内的安装、沙箱、禁用与卸载属于手工验证项目。

## 许可证

本项目以 Apache License 2.0 发布，见 [LICENSE](./LICENSE)。内置 Niubash 发行物的许可证与归属文件保留在 payload 中，物化后位于运行时目录的 `LICENSE` 与 `licenses/`。
