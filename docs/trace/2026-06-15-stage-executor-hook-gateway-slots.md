# Stage Executor 内部 Hook Gateway Slots

更新时间：2026-06-15 08:18:47 +08:00

本轮把 Runtime Stage Executor 的内部控制点接入一等 Hook Gateway。Stage 执行不再只记录 `stage.execution.started` / `stage.execution.completed`，而是在关键边界统一生成 Hook Gateway 事实、policy decision、gateway record、`hook_gateway` evidence 和执行摘要。

## 目标

让 Runtime 内部 stage / capability 调度与 CodeAgentCLI host hook 使用同一套治理入口：

```text
Stage Executor -> Runtime Hook Event -> Hook Gateway -> Policy -> Event -> Evidence -> Execution Record
```

## 已完成

- `executeCurrentStage()` 在 stage 执行前调用 `before_stage`。
- 每个 capability 调用 adapter 前调用 `before_capability`。
- 每个 capability adapter 返回后调用 `after_capability`。
- stage validation / advance 完成后调用 `after_stage`。
- 内部 hook 使用 `provider: runtime`，但仍复用 `recordHookGatewayEvent()`。
- 内部 hook 支持显式 `internal_slot`，并校验 slot 是否属于 Harness 支持集合。
- 内部 hook 支持显式 `capability`，因此 `before_capability` / `after_capability` 可按真实 capability 做 policy 判定。
- `after_stage` 显式传入原始 `stageId`，避免 `advanceRun()` 后归属到错误 stage。
- stage execution record 新增 `hooks` 摘要，包含 `hook_event_id`、`internal_slot`、`status`、`evidence_id`、`policy_decision_id`、`policy_effect` 和 `correlation_id`。
- 当 `before_capability` 被 policy deny 时，不执行真实 adapter，不产生 `adapter_result` evidence，并写入 blocked 执行结果。

## 运行事实

新增或变化的事实类型：

```text
hook.gateway.received
hook.before_stage
hook.before_capability
hook.after_capability
hook.after_stage
hook.gateway.blocked
hook_gateway evidence
.harness/runs/{run_id}/hooks/gateway/{hook_event_id}.json
.harness/runs/{run_id}/executions/stages/{execution_id}.json
```

## Policy 语义

- `stage.execute` 控制 `before_stage` 与 `after_stage`。
- 每个实际 capability 控制 `before_capability` 与 `after_capability`。
- package / instance / formalized evolution policy 仍由 `mergedPolicyRules()` 合并后统一判定。
- policy deny 会通过 Hook Gateway 写入 `run.blocked`，并进入 `state.json` 投影。
- `before_capability` deny 是执行前阻断，adapter executor 不会被调用。

## 测试覆盖

新增覆盖：

- 正向 stage executor：确认四个内部 slot 都生成 observed hook 摘要和 `hook_gateway` evidence。
- 阻断 stage executor：确认 `before_capability` deny 会阻断 adapter 执行，并保持 run 为 blocked。

验证命令：

```text
node --check src/runtime/kernel.mjs
node --check test/kernel.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "executeCurrentStage"
```

## 剩余缺口

- Stage executor resume / recover。
- Hook Gateway blocked 对 CodeAgentCLI host 的同步阻断回传协议深化。
- Hook Gateway 与 trace provider 的跨系统 trace ref 关联。
- Governance Audit Report 正式报告体中的 Hook Gateway coverage / finding。
- `codeagentcli.execute` adapter 与外部项目真实 `codeagentcli --plugin-dir` dogfood。
