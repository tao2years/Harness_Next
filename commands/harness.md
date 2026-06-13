---
description: 运行 Harness_Next Runtime Kernel 命令。
argument-hint: "<init|compile|instance create|run start|run status|run validate|run recover|evidence command-result|evidence list|trace attach> [options]"
allowed-tools: Bash
---

按传入参数执行 Harness_Next Runtime Kernel。常用入口：

- `init --root <path>`
- `compile --root <path>`
- `instance create --root <path> --request <text>`
- `run start --root <path> --request <text>`
- `run status --root <path> --run-id latest`
- `run validate --root <path> --run-id latest`
- `run recover --root <path> --run-id latest`
- `evidence command-result --root <path> --run-id latest --subject "npm test" --exit-code 0`
- `evidence list --root <path> --run-id latest`
- `trace attach --root <path> --run-id latest --uri <trace-uri>`

```bash
! code_marker='$''{CODEAGENT3_PLUGIN_ROOT}'; claude_marker='$''{CLAUDE_PLUGIN_ROOT}'; root='${CODEAGENT3_PLUGIN_ROOT}'; if [ -z "$root" ] || [ "$root" = "$code_marker" ]; then root='${CLAUDE_PLUGIN_ROOT}'; fi; if [ -z "$root" ] || [ "$root" = "$claude_marker" ]; then root="${CODEAGENT3_PLUGIN_ROOT:-}"; fi; if [ -z "$root" ]; then root="${CLAUDE_PLUGIN_ROOT:-}"; fi; if [ -z "$root" ]; then echo "Harness plugin root missing" >&2; exit 1; fi; node "$root/scripts/harness-next.mjs" $ARGUMENTS
```
