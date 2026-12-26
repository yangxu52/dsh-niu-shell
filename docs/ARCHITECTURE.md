# dsh-niu-shell 架构

## 1. 定位与边界

`dsh-niu-shell` 为 DeepSeek Harness（DSH）提供 Windows x64 上的 `niu` 工具，通过 Niubash（GNU Bash 5.3，Windows 原生实现，无 MSYS 层）执行 bash 命令。工具与 DSH 内置的 `pwsh` 并存，不替换内置 shell 执行器。

- 运行时只来自显式配置的 `runtimePath` 或插件管理的内置运行时；不探测 `PATH`、环境变量、系统已安装的 Niubash、Git Bash 或 WSL。
- 插件不随包携带运行时；内置运行时由插件下载到用户目录并按版本管理。
- 平台限定 `win32` + `x64`；DSH 版本范围为 `>=0.3.0-rc.1 <0.4.0`。

## 2. 模块分层

| 层           | 主要文件                                                                                                                                                                                          | 职责                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 入口与注册   | `packages/dsh-niu-shell/src/index.ts`、`packages/dsh-niu-shell/src/plugin/register.ts`、`packages/dsh-niu-shell/src/prompt.ts`                                                                    | Cordis 入口、工具与提示段注册、配置变更与运行时切换后的刷新、生命周期清理  |
| 配置         | `packages/dsh-niu-shell/src/config-defaults.ts`、`packages/dsh-niu-shell/src/config.ts`、`packages/dsh-niu-shell/src/config-validation.ts`                                                        | 字段单一来源、默认值与边界、schema、Host/客户端共享校验                    |
| 工具层       | `packages/dsh-niu-shell/src/tool/*`、`packages/dsh-niu-shell/src/contracts.ts`                                                                                                                    | 参数校验、工具定义与呈现、执行编排、结果渲染                               |
| 调度与策略   | `packages/dsh-niu-shell/src/jobs/*`、`packages/dsh-niu-shell/src/sandbox/*`                                                                                                                       | 后台任务适配、超时转后台；沙箱策略、权限审批与结果分类                     |
| 进程层       | `packages/dsh-niu-shell/src/process/*`                                                                                                                                                            | 进程启动、超时/取消、进程树终止、输出捕获、环境与工作目录                  |
| 运行时层     | `packages/dsh-niu-shell/src/runtime/locate.ts`、`packages/dsh-niu-shell/src/runtime/managed.ts`、`packages/dsh-niu-shell/src/runtime/probe.ts`、`packages/dsh-niu-shell/src/embedded-contract.ts` | 运行时解析、内置版本管理与校验、自定义 `niu.exe` 探测、Host/客户端共享类型 |
| 宿主接口     | `packages/dsh-niu-shell/src/plugin/embedded-routes.ts`                                                                                                                                            | 内置运行时的同源前缀路由                                                   |
| 客户端设置页 | `packages/dsh-niu-shell/src/client.tsx`、`packages/dsh-niu-shell/src/client-logic.ts`                                                                                                             | 配置表单、运行时交互、草稿与校验逻辑、中英文文案                           |

依赖方向：工具层 → 调度与策略 → 进程层。`runtime/*`、`process/*` 不访问 Cordis 宿主对象；`jobs/*`、`sandbox/*` 不反向导入工具层或插件层。`embedded-contract.ts` 与 `config-validation.ts` 为无副作用的纯模块，可同时被 Host 与浏览器端使用。

## 3. 配置系统

- `config-defaults.ts` 定义字段名、类型、默认值与数值边界，`NiuConfig`、UI 字段顺序与测试都从这里派生。
- `config.ts` 使用 `@deepseek-ai/schemastery` 定义配置 schema，并实现 Standard Schema 校验入口；运行时配置字段均为 volatile，`liveConfig()` 把最新快照包装为只读 `NiuConfig`，每次读取取得当前值。
- 跨字段约束由 `config-validation.ts` 的 `configIssues()` / `validateConfig()` 负责：`defaultTimeoutMs <= maxTimeoutMs`、`outputSpillBytes >= outputTailBytes`。Host 写入与插件激活复用该函数，客户端 `validateDraft()` 也调用同一函数并映射为字段级错误。
- 配置更新时，插件重新解析运行时、刷新提示段并重建工具定义，因此保存后无需重载插件。

## 4. 客户端设置页

### 注册与数据流

- `packages/dsh-niu-shell/src/client.tsx` 构建为 `dist/client.js`，由 `package.json` 的 `exports["./client"]` 暴露，并在 `dsh.client` 中声明为 `web` 平台。React 由宿主模块表提供，不打包进 bundle。
- 插件注入 `slots`、`locale`、`configForms`；通过 `configForms.get('niu')` 取得共享表单，并在 `configForms.whileServed(['niu'], …)` 就绪后注册 `plugins.bundle.config` 的 `dsh-niu-shell` 配置页。
- 页面使用 `useSyncExternalStore` 订阅 `configForm` 快照；`NiuConfigPage` 处理 loading、unavailable、只读和 summary 视图，实际表单由 `NiuConfigForm` 渲染。字段标签、提示与状态文案维护在 `packages/dsh-niu-shell/src/client.tsx` 的中英文资源中；`locale/*.json` 仅保存插件元数据。

### 页面结构

页面顶部依次是四组卡片：**运行时配置**、**超时与后台任务**、**输出与终止**、**提示词**；底部是粘性保存栏。控件与卡片自绘，颜色和圆角使用 `--dsw-alias-*`、`--dsw-radius-*` 等宿主 token，兼容明暗主题，并用容器查询适配窄宽度。

**运行时配置**卡片固定四行：

1. **当前版本**：内置版本生效时显示 `vX（内置）` 或「未安装」；存在 `state.customRuntime` 时显示 `vX（自定义）`、「无法运行（自定义）」或「版本未知（自定义）」。
2. **版本选择**：自定义下拉列出 `state.versions`；当前生效版本不显示删除按钮，其他版本可删除；低于 `state.lkgVersion` 的版本带警告样式与提示。「保存」调用版本切换接口，只有选择发生变化且没有任务时可用。
3. **版本更新**：状态文字固定在左侧标签下方并左对齐，右侧是下载源选择器、提示图标与主按钮。「保存」与「检查更新/确认更新」共用固定宽度并右对齐。状态按优先级展示：空闲/无更新、检查中、发现新版本、已是最新、更新中、自动安装推荐版本中、检查失败、更新失败；只有「确认更新」会触发下载，更新中的按钮保持原位但禁用。
4. **自定义 Niubash 路径**：复用 `runtimePath` 字段，标签和提示在左、完整路径输入框在右，沿用底部「保存 / 丢弃」流程。

运行时卡片通过 `GET /state` 初始化，在存在待确认更新、任务进行中或需要自动安装时定时轮询；下载源选择立即提交，版本保存、删除和更新成功后刷新状态。Host 返回的 `customRuntime` 基于已保存的 `runtimePath` 探测，不依赖客户端草稿。

### 草稿、保存与校验

- `client-logic.ts` 提供纯函数：`draftFromValue()` 将快照转为字符串草稿；`formatByteSize()` 生成字节字段的易读换算；`validateDraft()` 做整数解析、字段范围与共享跨字段校验；`buildOps()` 只输出发生变化的字段，并在空字符串且存在用户覆盖时输出 `unset`。
- 数字字段显示默认值，字节字段旁注换算结果；布尔值使用开关。`promoteOnTimeout` 仅在后台执行开启时显示。
- 已自定义的字段（`snapshot.user` 中存在该键）显示「恢复默认」，提交对应字段的 `unset`。保存提交 `form.mutate(ops, baseRevision)`：成功等待快照刷新；rejected 表示版本冲突并保留草稿；异常显示保存失败可重试。页脚同时提示未保存、只读和保存状态。

## 5. 运行时管理

### 来源解析

1. 非空 `runtimePath` 为权威值，必须指向实际存在且文件名为 `niu.exe` 的文件（不展开环境变量）；无效时注册错误占位工具，不回退内置运行时。
2. 未配置 `runtimePath` 时使用受管目录中的内置运行时：读取 `current` 指针；指针缺失或无效则选择版本号最高的可用已安装版本，并返回 `{ executable, origin: 'managed', version? }`。
3. 两者都不可用时注册错误占位工具，并建议改用 `pwsh`。

`probe.ts` 负责自定义路径的界面状态，不抛出异常：路径为空、不存在、不是文件、文件名不符或 `--version` 执行失败视为 `unrunnable`；可执行时先匹配输出第一行锚定的 `Niubash x.y.z`，无法识别再读取 PE `FileVersion` 资源，均失败为 `unknown-version`。探测结果按路径的修改时间和大小缓存，自定义版本会附加到运行时的 `version` 供日志展示。

### 受管目录与状态

```text
%LOCALAPPDATA%\dsh-niu-shell\
  versions\<version>\   # 从官方归档解压校验后的运行时
  current               # 当前生效版本号，原子写入
  state.json            # { source, latest? }
```

- `LOCALAPPDATA` 不可用时退化到临时目录下的 `dsh-niu-shell\`。
- 下载源偏好与检查/更新得到的 `latest` 保存在 `state.json`，不进入插件配置 schema；`latest` 仅用于提示，不代表已安装。
- 管理模块内置一个固定的推荐版本（LKG）及其归档 SHA-256，以及更新时使用的校验信息。`needsLkg()` 在当前版本不存在或低于推荐版本时为真。
- 所有已安装版本保留；切换和更新不自动清理旧版本，只有用户删除非当前版本时移除对应目录。`versions` 列表只包含具有有效 `niu.exe` 与必要 shell 文件的目录。

### 安装、更新与版本操作

- **自动安装推荐版本**：插件激活且 `needsLkg()` 为真时在后台执行，即使已配置 `runtimePath` 也会准备内置版本，但自定义路径仍优先。固定版本直接从所选下载源下载归档并用内置 SHA-256 校验，不查询最新 Release 或 `SHA256SUMS`；解压后检查必要文件并运行自检，全部通过才移入 `versions/<version>/` 并切换 `current`。旧版本保留；失败不影响当前版本并会退避重试。
- **下载源回退**：`github` 使用官方 GitHub 与 API，`ghproxy` 在二者前加 `gh-proxy.com` 前缀。请求先访问保存的首选源，源内重试后自动尝试另一源；回退不改变用户保存的首选源。下载使用流式写入、空闲超时与临时目录，结束或失败后清理。
- **检查更新** `check`：查询最新 Release 并记录 `latest`，不下载、不切换。
- **确认更新** `update`：查询最新 Release；目标版本等于当前版本时只记录 `latest`，低于当前版本时拒绝降级；目标版本已安装且可用时只切换 `current`；否则下载同源 `SHA256SUMS` 和归档，校验 SHA-256、解压、检查必要文件并自检，成功后切换 `current` 并保留所有旧版本。
- **版本切换/删除**：`selectVersion` 校验版本格式与目录可用性后原子写入 `current`；`deleteVersion` 拒绝删除当前生效版本，只删除其他有效版本目录。
- **并发与取消**：自动安装、更新、切换、删除之间互斥，进行中时新的变更操作会被拒绝；下载与更新可被中止，失败或取消均不改变当前版本并清理临时目录。
- **自检与完整性**：解压使用 Windows 系统 `tar.exe` 以保留归档内硬链接，检查 `niu.exe`、`winuxcmd/bin/bash.exe`、`winuxcmd/bin/sh.exe` 并运行 `niu.exe -c :` 自检。归档 SHA-256 不匹配或自检失败不会替换已安装版本。

### Host 接口与刷新

前缀 `/api/dsh-niu-shell/embedded`：

| 方法与路径             | 作用                                                   |
| ---------------------- | ------------------------------------------------------ |
| `GET /state`           | 返回运行时状态、版本列表、下载源、进度和自定义探测结果 |
| `POST /check`          | 检查最新版本                                           |
| `POST /update`         | 确认更新到已知最新版本                                 |
| `POST /source`         | 修改下载源偏好                                         |
| `POST /version`        | 保存并切换当前版本                                     |
| `POST /version/delete` | 删除非当前版本                                         |

`EmbeddedState` 包含 `installed`、`version?`、`latest?`、`source`、`lkgVersion`、`versions`、`job`、`executable?` 和 `customRuntime?`。所有 POST 必须为 `application/json`；路由做同源校验，非法请求会被拒绝。成功操作返回 `{ ok: true, state }`，失败返回 `{ ok: false, error, state }`。

版本保存、删除和更新成功后触发 `onChange`，Host 重新解析运行时、刷新提示段与工具定义；检查更新和修改下载源只返回新状态，不触发工具刷新。除上述路由外不提供安装、取消、移除或回退接口。

激活流程：`packages/dsh-niu-shell/src/index.ts` 以自动检查、自动安装选项调用 `applyNiu`。需要推荐版本时启动后台安装，成功后刷新工具与提示段，失败则退避重试；不需要安装且已有可用内置运行时，才在后台执行一次静默检查，仅在发现新版本时记录日志，不下载、不切换。

## 6. 工具执行

1. `execute.ts` 校验参数，解析会话 cwd 与目标 `workdir`，获取当前沙箱策略并处理可能的权限升级审批，再按策略决定是否用沙箱包装 argv。
2. 未受限时启动 `niu.exe -c <command>`；受限时启动沙箱返回的 argv。命令始终作为单个参数传入，不经过 shell 拼接。
3. 无后台需求时直接 `spawn` 并受 `timeoutMs` 约束；`run_in_background` 立即创建 job 并返回 `jobId`，不设超时；后台可用且开启 `promoteOnTimeout` 时，前台调用直接启动进程但不预先注册 job，只有到达 `timeoutMs` 仍在运行时才把现有进程交给 job 注册表并返回 `promoted`，短命令不产生 job 事件。
4. 超时、取消与终止走统一进程树终止路径：优先 `%SystemRoot%\System32\taskkill.exe /F /T /PID <pid>`，失败回退 `child.kill()`，超过 `terminateGraceMs` 后再次强杀并销毁流。
5. 输出由 `OutputStreamBuffer` 捕获：每个流保留尾部 `outputTailBytes` 字节，超出时写入 spill 文件，最多 `outputSpillBytes` 字节；超过上限只保留前缀并置 `spillTruncated`。stdout/stderr 使用 UTF-8 解码，非零退出码作为正常结果渲染。
6. 结果经 `tool/render.ts`（前台）或 `jobs/render.ts`（后台）格式化为模型可见文本；沙箱拒绝、runner 失败和升级提示由沙箱结果分类补充。

系统提示由 `prompt.ts` 管理：`PROMPT_SECTION` 指示 Agent 在 Windows 上默认使用 `niu`、仅在需要 PowerShell 语义或 API 时用 `pwsh`；工具不可用时改用 `UNAVAILABLE_SECTION`，运行时退役后返回退役文案。`promptGuidance=false` 抑制全部相关提示段。工具自身的 `DESCRIPTION` 只描述调用契约（参数、执行环境、输出与超时），不重复 shell 选择偏好。

## 7. 构建、测试与发布

- 仓库为 pnpm workspace monorepo：根 `package.json` 为 private，只放聚合脚本与工程化工具链依赖；本文介绍的发布包位于 `packages/dsh-niu-shell/`，发布元数据、类型与测试随包。同仓库另有 `packages/pi-niu-shell/`（Pi 扩展，见其 README）。
- `packages/dsh-niu-shell/tsdown.config.ts` 生成两类产物：Host 端 `dist/index.js` 及未打包的 ESM 模块（`@deepseek-ai/*` 与 Node 内置模块外部化）；浏览器端 `dist/client.js` 为 CJS 工厂，注册到宿主 `window.__ModuleLoader__`，React 由宿主提供。
- 发布包仅包含 `dist`、`cordis.patch.yml`、`locale/*.json` 与 `icon.svg`，不包含 niu 运行时或开发预览文件。
- 单元测试位于 `packages/dsh-niu-shell/test/unit/`，覆盖配置与共享校验、客户端逻辑与词典、运行时管理与探测、路由、注册生命周期、工具执行、输出、沙箱、jobs 与分层约束；集成测试位于 `packages/dsh-niu-shell/test/integration/`，默认跳过，设置 `DSH_NIU_IT=1` 后使用真实 `niu.exe` 与真实 jobs registry 运行。
- 提交前检查：`pnpm run build`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check`、`pnpm test`；发布工作流还会校验标签版本并执行 npm 发布与 GitHub Release。

## 8. 设计约束

- 仅 Windows x64；不提供 WSL、Git Bash、MSYS 或 PATH 回退；不支持交互式 PTY、全屏 TUI 或 rc 自动加载。
- `command` 长度受 Windows 命令行限制；长脚本应写入文件后执行。
- 输出内存仅保留尾部；spill 文件保留在临时目录，需手动清理；超过 spill 上限的内容不可恢复。
- 进程树终止依赖 `taskkill.exe`，不可用时回退 `child.kill()` 可能残留孙进程。
- 受管目录假设同一时间只由一个 DSH 宿主进程管理，没有跨进程锁；所有已安装版本保留到用户手动删除。
- 下载与检查需要访问 GitHub（或 gh-proxy 镜像）；只支持 `win-x64` 归档；更新只安装检查到的最新版本，不提供任意历史版本下载。
- 自定义路径若无效不会回退内置运行时；需要恢复内置运行时，清空 `runtimePath` 并保存即可。
- 运行时目录不随插件卸载删除，需要时手动清理 `%LOCALAPPDATA%\dsh-niu-shell\`。
- `/tmp` 等路径由 Bash 解释，与原生 Windows 程序或 DSH 文件工具看到的路径可能不同；跨边界时使用 `cygpath -w` 或 `$TEMP`。
