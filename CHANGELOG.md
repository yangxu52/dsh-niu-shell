# Changelog

## 0.1.0 — unreleased

### 新增

- 提供 Windows x64 上的 `niu` 工具：`command` 作为单个 argv 元素传给 `niu.exe -c`，每次调用启动独立进程；支持 `workdir`、`timeoutMs`、后台任务与超时转后台。
- 内置 Niubash 1.5.7 完整发行物（`niu.exe`、`winuxcmd`、`niugit` 与许可证）。运行时以 manifest 和内容寻址 blob 保存，首次激活时物化到 `%LOCALAPPDATA%\dsh-niu-shell`，不可用时使用 `%TEMP%\dsh-niu-shell`。运行时来源为 `runtimePath` 或内置运行时。
- 每个输出流按 UTF-8 解码，内存保留尾部（默认 64000 字节）；溢出时提供完整输出 spill 文件（默认上限 64 MiB）。
- 接入 DSH 沙箱与升级审批：`workspace-write` 与 `read-only` 经 Windows ACL 沙箱包装，`danger-full-access` 不限制写入。
- 取消与超时终止通过 `taskkill /F /T /PID` 终止进程树，失败时回退到 `child.kill()`；`terminateGraceMs` 控制终止后的宽限时间。
- 提供 `promptGuidance` 提示段；不包含内置 skill。

### 测试

- 单元测试与使用 `niu.exe` 的集成测试覆盖 exitCode、UTF-8、`pnpm` `.cmd` 垫片、引号与特殊字符、workdir、超时终止、abort、truncated/spill、后台任务与超时转后台。
