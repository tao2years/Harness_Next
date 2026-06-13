# CodeAgentCLI 首批 Runtime 集成契约

日期：2026-06-13

## 1. 定位

CodeAgentCLI 是 Harness_Next 的首个 Runtime Host Adapter。

它用于验证 Runtime Kernel 与外部 agent host 的边界协议：

- Host event 如何进入 Hook Gateway。
- Tool / command / MCP 调用如何被 policy 裁决。
- 执行结果如何进入 event ledger。
- 可验证输出如何进入 Evidence Store。
- trace provider 如何作为 trace ref 关联。
- validation 如何阻断缺证据完成。

CodeAgentCLI 不拥有 Runtime 状态，不决定 gate，不直接写完成结论。

## 2. 插件入口

插件入口建议：

```text
.cac-plugin/
  plugin.json
commands/
  harness.md
hooks/
  hooks.json
scripts/
  harness-next.mjs
  hook-bridge.mjs
```

职责边界：

- `plugin.json` 声明命令与 hook。
- `commands/harness.md` 暴露 `/harness` 用户命令。
- `hooks/hooks.json` 绑定 CodeAgentCLI native hooks。
- `hook-bridge.mjs` 将 host hook 转为 Harness normalized event。
- `harness-next.mjs` 调用 Runtime Kernel command。

## 3. Host Event 映射

CodeAgentCLI native hook 映射为 adapter event：

| CodeAgentCLI hook | Harness event |
|---|---|
| SessionStart | host.session_started |
| UserPromptSubmit | host.prompt_submitted |
| PreToolUse | action.requested |
| PostToolUse | tool.completed |
| PostToolUseFailure | tool.failed |
| Stop | host.session_stopped |

Harness internal hook slot 由 Runtime Kernel 分发：

- before_run
- before_stage
- before_step
- before_capability
- before_tool
- after_tool
- before_checkpoint
- before_complete
- on_failure

Host hook 名称不能成为 Kernel lifecycle 名称。

## 4. Kernel Command

`/harness` 命令调用 Kernel command：

```text
harness init
harness compile
harness instance create
harness run start
harness run status
harness run validate
harness run recover
harness evidence list
harness trace attach
```

命令可以提供聚合体验，但内部仍必须生成或读取：

- Spec
- PackageLock
- InstanceLock
- Run
- events.jsonl
- state.json
- Evidence
- Checkpoint
- ValidationReport

## 5. Policy 覆盖声明

CodeAgentCLI Adapter 必须声明：

```yaml
adapter_id: codeagentcli
kind: runtime_host
capabilities:
  - capability_id: bash_command
    operation: command.execute
    enforceability: enforced
    evidence_producer: true
  - capability_id: file_edit
    operation: file.mutate
    enforceability: observed
    evidence_producer: true
  - capability_id: mcp_call
    operation: mcp.invoke
    enforceability: observed
    evidence_producer: true
```

覆盖语义：

- `enforced`：可在动作前阻断。
- `observed`：动作后可捕获并校验。
- `unsupported`：不可可靠覆盖，默认不能满足 required gate。

## 6. Evidence Contract

可满足 gate 的 evidence：

- command_result
- test_result
- compile_result
- diff_snapshot
- repo_probe
- tool_call_result
- ci_result
- review_decision
- human_decision

不可单独满足 required gate 的材料：

- agent summary
- chat text
- trace ref
- 未结构化日志

每条 Evidence 必须有：

- producer_event_id
- payload_hash
- kind
- subject
- scope
- verifier
- validation_status

## 7. ccrt Trace Provider

ccrt 作为可选 Trace Adapter。

Kernel 只保存：

- provider
- session key
- trace id
- query id
- UI / API URL
- DB hint
- summary path
- privacy profile

ccrt 不可用时，Run 仍可执行。Trace 缺失只能影响观测能力，不能改变 Evidence gate。

## 8. Validation Contract

`harness run validate` 必须校验：

- PackageLock hash。
- InstanceLock hash。
- events seq 连续性。
- prev_event_hash / event_hash。
- event schema。
- actor / adapter / capability 引用。
- state projection 是否可重建。
- evidence refs 是否存在。
- evidence payload hash。
- policy decision 覆盖。
- denied action 是否被执行。
- unsupported action 是否被结构化接受。
- pending approval。
- open lease。
- workspace drift。
- gate satisfaction。

Validation 失败时，Run 不得 complete。

## 9. Recovery Contract

`harness run recover` 生成 RecoveryPlan。

RecoveryPlan 包含：

- failure_code
- failed_stage
- failed_event_seq
- safe_checkpoint_candidates
- affected_artifacts
- data_loss_risk
- required_approval
- next_actions
- validation_after_recovery

Recovery 不执行破坏性动作，除非 Policy 与 Approval 明确允许。

## 10. Dogfood 验收

真实项目验证应确认：

- `/harness` 命令能初始化 `.harness/`。
- Run 能生成 package lock、instance lock、event ledger、projection。
- Tool / command 调用能产生 event。
- Diff、test、compile、repo probe 能产生 Evidence。
- 缺证据时 validation fail。
- ccrt trace ref 能被关联。
- RecoveryPlan 能给出下一步。

可信阻断是有效结果。系统不能为了绿色状态伪造完成。
