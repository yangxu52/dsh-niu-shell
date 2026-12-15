# Niu bash for Windows

`dsh-niu-shell` 为 DeepSeek Harness（DSH）添加 `niu` 工具：在 Windows x64 上通过内置的 Niubash（GNU Bash 5.3，Windows 原生实现）执行 bash 命令，不经过 WSL 或 MSYS。内置 `pwsh` 工具保持不变。

- `command` 作为 `niu.exe -c` 的单个 argv 元素直接传递，不进行外层 shell 拼接，不经过 `cmd /c`。
- 每个输出流按 UTF-8 解码；内存保留尾部字节（默认 64000 字节）。溢出时设置 `truncated` 标记并给出包含完整输出的 spill 文件路径（默认上限 64 MiB）。
- 支持 `timeoutMs`、后台任务（宿主存在 jobs 服务时）、超时转后台、`job_output` 与 `job_kill`。取消与超时终止会终止整个进程树。
- 每次调用使用当前会话的 DSH 沙箱策略与升级审批。`workspace-write` 与 `read-only` 下，argv 经宿主的 Windows ACL 沙箱接缝包装；`danger-full-access` 下不限制写入。
- 包内包含完整的 niu 1.5.7 发行物（`niu.exe`、`winuxcmd`、`niugit` 与许可证），以 manifest 和内容寻址 blob 保存；首次激活时物化到 `%LOCALAPPDATA%\dsh-niu-shell`，不可用时使用 `%TEMP%\dsh-niu-shell`。运行时不需要 postinstall，也不依赖网络或 PATH。
- 运行时来源为插件配置 `runtimePath` 或内置运行时。无效的 `runtimePath` 不退回内置运行时，而是由返回错误说明的占位工具报告。
- 仅支持 Windows x64；不提供 PTY 或交互式全屏程序支持；`niu -c` 不加载 rc 与插件。

完整配置项、运行时行为、限制以及禁用与卸载步骤见包内 `README.md`。
