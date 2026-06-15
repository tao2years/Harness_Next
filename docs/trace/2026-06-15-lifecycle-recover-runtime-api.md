# Lifecycle Recover Runtime API

更新时间：2026-06-15

## 目标

Lifecycle Recovery Phase View 已经能给出 `recommended_actions`，但此前只能用于观察，不能直接驱动恢复动作。控制平面需要把“诊断 -> 计划 -> 执行 -> 事实记录”收束为 Runtime API，并暴露给 CLI 与 Workbench。

本轮把 Lifecycle 恢复从可读视图推进为可执行入口：Runtime 可以读取 lifecycle 记录、分析 run / Auto Driver queue / scheduler / recovery plan 状态，生成恢复记录，并在执行模式下消费建议动作。

## 本次落点

- 新增 Runtime API `recoverLifecycleRun()`。
- 新增 CLI 子命令 `lifecycle recover`。
- CLI 支持：
  - `--lifecycle-id`
  - `--execute`
  - `--no-retry-stale`
  - `--actor`
- 新增 Workbench API `POST /api/lifecycle/recover`。
- Workbench Lifecycle Detail 新增：
  - `规划恢复`
  - `执行恢复`
- Lifecycle 恢复记录写入：

```text
.harness/lifecycle/{lifecycle_id}/recovery/{recovery_id}.json
.harness/lifecycle/{lifecycle_id}/recovery/latest.json
```

- `lifecycle.json` 写入 `latest_recovery`。
- Lifecycle event ledger 写入：
  - `lifecycle.recovery_started`
  - `lifecycle.recovery_action_completed`
  - `lifecycle.recovery_completed`

## 恢复动作语义

`recoverLifecycleRun()` 会把分析结果转成动作执行：

- `review_auto_driver_stale_failure`
  - 默认重新排入 Auto Driver job 并触发 scheduler。
  - 使用 `--no-retry-stale` 时转为 `manual_required`。
- `run_auto_driver_scheduler`
  - 触发 `runAutoDriverScheduler()`，消费 pending queue job。
- `review_recovery_plan`
  - 调用 `recoverRun()` 与 `executeRecovery()`，把 run recovery plan 纳入 lifecycle 恢复记录。
- `resolve_pending_approval`
  - 尝试 `resumeRunAutoDriver()`；若仍需人工决策，返回 `manual_required`。

执行状态汇总：

- 无动作且 run 已完成：`completed`
- 无动作但仍需观察：`no_action`
- 计划模式：`planned`
- 执行动作全部完成：`completed`
- 仍需审批：`approval_required`
- 仍需人工处理：`manual_required`
- 存在未知动作：`partial`

## 运行链路

```text
Lifecycle Detail
-> lifecycle_recovery.recommended_actions
-> recoverLifecycleRun(plan)
-> recovery/latest.json
-> recoverLifecycleRun(execute)
-> Auto Driver / Scheduler / Recovery Executor
-> lifecycle recovery events
-> latest_recovery
```

## 用户可观察行为

- 用户可以在 Workbench 生命周期详情里先规划恢复，再执行恢复。
- CLI 可以在无人值守脚本中执行：

```text
node scripts/harness-next.mjs lifecycle recover --root <project> --lifecycle-id <id> --execute
```

- 恢复动作、动作结果和事件链都落在 `.harness/lifecycle/{lifecycle_id}/recovery/` 与 lifecycle event ledger 中，便于追踪、回退和审计。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "recoverLifecycleRun|lifecycle orchestrator"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "lifecycle recover|lifecycle orchestrator|app shell"
```

## 后续

- Auto Driver Scheduler Daemon 已落地，后续将 daemon 参数接入云端配置来源。
- 将 stage execution / Auto Driver approval signal 与 Approval Decision 表单自动联动。
- 把 Lifecycle Recovery phase 纳入 Governance Audit coverage。
- 用外部项目继续验证 `codeagentcli.execute` adapter 的长任务和恢复链路。
