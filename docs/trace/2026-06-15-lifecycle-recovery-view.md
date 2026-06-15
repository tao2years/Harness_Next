# Lifecycle Recovery Phase View

更新时间：2026-06-15

## 目标

Lifecycle Detail 已经能聚合 Run、Evidence、Trace、Recovery、Evolution 和 Audit，但恢复视角仍然偏原始事实列表。完整控制平面需要把运行恢复事实汇总成 phase 级状态，让用户能直接判断生命周期运行卡在 run、Auto Driver queue、scheduler，还是 recovery plan。

本轮把 Auto Driver scheduler tick、worker heartbeat、stale retry 和 stale failure 纳入 Lifecycle Detail 的结构化恢复视图。

## 本次落点

- `buildLifecycleDetail()` 新增 `lifecycle_recovery`。
- `lifecycle_recovery.phases[]` 固定输出四个恢复 phase：
  - `run`
  - `auto_driver_queue`
  - `auto_driver_scheduler`
  - `recovery`
- `auto_driver_queue` phase 汇总：
  - pending / running / failed queue job 数量
  - heartbeat event 数量
  - scheduler requeue event 数量
  - scheduler stale failure event 数量
  - latest lease 状态
- `auto_driver_scheduler` phase 汇总：
  - latest scheduler tick
  - 当前 run 在 scheduler tick 中的处理结果
  - processed job 数量
  - requeued 数量
  - failed stale 数量
- `recovery` phase 汇总：
  - recovery plan 状态
  - failure code
  - action 数量
  - execution 数量
- `lifecycle_recovery.status` 会根据 phase 状态汇总为：
  - `completed`
  - `in_progress`
  - `needs_recovery`
  - `observed`
- `lifecycle_recovery.recommended_actions[]` 会给出下一步动作：
  - `review_auto_driver_stale_failure`
  - `run_auto_driver_scheduler`
  - `review_recovery_plan`
  - `resolve_pending_approval`
- Workbench Lifecycle Detail 新增 `Lifecycle Recovery` 小节。

## 运行语义

```text
Lifecycle Detail
-> Runtime Run phase
-> Auto Driver Queue phase
-> Auto Driver Scheduler phase
-> Recovery Plan phase
-> recommended actions
```

示例恢复判断：

```text
stale running job
-> run.auto_driver.scheduler_failed_stale_job
-> auto_driver_queue.phase.status = failed
-> lifecycle_recovery.status = needs_recovery
-> recommended_actions includes review_auto_driver_stale_failure
```

## 用户可观察行为

- 打开 Lifecycle Detail 时，不需要手工读 Run event 才能判断 Auto Driver 是否因 stale worker 失败。
- 生命周期详情能直接看到 Auto Driver queue、scheduler 和 recovery plan 的 phase 级状态。
- 后续 `lifecycle resume / recover` API 可以直接消费 `lifecycle_recovery` 作为恢复入口判断。

## 已验证

```text
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\workbench.test.mjs --test-name-pattern "lifecycle detail|lifecycle orchestrator|app shell|Auto Driver scheduler"
```

## 后续

- 增加 Lifecycle resume / recover Runtime API，基于 `lifecycle_recovery.recommended_actions` 执行动作。
- 把 Lifecycle Recovery phase 纳入 Governance Audit coverage。
- Workbench 可以增加 phase drilldown，点击 phase 进入对应 Run event / scheduler tick / recovery plan。
