# 代码规则

- Runtime-owned state 必须通过 runtime command 更新，不允许手改权威 JSON。
- `events.jsonl` 是权威；`state.json` 是 projection cache。
- Run event 必须带 `seq`、`prev_event_hash`、`event_hash`。
- CodeAgentCLI 插件示例优先使用 `${CODEAGENT3_PLUGIN_ROOT}`。
- hook bridge 必须解析 `CODEAGENT3_PLUGIN_ROOT`，并兼容 `CLAUDE_PLUGIN_ROOT`。
- Runtime 和 hook bridge 使用 Node.js 与 PowerShell-friendly 调用。
- 首批 Runtime 集成不依赖 bash、jq、sed 或 POSIX env expansion。
- CodeAgentCLI 是首个 Runtime Host Adapter，ccrt 是 optional trace provider。
- required gate evidence 必须由 Runtime、hook bridge 或 adapter wrapper 生成/导入封装。
