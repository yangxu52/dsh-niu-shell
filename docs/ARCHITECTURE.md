# dsh-niu-shell 架构

## 1. 定位与边界

`dsh-niu-shell` 为 DeepSeek Harness（DSH，Windows x64）提供 `niu` 工具：通过随插件内置的 Niubash（GNU Bash 5.3，Windows 原生实现，无 MSYS 层）执行 bash 命令。`niu` 与内置 `pwsh` 并存，不改变 `pwsh` 的注册与行为。

- 平台为 `win32` + `x64`；DSH 版本范围为 `>=0.3.0-rc.1 <0.4.0`，Node 引擎范围为 `^24.22.3 || >=26.13.1`。
- 插件通过 profile 的 bundle 机制安装，不修改 DSH 安装目录。
- 插件不是 `ShellExecutor` seam 提供者，不替换 DSH 的内置 shell 执行器组合。
- 运行时只来自显式 `runtimePath` 或随包内置的 niu 1.5.7；不探测环境变量、`PATH`、标准安装目录、Git Bash 或 WSL。

## 2. 架构总览

### 2.1 分层

| 层           | 模块                                                                                                 | 职责                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 入口与注册   | `src/index.ts`、`src/plugin/register.ts`、`src/prompt.ts`、`src/config.ts`、`src/config-defaults.ts` | Cordis 入口、配置字段表与默认值、schema、工具与提示段注册、能力刷新、生命周期清理      |
| 共享契约     | `src/contracts.ts`、`src/sandbox/types.ts`                                                           | 工具名、参数与结果 DTO、取消错误工厂；沙箱事实；不依赖工具、调度或进程实现             |
| 工具层       | `src/tool/*`                                                                                         | 参数校验、工具定义与呈现、执行编排、结果渲染、输出 schema                              |
| 调度与策略   | `src/jobs/*`、`src/sandbox/*`                                                                        | jobs 适配、超时转后台与后台输出渲染；沙箱策略解析、升级审批、退出分类                  |
| 进程层       | `src/process/*`                                                                                      | 进程启动、超时与取消、进程树终止、流式输出捕获、环境构造、命令行长度校验、工作目录校验 |
| 运行时层     | `src/runtime/*`                                                                                      | `runtimePath` / 内置运行时解析、payload 校验与物化缓存                                 |
| 内置运行时   | `vendor/niu/1.5.7/`                                                                                  | niu 1.5.7 的 manifest 与按内容寻址的 blobs                                             |
| 客户端配置页 | `src/client.tsx`、`src/client-logic.ts`                                                              | 通过 `plugins.bundle.config` 在插件详情页渲染并编辑全部配置项                          |

### 2.2 调用链

1. `src/plugin/register.ts` 在插件激活时解析运行时、注册 `niu` 工具与 `tool:niu` system prompt section，并按宿主能力刷新 sandbox 与 jobs 支持。
2. 一次调用进入 `src/tool/execute.ts`：校验参数，取会话 cwd，解析 `workdir`，解析沙箱策略并处理可能的升级审批，读取受管环境快照。
3. 未受限模式下，命令作为 `niu.exe` 的单个 `argv` 元素传入（`['-c', command]`）；受限模式下改由沙箱返回的 argv 启动。
4. `src/process/launch.ts` 直接 `spawn` 子进程，stdout / stderr 分别由 `OutputStreamBuffer` 捕获；超时、abort、jobs 取消都进入同一条进程树终止路径。
5. 退出后由 `src/sandbox/outcome.ts` 分类 runner 失败与沙箱拒绝，前台结果由 `src/tool/render.ts`、后台 job 输出由 `src/jobs/render.ts` 渲染为模型可见文本，并按状态呈现为前台、后台或超时转后台结果。

### 2.3 依赖约束

- `runtime/*`、`process/*` 等核心模块不访问 Cordis 宿主对象，可独立测试。
- `config.ts` 使用 `@deepseek-ai/schemastery` 定义配置；`tool/*` 使用 `@deepseek-ai/dsh-tools` 的 `defineTool`、错误类型与输出 schema，并依赖 `@deepseek-ai/dsh-shell` 的 `parseExitStatus`。
- `plugin/register.ts`、`jobs/background.ts`、`sandbox/*` 是宿主边界：读取 `ctx` 服务、使用宿主类型；`@deepseek-ai/*` 不打包进产物，与宿主共享实例。
- 依赖方向为 工具层 → 调度与策略 → 进程层。`jobs/*`、`sandbox/*` 不导入 `tool/*`、`prompt.ts`、`plugin/*`；`sandbox/*` 也不导入 `jobs/*`。跨层共享的工具名、参数与结果 DTO 位于 `src/contracts.ts`，由 `test/unit/layering.test.ts` 守护。
- `src/contracts.ts` 是跨层工具契约（工具名、参数形状、结果 DTO、取消错误工厂）的唯一定义来源；`src/sandbox/types.ts` 定义沙箱事实类型；`src/tool/schema.ts` 的 output schema 与结果类型保持一致。旧的 `src/tool/types.ts` 兼容再导出已移除。
- `src/config-defaults.ts` 是配置字段名、类型、默认值与数值边界的单一来源：`src/config.ts` 的 schema/默认值与校验，以及 `src/process/output.ts`、`src/process/terminate-tree.ts` 的进程默认值都从该表派生。

## 3. 对外标识

| 对象                  | 值                                                                                |
| --------------------- | --------------------------------------------------------------------------------- |
| 工具名                | `niu`                                                                             |
| npm 包                | `dsh-niu-shell`                                                                   |
| Cordis 插件行         | `id: niu`，`name: dsh-niu-shell`                                                  |
| 模块导出名称          | `niu`                                                                             |
| system prompt section | `tool:niu`                                                                        |
| job kind              | `niu`                                                                             |
| locale 文件           | `locale/en.json`、`locale/zh.json`                                                |
| 客户端配置页          | `plugins.bundle.config`，key `dsh-niu-shell`，locale 命名空间 `niuShell.settings` |
| 插件详情文档          | 不提供；locale 不声明 `meta.detail`                                               |

## 4. 运行边界

- `package.json` 声明 `os: ["win32"]`、`cpu: ["x64"]`；插件 `apply` 检查 `process.platform === 'win32'`，其他平台不注册工具与提示段。
- 通过 profile 的 bundle 机制安装；`cordis.patch.yml` 插入插件行 `{ id: niu, name: 'dsh-niu-shell', config: {} }`。
- DSH 调用接口为 `inject = ['tools', 'systemPrompt', 'workingDirectory']`；`jobs`、`sandbox`、`sandboxPolicy`、`shellEnv` 与 `approval` 通过 `ctx.get(...)` 读取，并在可用时通过 `ctx.inject(...)` 触发能力刷新。
- `peerDependencies` 列出宿主包；`peerDependenciesMeta` 将 `cordis`、`dsh-sandbox`、`dsh-tools`、`dsh-shell`、`schemastery` 标为 optional，`dsh-llm` 与 `dsh-subprocess` 未标 optional；运行时仍静态导入 `dsh-llm`、`dsh-tools`、`dsh-subprocess`、`dsh-shell`（`parseExitStatus`）与 `schemastery`，这些包由 DSH 宿主提供。DSH 包的 peer 范围使用 `^0.3.0-rc.2 || ^0.3.1-rc.1`，每个分支都在对应版本线上显式保留预发布，且不会匹配任何 0.4.0 版本。类型检查与测试所需的 `@deepseek-ai/*` 版本固定在 devDependencies，并随宿主共享模块实例。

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

`runtimePath` 无效或内置 payload 校验、物化失败时，插件注册与正常工具参数 schema、`presentCall` 与 `presentResult` 一致的错误占位工具。每次调用返回包含已检查路径与恢复步骤的错误。若未禁用 `promptGuidance`，对应的提示段不再推荐 `niu`，改为建议使用 `pwsh`。错误与日志使用英文，错误消息可包含运行时来源、路径与失败原因。

注册生命周期跟随 Cordis fiber：LOADING 阶段同步注册当时可构建的基线工具（含当前可得的 jobs 能力与占位 runtime 信息，但不含 sandbox 升级参数）；`apply` 末尾即发起 sandbox helpers 的异步加载，但只有 fiber 进入 ACTIVE 后才安装升级后的定义（加载先完成则等待 ACTIVE 到达时安装）。每次刷新带 revision 标记，异步加载完成时若已过期则丢弃；`jobs`、`sandbox`、`sandboxPolicy` 服务的装卸会触发重新注册；新工具注册失败时恢复上一份定义；插件释放后迟到的刷新不再注册。sandbox helpers 加载失败或缺少导出时降级为不含 escalation 参数的工具。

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

参数校验拒绝未知字段、非正整数 `timeoutMs`、空 `workdir`、非布尔 `run_in_background` 与超长命令。不合法参数返回工具参数错误（`ToolArgsError`），不启动子进程。`enableRunInBackground: false` 时 `run_in_background: true`、以及当前组合未广告的 `sandbox_permissions`/`justification` 同样归类为工具参数错误；组合缺少 jobs 服务时请求后台执行返回上下文不可用错误。升级请求的 `sandbox_permissions`/`justification` 配对与 justification 非空校验先于"与当前模式相同则跳过"执行。

### 6.2 执行流程

1. 校验参数；若 `exec.signal.aborted` 已为真，在启动子进程前抛出 tool-aborted 错误。
2. 解析会话 cwd 与 `workdir`。会话 cwd 通过 `ctx.workingDirectory.ensure(exec.agent, exec.signal)` 取得；`exec.agent` 不存在时使用 `process.cwd()`。`workdir` 不存在或不是目录时返回参数错误。
3. 解析当前沙箱策略；如有沙箱升级请求，完成审批后确定有效模式；按第 7 节决定是否包装 argv。
4. 计算超时并构造环境。环境包含 `ctx.get('shellEnv')?.collect(exec)` 返回的受管快照。
5. 启动进程：`spawn(program, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })`。未包装时 `program` 为 `niu.exe` 可执行路径，`args` 为 `['-c', command]`；包装后使用沙箱返回的 argv。启动前按 Windows 命令行长度预算校验。
6. 分别收集 stdout 与 stderr，按 UTF-8 解码，不合并两个流。
7. 处理退出、超时与 abort，返回结构化结果并生成模型可见文本。

### 6.3 结构化结果

- 前台：`{ kind: 'foreground', cwd, exitCode: number | null, signal: string | null, timedOut: boolean, aborted: boolean, stopped?: string, timeoutMs, stdout: { text, truncated, spillPath?, spillTruncated?, spillBytes? }, stderr: { text, truncated, spillPath?, spillTruncated?, spillBytes? }, sandbox?: { mode, denied, enforcement?, runnerFailed? } }`
- 后台：`{ kind: 'background', jobId, cwd }`
- 超时转后台：`{ kind: 'promoted', jobId, cwd, timeoutMs, output }`

非零退出码是正常结果，不作为工具异常。超时或信号终止时 `exitCode` 为 `null`，并同时给出对应的事实字段。`truncated: true` 时若 spill 文件已创建则提供 `spillPath` 与实际写入字节数 `spillBytes`；超过 `outputSpillBytes` 的部分被丢弃时另含 `spillTruncated: true`。

### 6.4 模型可见文本

模型可见文本采用与内置 `pwsh` 工具一致的标记约定：

- stdout 原样输出；输出被截断时追加截断提示：spill 完整时为 `[output truncated; full output: <path>]`；受 `outputSpillBytes` 上限截断时为 `[output truncated; saved first N bytes to: <path>]`（缺少字节数时为 `[output truncated; saved a partial prefix to: <path>]`）；无法生成 spill 文件时为 `[output truncated; full output: (unavailable)]`。
- stderr 非空时输出 `[stderr]` 段，并为该流的截断提示单独追加标记。
- 状态标记包括 `[exit code: N]`（仅非零退出）、`[timed out after Nms]`、`[stopped: <reason>]`、`[killed by signal: <signal>]` 与 `[sandbox: ...]`。
- 超时转后台显示 `[still running after Nms; moved to background job <id>]`。
- 空输出显示 `(no output)`。

`presentCall` 为前台调用返回 terminal 卡片，包含命令标题、`description` 与 cwd；后台调用、以及运行时不可用占位工具，都使用与正常工具相同的呈现分支。`presentResult` 仅在文本末尾存在 `[exit code: N]` 或 `[killed by signal: ...]` 时解析退出状态元数据；未知退出状态（超时、无状态结束等）保留文本而不给出成功退出码。后台与超时转后台结果使用通用呈现分支。

### 6.5 输出捕获

`OutputStreamBuffer` 为每个流保留尾部字节（`outputTailBytes`），并持续统计总字节数。总字节超过保留上限时开始写入 spill 文件：先将保留的尾部内容与新块按顺序写入，直到 `outputSpillBytes`；超出上限的字节不再写入，并置 `spillTruncated = true`。

内存中的尾部用于模型可见文本。`tail()` 返回 `{ text, truncated, spillPath?, spillTruncated?, spillBytes? }`：`truncated` 表示总字节数超过保留上限；`spillPath`/`spillBytes` 在 spill 文件成功创建后存在；只有 spill 达到上限时才有 `spillTruncated: true`。UTF-8 解码使用 `Buffer.toString('utf8')`，不使用控制台代码页。内存尾部或 `tail()` 截尾落在多字节字符中间时允许出现替换字符，spill 文件保留原始字节。

后台 job 的输出读取支持按字节偏移读取 `readFrom(fromByte)`，返回 `{ text, nextOffset, lossy, spillPath?, spillTruncated? }`。跨块边界的 UTF-8 序列不完整时，未完整序列保留到下一次读取，`nextOffset` 只推进到完整字符边界；`fromByte` 早于内存中最早保留字节时 `lossy: true`。spill 完整时返回 `spillPath`；spill 达到上限时只返回 `spillTruncated: true` 而不报告 `spillPath`（完整输出已不可得）。流持续被读取；进程结算时关闭 spill 文件句柄并清理计时器。

spill 文件位于 `os.tmpdir()`，文件名包含 `dsh-niu-shell-<随机 tag>-stdout.txt` 或 `-stderr.txt`。spill 文件在调用正常结束后保留（不自动删除）。spill 打开或写入失败时关闭描述符并删除残留临时文件，内存尾部仍可用，结果中不包含 `spillPath`。

### 6.6 环境

- 以 `process.env` 为基础，剔除名称以 `DSH_` 开头的环境变量。
- 设置 `TERM=dumb`、`NO_COLOR=1`、`PAGER=cat`、`GIT_PAGER=cat`。
- 合并 `ctx.get('shellEnv')?.collect(exec)` 返回的受管快照；快照中的值优先。
- 每次调用构造独立的环境对象，不修改全局 `process.env`。

### 6.7 超时、取消与进程树

- 对前台调用以及超时转后台模式的等待阶段使用计时器；`timeoutMs > 0` 时生效。
- 可转后台需同时满足：jobs 服务存在、`enableRunInBackground !== false`、`promoteOnTimeout` 为真。任一条件不满足时：到期设置 `timedOut` 并终止进程树，结果标记 `[timed out after Nms]`（`enableRunInBackground: false` 时即使 `promoteOnTimeout=true` 也直接终止）。
- `enableRunInBackground !== false`、`promoteOnTimeout=true` 且存在 jobs 服务时：前台命令从启动起作为 job 执行；计时器到期后返回 `promoted` 结果，命令继续运行，之后可通过 `job_output` 读取、通过 `job_kill` 终止。任务结束后清理 registry 记录。
- Windows 上进程树终止使用绝对路径 `%SystemRoot%\System32\taskkill.exe /F /T /PID <pid>`（从 `SystemRoot`/`windir` 解析，仅当该文件存在时使用；不经过 PATH 或 shell 查找）。`taskkill` 无法启动、退出码非 0 或路径不可用时回退到 `child.kill('SIGKILL')`。
- 终止后的宽限时间由 `terminateGraceMs` 控制；到期时再次尝试 `child.kill('SIGKILL')`、销毁 stdout/stderr 流并强制结算，避免孙进程占用管道导致永久等待。
- `exec.signal` abort 时终止进程树，记录 `aborted=true`，并抛出 `HarnessError`（消息 `tool call aborted`，code `ABORTED`，name `AbortError`），不返回成功结果。`spawn` 前、等待 job 返回后与命令结束后均检查 abort 状态；等待返回后才到达的 abort 同样停止并清理 job 后抛出 `ABORTED`。取消后的等待有界：`min(terminateGraceMs + 1000, 2147483647)` 毫秒，不因 job registry 未及时结算而无限等待；清理失败时记录 warning，不掩盖 `ABORTED`。
- `spawn` 失败时分类为工具错误：命令行超长（ENAMETOOLONG/E2BIG 等）给出缩短命令或改为脚本文件的指引；其余启动失败委托宿主 `subprocessSpawnFailure` 给出包含可执行路径与 errno 的错误，不进入无限等待。

### 6.8 工作目录

- `workdir` 不存在或不是目录时返回参数错误，不启动子进程。
- 目录检查使用 `fs.statSync`。
- 会话 cwd 的来源为 `ctx.workingDirectory.ensure`；不从 `exec.agent.id` 推导 cwd。

## 7. 沙箱与审批

- 通过 `ctx.get('sandboxPolicy')` 与 `ctx.get('sandbox')` 读取宿主能力，不硬依赖注入。
- 每次调用解析当前策略：`ctx.get('sandboxPolicy')?.resolve(exec.agent ? { session: exec.agent.session } : {})`。
- 请求 `sandbox_permissions` 或 `justification` 时：先经 `validateEscalationArgs` 校验配对关系与非空 justification（即使请求的模式与当前有效模式相同）；与当前模式相同则不触发审批；更宽的模式调用 `approveEscalation({ requestedMode, justification, effectiveMode: standing.mode, subject: 'command' }, { approver: ctx.get('approval'), agent: exec.agent, callId: exec.callId, toolName: 'niu', signal: exec.signal })`。审批拒绝、异常或缺少审批能力时不执行命令。当前组合未广告升级字段时，传入 `sandbox_permissions` 或非空 `justification` 返回 `ToolArgsError`。
- 受限模式（非 `danger-full-access`）且存在策略时，调用 `sandbox.confine(argv, policy, signal)` 包装 argv，返回 `{ argv, enforcement, denialSignatures, runnerFailureRules }`。
- 策略不存在且 sandbox 服务不存在时，不包装命令；组合挂载了 `ctx.sandbox` 但无法解析策略、之前可用的 sandbox 服务被卸载、或请求受限策略但缺少 sandbox 服务或所需 helper 时，拒绝执行未受限命令并抛出错误（`SandboxUnavailableError` 或带 `refusing to run the command unconfined` 的启动错误）。
- `danger-full-access` 不包装命令，不限制文件写入。结算时 `classifySettled` 在 `wrap === undefined` 且策略存在时返回 `{ mode: policy.mode, denied: false }`；结果**不包含 `enforcement` 字段**，也不声称任何强制强度。这与安装版 DSH 中 `dsh-bash-sandbox` 文档表的描述一致：`danger-full-access` 不咨询 provider，结果携带 `sandbox: { mode, denied: false }`（该包源码在 `mode === 'danger-full-access'` 时同样只附加 `{ mode, denied: false }`）。
- 沙箱 helper 通过动态 `import('@deepseek-ai/dsh-sandbox')` 获取，类型直接以宿主模块声明为准（`SandboxHelpers` 派生自 `typeof import('@deepseek-ai/dsh-sandbox')`，不再手写宿主签名）。所需导出包括 `ESCALATION_TARGETS`、`sandboxDenialMarker`、`escalationHintMarker`、`classifyRunnerFailure`、`matchesSignature`、`isRunnerSpawnFailure`、`SandboxUnavailableError`、`SandboxEscalationError`、`validateEscalationArgs` 与 `approveEscalation`（`sandboxPermissionsDescription` 可选）。helper 加载失败或缺少导出时降级为不含升级参数的工具，且不缓存失败结果。
- 结算时调用 `classifyRunnerFailure` 判定 runner 失败。命中时抛出 `SandboxUnavailableError`，不返回普通退出码。`matchesSignature` 命中拒绝时设置 `denied: true` 并附加沙箱提示；其他情况按正常结果返回。
- 结果中的 `sandbox` 事实在受限命令被包装时包含 `mode`、`denied` 与 `enforcement`（Windows 为 `partial`），runner 失败时另含 `runnerFailed: true`；未受限的 `danger-full-access` 只包含 `mode` 与 `denied: false`。模型可见文本包含对应的 `[sandbox: ...]` 标记与升级提示。
- Windows 沙箱的 `enforcement` 为 `partial`：限制写入，不限制读取与网络。`workspace-write` 允许写工作区与私有临时目录；`read-only` 禁止写入工作区。

## 8. 后台任务

- 组合中存在 `jobs` 服务且 `enableRunInBackground !== false` 时，`run_in_background: true` 立即创建 job 并返回 `{ kind: 'background', jobId, cwd }`。
- 超时转后台还需 `promoteOnTimeout=true`：前台命令同样作为 job 启动并等待；超时返回 `{ kind: 'promoted', jobId, cwd, timeoutMs, output }`，命令继续运行，可通过 `job_output` 与 `job_kill` 操作。
- job 记录使用 `kind: 'niu'`，`label` 为命令文本，携带 `toolCall`（`callId`、`rootCallId`）与可用的 `owner`（`exec.agent.id`）。输出流实现 `readFrom` 读取接口，`run` 返回 `{ cancel(reason), done() }`。取消时将停止原因传递给进程终止逻辑；取消后的停止等待上限为 `min(terminateGraceMs + 1000, 2147483647)` 毫秒。
- job 结算分类：取消请求发生在进程仍在运行时由人工停止主导，状态为 `killed`；进程已退出后迟到的取消不覆盖已记录的结果。其余情况有 `exitCode`（含非零退出码）时为 `completed` 并携带 `exitCode`，被信号终止时为 `failed` 并说明 `signal`，既无退出码也无信号时为 `failed` 并报告 `process ended without an exit status`，不会用退出码 0 冒充成功。被取消的非前台调用在等待结束时抛出 `ABORTED`。
- 后台输出读取沿用内存尾部窗口：`readFrom` 的 `lossy` 为真时，超时转后台结果渲染 `[some output was dropped from memory; output saved so far: <path> (may be incomplete when the job ends)]`；尚无可用路径时渲染 `[some output was dropped from memory; no complete output file is available]`，不再承诺 `full output`。spill 达到上限时后端只返回 `spillTruncated: true` 而不提供 `spillPath`；`dsh-jobs-local` 的 pump 只读取 `text/nextOffset/lossy/spillPath`，不转发 `spillTruncated`，因此 `JobView.output.spillPaths` 不会包含仅保存前缀的文件，后续 `job_output` 无法报告其路径。超时转后台的 `output` 同时携带根据运行期间 stderr 已观测到的拒绝签名生成的沙箱标记与升级提示（runner 失败只能等进程退出后分类）。
- 组合中不存在 jobs 服务或 `enableRunInBackground: false` 时，schema 不包含 `run_in_background`，超时直接终止进程树（不转后台）；插件不提供替代后台机制。

## 9. 配置

配置 schema 使用 `@deepseek-ai/schemastery`，全部可选且顶级字段全部声明 `.volatile()`：DSH 的 `settings.describe()` 只列 volatile 字段，非 volatile 的 schema 不会出现在设置命名空间里。字段名、类型、默认值与数值边界集中定义在 `src/config-defaults.ts` 的 `CONFIG_FIELDS`，`DEFAULT_CONFIG`、schema 与进程层默认值均由该表派生：

| 键                      | 类型                          | 默认       | 说明                                                                                      |
| ----------------------- | ----------------------------- | ---------- | ----------------------------------------------------------------------------------------- |
| `runtimePath`           | string                        | `''`       | 显式 `niu.exe` 路径；非空时为权威值，无效即失败，不退回内置；不展开环境变量               |
| `defaultTimeoutMs`      | integer `1..2147483647`       | `120000`   | 前台默认超时（毫秒）                                                                      |
| `maxTimeoutMs`          | integer `1..2147483647`       | `600000`   | 单次调用 `timeoutMs` 上限                                                                 |
| `outputTailBytes`       | integer `1..MAX_SAFE_INTEGER` | `64000`    | 每个输出流在内存保留的尾部字节数                                                          |
| `outputSpillBytes`      | integer `1..MAX_SAFE_INTEGER` | `67108864` | 每个输出流 spill 上限（默认 64 MiB）；超过上限只保存前缀并报告 `spillTruncated: true`     |
| `terminateGraceMs`      | integer `0..2147483647`       | `3000`     | 终止进程树后的宽限与强制清理等待（毫秒）                                                  |
| `enableRunInBackground` | boolean                       | `true`     | 存在 jobs 服务时提供 `run_in_background` 并允许超时转后台；`false` 时同时禁用后台与转后台 |
| `promoteOnTimeout`      | boolean                       | `true`     | 后台可用且 jobs 存在时，前台超时转后台继续运行；`false` 时超时直接终止                    |
| `promptGuidance`        | boolean                       | `true`     | 注入默认使用 `niu` 执行 bash 类工作的简短提示段；`false` 时任何提示段都不注入             |

插件激活时调用 `validateConfig`：所有数值字段必须是整数且落在表定义范围内（计时器上界 `2_147_483_647`，避免 Node 计时器溢出）；`defaultTimeoutMs` 不得超过 `maxTimeoutMs`；`outputSpillBytes` 不得小于 `outputTailBytes`。校验失败时激活报错并说明字段名与边界。`runtimePath` 与内置 payload 二选一，配置值优先；环境变量不能覆盖，也不探测 PATH 或系统安装目录（D1 决策：显式配置或随包运行时，避免宿主环境漂移、保证行为确定）。

volatile 字段在 Cordis 配置中以 `Volatile<T>` 引用传入，`liveConfig()` 将读取代理为普通 `NiuConfig`，每次访问调 `.get()` 取当前快照。`loader/volatile-update` 时重算 runtime 与提示段并 `refresh()` 工具定义，因此保存后无需重载插件。

纯校验函数位于无 schemastery 依赖的 `src/config-validation.ts`：`configIssues()` 返回带字段名的全部问题，`validateConfig()` 抛出首个问题。`src/config.ts` 在 `Config` 上覆盖 Standard Schema 协议的 `~standard.validate`，单字段约束由 schemastery 负责，跨字段约束复用 `validateConfig()`；Cordis 的 `resolveConfig` 在配置写入提交前调用该入口，因此 Host 写入路径同样拒绝 `defaultTimeoutMs > maxTimeoutMs` 与 `outputSpillBytes < outputTailBytes`。

### 9.1 客户端配置页

- `src/client.tsx` 构建为 `dist/client.js`，由 `package.json` 的 `exports["./client"]` 暴露；`dsh.client` 声明 `platform: web` 并注入 `@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-settings`、`@deepseek-ai/dsh-client-ui-plugin-manager`。客户端运行时只依赖宿主模块表提供的 `react`（含 `react/jsx-runtime`），不 require UI primitives。
- 客户端插件声明 `inject = ['slots', 'locale', 'configForms']`，通过 `configForms.get<NiuSettings>('niu')` 读取 Host 配置条目 `niu` 的 `ConfigForm`，并在 `configForms.whileServed(['niu'], …)` 可用后注册 `plugins.bundle.config`（key `dsh-niu-shell`）；组件通过 `useSyncExternalStore` 订阅表单快照。
- 页面自绘控件与卡片：分区标题 + 卡片容器，四组为运行时、超时与后台任务、输出与终止、提示词；样式只用 `--dsw-alias-*` 与 `--dsw-radius-*` token。字段与第 9 节一致：`runtimePath` 为文本框（留空用内置）；数字字段带单位与默认值，字节字段旁注易读换算；布尔用开关，`promoteOnTimeout` 在 `enableRunInBackground` 关闭时禁用并追加依赖说明。
- `src/client-logic.ts` 提供纯逻辑：`draftFromValue()` 把快照转成草稿字符串；`validateDraft()` 做整数字段解析与范围检查，再调用共享 `configIssues()` 映射字段级错误；`buildOps()` 只输出变化字段的 `set`、空字符串且已覆盖时输出 `unset`。保存调用 `form.mutate(ops, baseRevision)`，`baseRevision` 取开始编辑时的 `state.revision`；`true` 后等快照刷新清空草稿，`false` 保留草稿并提示可能被其他页面修改，抛错提示保存失败可重试。`state.user` 中存在该字段即视为已自定义，可点“恢复默认”提交 `unset`。
- 字段标签、提示与保存状态文案在 `src/client.tsx` 的中英文资源中维护，随客户端 bundle 发布。`locale/en.json` 与 `locale/zh.json` 仅保留插件元数据。

## 10. 系统提示与技能边界

- `promptGuidance !== false` 时，通过 `ctx.systemPrompt.section(...)` 注入独立英文系统段，名称为 `tool:niu`，顺序为 `getSectionOrder('TOOL_PWSH') + 5`，`interpolate: false`。该段只负责 Shell 选择；独立系统段不随工具作用域隐藏，因此以工具可用性条件开头：

```text
## Shell choice (niu)
When the `niu` tool is available to the current agent, use it by default for bash-like command-line work on this Windows host: pipelines, loops, scripts, Unix utilities, git, builds and tests. Use `pwsh` only when the task specifically requires PowerShell semantics or APIs (for example, .NET, registry, services, CIM/WMI, remoting); do not use it merely as a generic command launcher.
```

- `DESCRIPTION` 是工具定义的执行契约，与系统段职责分离：说明整段脚本作为单 argv 传入、不套 `bash -lc`、新进程与 `workdir`/`cd` 语义、Bash builtin/`winuxcmd` applet 与外部程序发现、输出/spill、超时、路径与 `/tmp`、沙箱策略及升级路径、命令长度与参数顺序；不再重复默认 Shell 选择。
- `promptGuidance=false` 时不注入任何提示段：运行时可用时不注入 `PROMPT_SECTION`，运行时不可用时也不注入 `UNAVAILABLE_SECTION`。
- 运行时不可用且 `promptGuidance` 未禁用时，提示段改为建议使用 `pwsh`；`DESCRIPTION` 使用 `UNAVAILABLE_DESCRIPTION` 说明运行时不可用与恢复建议。
- 插件不注册 skill：不包含 `skill/` 目录、skill 加载模块、`registerSkill` 配置或 `ctx.inject(['skills'])` 分支。
- 工具注册、提示段与事件监听在插件释放时清理。

## 11. 源码结构

```text
src/
  index.ts                        # Cordis 入口：name、inject、apply
  contracts.ts                    # 跨层共享契约：工具名、参数与结果 DTO、toolAborted
  config-defaults.ts              # 配置字段表、默认值与边界（纯数据）
  config.ts                       # schemastery 配置 schema、Standard Schema 校验挂接与后台能力判断
  config-validation.ts            # Host/客户端共用的纯配置校验
  client.tsx                      # 浏览器端配置页与客户端插件入口
  client-logic.ts                 # 客户端草稿、校验与 ops 纯逻辑
  prompt.ts                       # 工具描述、提示段与不可用提示
  plugin/register.ts              # 工具与提示段生命周期、能力刷新
  runtime/locate.ts               # runtimePath 与内置运行时解析
  runtime/payload.ts              # manifest 校验、路径安全与 SHA-256
  runtime/bundled.ts              # payload 校验与物化
  process/launch.ts               # 进程启动、退出与超时/取消
  process/output.ts               # 输出缓冲、spill 与按偏移读取
  process/terminate-tree.ts       # 绝对路径 taskkill、进程树终止与宽限强制清理
  process/environment.ts          # 环境构造与受管快照合并
  process/workdir.ts              # cwd 解析与 workdir 校验
  process/command-line.ts         # 命令行长度计算与校验
  sandbox/types.ts                # 沙箱事实类型 SandboxFacts
  sandbox/policy.ts               # 策略解析、helper 加载与 argv 包装
  sandbox/approval.ts             # 沙箱升级校验与审批
  sandbox/outcome.ts              # runner 失败与拒绝分类
  jobs/background.ts              # jobs 适配、超时转后台、结果分类与清理
  jobs/render.ts                  # 后台 job 增量输出与沙箱提示渲染
  jobs/kind.ts                    # job kind 类型扩展
  tool/params.ts                  # 参数约束与参数校验
  tool/errors.ts                  # 启动错误分类（取消错误在 contracts.ts）
  tool/define.ts                  # 工具定义、schema 与呈现
  tool/execute.ts                 # 执行主流程
  tool/render.ts                  # 前台与转后台的模型可见文本渲染
  tool/schema.ts                  # 输出 schema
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
tsdown.config.ts
tsconfig.client.json
README.md
CHANGELOG.md
LICENSE
```

工程化配置文件还包括 `eslint.config.ts`、`.prettierrc.json`、`.prettierignore`、`.versionrc.mjs`、`.commitlintrc.json`、`.husky/`、`.github/workflows/test.yml`、`.github/workflows/release.yml` 与 `pnpm-workspace.yaml`。

约束：

- `runtime/*`、`process/*` 等核心模块不访问宿主对象；宿主对象只由 `plugin/register.ts`、`jobs/background.ts`、`sandbox/*` 等边界模块读取。
- 工具对外契约以单一定义为准，schema 与 TypeScript 类型保持一致。
- 错误分为参数错误（`ToolArgsError` 等宿主错误类）、运行时不可用错误与进程/沙箱执行结果。
- 插件不是 `ShellExecutor` seam 提供者，不修改 DSH 的 shell 执行器组合。

## 12. 构建、测试与发布

### 12.1 编译与工具链

- TypeScript ESM 工程，`moduleResolution: NodeNext`。`pnpm run build` 由 `tsdown`（`tsdown.config.ts` 的 Host、Client 两组配置）执行：Host 代码以 `unbundle` 模式输出到 `dist/` 并生成类型声明（`dts`），保留 `src/` 目录结构——`src/runtime/bundled.ts` 依赖 `import.meta.url` 的相对路径定位 `vendor/niu` 的随包 payload，不能打成一个文件；`src/client.tsx` 另以 CJS 打包为 `dist/client.js`，包成 `window.__ModuleLoader__.load` 的模块工厂，外部化 `react`、`react-dom`、`react/jsx-runtime` 与 `@deepseek-ai/*`。构建前清空 `dist/`。
- `pnpm run typecheck` 由 `tsc` 完成：`tsconfig.json`（`noEmit`，覆盖 `src/`、`test/` 与配置文件，启用 strict 检查、`verbatimModuleSyntax` 与 `@/*` → `./src/*` 路径别名）与 `tsconfig.client.json`（只检查 `src/client.tsx`：`DOM` lib、`react-jsx`、`moduleResolution: Bundler`）。
- 代码风格：ESLint flat config（`eslint.config.ts`）与 Prettier（`.prettierrc.json`）；Husky 提供 `pre-commit`（lint-staged）与 `commit-msg`（commitlint）钩子。
- 包管理器为 pnpm；`@deepseek-ai/*` 宿主包与 `@types/node` 用于类型检查与测试，构建用 `tsdown`，测试用 `vitest`。

scripts：

| 脚本                      | 命令                                                  |
| ------------------------- | ----------------------------------------------------- |
| `sweep`                   | `rimraf dist`                                         |
| `build`                   | `tsdown`                                              |
| `typecheck`               | `tsc -p tsconfig.json && tsc -p tsconfig.client.json` |
| `test`                    | `pnpm run build && pnpm run typecheck && vitest run`  |
| `lint` / `lint:fix`       | `eslint . --cache` / `eslint . --fix --cache`         |
| `format` / `format:check` | `prettier --experimental-cli --write .` / `--check .` |
| `release`                 | `commit-and-tag-version -t v`                         |
| `prepack`                 | `pnpm run build`                                      |
| `prepublishOnly`          | `pnpm test`                                           |
| `prepare`                 | `husky`                                               |

版本生成由 `.versionrc.mjs` 配置：`skip.commit` 与 `skip.tag` 为 true，生成器只更新 `CHANGELOG.md` 与 `package.json`，提交与打 tag 由维护者完成。CHANGELOG 使用自定义模板，在版本段落顶部插入中英文更新重点占位块，类型为 `ci`、`build`、`style`、`revert` 的提交不显示。

### 12.2 发布包

- `package.json` 的 `exports` 为 `"."` → `./dist/index.js`，`"./client"` → `./dist/client.js`，`"./locale/*.json"` → `./locale/*.json`，`"./icon"` → `./icon.svg`；无 `./package.json` 导出。`dsh.client` 声明 `platform: web` 与三个客户端注入服务。
- `files` 限定为 `dist`、`vendor/niu`、`cordis.patch.yml`、`locale/*.json`、`icon.svg`。npm 自动带入 `README.md`、`LICENSE` 与 `package.json`；`CHANGELOG.md` 不包含在发布包内。
- `dsh.bundle.patch` 指向 `./cordis.patch.yml`。
- 发布到 npm 时公开访问，默认 `latest` dist-tag；预发布版本使用版本号中的第一个标识作为 dist-tag。

### 12.3 测试

单元测试不依赖 `niu.exe`，使用 Vitest 5。`vitest.config.ts` 将 `@` 解析到 `src/`，匹配 `test/**/*.test.ts`，`testTimeout` 为 15000，`hookTimeout` 为 30000。

覆盖范围：

- `runtime/payload`：manifest 校验、坏 schema、缺 blob、大小或哈希不符、路径遍历、重复路径与路径规范化。
- `runtime/bundled`：fixture payload 物化后的目录布局、硬链接别名、幂等复跑、已存在缓存目录、损坏 `.ready` 标记拒绝与清理后重新物化、rename 竞争后采用有效缓存并清理临时目录、硬链接失败时回退复制。
- `runtime/locate`：`runtimePath` 优先、无效值不回退、默认使用内置运行时。
- `process/output`：小输出不 spill、完整 spill、达到 `outputSpillBytes` 上限的部分 spill（`spillTruncated`/`spillBytes`、`readFrom` 不报 `spillPath`）、跨读取边界的 UTF-8 多字节/四字节字符完整性、按偏移读取与 lossy，以及 spill 写入失败时删除残留文件。
- `process/environment`：`DSH_*` 剥离、固定变量、受管快照覆盖。
- `process/command-line`：32000 字符上限、MSVC/libuv 引号转义长度计算（含大量引号）与包装后长度限制。
- `process/workdir`：目录校验、相对路径解析，以及 `executeNiu` 通过 `workingDirectory.ensure` 获取会话 cwd / 回退 `process.cwd()`。
- `process/launch` 与 `process/terminate-tree`：退出码、spawn 失败、超时终止、abort、绝对路径 `taskkill`、宽限到期再次强杀并销毁流。
- `tool/params`、`tool/render`、`tool/define`、`tool/execute`：参数约束、能力相关的参数广告（后台/转后台/升级）、占位工具同一参数面与调用/结果呈现、全部输出标记（含上限 spill 提示）、未知退出状态不显示成功退出码、超长 argv 拒绝为参数错误、超时默认值与上限钳制、缺少 jobs 时拒绝后台、registry 拒绝时回退前台、启动错误分类与取消错误 `ABORTED`。
- `sandbox`：策略解析、升级审批与未广告字段/配对校验归类（含空白 justification 拒绝）、缺失 sandbox 时 fail-closed、拒绝与 runner 失败分类、运行中拒绝签名事实，以及真实 `@deepseek-ai/dsh-sandbox` helper 的批准、拒绝、取消、不可用与预中止路径。
- `jobs`：前台完成、超时转后台、后台 job 输出偏移、取消传播、记录清理、`killed`/`completed`/`failed` 分类与迟到取消、终止等待上限钳制、清理失败警告、`registry.wait` 返回后到达 abort 的停止与拒绝、promoted 结果的沙箱提示与升级提示。
- `register`：工具与提示段注册、LOADING 基线到 ACTIVE 升级、陈旧 helper 加载取消、jobs/sandbox 服务装卸重注册、注册失败回滚、dispose 阻止迟到注册、helper 加载失败降级、占位工具参数面与呈现一致、`promptGuidance=false` 全抑制。
- `config` / `config-defaults`：默认值单一来源一致性、数值边界与交叉校验。
- `layering`：`jobs/*`、`sandbox/*` 不反向导入 `tool/*`、`prompt.ts`、`plugin/*`。
- `client`：客户端 bundle 的模块注册、服务注入、配置表单字段顺序、slot 注册与释放清理；表单模型由测试替身模拟，不启动真实浏览器。
- `tooling/changelog-config`：CHANGELOG 模板包含待填写的更新重点占位块。

集成测试位于 `test/integration/`，默认跳过；设置 `DSH_NIU_IT=1` 后由 Vitest 使用真实 `niu.exe` 运行。`test/integration/tool.test.ts` 覆盖：

- `echo hi`、`exit 7` 与中文输出；
- `pnpm --version` 与 `.cmd` 垫片；
- 包含单引号、双引号、`$` 与反斜杠的参数传递；
- 相对 `workdir` 与 `pwd`；
- 无 jobs 时的超时终止、转后台模式下 `promoteOnTimeout=false` 的终止，以及带 jobs 的 abort 清理；
- 超过 1 MB 输出的 `truncated` 与完整 spill，以及受 `outputSpillBytes` 上限截断的部分 spill；
- 后台任务、超时转后台与 job 取消。

`test/integration/jobs-registry.test.ts` 使用真实 `@deepseek-ai/dsh-jobs-local` registry 与真实 `niu.exe` 覆盖：前台超时升级为后台 job 并泵送输出至完成、后台输出泵送与 `spillPaths`、运行中 job 取消结算为 `killed`、已完成后迟到取消保持 `completed`、前台超时内完成清理内部记录、owned job 的会话可见性与 `JOB_FOREIGN_SESSION` fence，以及默认与最大 `terminateGraceMs` 下 abort 后无残留记录且无清理警告。

说明：`test/integration/tool.test.ts` 中 jobs 相关场景仍注入测试辅助 `FakeJobs`；真实 registry 集成由 `test/integration/jobs-registry.test.ts` 独立覆盖。

质量检查：

- `pnpm run typecheck` 无错误。
- `pnpm run lint` 与 `pnpm run format:check` 通过。
- `pnpm test` 通过；设置 `DSH_NIU_IT=1` 后集成测试通过。
- `pnpm pack --dry-run` 的文件列表符合第 12.2 节的发布包范围。
- 代码中不存在 shell 拼接、`cmd /c`、`exec` 字符串、不受控的 PATH 查找、skill 残留、旧配置键名与对 DSH 安装目录的修改。

当前测试统计：设置 `DSH_NIU_IT=1` 后 29 个测试文件、159 项全部通过；默认运行（未设置 `DSH_NIU_IT`）时 27 个测试文件通过、2 个跳过，140 项通过、19 项集成用例跳过（`test/integration/tool.test.ts` 12 项、`test/integration/jobs-registry.test.ts` 7 项）。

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
7. `timeoutMs=1000` 与 `sleep 5`：默认（`enableRunInBackground=true`、`promoteOnTimeout=true`、jobs 可用）模式下转入后台，`job_kill` 后无残留进程；`promoteOnTimeout=false` 或 `enableRunInBackground=false` 时超时终止且无残留进程；abort 路径不产生孤儿 `niu.exe`。
8. 超过 1 MB 输出：`truncated=true`，spill 文件存在、可读；在默认 64 MiB 上限内内容完整；若输出超过 `outputSpillBytes`，spill 只保存前缀且结果给出 `spillTruncated=true` 与 `[output truncated; saved first N bytes to: <path>]`。
9. 在 `workspace-write` 模式下写工作区外文件：结果与内置 `pwsh` 一致，并给出拒绝标记或允许事实。
10. 通过 profile 的 `plugin_manager install_bundle` 安装后，工具与提示段正常注册；禁用后两者消失且无残留进程；卸载后清理记录；日志显示运行时来源。
11. `runtimePath` 指向可用的外部 `niu.exe` 时以 config 来源运行；无效值不回退内置运行时。
12. 解包 `npm pack` 产物后，payload 物化与 `niu.exe` 执行成功。

## 14. 已知限制

- 仅支持 Windows x64；其他平台不注册工具。
- 不提供环境变量、PATH、标准安装目录、Git Bash 或 WSL 回退；只使用显式 `runtimePath` 或随包内置运行时（确定性设计）。
- 不支持 PTY、全屏 TUI 与需要交互式终端的程序；`niu -c` 不加载 rc 与插件。
- 运行时不包含自动更新机制；更新 niu 需要发布新的插件版本。
- 运行时载荷约 68 MB（唯一内容）；首次物化在跨卷或文件系统不支持硬链接时会复制约 68 MB。
- `outputSpillBytes` 之外的内容不写入 spill 文件，此时只保留前缀并标记 `spillTruncated: true`；spill 文件不会自动删除（写入失败时清理残留文件）。
- 进程树终止依赖 `%SystemRoot%\System32\taskkill.exe`；系统缺少、禁止或调用失败时，`child.kill()` 回退可能无法终止全部孙进程。
- 受限沙箱为 `partial` enforcement，仅限制写入；读取与网络不受限制。`danger-full-access` 不包装命令，结果中的 `sandbox` 只有 `mode` 与 `denied: false`，没有 `enforcement`。
- 运行时缓存不随插件卸载删除，需要手动清理。
- `/tmp` 等路径由 shell 解释，与原生程序或 DSH 文件工具的解释可能不同；跨边界时使用 `cygpath -w` 或 `$TEMP`。

## 15. 依据

- DSH 0.3.0-rc.2 的文档与实现：`docs/shell.md`、`docs/tool-catalog.md`、`docs/config-catalog.md`、`packages/shell/*`，以及安装目录中 `@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-jobs`、`@deepseek-ai/dsh-sandbox`、`@deepseek-ai/dsh-system-prompt` 的类型声明；package.json 的 DSH 版本范围声明为 `^0.3.0-rc.1 || ^0.3.1-rc.1`。
- 安装版 `@deepseek-ai/dsh-bash-sandbox` 的 README 与源码：`danger-full-access` 不咨询 provider，结果携带 `sandbox: { mode, denied: false }`（无 `enforcement` 字段）；受限运行才带 `enforcement` 事实。本插件的 `danger-full-access` 结果形态与之保持一致。
- DSH 插件实践与配置文档：`docs/plugin-development.md`、`docs/host-plugin.md`、`docs/practices.md`、`docs/configuration.md`。
- Niubash 1.5.7（GNU Bash 5.3、winuxcmd 183 个 applet、niugit 2.56.0）及其附带许可证。
- 工具行为基线：`dsh-niubash-windows@0.4.0` 的工具接口约定；本项目的实现语言与源码组织独立。
