# Runtime Kernel 开发验证记录

日期：2026-06-13

本记录是人读摘要；权威事实链以同目录的 `events.jsonl`、`state.json`、`reports/validation.json` 为准。

## 分支与提交

- 文档分支：`wt/docs-product-architecture`
- 文档提交：`7b8a427 docs: add Harness_Next product architecture`
- 开发分支：`wt/runtime-kernel-dev`
- 当前开发目标：Runtime Kernel、验证闭环、CodeAgentCLI adapter、hook bridge、policy/evidence/checkpoint/trace 基础链路

## 已验证能力

- `events.jsonl` 使用 `seq + prev_event_hash + event_hash` 形成可校验事件链。
- 并发追加事件时使用进程间锁保护 read/seal/append，避免重复 seq 和断链。
- `package.lock.json`、`instance.lock.json` 会在 run validation 中重新计算 hash。
- `command_result` evidence 会按 `exit_code === 0` 判定有效性，失败命令不能满足 gate。
- evidence validation 会重新检查 payload hash，并确认 producer event 存在于事件链中。
- `policy.evaluated` 已进入受控命令与 CodeAgentCLI hook 事件链，受控事件引用 `policy_decision_id`。
- CodeAgentCLI hook bridge 支持 Windows 主入口判断、PowerShell 环境变量语法、BOM stdin 输入。
- `config.yaml`、`run.json`、locks、evidence、checkpoint、trace、validation report 均由 runtime 生成。
- `trace attach` 会生成 trace ref 文件并追加 `trace.attached` 事件。

## 自动化测试

命令：

```powershell
npm test
```

结果：

```text
tests 36
pass 36
fail 0
```

## 自闭环命令

```powershell
node scripts/harness-next.mjs run start --root . --run-id dev-20260613 --request "Harness_Next runtime kernel development trace"
{"hook_event_name":"PreToolUse","tool_name":"Bash","source":"self-loop"} | node scripts/hook-bridge.mjs
node scripts/harness-next.mjs evidence command-result --root . --run-id dev-20260613 --subject "npm test" --exit-code 0 --stdout "36 tests pass"
node scripts/harness-next.mjs trace attach --root . --run-id dev-20260613 --uri "local://git/wt-runtime-kernel-dev" --provider "codex" --label "development-branch"
node scripts/harness-next.mjs run validate --root . --run-id dev-20260613
node scripts/harness-next.mjs run status --root . --run-id dev-20260613
```

## 当前验证结论

`reports/validation.json`：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

`state.json`：

```json
{
  "run_id": "dev-20260613",
  "status": "validated",
  "current_stage": "implementation",
  "event_count": 11
}
```

## 外部依赖检查

- `ccrt`：已在 PATH 中发现，路径为 `C:\Users\taos\AppData\Roaming\npm\ccrt.cmd`。
- `codeagentcli`：已在 PATH 中发现，路径为 `C:\Program Files\CodeAgentCLI\codeagentcli.exe`。本机后续端到端验证使用 `codeagentcli`，不使用 `cac`。
