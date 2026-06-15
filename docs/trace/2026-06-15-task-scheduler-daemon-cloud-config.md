# Task Scheduler Daemon 与云端配置

日期：2026-06-15

## 定位

本轮把 Task Scheduler 从手动 tick 推进为可托管 daemon，并接入云端配置契约。云端可以通过 ProjectProfile 提供项目默认参数，通过 RunRequest 提供单次运行覆盖参数，Runtime 会解析最终配置并记录 `config_source`。

## 配置路径

```text
ProjectProfile.default_task_scheduler_daemon
RunRequest.execution.task_scheduler_daemon
```

支持字段：

```json
{
  "enabled": true,
  "interval_ms": 30000,
  "lock_ttl_ms": 60000,
  "max_ticks": 1,
  "max_runs": 10,
  "max_jobs_per_run": 1,
  "stale_job_ms": 300000,
  "retry_limit": 2
}
```

优先级：

```text
builtin default
-> ProjectProfile.default_task_scheduler_daemon
-> RunRequest.execution.task_scheduler_daemon
-> explicit CLI / API arguments
```

## Runtime API

```text
runTaskSchedulerDaemon({
  root,
  actor,
  intervalMs,
  maxTicks,
  lockTtlMs,
  maxRuns,
  maxJobsPerRun,
  staleJobMs,
  retryLimit
})
```

## CLI

```text
harness-next run task-scheduler-daemon \
  --interval-ms 0 \
  --max-ticks 1 \
  --max-runs 10 \
  --max-jobs-per-run 1 \
  --stale-job-ms 300000 \
  --retry-limit 2
```

## 运行目录

```text
.harness/
  scheduler/
    tasks/
      latest.json
      events.jsonl
      daemon/
        lock.json
        latest.json
        sessions/
          {daemon-id}.json
```

## 事件链

- `task.scheduler.daemon_lock_acquired`
- `task.scheduler.daemon_started`
- `task.scheduler.daemon_tick_completed`
- `task.scheduler.daemon_stopped`
- `task.scheduler.daemon_disabled`

## Workbench Snapshot

`buildWorkbenchSnapshot()` 新增：

```text
snapshot.task_scheduler.latest
snapshot.task_scheduler.daemon
snapshot.task_scheduler.daemon_lock
snapshot.task_scheduler.event_log
```

## 验证

```text
node --check src/runtime/kernel.mjs
node --check src/runtime/cloud-config.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --test test/kernel.test.mjs --test-name-pattern "runTaskSchedulerDaemon"
node --test test/cloud-config-schema.test.mjs test/cloud-config.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "workbench snapshot exposes Auto Driver scheduler"
```

覆盖场景：

- daemon 获取部署级 lock。
- bounded tick 写入 session 与 events。
- active lock 防重复 daemon。
- ProjectProfile 默认配置生效。
- RunRequest 覆盖配置生效。
- `enabled:false` 记录 disabled session 且不创建 lock。
- Workbench snapshot 暴露 task scheduler daemon 事实。

## 后续缺口

- Task queue 并发 DAG 执行需要跨 worker lease 冲突控制。
- Workbench 可见面已在 `docs/trace/2026-06-15-workbench-task-scheduler-governance.md` 落地。
- Governance Audit 覆盖已在 `docs/trace/2026-06-15-task-scheduler-governance-audit.md` 落地。
