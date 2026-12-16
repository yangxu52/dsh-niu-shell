# dsh-niu-shell 架构

## 1. 定位与边界

`dsh-niu-shell` 为 DeepSeek Harness（DSH，Windows x64）提供 `niu` 工具：通过随插件内置的 Niubash（GNU Bash 5.3，Windows 原生实现，无 MSYS 层）执行 bash 命令。`niu` 与内置 `pwsh` 并存，不改变 `pwsh` 的注册与行为。

- 平台为 `win32` + `x64`；DSH 版本范围为 `>=0.3.0-rc.1 <=0.4.0`，Node 引擎范围为 `^24.22.3 || >=26.13.1`。
- 插件通过 profile 的 bundle 机制安装，不修改 DSH 安装目录。
- 插件不是 `ShellExecutor` seam 提供者，不替换 DSH 的内置 shell 执行器组合。
- 运行时只来自显式 `runtimePath` 或随包内置的 niu 1.5.7；不探测环境变量、`PATH`、标准安装目录、Git Bash 或 WSL。

## 2. 架构总览

### 2.1 分层

| 层         | 模块                                                                       | 职责                                                                                   |
| ---------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 入口与注册 | `src/index.ts`、`src/plugin/register.ts`、`src/prompt.ts`、`src/config.ts` | Cordis 入口、配置 schema、工具与提示段注册、能力刷新、生命周期清理                     |
| 共享契约   | `src/contracts.ts`、`src/sandbox/types.ts`                                 | 工具名、参数与结果 DTO、取消错误工厂；沙箱事实；不依赖工具、调度或进程实现             |
| 工具层     | `src/tool/*`                                                               | 参数校验、工具定义与呈现、执行编排、结果渲染、输出 schema                              |
| 调度与策略 | `src/jobs/*`、`src/sandbox/*`                                              | jobs 适配、超时转后台与后台输出渲染；沙箱策略解析、升级审批、退出分类                  |
| 进程层     | `src/process/*`                                                            | 进程启动、超时与取消、进程树终止、流式输出捕获、环境构造、命令行长度校验、工作目录校验 |
| 运行时层   | `src/runtime/*`                                                            | `runtimePath` / 内置运行时解析、payload 校验与物化缓存                                 |
| 内置运行时 | `vendor/niu/1.5.7/`                                                        | niu 1.5.7 的 manifest 与按内容寻址的 blobs                                             |

### 2.2 调用链

1. `src/plugin/register.ts` 在插件激活时解析运行时、注册 `niu` 工具与 `tool:niu` system prompt section，并按宿主能力刷新 sandbox 与 jobs 支持。
2. 一次调用进入 `src/tool/execute.ts`：校验参数，取会话 cwd，解析 `workdir`，解析沙箱策略并处理可能的升级审批，读取受管环境快照。
3. 未受限模式下，命令作为 `niu.exe` 的单个 `argv` 元素传入（`['-c', command]`）；受限模式下改由沙箱返回的 argv 启动。
4. `src/process/launch.ts` 直接 `spawn` 子进程，stdout / stderr 分别由 `OutputStreamBuffer` 捕获；超时、abort、jobs 取消都进入同一条进程树终止路径。
5. 退出后由 `src/sandbox/outcome.ts` 分类 runner 失败与沙箱拒绝，结果返回 `src/tool/render.ts` 渲染为模型可见文本，并按状态呈现为前台、后台或超时转后台结果。

### 2.3 依赖约束

- `runtime/*`、`process/*` 等核心模块不访问 Cordis 宿主对象，可独立测试。
- `config.ts` 使用 `@deepseek-ai/schemastery` 定义配置；`tool/*` 使用 `@deepseek-ai/dsh-tools` 的 `defineTool`、错误类型与输出 schema，并依赖 `@deepseek-ai/dsh-shell` 的 `parseExitStatus`。
- `plugin/register.ts`、`jobs/background.ts`、`sandbox/*` 是宿主边界：读取 `ctx` 服务、使用宿主类型；`@deepseek-ai/*` 不打包进产物，与宿主共享实例。
- 依赖方向为 工具层 → 调度与策略 → 进程层。`jobs/*`、`sandbox/*` 不导入 `tool/*`、`prompt.ts`、`plugin/*`；`sandbox/*` 也不导入 `jobs/*`。跨层共享的工具名、参数与结果 DTO 位于 `src/contracts.ts`，由 `test/unit/layering.test.ts` 守护。
- `src/contracts.ts` 是跨层工具契约（工具名、参数形状、结果 DTO）的唯一定义来源；`src/tool/schema.ts` 的 output schema 与结果类型保持一致。`src/tool/types.ts` 仅保留兼容再导出。

## 3. 对外标识

| 对象                  | 值                                  |
| --------------------- | ----------------------------------- |
| 工具名                | `niu`                               |
| npm 包                | `dsh-niu-shell`                     |
| Cordis 插件行         | `id: niu`，`name: dsh-niu-shell`    |
| 模块导出名称          | `niu`                               |
| system prompt section | `tool:niu`                          |
| job kind              | `niu`                               |
| locale 文件           | `locale/en.json`、`locale/zh.json`  |
| 插件详情文档          | 不提供；locale 不声明 `meta.detail` |

## 4. 运行边界

- `package.json` 声明 `os: ["win32"]`、`cpu: ["x64"]`；插件 `apply` 检查 `process.platform === 'win32'`，其他平台不注册工具与提示段。
- 通过 profile 的 bundle 机制安装；`cordis.patch.yml` 插入插件行 `{ id: niu, name: 'dsh-niu-shell', config: {} }`。
- DSH 调用接口为 `inject = ['tools', 'systemPrompt', 'workingDirectory']`；`jobs`、`sandbox`、`sandboxPolicy`、`shellEnv` 与 `approval` 通过 `ctx.get(...)` 读取，并在可用时通过 `ctx.inject(...)` 触发能力刷新。
- peerDependencies 为 optional；类型检查与测试所需的 `@deepseek-ai/*` 版本固定在 devDependencies，并随宿主共享模块实例。

## 5. 运行时

### 5.1 来源解析

运行时来源按以下顺序确定：

1. `runtimePath` 非空：该路径为权威值，须指向已存在且文件名为 `niu.exe` 的文件（文件名比较不区分大小写）。路径不可访问、不是文件或文件名不符时抛出错误，不退回内置运行时。路径不展开环境变量。
2. `runtimePath` 为空或省略：使用随包内置的 niu 1.5.7。

解析结果类型为 `NiuRuntime`：`{ executable, origin: 'config' | 'bundled', version? }`。激活时通过日志记录来源与路径。

### 5.2 内置 payload 格式

```text
vendor/niu/1.5.7/
  manifest.json
  blobs/<sha256>          # 每种唯一内容一份，无扩展名
```

`manifest.json` 的字段为 `schemaVersion: 1`、`niuVersion: "1.5.7"`、`target: "win32-x64"` 与 `entries` 数组；每个条目包含 `path`、`blob`（内容 SHA-256 十六进制）和 `size`（字节）。条目来自完整的 niu 发行目录，按路径排序并确定性生成。同一内容只保存一份 blob。文件模式、时间戳与硬链接结构不作为元数据保存。

payload 由 `scripts/vendor-payload.mjs` 从本地解包好的 niu 1.5.7 发行目录生成，不使用压缩包作为运行时输入。脚本拒绝符号链接与不安全的输出位置。

校验内容包括 manifest schema、`target`、路径唯一性与安全性、blob 是否存在以及大小与 SHA-256 是否匹配。路径必须为规范化的相对路径，不允许绝对路径、`.`、`..`、盘符、冒号、NUL 与重复路径。

### 5.3 物化

运行时缓存根按顺序为 `%LOCALAPPDATA%\dsh-niu-shell` 与 `%TEMP%\dsh-niu-shell`（由 `os.tmpdir()` 得出）。缓存目录为：

```text
<runtime-cache>/runtimes/<niuVersion>-<manifestSha256 前 16 位>/
  niu.exe
  winuxcmd/...
  niugit/...
  .ready                 # 内容为 manifest SHA-256
```

物化流程：

1. 读取并校验 `manifest.json`，计算 manifest 字节的 SHA-256 作为指纹。
2. 缓存目录的 `.ready` 与指纹一致且 `niu.exe` 存在时，直接返回该运行时。
3. 缓存目录存在但 `.ready` 无效时报错，不覆盖已有目录。
4. 验证所有 blob 的大小与 SHA-256。
5. 在同级唯一临时目录 `.tmp-<pid>-<random>` 中建立目录树；按 blob 分组，为每组第一个路径优先创建指向 blob 的硬链接，失败时复制文件；同组其余路径以同样方式链接或复制至第一个路径。物化完成后写入 `.ready`。
6. 将临时目录原子改名为缓存目录；若此时目标目录已存在且其 `.ready` 匹配，则保留目标目录并清理临时目录。
7. 返回 `executable`、`cacheRoot`、`cacheDir`、`manifestSha256`、`niuVersion` 与 `created` 信息。

支持的缓存根无法物化时，按顺序尝试下一个；全部失败时汇总错误并抛出。由于硬链接可能与包内 payload 共用数据块，缓存不随插件卸载删除。

### 5.4 运行时不可用

`runtimePath` 无效或内置 payload 校验、物化失败时，插件注册参数结构相同的错误占位工具。每次调用返回包含已检查路径与恢复步骤的错误。对应的提示段不再推荐 `niu`，改为建议使用 `pwsh`。错误与日志使用英文，错误消息可包含运行时来源、路径与失败原因。

## 6. 工具契约

### 6.1 参数

| 参数                  | 类型    | 约束与语义                                                                                                         |
| --------------------- | ------- | ------------------------------------------------------------------------------------------------------------------ |
| `description`         | string  | 必填且非空。用于工具卡片说明与后台 job 标签；建议 5–10 个词。                                                      |
| `command`             | string  | 必填且非空。作为单个 argv 元素传给 `niu.exe -c <command>`。不进行 shell 拼接，不构造 `bash -lc`。上限 32000 字符。 |
| `workdir`             | string  | 可选且非空。相对路径按会话 cwd 解析；省略时使用会话 cwd。                                                          |
| `timeoutMs`           | number  | 可选正整数。省略时使用 `defaultTimeoutMs`；超过 `maxTimeoutMs` 时取上限。                                          |
| `run_in_background`   | boolean | 可选。仅当 `enableRunInBackground` 为真且组合中存在 jobs 服务时出现在参数 schema 中。                              |
| `sandbox_permissions` | string  | 可选。仅当沙箱升级能力可用时出现在参数 schema 中；取值为宿主提供的 escalation targets。                            |
| `justification`       | string  | 可选。请求更宽沙箱模式时必填，并经宿主审批。                                                                       |

参数校验拒绝未知字段、非正整数 `timeoutMs`、空 `workdir`、非布尔 `run_in_background` 与超长命令。不合法参数返回工具参数错误，不启动子进程。

### 6.2 执行流程

1. 校验参数；若 `exec.signal.aborted` 已为真，在启动子进程前抛出 tool-aborted 错误。
2. 解析会话 cwd 与 `workdir`。会话 cwd 通过 `ctx.workingDirectory.ensure(exec.agent, exec.signal)` 取得；`exec.agent` 不存在时使用 `process.cwd()`。`workdir` 不存在或不是目录时返回参数错误。
3. 解析当前沙箱策略；如有沙箱升级请求，完成审批后确定有效模式；按第 7 节决定是否包装 argv。
4. 计算超时并构造环境。环境包含 `ctx.get('shellEnv')?.collect(exec)` 返回的受管快照。
5. 启动进程：`spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })`。未包装时 `program` 为 `niu.exe` 可执行路径，`args` 为 `['-c', command]`；包装后使用沙箱返回的 argv。启动前按 Windows 命令行长度预算校验。
6. 分别收集 stdout 与 stderr，按 UTF-8 解码，不合并两个流。
7. 处理退出、超时与 abort，返回结构化结果并生成模型可见文本。

### 6.3 结构化结果

- 前台：`{ kind: 'foreground', cwd, exitCode: number | null, signal: string | null, timedOut: boolean, aborted: boolean, stopped?: string, timeoutMs, stdout: { text, truncated, spillPath? }, stderr: { text, truncated, spillPath? }, sandbox?: { mode, denied, enforcement?, runnerFailed? } }`
- 后台：`{ kind: 'background', jobId, cwd }`
- 超时转后台：`{ kind: 'promoted', jobId, cwd, timeoutMs, output }`

非零退出码是正常结果，不作为工具异常。超时或信号终止时 `exitCode` 为 `null`，并同时给出对应的事实字段。`truncated: true` 时提供 spill 文件路径。

### 6.4 模型可见文本

模型可见文本采用与内置 `pwsh` 工具一致的标记约定：

- stdout 原样输出；被截断时追加 `[output truncated; full output: <path>]`。
- stderr 非空时输出 `[stderr]` 段，并为该流的截断提示单独追加标记。
- 状态标记包括 `[exit code: N]`（仅非零退出）、`[timed out after Nms]`、`[stopped: <reason>]`、`[killed by signal: <signal>]` 与 `[sandbox: ...]`。
- 超时转后台显示 `[still running after Nms; moved to background job <id>]`。
- 空输出显示 `(no output)`。

`presentCall` 为前台调用返回 terminal 卡片，包含命令标题、`description` 与 cwd；后台调用使用通用执行卡片。`presentResult` 依据退出状态元数据渲染结果，后台与超时转后台结果使用对应的通用呈现分支。

### 6.5 输出捕获

`OutputStreamBuffer` 为每个流保留尾部字节（`outputTailBytes`），并持续统计总字节数。总字节超过保留上限时开始写入 spill 文件：先将保留的尾部内容与新块按顺序写入，再继续追加直到 `outputSpillBytes`。

内存中的尾部用于模型可见文本。`truncated` 表示总字节数超过保留上限；`spillPath` 仅在发生溢出且 spill 文件创建成功时存在。UTF-8 解码使用 `Buffer.toString('utf8')`，不使用控制台代码页。截尾落在多字节字符中间时，内存尾部允许出现替换字符，spill 文件保留原始字节。

后台 job 的输出读取支持按字节偏移读取 `readFrom(fromByte)`，返回 `{ text, nextOffset, lossy, spillPath? }`。流持续被读取；进程结算时关闭 spill 文件句柄并清理计时器。

spill 文件位于 `os.tmpdir()`，文件名包含 `dsh-niu-shell-<随机 tag>-stdout.txt` 或 `-stderr.txt`。spill 文件在调用结束后保留。spill 文件打开失败时，内存尾部仍可用，结果中不包含 `spillPath`。

### 6.6 环境

- 以 `process.env` 为基础，剔除名称以 `DSH_` 开头的环境变量。
- 设置 `TERM=dumb`、`NO_COLOR=1`、`PAGER=cat`、`GIT_PAGER=cat`。
- 合并 `ctx.get('shellEnv')?.collect(exec)` 返回的受管快照；快照中的值优先。
- 每次调用构造独立的环境对象，不修改全局 `process.env`。

### 6.7 超时、取消与进程树

- 对前台调用以及超时转后台模式的等待阶段使用计时器；`timeoutMs > 0` 时生效。
- 组合中不存在可转后台的 jobs 服务，或 `promoteOnTimeout=false` 时：到期设置 `timedOut` 并终止进程树，结果标记 `[timed out after Nms]`。
- `promoteOnTimeout=true` 且存在 jobs 服务时：前台命令从启动起作为 job 执行；计时器到期后返回 `promoted` 结果，命令继续运行，之后可通过 `job_output` 读取、通过 `job_kill` 终止。任务结束后清理 registry 记录。
- Windows 上进程树终止使用 `taskkill /F /T /PID <pid>`；`taskkill` 无法启动或失败时回退到 `child.kill('SIGKILL')`。终止后的宽限时间由 `terminateGraceMs` 控制，到期后强制结算，避免孙进程占用管道导致永久等待。`taskkill` 不经过 shell 调用。
- `exec.signal` abort 时终止进程树，记录 `aborted=true`，并抛出 AbortError（消息为 `tool call aborted`），不返回成功结果。`spawn` 前、等待 job 时与命令结束后均检查 abort 状态。
- `spawn` 失败时返回包含可执行路径与 errno 的工具错误，不进入无限等待。

### 6.8 工作目录

- `workdir` 不存在或不是目录时返回参数错误，不启动子进程。
- 目录检查使用 `fs.statSync`。
- 会话 cwd 的来源为 `ctx.workingDirectory.ensure`；不从 `exec.agent.id` 推导 cwd。

## 7. 沙箱与审批

- 通过 `ctx.get('sandboxPolicy')` 与 `ctx.get('sandbox')` 读取宿主能力，不硬依赖注入。
- 每次调用解析当前策略：`ctx.get('sandboxPolicy')?.resolve(exec.agent ? { session: exec.agent.session } : {})`。
- 请求 `sandbox_permissions` 时：与当前模式相同则不触发审批；更宽的模式经 `validateEscalationArgs` 校验，并调用 `approveEscalation({ requestedMode, justification, effectiveMode: standing.mode, subject: 'command' }, { approver: ctx.get('approval'), agent: exec.agent, callId: exec.callId, toolName: 'niu', signal: exec.signal })`。审批拒绝、异常或缺少审批能力时不执行命令。
- 受限模式（非 `danger-full-access`）且存在策略时，调用 `sandbox.confine(argv, policy, signal)` 包装 argv，返回 `{ argv, enforcement, denialSignatures, runnerFailureRules }`。
- 策略不存在且 sandbox 服务不存在时，不包装命令。策略存在或请求受限模式但缺少 sandbox 服务或所需 helper 时，抛出 `SandboxUnavailableError`，不执行未受限命令。
- `danger-full-access` 不包装命令，`enforcement` 为 `unconfined`。
- 沙箱 helper 通过动态 `import('@deepseek-ai/dsh-sandbox')` 获取。所需导出包括 `ESCALATION_TARGETS`、`sandboxDenialMarker`、`escalationHintMarker`、`classifyRunnerFailure`、`matchesSignature`、`isRunnerSpawnFailure`、`SandboxUnavailableError`、`SandboxEscalationError`、`validateEscalationArgs` 与 `approveEscalation`。helper 加载失败时不缓存失败结果。
- 结算时调用 `classifyRunnerFailure` 判定 runner 失败。命中时抛出 `SandboxUnavailableError`，不返回普通退出码。`matchesSignature` 命中拒绝时设置 `denied: true` 并附加沙箱提示；其他情况按正常结果返回。
- 结果包含 `mode`、`denied`、`enforcement` 与 `runnerFailed` 等事实，模型可见文本包含对应的 `[sandbox: ...]` 标记。
- Windows 沙箱的 `enforcement` 为 `partial`：限制写入，不限制读取与网络。`workspace-write` 允许写工作区与私有临时目录；`read-only` 禁止写入工作区。

## 8. 后台任务

- 组合中存在 `jobs` 服务时，`run_in_background: true` 立即创建 job 并返回 `{ kind: 'background', jobId, cwd }`。
- `promoteOnTimeout=true` 时，前台命令同样作为 job 启动并等待；超时返回 `{ kind: 'promoted', jobId, cwd, timeoutMs, output }`，命令继续运行，可通过 `job_output` 与 `job_kill` 操作。
- job 记录使用 `kind: 'niu'`，`label` 为命令文本，携带 `toolCall`（`callId`、`rootCallId`）与可用的 `owner`（`exec.agent.id`）。输出流实现 `readFrom` 读取接口，`run` 返回 `{ cancel(reason), done() }`。取消时将停止原因传递给进程终止逻辑。
- 组合中不存在 jobs 服务时，schema 不包含 `run_in_background`，超时直接终止进程树；插件不提供替代后台机制。

## 9. 配置

配置 schema 使用 `@deepseek-ai/schemastery`，全部可选，默认值如下：

| 键                      | 类型                 | 默认       | 说明                                                                        |
| ----------------------- | -------------------- | ---------- | --------------------------------------------------------------------------- |
| `runtimePath`           | string               | `''`       | 显式 `niu.exe` 路径；非空时为权威值，无效即失败，不退回内置；不展开环境变量 |
| `defaultTimeoutMs`      | positive integer     | `120000`   | 前台默认超时（毫秒）                                                        |
| `maxTimeoutMs`          | positive integer     | `600000`   | 单次调用 `timeoutMs` 上限                                                   |
| `outputTailBytes`       | positive integer     | `64000`    | 每个输出流在内存保留的尾部字节数                                            |
| `outputSpillBytes`      | positive integer     | `67108864` | 每个输出流完整输出 spill 上限（64 MiB）                                     |
| `terminateGraceMs`      | non-negative integer | `3000`     | 终止进程树后的宽限与管道排空时间（毫秒）                                    |
| `enableRunInBackground` | boolean              | `true`     | 存在 jobs 服务时提供 `run_in_background`                                    |
| `promoteOnTimeout`      | boolean              | `true`     | 前台超时且 jobs 可用时转后台继续运行                                        |
| `promptGuidance`        | boolean              | `true`     | 注入优先使用 `niu` 执行 bash 类工作的简短提示段                             |

配置校验失败由 DSH 与 schemastery 报告。`runtimePath` 与内置 payload 二选一，配置值优先；环境变量不能覆盖。

## 10. 系统提示与技能边界

- `promptGuidance=true` 时，通过 `ctx.systemPrompt.section(...)` 注入简短英文提示段，section 名称为 `tool:niu`。提示段说明 `niu` 使用内置 Niubash 执行 bash、Unix 工具、git、构建与测试，`pwsh` 仍用于 PowerShell 专属任务；`command` 整体作为参数传入，不外包 `bash -lc`。
- `promptGuidance=false` 时不注入该提示段。
- 运行时不可用时，提示段改为建议使用 `pwsh`。
- 插件不注册 skill：不包含 `skill/` 目录、skill 加载模块、`registerSkill` 配置或 `ctx.inject(['skills'])` 分支。
- 工具注册、提示段与事件监听在插件释放时清理。

## 11. 源码结构

```text
src/
  index.ts                        # Cordis 入口：name、inject、apply
  config.ts                       # schemastery 配置 schema 与默认值
  prompt.ts                       # 工具描述、提示段与不可用提示
  plugin/register.ts              # 工具与提示段生命周期、能力刷新
  runtime/locate.ts               # runtimePath 与内置运行时解析
  runtime/payload.ts              # manifest 校验、路径安全与 SHA-256
  runtime/bundled.ts              # payload 校验与物化
  process/launch.ts               # 进程启动、退出与超时/取消
  process/output.ts               # 输出缓冲、spill 与按偏移读取
  process/terminate-tree.ts       # taskkill 进程树终止与宽限
  process/environment.ts          # 环境构造与受管快照合并
  process/workdir.ts              # cwd 解析与 workdir 校验
  process/command-line.ts         # 命令行长度计算与校验
  sandbox/policy.ts               # 策略解析、helper 加载与 argv 包装
  sandbox/approval.ts             # 沙箱升级校验与审批
  sandbox/outcome.ts              # runner 失败与拒绝分类
  jobs/background.ts              # jobs 适配、超时转后台与清理
  jobs/kind.ts                    # job kind 类型扩展
  tool/params.ts                  # 参数约束与参数校验
  tool/errors.ts                  # 启动错误描述与 tool-aborted 错误
  tool/define.ts                  # 工具定义、schema 与呈现
  tool/execute.ts                 # 执行主流程
  tool/render.ts                  # 模型可见文本与 job 输出渲染
  tool/schema.ts                  # 输出 schema
  tool/types.ts                   # 结果类型
test/
  unit/                           # 纯函数与接口测试（Vitest）
  integration/                    # 使用真实 niu.exe 的集成测试
  tooling/                        # CHANGELOG 配置测试
  helpers/                        # 临时目录、payload fixture 与 jobs 测试辅助
scripts/
  vendor-payload.mjs              # 生成 manifest 与 blobs
vendor/niu/1.5.7/                 # 内置 payload
locale/{en,zh}.json
icon.svg
cordis.patch.yml
vitest.config.ts
tsconfig.json
tsconfig.build.json
README.md
CHANGELOG.md
LICENSE
```

工程化配置文件还包括 `eslint.config.ts`、`.prettierrc.json`、`.prettierignore`、`.versionrc.mjs`、`.commitlintrc.json`、`.husky/`、`.github/workflows/test.yml` 与 `.github/workflows/release.yml`。

约束：

- `runtime/*`、`process/*` 等核心模块不访问宿主对象；宿主对象只由 `plugin/register.ts`、`jobs/background.ts`、`sandbox/*` 等边界模块读取。
- 工具对外契约以单一定义为准，schema 与 TypeScript 类型保持一致。
- 错误分为参数错误（`ToolArgsError` 等宿主错误类）、运行时不可用错误与进程/沙箱执行结果。
- 插件不是 `ShellExecutor` seam 提供者，不修改 DSH 的 shell 执行器组合。

## 12. 构建、测试与发布

### 12.1 编译与工具链

- TypeScript strict、ESM、`moduleResolution: NodeNext`；`pnpm run build` 先清理再由 `tsc -p tsconfig.build.json` 编译到 `dist/`。
- `tsconfig.json` 为类型检查配置（`noEmit`），覆盖 `src/**/*.ts`、`test/**/*.ts` 与 `vitest.config.ts`，启用 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`noImplicitOverride`、`noFallthroughCasesInSwitch`、`noImplicitReturns`、`verbatimModuleSyntax` 与 `@/*` → `./src/*` 路径别名。
- 包管理器为 `pnpm@12.26.0`，lockfile 为 `pnpm-lock.yaml`。
- Prettier 版本 `^3.10.3`，配置为 `.prettierrc.json`；`format` 与 `format:check` 使用 `--experimental-cli`。
- ESLint 使用 flat config（`eslint.config.ts`）；Husky 提供 `pre-commit`（lint-staged）与 `commit-msg`（commitlint）钩子。
- 核心开发依赖：`@deepseek-ai/cordis@4.2.0`、`@deepseek-ai/dsh-sandbox@0.3.0-rc.2`、`@deepseek-ai/dsh-shell@0.3.0-rc.2`、`@deepseek-ai/dsh-tools@0.3.0-rc.2`、`@deepseek-ai/dsh-system-prompt@0.3.0-rc.2`、`@deepseek-ai/schemastery@3.20.0`、`@deepseek-ai/dsh-jobs@^0.3.0-rc.2` 与 `@types/node@^24`；测试使用 `vitest@^5.1.2`。

scripts：

| 脚本                      | 命令                                                  |
| ------------------------- | ----------------------------------------------------- |
| `clean:dist`              | `rimraf dist`                                         |
| `build`                   | `pnpm run clean:dist && tsc -p tsconfig.build.json`   |
| `typecheck`               | `tsc -p tsconfig.json`                                |
| `test`                    | `pnpm run build && pnpm run typecheck && vitest run`  |
| `lint` / `lint:fix`       | `eslint . --cache` / `eslint . --fix --cache`         |
| `format` / `format:check` | `prettier --experimental-cli --write .` / `--check .` |
| `release`                 | `commit-and-tag-version -t v`                         |
| `prepack`                 | `pnpm run build`                                      |
| `prepublishOnly`          | `pnpm test`                                           |
| `prepare`                 | `husky`                                               |

版本生成由 `.versionrc.mjs` 配置：`skip.commit` 与 `skip.tag` 为 true，生成器只更新 `CHANGELOG.md` 与 `package.json`，提交与打 tag 由维护者完成。CHANGELOG 使用自定义模板，在版本段落顶部插入中英文更新重点占位块，类型为 `ci`、`build`、`style`、`revert` 的提交不显示。

### 12.2 发布包

- `package.json` 的 `exports` 为 `"."` → `./dist/index.js`，`"./locale/*.json"` → `./locale/*.json`，`"./icon"` → `./icon.svg`；无 `./package.json` 导出。
- `files` 限定为 `dist`、`vendor/niu`、`cordis.patch.yml`、`locale/*.json`、`icon.svg`。npm 自动带入 `README.md`、`LICENSE` 与 `package.json`；`CHANGELOG.md` 不包含在发布包内。
- `dsh.bundle.patch` 指向 `./cordis.patch.yml`。
- 发布到 npm 时公开访问，默认 `latest` dist-tag；预发布版本使用版本号中的第一个标识作为 dist-tag。

### 12.3 测试

单元测试不依赖 `niu.exe`，使用 Vitest 5。`vitest.config.ts` 将 `@` 解析到 `src/`，匹配 `test/**/*.test.ts`，`testTimeout` 为 15000，`hookTimeout` 为 30000。

覆盖范围：

- `runtime/payload`：manifest 校验、坏 schema、缺 blob、大小或哈希不符、路径遍历、重复路径与路径规范化。
- `runtime/bundled`：fixture payload 物化后的目录布局、硬链接别名、幂等复跑、已存在缓存目录、硬链接失败时回退复制。
- `runtime/locate`：`runtimePath` 优先、无效值不回退、默认使用内置运行时。
- `process/output`：小输出不 spill、超过阈值时 truncated 与完整 spill、UTF-8 多字节文本、按偏移读取与 lossy。
- `process/environment`：`DSH_*` 剥离、固定变量、受管快照覆盖。
- `process/command-line`：32000 字符上限与包装后长度限制。
- `process/workdir`：目录校验与相对路径解析。
- `process/launch` 与 `process/terminate-tree`：退出码、spawn 失败、超时终止、abort、进程树终止与宽限。
- `tool/params`、`tool/render`：参数约束与全部输出标记。
- `sandbox`：策略解析、升级审批、缺失 sandbox 时 fail-closed、拒绝与 runner 失败分类。
- `jobs`：前台完成、超时转后台、后台 job 输出偏移、取消传播与记录清理。
- `register`：工具与提示段注册、无效 `runtimePath` 的占位工具、释放时清理。
- `tooling/changelog-config`：CHANGELOG 模板包含待填写的更新重点占位块。

集成测试位于 `test/integration/tool.test.ts`，默认跳过；设置 `DSH_NIU_IT=1` 后由 Vitest 使用真实 `niu.exe` 运行，覆盖：

- `echo hi`、`exit 7` 与中文输出；
- `pnpm --version` 与 `.cmd` 垫片；
- 包含单引号、双引号、`$` 与反斜杠的参数传递；
- 相对 `workdir` 与 `pwd`；
- 无 jobs 时的超时终止、转后台模式下 `promoteOnTimeout=false` 的终止，以及带 jobs 的 abort 清理；
- 超过 1 MB 输出的 `truncated` 与完整 spill；
- 后台任务、超时转后台与 job 取消。

质量检查：

- `pnpm run typecheck` 无错误。
- `pnpm run lint` 与 `pnpm run format:check` 通过。
- `pnpm test` 通过；设置 `DSH_NIU_IT=1` 后集成测试通过。
- `pnpm pack --dry-run` 的文件列表符合第 12.2 节的发布包范围。
- 代码中不存在 shell 拼接、`cmd /c`、`exec` 字符串、不受控的 PATH 查找、skill 残留、旧配置键名与对 DSH 安装目录的修改。

当前测试统计：默认运行 73 项通过、10 项集成测试跳过；设置 `DSH_NIU_IT=1` 后 18 个测试文件、83 项全部通过。

### 12.4 CI 与发布流程

- `.github/workflows/test.yml` 在 push / pull_request 到 `main` 以及手工触发时运行：`windows-latest`、Node `24.22.3`、pnpm，依次执行 `pnpm ci`、typecheck、lint、format:check 与 `pnpm test`。
- `.github/workflows/release.yml` 在推送 `v*` tag 时运行：校验 tag 等于 `v$(package.json.version)`，执行同一组检查，通过 `pnpm publish --access public --no-git-checks --tag <distTag>` 发布 npm（`NODE_AUTH_TOKEN` 来自 `secrets.NPM_TOKEN`），然后创建 GitHub Release。

## 13. 验证基线

1. `echo hi`：exitCode 为 0，stdout 为 `hi`。
2. `exit 7`：exitCode 为 7，结果正常返回并显示 `[exit code: 7]`。
3. `echo 中文OK`：stdout 为 `中文OK`，无编码错误。
4. `pnpm --version`：执行成功并输出版本。
5. 包含单引号、双引号、`$` 与反斜杠的命令：参数逐字到达。
6. `workdir` 指向子目录：`pwd` 反映该目录，原生 cwd 与相对路径解析正确。
7. `timeoutMs=1000` 与 `sleep 5`：默认模式下转入后台，`job_kill` 后无残留进程；`promoteOnTimeout=false` 时超时终止且无残留进程；abort 路径不产生孤儿 `niu.exe`。
8. 超过 1 MB 输出：`truncated=true`，spill 文件存在、可读且内容完整。
9. 在 `workspace-write` 模式下写工作区外文件：结果与内置 `pwsh` 一致，并给出拒绝标记或允许事实。
10. 通过 profile 的 `plugin_manager install_bundle` 安装后，工具与提示段正常注册；禁用后两者消失且无残留进程；卸载后清理记录；日志显示运行时来源。
11. `runtimePath` 指向可用的外部 `niu.exe` 时以 config 来源运行；无效值不回退内置运行时。
12. 解包 `npm pack` 产物后，payload 物化与 `niu.exe` 执行成功。

## 14. 已知限制

- 仅支持 Windows x64；其他平台不注册工具。
- 不提供环境变量、PATH、标准安装目录、Git Bash 或 WSL 回退。
- 不支持 PTY、全屏 TUI 与需要交互式终端的程序；`niu -c` 不加载 rc 与插件。
- 运行时不包含自动更新机制；更新 niu 需要发布新的插件版本。
- 运行时载荷约 68 MB（唯一内容）；首次物化在跨卷或文件系统不支持硬链接时会复制约 68 MB。
- `outputSpillBytes` 之外的内容不写入 spill 文件；spill 文件不会自动删除。
- 进程树终止依赖 `taskkill`；系统缺少或禁止该命令时，`child.kill()` 回退可能无法终止全部孙进程。
- 沙箱为 `partial` enforcement，仅限制写入；读取与网络不受限制。
- 运行时缓存不随插件卸载删除，需要手动清理。
- `/tmp` 等路径由 shell 解释，与原生程序或 DSH 文件工具的解释可能不同；跨边界时使用 `cygpath -w` 或 `$TEMP`。

## 15. 依据

- DSH 0.3.0-rc.2 的文档与实现：`docs/shell.md`、`docs/tool-catalog.md`、`docs/config-catalog.md`、`packages/shell/*`，以及安装目录中 `@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-jobs`、`@deepseek-ai/dsh-sandbox`、`@deepseek-ai/dsh-system-prompt` 的类型声明；package.json 的 DSH 版本范围声明为 `>=0.3.0-rc.1 <=0.4.0`。
- DSH 插件实践与配置文档：`docs/plugin-development.md`、`docs/host-plugin.md`、`docs/practices.md`、`docs/configuration.md`。
- Niubash 1.5.7（GNU Bash 5.3、winuxcmd 183 个 applet、niugit 2.56.0）及其附带许可证。
- 工具行为基线：`dsh-niubash-windows@0.4.0` 的工具接口约定；本项目的实现语言与源码组织独立。
