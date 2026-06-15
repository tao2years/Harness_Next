# Task Scheduler 同 Tick 连续消费

日期：2026-06-15

## 定位

本轮把 Task Scheduler 从“每个 tick 只消费已有 pending job，然后把 next task 留到下一个 tick”推进为“在同一个 tick 内按 `maxJobsPerRun` 预算连续消费自动续队任务”。

这使云端或 daemon 只触发一次 scheduler tick 时，也可以在预算允许的情况下把一个 stage 内的顺序 DAG 从首个 task 推进到后续 task，直到 run 完成或预算耗尽。

## 行为规则

`runTaskScheduler()` 对每个 eligible run 执行以下循环：

1. 读取当前 pending task job。
2. 调用 `runTaskWorker()` 消费不超过剩余预算的 job。
3. 如果 worker 本轮产生 `execution.status = task_completed`，说明 stage 内还有后续可执行 task。
4. 读取 `next-action.json`，把 `execute_task` 自动续队为新的 task job。
5. 如果仍有剩余预算，继续读取 pending job 并消费。
6. 如果没有 pending job、worker 没有处理 job，或达到 `maxJobsPerRun`，结束该 run 的本 tick 消费。

## 防重复边界

自动续队只在 worker 真实产生 `task_completed` 后触发。

这样可以避免以下场景在同一 tick 中反复入队：

- job 被 lease conflict 阻断后仍使用旧 `next-action.json` 重复入队。
- 已完成 task 的重复 job 被 skip 后又被 stale projection 重复入队。
- worker 没有实际推进 DAG，却触发下一步调度。

## 记录结构

Scheduler record 保持兼容字段：

- `processed_job_count`
- `auto_enqueued_job_count`
- `results[].auto_enqueue`
- `results[].worker.processed_count`
- `results[].worker.results[]`

新增更完整的 run 级明细：

- `results[].auto_enqueues[]`

其中 `auto_enqueue` 保留为最后一次自动续队结果，方便旧 UI 和旧测试继续读取；`auto_enqueues[]` 用于后续 Workbench 展示同 tick 内多个自动续队动作。

## 验证

```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "same tick|auto-enqueued|runTaskScheduler|Task scheduler"
```

覆盖场景：

- `prepare -> verify` 两个 task 的 DAG。
- 初始只入队 `prepare`。
- Scheduler tick 使用 `maxJobsPerRun = 2`。
- 同一 tick 内先执行 `prepare`，再根据 `next-action.json` 自动入队 `verify`。
- 同一 tick 内继续执行 `verify`。
- run 最终进入 `completed`。

## 后续缺口

- Governance Audit 需要覆盖 task scheduler stale failure / daemon failure / lease conflict。
- Workbench UI 需要展示 `auto_enqueues[]`、task queue、lease conflict、skip 与 expired lease。
- 更复杂 DAG 后续需要支持同 tick 内多个并行 ready task 的预算分配策略。
