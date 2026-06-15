# Task Scheduler Worker / Lease / Stale Retry

日期：2026-06-15

## 定位

本轮把 Task Runtime 推进为可调度的任务执行面。Task 不再只依附于 Stage execution record，而是具备独立 queue、worker、lease、heartbeat、scheduler tick 与 stale retry 事实链。

## 运行目录

```text
.harness/
  runs/
    {run-id}/
      executions/
        tasks/
          queue/
            {task-job-id}.json
          leases/
            {task-lease-id}.json
            latest.json
  scheduler/
    tasks/
      {scheduler-id}.json
      latest.json
      events.jsonl
```

## Runtime API

- `enqueueTaskExecution({ root, runId, stageId, taskId, mode, actor })`
- `runTaskWorker({ root, runId, actor, maxJobs, leaseTtlMs })`
- `recordTaskWorkerHeartbeat({ root, runId, jobId, actor })`
- `renewTaskLease({ root, runId, leaseId, actor, leaseTtlMs })`
- `runTaskScheduler({ root, actor, maxRuns, maxJobsPerRun, staleJobMs, retryLimit })`

## CLI 入口

```text
harness-next run queue-task --run-id <run-id> [--stage-id <stage-id>] [--task-id <task-id>]
harness-next run task-worker --run-id <run-id> [--limit 1]
harness-next run task-heartbeat --run-id <run-id> [--job-id <job-id>]
harness-next run renew-task-lease --run-id <run-id> [--lease-id latest]
harness-next run task-scheduler [--max-runs 10] [--max-jobs-per-run 1] [--stale-job-ms 300000] [--retry-limit 2]
```

## 事件链

- `task.scheduler.queued`
- `task.lease_acquired`
- `task.worker.started`
- `task.worker.completed`
- `task.worker.failed`
- `task.worker.heartbeat`
- `task.lease_released`
- `task.lease_renewed`
- `task.scheduler.requeued`
- `task.scheduler.failed_stale_job`
- `task.scheduler.tick_started`
- `task.scheduler.tick_completed`

## 当前行为

Task job 会记录 `run_id`、`stage_id`、`task_id`、`mode`、`worker`、`attempt_count`、`heartbeat_at`、`execution_status` 与 `result_path`。

Task worker 从 pending queue 中取任务，创建 active task lease，调用现有 `executeCurrentStage()` 推进当前 stage 的 task DAG，并在完成、阻塞、暂停或失败后写回 job 与 lease。当前实现优先保证事实链和恢复链闭合；下一步会把 executor 从 stage 粒度拆成只执行指定 task 的粒度。

Task scheduler 会扫描所有 run 的 task queue，先 reconcile stale running job，再调用 worker 消费 pending job。超过 `staleJobMs` 且达到 `retryLimit` 的 job 会进入 failed，并写入 `task.scheduler.failed_stale_job`。

## 验证

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/kernel.test.mjs --test-name-pattern "Task scheduler|runTaskWorker|runTaskScheduler"
```

覆盖场景：

- task worker 消费 queued job，并释放 task lease。
- task scheduler 跨 run 消费 task queue。
- stale running task job 按 retry limit 标记失败。
- running task job heartbeat 可更新。
- active task lease 可续租。

## 后续缺口

- Task executor 需要从 `executeCurrentStage()` 细化为“只执行指定 task”，为并发 DAG 执行打基础。
- Task scheduler daemon 需要接入云端 ProjectProfile / RunRequest 默认调度参数。
- Workbench 需要展示 task queue、task lease、scheduler session、stale retry 与 worker heartbeat。
