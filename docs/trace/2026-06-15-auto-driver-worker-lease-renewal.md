# Auto Driver Queue / Worker / Lease Renewal

更新时间：2026-06-15

## 目标

Auto Driver 需要从“可恢复的自动推进对象”继续推进为“可由外部 worker 接管的运行时任务”。完整控制平面必须能记录排队、worker 领取、执行结果、lease 续约、过期和抢占保护，否则自动模式仍然难以支撑长任务、后台调度和云端运行。

本轮把 Auto Driver 补齐为具备队列任务、worker 执行入口、lease 续约和 active lease 保护的运行时对象。

## 本次落点

- 新增 Auto Driver 队列目录：
  - `.harness/runs/{run_id}/executions/auto/queue/{job_id}.json`
- 新增 Runtime API：
  - `enqueueRunAutoDriver()`
  - `runAutoDriverWorker()`
  - `renewRunAutoDriverLease()`
- 新增 CLI：
  - `run queue-auto-driver`
  - `run auto-driver-worker`
  - `run renew-auto-driver-lease`
- 新增 Workbench API：
  - `POST /api/runs/queue-auto-driver`
  - `POST /api/runs/auto-driver-worker`
  - `POST /api/runs/renew-auto-driver-lease`
- Workbench Run 操作区新增：
  - `Queue Auto Driver`
  - `Run Auto Worker`
  - `Renew Auto Lease`
- Workbench snapshot 的 run 摘要暴露：
  - `auto_driver.queue_count`
  - `auto_driver.pending_queue_count`
  - `auto_driver.queue[]`
- 新增运行事件：
  - `run.auto_driver.queued`
  - `run.auto_driver.worker_started`
  - `run.auto_driver.worker_completed`
  - `run.auto_driver.worker_failed`
  - `run.auto_driver.lease_renewed`
  - `run.auto_driver.lease_expired`
- Auto Driver 启动前会检查 `leases/latest.json`：
  - 如果存在未过期 active lease，拒绝新的 driver 抢占。
  - 如果 active lease 已过期，先标记为 `expired` 并写入事件，再允许新 driver 领取。

## 运行语义

排队与领取：

```text
run.auto_driver.queued
-> run.auto_driver.worker_started
-> run.auto_driver.started
-> run.auto_driver.lease_acquired
-> stage.execution.started
-> stage.execution.completed
-> run.auto_driver.worker_completed
```

续约与保护：

```text
run.auto_driver.lease_acquired
-> run.auto_driver.lease_renewed
-> active lease blocks competing driver
-> expired lease writes run.auto_driver.lease_expired
```

## 用户可观察行为

- 云端或 Workbench 可以先把自动驱动任务写入 queue，再由 worker 执行。
- Worker 会把 job 状态从 `pending` 推进为 `running`、`completed` 或 `failed`。
- 运行中的 active lease 可以续约，续约会更新 `expires_at`、`renewed_at` 和 `renewed_by`。
- 其他 worker 不能覆盖未过期的 active lease。
- 过期 active lease 会被事实化为 `expired`，为恢复和接管保留证据。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "AutoDriverWorker|auto driver worker|active leases|resumeRunAutoDriver|executeRunAutoDriver"
```

## 后续

- Auto Driver scheduler tick、跨 run 扫描、worker 心跳、stale retry 和 stale failure 已在 `docs/trace/2026-06-15-auto-driver-scheduler-heartbeat.md` 落地。
- Lifecycle 需要把 Auto Driver queue、worker、lease renewal、lease expired 纳入 phase 级恢复视图。
- Workbench 可以把 approval signal 与审批表单自动联动，减少人工复制字段。
- `codeagentcli.execute` adapter 仍需在外部项目 dogfood 中验证长任务真实执行链路。
