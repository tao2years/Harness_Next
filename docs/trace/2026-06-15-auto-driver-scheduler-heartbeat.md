# Auto Driver Scheduler / Heartbeat / Stale Retry

更新时间：2026-06-15

## 目标

Auto Driver 已经具备 queue、worker 和 lease 事实后，还需要调度层把多个 run 的 pending job 扫描出来，并处理 worker 失联后的恢复边界。完整控制平面不能只依赖人工点击 `Run Auto Worker`，必须有可追踪的 scheduler tick、worker heartbeat、stale job retry 和超限失败事实。

本轮把 Auto Driver 推进为可跨 run 调度、可记录 worker 心跳、可识别 stale running job、可按 retry limit 重新排队或失败的后台调度内核。

## 本次落点

- 新增全局 scheduler 事实目录：
  - `.harness/scheduler/auto-driver/{scheduler_id}.json`
  - `.harness/scheduler/auto-driver/latest.json`
  - `.harness/scheduler/auto-driver/events.jsonl`
- 新增 Runtime API：
  - `runAutoDriverScheduler()`
  - `recordAutoDriverWorkerHeartbeat()`
- 新增 CLI：
  - `run auto-driver-scheduler`
  - `run auto-driver-heartbeat`
- Worker 领取 job 时写入：
  - `attempt_count`
  - `heartbeat_at`
  - `heartbeat_by`
  - `heartbeat_count`
- Scheduler tick 会扫描 `.harness/runs/*/executions/auto/queue/*.json`。
- Scheduler 会处理 stale running job：
  - 未超过 `retry_limit`：改回 `pending`，写入 `run.auto_driver.scheduler_requeued`。
  - 达到 `retry_limit`：改为 `failed`，写入 `run.auto_driver.scheduler_failed_stale_job`。
- Scheduler 全局事件：
  - `auto_driver.scheduler.tick_started`
  - `auto_driver.scheduler.tick_completed`
- Workbench snapshot 暴露：
  - `auto_driver_scheduler.latest`
  - `auto_driver_scheduler.event_log`
  - queue job 的 `attempt_count`、`heartbeat_at`、`heartbeat_count`、`stale_worker`
- Workbench Run 列表展示 Auto Scheduler 最近处理数、requeue 数和 stale failure 数。

## 运行语义

调度 tick：

```text
auto_driver.scheduler.tick_started
-> scan .harness/runs/*
-> reconcile stale running jobs
-> runAutoDriverWorker(run-a)
-> runAutoDriverWorker(run-b)
-> auto_driver.scheduler.tick_completed
```

worker 心跳：

```text
run.auto_driver.worker_started
-> run.auto_driver.worker_heartbeat
-> run.auto_driver.worker_completed | stale retry | stale failure
```

stale retry：

```text
running job heartbeat expired
-> run.auto_driver.scheduler_requeued
-> pending job
-> worker can claim again
```

stale failure：

```text
running job heartbeat expired
-> retry limit exhausted
-> run.auto_driver.scheduler_failed_stale_job
-> failed job
```

## 用户可观察行为

- 云端可以周期性调用 `run auto-driver-scheduler`，一次 tick 扫描多个 run。
- 外部 worker 可以调用 `run auto-driver-heartbeat --job-id <job>` 续心跳。
- Worker 失联不会静默卡死 queue：scheduler 会把 stale job 重新排队或失败事实化。
- Workbench snapshot 能看到 scheduler latest tick、queue heartbeat 和 stale 处理结果。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "Auto Driver scheduler|runAutoDriverScheduler|heartbeats|auto driver scheduler"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "Auto Driver scheduler|app shell"
```

## 后续

- 需要把 scheduler tick 托管为真正后台进程或云端定时任务，并定义部署级锁、循环间隔和关闭语义。
- Lifecycle 已在 `docs/trace/2026-06-15-lifecycle-recovery-view.md` 纳入 Auto Driver scheduler tick、heartbeat、stale retry 和 stale failure 的 phase 级恢复视图。
- Workbench 可以进一步提供 Scheduler Console，集中展示 scheduler ledger、stale job 和 retry history。
