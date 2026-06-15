# Task Scheduler Governance Audit

日期：2026-06-15

## 定位

本轮把 Task Scheduler / Task Worker 的失败与冲突事实纳入 Governance Audit。执行引擎不只负责运行 task，还要把 stale worker、daemon failure、lease conflict、expired lease、duplicate completed skip 等运行时事实进入治理报告，形成可审计、可追溯、可发布前阻断的控制面。

## 审计范围

新增全局 Task Scheduler 审计对象：

```text
report.task_scheduler
```

覆盖 `.harness/scheduler/tasks/`：

- latest scheduler tick
- daemon latest session
- daemon lock
- scheduler event log
- failed stale job count
- auto enqueue count

新增 Run 级 Task Runtime 审计对象：

```text
report.runs[].task_runtime
```

覆盖 `.harness/runs/{run-id}/executions/tasks/`：

- queue job count / status count
- stale failed job ids
- task lease count / active / released / expired
- lease conflict job ids
- duplicate completed skip job ids
- task worker failure count

## Coverage

Governance Audit coverage 新增：

- `task_scheduler_tick_count`
- `task_scheduler_event_count`
- `task_scheduler_latest_failed_stale_job_count`
- `task_scheduler_latest_auto_enqueued_job_count`
- `task_scheduler_daemon_status`
- `task_scheduler_daemon_failed_count`
- `task_queue_job_count`
- `task_queue_failed_count`
- `task_scheduler_stale_failed_job_count`
- `task_lease_count`
- `task_lease_active_count`
- `task_lease_expired_count`
- `task_lease_conflict_count`
- `task_duplicate_skip_count`

## Findings

新增 finding：

- `task_scheduler_event_log_invalid`
  - severity: `critical`
  - 来源：Task Scheduler event ledger hash chain 无效。
- `task_scheduler_daemon_failed`
  - severity: `error`
  - 来源：Task Scheduler daemon latest session 为 failed。
- `task_scheduler_stale_job_failed`
  - severity: `error`
  - 来源：task queue 中 stale worker job 已达到 retry limit 并 failed。
- `task_worker_lease_conflict`
  - severity: `warning`
  - 来源：同一 run / stage / task 出现 active lease 冲突。
- `task_lease_expired`
  - severity: `warning`
  - 来源：active task lease 已过期并被 Runtime 标记 expired。
- `task_duplicate_completed_skipped`
  - severity: `warning`
  - 来源：已完成 task 的重复 job 被 worker skip。

## 设计细节

Run 级 task runtime 统计同时读取 queue / lease 文件和 event type 计数。对同一事实可能同时存在文件记录与事件记录的场景，计数取最大值，避免重复计算。

全局 daemon failure 不绑定单个 run；stale job、lease conflict、expired lease、duplicate skip 绑定具体 run，并在 finding refs 中保留 job id 或 lease id。

## 验证

```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "task scheduler and worker lease failures|generateGovernanceAuditReport audits task"
```

覆盖场景：

- stale task worker job 达到 retry limit 后 failed。
- Task Scheduler daemon latest session 为 failed。
- active task lease 冲突导致 worker blocked。
- 过期 active lease 被标记 expired 后继续执行。
- 已完成 task 重复入队后被 skip。
- Governance Audit coverage 与 findings 均包含上述事实。

## 后续缺口

- Workbench Governance Audit 面板需要展示 task scheduler / task runtime coverage 和 findings。
- Workbench Run 视图需要展示 task queue、lease conflict、expired lease、skip 与 worker ownership。
- 更复杂 DAG 下的并行 ready task 预算分配策略仍需实现。
