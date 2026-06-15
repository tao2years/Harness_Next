# Task Scheduler Parallel Ready Budget

更新时间：2026-06-15

## 目标

让 Task Scheduler 支持复杂 DAG 中同一层多个 ready task 的预算化推进。

典型结构：

```text
prepare -> lint
prepare -> unit
lint + unit -> package
```

此前 `next-action.json` 只有单个 `task_id`，scheduler 自动续队时每次只能推进一个 ready task。这样会把本来可以并行或同 tick 批量调度的 DAG 层退化成线性链路。

## 已完成

- `nextActionForStageExecution()` 在 `executionStatus = task_completed` 时计算全部 ready task。
- `next_action.task_id` 保持兼容，仍指向第一个 ready task。
- `next_action.task_ids` 新增为同层 ready task 列表。
- `enqueueNextTaskFromProjection()` 支持读取 `task_ids` 并批量续队。
- 自动续队会基于 scheduler 当前 tick 的剩余 `maxJobsPerRun` 预算决定本轮入队数量。
- 为避免下一 tick 因没有 queue job 而失去推进入口，预算耗尽时仍保留至少一个 pending task 的续队能力。
- 续队结果新增：
  - `requested_task_ids`
  - `enqueued_jobs`
  - `duplicate_jobs`
  - `skipped_task_ids_by_budget`
- 保留兼容字段：
  - `job_id`
  - `task_id`
  - `enqueued_count`

## 验证场景

新增测试：

```text
runTaskScheduler auto-enqueues parallel ready tasks within the same tick budget
```

测试 DAG：

```text
prepare -> lint
prepare -> unit
lint + unit -> package
```

在 `maxJobsPerRun = 4` 下，单次 scheduler tick 完成：

1. 执行 `prepare`。
2. 同时续队 `lint` 与 `unit`。
3. 执行 `lint` 与 `unit`。
4. 续队并执行 `package`。
5. Run 进入 `completed`。

## 对完整系统的意义

这一步把 Task Runtime 从“顺序任务调度”推进为“DAG ready set 调度”。云端只需要配置 stage task DAG、能力绑定和 scheduler 预算，Runtime 可以基于事实状态自动识别 ready task 并推进。

后续可以继续扩展：

- 更细的 per-stage / per-capability 并发预算。
- ready task 的优先级与资源配额。
- Task graph / DAG readiness 在 Workbench 中可视化展示。

