# Changelog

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
