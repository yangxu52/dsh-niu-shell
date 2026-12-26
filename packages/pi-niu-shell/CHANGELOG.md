# Changelog

## 0.1.0 (2026-12-26)

Initial Pi extension release.

- Add the `niu` tool with `description`, `command`, `timeoutMs` and `workdir`.
- Port the host-independent runtime, process and output modules from dsh-niu-shell.
- Add the JSON config file (`~/.pi/agent/niu/config.json`) and `/niu` management commands.
- Add session lifecycle: automatic LKG install, update check, prompt section, unavailable placeholder.
- Add unit tests and opt-in real-niu integration tests.
