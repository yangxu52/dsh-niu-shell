# dsh-niu-shell

在 Windows 上为 DeepSeek Harness（DSH）提供 `niu` 工具的 npm 插件：通过随包内置的 Niubash（GNU Bash 5.3，Windows 原生实现）执行 bash 命令，与内置的 `pwsh` 工具并存。

> 状态：脚手架阶段。当前版本只有包骨架，`niu` 工具尚未实现，请勿安装到实际使用的 profile。

## 文档

- [插件详情页文案](./docs/DETAIL.md)。

## 计划中的工具

工具名为 `niu`，参数以 `command` 为核心，由内置的 Niubash 1.5.7 执行；不会修改 DSH 安装目录，也不依赖系统 PATH 上的 niu 或 Git Bash。完整的行为、配置项、回退行为、已知限制与卸载/回滚步骤将在实现完成时写入本 README。

## 许可

Apache License 2.0，见 [LICENSE](./LICENSE)。实现完成后，随包内置的 Niubash 运行时将原样保留其发行物自带的许可文件（位于 `vendor/niu` 下）。
