# Niu bash for Windows

`dsh-niu-shell` 添加 `niu` 工具：在 Windows 上通过随包内置的 Niubash（GNU Bash 5.3）执行 bash 命令，不经过 WSL 或 MSYS。内置的 `pwsh` 工具保持不变。

- `command` 作为 `niu.exe -c` 的单个 argv 参数直接传递，不做外层 shell 拼接。
- 支持前台与后台任务、超时转后台、输出尾部截断与完整输出落盘（spill）、宿主沙箱策略与升级审批。
- niu 版本固定在包内；运行时只来自 `runtimePath` 配置或内置运行时，不自动探测 PATH。

当前版本为脚手架，功能尚未完成。完整配置项、限制与卸载步骤见 README（发布前补全）。
