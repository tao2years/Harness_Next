# Runtime Kernel 开发验证记录

日期：2026-06-13

## 单元测试

命令：

```powershell
npm test
```

结果：

```text
tests 26
pass 26
fail 0
```

## CLI Self-loop

命令链：

```powershell
node scripts/harness-next.mjs init --root .tmp/self-loop
node scripts/harness-next.mjs run --root .tmp/self-loop --request "self loop validation"
{"hook_event_name":"PreToolUse","tool_name":"Bash"} | node scripts/hook-bridge.mjs
node scripts/harness-next.mjs validate --root .tmp/self-loop
node scripts/harness-next.mjs evidence command-result --root .tmp/self-loop --run-id latest --subject "npm test" --exit-code 0 --stdout "26 tests pass"
node scripts/harness-next.mjs validate --root .tmp/self-loop
node scripts/harness-next.mjs status --root .tmp/self-loop
```

关键结果：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

最终状态：

```json
{
  "status": "validated",
  "current_stage": "implementation",
  "event_count": 8
}
```

## 回归修复

- 修复 `node --test` 扫描 `ref_material/` 的问题，测试命令收窄到 `test/*.test.mjs`。
- 修复 Windows 下 CLI main module 判断。
- 修复 `latest` Run 指针解析。
- 修复成功 revalidation 后 projection 仍保持 blocked 的问题。
- 修正 `hooks/hooks.json` 为 CodeAgentCLI loader 期望的 `{ description, hooks }` 包装结构。
- 增加 hook bridge 追加 latest Run event ledger 的验证。

## CodeAgentCLI 约束记录

- 当前 PowerShell 环境中 `where.exe cac` 没有返回可执行路径，因此本轮未记录真实 `cac` 端到端加载证据。
- CodeAgentCLI 参考源码显示插件命令默认按 `pluginName:commandName` 暴露；当前插件名为 `harness-next`，命令文件为 `commands/harness.md`，预期 slash command 入口为 `/harness-next:harness`。
- `hooks/hooks.json` 已按标准包装结构落地，并给 command hook 显式声明 `shell: powershell`。
- `scripts/hook-bridge.mjs` 已支持通过 `HARNESS_ROOT` 定位 `.harness/latest-run.json`，并把 host event 追加进对应 Run 的 `events.jsonl`。
