# Task Scheduler Next-Action Auto Enqueue

日期：2026-06-15

## 定位

本轮把 Task Scheduler 从“只消费已有 task queue”推进为“消费 Runtime next-action 并自动续队”。当一个 scoped task execution 完成后，如果 stage 仍有后续 task，Runtime 会把 `next-action.json` 写成 `execute_task`；Scheduler tick 会读取该投影并为下一个 task 创建 queue job。

## Runtime 链路

```text
task queue -> task worker -> executeCurrentStageTask()
  -> task_completed -> next-action.json(type=execute_task)
  -> runTaskScheduler() -> enqueueTaskExecution(next task)
```

## Scheduler 行为

`runTaskScheduler()` 在每个 run 的 worker 消费完成后执行自动续队：

- 读取 `.harness/runs/{run-id}/next-action.json`。
- 仅在 `next_action.type = execute_task` 且 `task_id` 存在时触发。
- 如果同一 `stage_id + task_id` 已有 pending / running job，则跳过，避免重复入队。
- 否则调用 `enqueueTaskExecution()` 创建新 task job。
- 自动续队 actor 为 `{scheduler}:auto-enqueue`。

## 输出

Scheduler record 新增：

```json
{
  "auto_enqueued_job_count": 1,
  "results": [
    {
      "auto_enqueue": {
        "enqueued_count": 1,
        "reason": "next_action_execute_task",
        "stage_id": "implementation",
        "task_id": "verify",
        "job_id": "tdj-..."
      }
    }
  ]
}
```

自动续队仍写入标准事件：

```text
task.scheduler.queued
```

## 验证

```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "runTaskScheduler|auto-enqueues|runTaskWorker|Task scheduler"
```

新增覆盖：

- 两节点 DAG：`prepare -> verify`。
- 初始只 queue `prepare`。
- 第一轮 scheduler tick 执行 `prepare`。
- Runtime 写出 `next-action.json` 指向 `verify`。
- Scheduler 自动 queue `verify`。
- 同 tick 连续消费能力已在 `docs/trace/2026-06-15-task-scheduler-same-tick-drain.md` 落地。

## 后续缺口

- Scheduler daemon 需要接入 ProjectProfile / RunRequest 默认参数和部署级 lock。
- Workbench 需要展示 auto enqueue 事实和 DAG 推进过程。
- 更复杂 DAG 需要继续设计并行 ready task 的预算分配策略。
