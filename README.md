# niu-shell workspace

`niu-shell` 的 pnpm workspace monorepo，包含面向不同 agent host 的 niu-shell 插件。

## 目录

- [`packages/dsh-niu-shell`](./packages/dsh-niu-shell) — DSH 插件发布包（npm：`dsh-niu-shell`），包含 Host 入口、浏览器设置页与插件文档
- [`packages/pi-niu-shell`](./packages/pi-niu-shell) — Pi CLI agent 扩展发布包（npm：`pi-niu-shell`）
- [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — DSH 插件架构说明

## 开发

环境要求：Node.js `^24.22.3 || >=26.13.1`，pnpm `12.29.0`。

```sh
pnpm install
pnpm run build
pnpm run typecheck
pnpm test
pnpm run lint
pnpm run format:check
```

根脚本通过 `pnpm -r` 聚合到 `packages/*`；各包的安装、配置与使用说明见其 [dsh-niu-shell README](./packages/dsh-niu-shell/README.md) 与 [pi-niu-shell README](./packages/pi-niu-shell/README.md)。
