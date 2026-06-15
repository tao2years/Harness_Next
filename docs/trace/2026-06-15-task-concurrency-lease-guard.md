# Task 并发 Lease 冲突控制

日期：2026-06-15

## 定位

本轮把 Task Worker 从“记录 lease”推进为“用 lease 保护并发执行”。同一 run / stage / task 不允许被多个 worker 同时执行，避免并发 DAG worker 重复触发同一 adapter、重复写 evidence 或重复推进 stage。

## 规则

Worker 在执行 pending task job 前执行三类检查：

1. 已完成 task 保护
   - 读取同 stage 最新 execution record。
   - 如果目标 `task_id` 已经是 `completed`，当前 job 标记为 `skipped`。
   - 写入 `task.worker.skipped`。

2. 未过期 active lease 保护
   - 扫描 `.harness/runs/{run-id}/executions/tasks/leases/`。
   - 如果存在同 `stage_id + task_id` 的未过期 active lease，当前 job 标记为 `blocked`。
   - 写入 `task.worker.blocked`，记录 `conflicting_lease_id` 与 `conflicting_worker`。

3. 过期 active lease 恢复
   - 如果同 task active lease 已过期，lease 标记为 `expired`。
   - 写入 `task.lease_expired`。
   - 当前 job 可以继续获取新 lease 并执行。

## 事件

- `task.worker.blocked`
- `task.worker.skipped`
- `task.lease_expired`

已有事件保持：

- `task.lease_acquired`
- `task.lease_released`
- `task.worker.started`
- `task.worker.completed`
- `task.worker.failed`

## 验证

```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "task lease|runTaskWorker|Task scheduler"
```

覆盖场景：

- 手动写入未过期 active lease 后，第二个 worker 被阻止执行同一 task。
- 阻止时 queue job 状态为 `blocked`。
- 手动写入过期 active lease 后，worker 将其标记为 `expired` 并继续执行。
- task 完成后再次 queue 同一 task，worker 将 job 标记为 `skipped`。

## 后续缺口

- Governance Audit 需要覆盖 task lease conflict、expired lease 和重复完成 skip。
- Workbench UI 需要展示 task lease conflict、expired lease、skip 和 worker ownership。
- Scheduler tick 可进一步支持在同一 tick 内循环消费自动续队 task，直到达到 `maxJobsPerRun`。
