# Task Scoped Executor

日期：2026-06-15

## 定位

本轮把 Task Worker 从 stage 包装层推进为指定 task 的执行入口。Task queue 中的 `task_id` 不再只是调度标签，而是会进入 Runtime Kernel，约束本次 execution 只运行该 task 的 capability、constraint、acceptance、checkpoint 和 next-action。

## Runtime 行为

`executeCurrentStage()` 保持原有默认语义：不传 task scope 时仍执行当前 stage 的完整 task DAG。

新增 task scope 语义：

- `taskId` / `taskIds` 用于限定本次执行的 task 集合。
- Runtime 会读取同 stage 最近 stage execution record，复用已完成前置 task。
- 指定 task 未满足前置依赖时，写入 `task.blocked`。
- 指定 task 完成后，如果 stage 还有未完成 task，本次 execution 状态为 `task_completed`。
- `task_completed` 不触发 stage validation / advance。
- 全部 task 完成后，Runtime 才进入 validation / advance。

## API

```text
executeCurrentStage({ root, runId, taskId, taskIds, ... })
executeCurrentStageTask({ root, runId, taskId, ... })
```

Task Worker 已改为调用：

```text
executeCurrentStageTask({ root, runId, taskId: job.task_id, actor })
```

## next-action

当 task scope 只完成部分 DAG 时，`next-action.json` 输出：

```json
{
  "type": "execute_task",
  "stage_id": "implementation",
  "task_id": "verify",
  "allowed_actions": ["run queue-task", "run task-worker", "execute-stage", "status"]
}
```

该输出用于后续 Task Scheduler 自动 enqueue 下一个可执行 task。

## 验证

```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "runTaskWorker|runTaskScheduler|Task scheduler"
```

新增覆盖：

- 两节点 DAG：`prepare -> verify`。
- 第一次 worker 只执行 queued `prepare`。
- 第一次 execution 状态为 `task_completed`，run 仍为 `running`。
- `next-action.json` 指向 `verify`。
- 第二次 worker 执行 queued `verify`。
- 第二次 execution 才触发 validation / advance，并使 run `completed`。

## 后续缺口

- Task Scheduler 需要消费 `next-action.json`，自动 enqueue 后续 task。
- 需要部署级 Task Scheduler Daemon 与云端默认调度参数。
- 需要并发 DAG worker 的 lease 冲突控制。
- Workbench 需要展示 task scope execution 与 DAG 进度。
