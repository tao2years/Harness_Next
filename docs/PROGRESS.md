# Harness_Next 项目进度总览

## 最新增量：Workbench Task DAG Readiness

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task graph / DAG readiness 推进到 Workbench Lifecycle Detail。现在用户进入一次生命周期详情后，可以看到 task DAG 中每个节点的 completed、ready、queued、running、blocked、failed 状态，并能查看 constraint / acceptance 失败原因。

已完成：

- Workbench snapshot 新增 `runs[].task_graph`。
- `buildLifecycleDetail()` 返回 `task_graph`。
- `task_graph` 合并 PackageLock task DAG、最新 stage execution、task queue、task lease。
- Lifecycle Detail 新增 `Task DAG Readiness` 小节。
- task 节点展示依赖、未满足依赖、capability、queue、lease、constraint、acceptance 和 reason。
- 新增回归测试，覆盖 acceptance 失败与下游 task 未满足依赖。

本轮追踪文档：

```text
docs/trace/2026-06-15-workbench-task-dag-readiness.md
```

下一步优先级：

1. Task graph 与 trace graph / evidence / event detail 的节点联动。
2. constraint / acceptance 失败的恢复或补证据操作入口。
3. per-stage / per-capability 的细粒度并发预算展示与配置。

## 最新增量：Task Scheduler Parallel Ready Budget

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Scheduler 从单个 `next_action.task_id` 推进为支持同一 DAG 层多个 ready task 的预算化续队。对于 `prepare -> lint/unit -> package` 这类分叉 DAG，Runtime 现在可以在一个 scheduler tick 内按 `maxJobsPerRun` 预算续队并消费多个 ready task。

已完成：

- `next_action.task_id` 保持兼容。
- `next_action.task_ids` 新增为 ready task 列表。
- `enqueueNextTaskFromProjection()` 支持批量读取 `task_ids` 并续队。
- 自动续队结果新增 `requested_task_ids`、`enqueued_jobs`、`duplicate_jobs`、`skipped_task_ids_by_budget`。
- 新增分叉 DAG 回归测试，验证 `prepare -> lint/unit -> package` 可在 `maxJobsPerRun = 4` 的单 tick 内完成。

本轮追踪文档：

```text
docs/trace/2026-06-15-task-scheduler-parallel-ready-budget.md
```

下一步优先级：

1. Task graph / DAG readiness 的 Workbench 可视化下钻。
2. Task Runtime UI 展示 constraint / acceptance 失败细节。
3. 更细粒度的 per-stage / per-capability 并发预算。

## 最新增量：Workbench Task Runtime Detail

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Runtime 从 Run 列表总览和 Governance Audit 面板继续下钻到 Lifecycle Detail。用户进入一次生命周期详情后，可以直接看到当前 Run 的 task queue、task lease、冲突、过期、失败、阻塞和跳过记录。

已完成：

- `buildLifecycleDetail()` 返回 `task_runtime`。
- Lifecycle Detail 新增 `Task Runtime` 小节。
- `Task Runtime` 展示 Task Queue 和 Task Lease 汇总。
- `Task Runtime` 展示逐条 queue job 和 lease 明细。
- Workbench app shell 测试新增 `Task Runtime` 入口断言。
- `buildLifecycleDetail()` 回归测试覆盖 queue / lease 下钻字段。

本轮追踪文档：

```text
docs/trace/2026-06-15-workbench-task-runtime-detail.md
```

下一步优先级：

1. 复杂 DAG 下的并行 ready task 预算分配策略。
2. Task graph / DAG readiness 的可视化下钻。
3. Task Runtime UI 展示 constraint / acceptance 失败细节。

## 最新增量：Workbench Task Scheduler Governance

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Scheduler / Task Worker 的治理事实推进到 Workbench 可见界面。工作台现在可以展示 task queue、task lease、daemon failure、stale worker、lease conflict、expired lease 和 duplicate skip。

已完成：

- Workbench snapshot 新增 `runs[].task_runtime`。
- Workbench snapshot 暴露 `governance.audit.latest_report.task_scheduler`。
- Workbench snapshot 暴露 `governance.audit.latest_report.task_runtime_runs[]`。
- Workbench 顶层 `governance.audit.coverage` 透出 task scheduler / task runtime coverage 字段。
- Run 列表展示 Task Queue、Task Lease、conflicts、expired、skipped。
- Governance Audit 面板新增 `Task Scheduler Governance` 卡片。
- 测试覆盖 snapshot 字段、UI 脚本关键入口和 report anchor 计数不回归。

本轮追踪文档：
```text
docs/trace/2026-06-15-workbench-task-scheduler-governance.md
```

已通过验证：
```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "task scheduler runtime coverage|server serves the app shell|anchors governance audit report hashes|Auto Driver scheduler"
```

下一步优先级：
1. Run 详情页展开 task queue / lease 逐条明细。
2. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task Scheduler Governance Audit

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Scheduler / Task Worker 的运行时失败与冲突纳入 Governance Audit。审计报告现在能覆盖 scheduler daemon failure、stale task worker failure、lease conflict、expired lease 和 duplicate completed skip。

已完成：

- Governance Audit 新增全局 `task_scheduler` 报告对象，读取 scheduler latest tick、daemon latest、daemon lock 和 scheduler event log。
- Run 审计新增 `runs[].task_runtime`，读取 task queue、task leases 和 task event type。
- Coverage 新增 task scheduler / task runtime 计数，包括 stale failed job、daemon failed、lease conflict、expired lease、duplicate skip。
- Findings 新增 `task_scheduler_daemon_failed`、`task_scheduler_stale_job_failed`、`task_worker_lease_conflict`、`task_lease_expired`、`task_duplicate_completed_skipped`。
- 测试覆盖 stale failure、daemon failed、lease conflict、expired lease 和 duplicate skip 同时进入 Governance Audit。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-governance-audit.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "task scheduler and worker lease failures|generateGovernanceAuditReport audits task"
```

下一步优先级：
1. Run 详情页展开 task queue / lease 逐条明细。
2. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task Scheduler 同 Tick 连续消费

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Scheduler 从“每个 tick 只消费当前已有 pending job”推进为“在同一个 tick 内按 `maxJobsPerRun` 预算连续消费自动续队任务”。云端或 daemon 触发一次 scheduler tick 时，如果预算允许，可以把 `prepare -> verify` 这类 stage 内顺序 DAG 从首个 task 直接推进到 run 完成。

已完成：

- `runTaskScheduler()` 对每个 eligible run 增加同 tick 循环消费。
- worker 真实产生 `execution.status = task_completed` 后，才读取 `next-action.json` 并自动续队后续 task。
- 自动续队后的新 pending job 会在同一 tick 内继续被 worker 消费，直到达到 `maxJobsPerRun` 或没有 pending job。
- 避免 blocked / skipped / idle worker 使用 stale `next-action.json` 反复自动入队。
- Scheduler result 新增 `results[].auto_enqueues[]`，同时保留兼容字段 `results[].auto_enqueue`。
- 测试覆盖单 tick 内完成 `prepare -> verify` DAG。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-same-tick-drain.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "same tick|auto-enqueued|runTaskScheduler|Task scheduler"
```

下一步优先级：
1. Workbench UI 展示 `auto_enqueues[]`、task queue、lease conflict、skip 与 expired lease。
2. Workbench Governance Audit 面板展示 task scheduler / task runtime coverage。
3. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task 并发 Lease 冲突控制

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Worker 从“记录 lease”推进为“用 lease 保护并发执行”。同一 run / stage / task 现在不会被多个 worker 同时执行；过期 active lease 会被标记 expired 后允许继续；已经完成的 task 被重复入队时会跳过执行并记录事实。

已完成：

- `runTaskWorker()` 在启动 job 前检查同 `stage_id + task_id` 的 active lease。
- 未过期 active lease 会阻止 worker 执行，job 标记为 `blocked`。
- 冲突阻断写入 `task.worker.blocked` 事件，并记录 `conflicting_lease_id` 与 `conflicting_worker`。
- 过期 active lease 会被标记为 `expired`，写入 `task.lease_expired`，随后允许当前 job 获取新 lease。
- 已完成 task 被重复 queue 时，job 标记为 `skipped`，写入 `task.worker.skipped`。
- 重复完成保护复用同 stage 最新 execution record 的 task 完成事实。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-concurrency-lease-guard.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "task lease|runTaskWorker|Task scheduler"
```

下一步优先级：
1. Workbench UI 展示 task queue、lease conflict、skip 与 expired lease。
2. Workbench Governance Audit 面板展示 task scheduler / task runtime coverage。
3. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task Scheduler Daemon 与云端配置

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Scheduler 从手动 tick 推进为可托管 daemon，并接入云端 ProjectProfile / RunRequest 配置契约。Task Scheduler 现在具备部署级 lock、bounded tick、disabled session、config_source 追踪和 Workbench snapshot 暴露。

已完成：

- 新增 Runtime API `runTaskSchedulerDaemon()`。
- CLI 新增 `run task-scheduler-daemon`。
- ProjectProfile schema 新增 `default_task_scheduler_daemon`。
- RunRequest schema 新增 `execution.task_scheduler_daemon`。
- `defaultCloudConfig()` 会从 ProjectProfile 派生 RunRequest 的 task scheduler daemon 默认值。
- Daemon session 写入 `.harness/scheduler/tasks/daemon/`。
- Scheduler event ledger 新增 `task.scheduler.daemon_lock_acquired`、`task.scheduler.daemon_started`、`task.scheduler.daemon_tick_completed`、`task.scheduler.daemon_stopped`、`task.scheduler.daemon_disabled`。
- Workbench snapshot 新增 `task_scheduler`，暴露 latest tick、daemon、daemon lock 与 event log。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-daemon-cloud-config.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --check src/runtime/cloud-config.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --test test/kernel.test.mjs --test-name-pattern "runTaskSchedulerDaemon"
node --test test/cloud-config-schema.test.mjs test/cloud-config.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "workbench snapshot exposes Auto Driver scheduler"
```

下一步优先级：
1. Workbench UI 显示 task scheduler daemon 与 DAG 推进明细。
2. Task scheduler daemon 与 lifecycle recovery / governance audit 的联动。
3. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task Scheduler Next-Action Auto Enqueue

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Scheduler 从“只消费已有 queue”推进为“消费 task 执行结果并根据 `next-action.json` 自动续队”。当 scoped task execution 返回 `task_completed` 并把 `next-action.json` 指向下一个可执行 task 时，scheduler tick 会自动创建后续 task job。云端只需要持续触发 scheduler tick，不需要理解 DAG 细节。

已完成：

- `runTaskScheduler()` 在 worker 处理完 pending job 后读取 run 的 `next-action.json`。
- 当 `next_action.type = execute_task` 且目标 task 尚未 pending / running 时，自动调用 `enqueueTaskExecution()`。
- Scheduler record 新增 `auto_enqueued_job_count`。
- 单 run result 新增 `auto_enqueue` 明细，记录自动续队的 `stage_id`、`task_id`、`job_id` 与原因。
- 自动续队会复用现有 `task.scheduler.queued` 事件链，actor 标记为 `{scheduler}:auto-enqueue`。
- 后续同 tick 连续消费已在 `docs/trace/2026-06-15-task-scheduler-same-tick-drain.md` 落地。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-next-action-auto-enqueue.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "runTaskScheduler|auto-enqueues|runTaskWorker|Task scheduler"
```

下一步优先级：
1. 增加 task queue 的去重策略配置与已完成 task 防重复策略。
2. Workbench 展示 scheduler auto enqueue 记录。
3. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task Scoped Executor

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Worker 从“消费 task queue 后推进整个 current stage”推进为“只执行队列指定 task”。Runtime 新增 task scope 执行语义：指定 task 执行完成后，如果同一 stage 仍有未完成任务，则不会触发整段 validation / advance，而是把 `next-action.json` 指向下一个可执行 task；只有所有 task 都完成后才进入 stage 验证与推进。

已完成：

- `executeCurrentStage()` 支持 `taskId` / `taskIds` scope，默认行为保持 stage 全量执行。
- 新增 `executeCurrentStageTask()`，作为指定 task 的内核运行入口。
- Task Worker 改为调用 `executeCurrentStageTask()`，队列里的 `task_id` 会真实约束执行范围。
- 指定 task 执行会复用同 stage 最近执行记录里的已完成前置 task，支持 DAG 分步推进。
- `next-action.json` 在 task scope 部分完成时输出 `execute_task`，指向下一个满足前置依赖的 task。
- Stage validation / advance 延迟到当前 stage 所有 task 完成后触发。
- 测试覆盖两节点 DAG：第一次 worker 只执行 `prepare`，第二次 worker 执行 `verify` 后 run 才完成。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-scoped-executor.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "runTaskWorker|runTaskScheduler|Task scheduler"
```

下一步优先级：
1. Workbench 展示 task scoped execution、task queue、lease 和 DAG 进度。
2. Workbench Governance Audit 面板展示 task scheduler / task runtime coverage。
3. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task Scheduler Worker / Lease / Stale Retry

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task Runtime 从“由 stage execution 函数直接推进”继续下沉到“可调度、可续租、可心跳、可 stale retry 的任务执行面”。Task queue、worker、lease、heartbeat、scheduler tick 都写入 `.harness/runs/{run-id}/executions/tasks/` 与 `.harness/scheduler/tasks/`，并通过事件链记录事实。

已完成：

- 新增 `enqueueTaskExecution()`，可按 run / stage / task 生成 task job。
- 新增 `runTaskWorker()`，从 task queue 消费 pending job，获取 task lease，并驱动当前 stage 执行。
- 新增 task lease 事实：`task.lease_acquired`、`task.lease_released`、`task.lease_renewed`。
- 新增 task worker 事实：`task.worker.started`、`task.worker.completed`、`task.worker.failed`、`task.worker.heartbeat`。
- 新增 `runTaskScheduler()`，扫描所有 run 的 task queue，处理 pending job。
- 新增 stale running job reconcile：未心跳任务会按 retry limit 重新入队或标记失败。
- CLI 新增 `run queue-task`、`run task-worker`、`run task-heartbeat`、`run task-scheduler`、`run renew-task-lease`。

本轮追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-worker-lease.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/kernel.test.mjs --test-name-pattern "Task scheduler|runTaskWorker|runTaskScheduler"
```

下一步优先级：
1. Workbench 消费 task queue / lease / scheduler projection，展示任务级运行面板。
2. Workbench Governance Audit 面板展示 task scheduler / task runtime coverage。
3. 更复杂 DAG 下的并行 ready task 预算分配策略。

## 最新增量：Task 后置验收 Evaluator

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Task acceptance 从设计字段推进到 Runtime 主链。Task capability 执行完成后，Runtime 会独立执行后置验收；验收失败会阻断当前 task，写入 `task.acceptance_failed`、创建 `on_error` checkpoint，并刷新 `next-action.json` 为 `acceptance_failed`。

已完成：

- `HarnessSpec.stages[].tasks[].acceptance[]` 进入 `runtime_plan`。
- `task-graph.json` 输出 `acceptance`。
- Task capability 执行后写入 `acceptance.evaluated`。
- 后置验收失败时写入 `task.acceptance_failed`。
- 失败 task record 带出 `reason: acceptance_not_satisfied` 和失败 acceptance 明细。
- `next-action.json` 输出 `acceptance_failed`。
- `resume-stage` 在补齐验收条件后复用已有 capability evidence，继续 validation / advance。

本轮追踪文档：

```text
docs/trace/2026-06-15-task-acceptance-evaluator.md
```

已通过验证：

```text
node --test test\assembler.test.mjs --test-name-pattern "compilePackage"
node --test test\kernel.test.mjs --test-name-pattern "task acceptance|task pre-constraints|need_confirm|explicit task DAG"
```

下一步优先级：

1. Task Scheduler worker：把并发、retry、lease、stale detection 下沉到 Task 层。
2. Workbench Task Runtime UI：展示 task graph、constraint/acceptance 失败、confirmation next-action。
3. runtime.log offset 同步与脱敏策略。

## 最新增量：Task 约束求值与确认暂停

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮继续推进执行引擎成品链路：Task DAG 不再只是投影文件，Runtime 已经能在 task 执行前求值 constraints，并在 `need_confirm` task 完成能力执行后暂停，输出 confirmation next-action，再通过 resume 复用已有 evidence 继续 validation / advance。

已完成：

- `runtime_plan.stages[].tasks[].constraints` 保留完整约束对象。
- `task-graph.json` 输出 task constraints 与 `need_confirm`。
- Runtime 在 `task.ready` 前执行 `constraint.evaluated`。
- 约束失败时写入 `task.blocked`，刷新 `next-action.json` 为 `blocked_task`。
- 支持内置表达式：`file_exists`、`artifact_exists`、`evidence_exists`、`proposal_exists`、`design_approved`、`all_artifacts_exist`、`always`。
- `need_confirm` task 首次执行后进入 `needs_confirmation`。
- `next-action.json` 输出 `confirmation`。
- `resume-stage` 可通过 `inputs.confirmations.{task_id}.decision = approved` 继续执行。
- resume 时复用已产生的 capability evidence，不重复执行 adapter。

本轮追踪文档：

```text
docs/trace/2026-06-15-task-constraints-confirmation-runtime.md
```

已通过验证：

```text
node --test test\kernel.test.mjs --test-name-pattern "task pre-constraints|need_confirm|explicit task DAG|executeCurrentStage runs|resumeCurrentStageExecution"
```

下一步优先级：

1. 后置约束 / acceptance evaluator：把 task output 和 evidence gate 做成独立验收层。
2. Task Scheduler worker：并发、retry、lease、stale detection 下沉到 task 层。
3. Workbench confirmation UI：直接消费 `next-action.json` 的 confirmation 信号。

## 最新增量：Task DAG Runtime 投影与任务生命周期

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把执行模型从单纯的 Stage capability executor 推进为带 Task DAG 投影的 Runtime Engine。Task 现在进入 PackageLock、Run 目录、Stage execution record、checkpoint 和 runtime.log 事实链。当前调度是确定性拓扑顺序，后续继续补并发、retry、lease 和 Task constraint evaluator。

已完成：

- `HarnessSpec.stages[].tasks[]` 进入编译期契约。
- 旧版 `stages[].capabilities[]` 自动编译为顺序 task，保持向后兼容。
- `PackageLock.runtime_plan.stages[].tasks[]` 和 `runtime_plan.task_graph` 输出任务图。
- `startRun()` 生成 `task-graph.json`、`next-action.json` 和 `logs/runtime.log`。
- `executeCurrentStage()` 按 task plan 执行，并校验 `previous_tasks`。
- Runtime 写入 `task.ready`、`task.started`、`task.completed` / `task.failed`。
- Task 生命周期创建 `before_task_start`、`after_task_complete`、`on_error` checkpoint。
- Stage execution record 新增 `tasks[]`。
- `next-action.json` 会在启动和 stage 执行后刷新。

本轮追踪文档：

```text
docs/trace/2026-06-15-task-dag-runtime-projection.md
```

已通过验证：

```text
node --test test\assembler.test.mjs --test-name-pattern "compilePackage|startRun"
node --test test\kernel.test.mjs --test-name-pattern "startRun writes|explicit task DAG|executeCurrentStage runs|executeCurrentStage uses|codeagentcli runtime host failures|codeagentcli runtime host timeouts"
```

下一步优先级：

1. Task constraint evaluator：把 `constraints` 从结构化引用推进到执行前/执行后求值。
2. Task `need_confirm` 状态机：输出 approval / confirmation next-action，并支持 resume。
3. Task Scheduler worker：把并发、retry、lease 从 Auto Driver 层下沉到 Task 层。

## 最新增量：CodeAgentCLI Execute 超时与失败恢复链路

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 `codeagentcli.execute` 的失败路径从“子进程异常可能退化为外层兜底错误”推进为“真实失败和超时都能沉淀为结构化 adapter result，并被 Evidence / Validation / Recovery 链路识别”。这关闭的是成品执行引擎里 Command Executor 的失败事实沉淀能力，不把失败运行误判为可通过证据。

已完成：

- `codeagentcli.execute` 根据子进程结果输出 `conclusion: success | failed | timeout`。
- 非零退出码会保留 `exit_code`、`stderr`、`message` 和 `error_code`。
- 超时会保留 `timed_out`、`timeout_ms`、`signal` 和诊断消息。
- `executeAdapterOperation()` 会把 `codeagentcli.execute` 的非 success conclusion 派生为 failed invocation。
- `codeagentcli_execute` normalized result 新增 `error_code`、`timeout`、`signal` refs 和 diagnostics。
- 失败 / 超时 Evidence 会被判定为 invalid，无法满足 required evidence gate。
- `validateRunById()` 会阻断 run，`recoverRun()` 会生成 `missing_required_evidence` 恢复计划。

本轮追踪文档：

```text
docs/trace/2026-06-15-codeagentcli-timeout-failure-recovery.md
```

已通过验证：

```text
node --check src\runtime\adapter-executor.mjs
node --check src\runtime\adapter-result.mjs
node --check test\kernel.test.mjs
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host failures|codeagentcli runtime host timeouts|codeagentcli runtime host adapter"
```

下一步优先级：

1. 将执行模型从 Stage capability executor 推进为 Task DAG Runtime Engine：PackageLock 中引入 task graph / step plan，Runtime 生成 `task-graph.json` 和 `next-action.json` 投影。
2. 补齐 Task 生命周期 checkpoint：`before_task_start`、`after_task_complete`、`on_error`。
3. 从现有 `events.jsonl` / evidence / recovery 事实链生成兼容 `runtime.log` 数据湖导出格式。

## 最新增量：CodeAgentCLI 与 CCRT Query 级关联

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 `codeagentcli.execute` 与 ccrt trace provider 的关联从“导入 trace 后按手工 correlation 匹配”推进为“Runtime 在启动子进程前生成 correlation，并注入到 codeagentcli / ccrt 环境”。后续通过 ccrt 透传的模型 query 可以带上同一个 `correlation_id`，再由 `trace import` 或 `trace pull` 回流到 Harness，与 `adapter_result` Evidence、Trace Detail 和 Trace Graph 形成 query 级闭环。

已完成：

- `recordAdapterInvocation()` 在真实 adapter 执行前创建 correlation。
- `executeAdapterOperation()` 支持接收运行上下文。
- `codeagentcli.execute` 子进程注入 `HARNESS_TRACE_*`、`CCRT_CORRELATION_ID`、可选 `CCRT_SESSION_ID`、`CCRT_TRACE_ID` 和 `CCRT_TARGET`。
- `codeagentcli.execute` 输出新增 `trace_correlation` 摘要，只保存 prompt hash 和结构化元数据，不保存 raw prompt。
- `codeagentcli_execute` normalized refs 新增 `trace_correlation_id`、`ccrt_session_id` 和 `ccrt_trace_id`。
- 测试覆盖 fake codeagentcli 子进程读取环境变量、ccrt JSONL 导入、trace record 与 adapter Evidence 使用同一 correlation。

本轮追踪文档：

```text
docs/trace/2026-06-15-codeagentcli-ccrt-query-correlation.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check src\runtime\adapter-executor.mjs
node --check src\runtime\adapter-result.mjs
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"
node --test test\trace-import.test.mjs test\workbench.test.mjs --test-name-pattern "trace import|adapter evidence with trace records"
node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood|codeagentcli"
```

下一步优先级：

1. 验证 `codeagentcli.execute` 长任务超时、真实模型失败和恢复链路。

## 最新增量：Package Policy Snapshot 来源追踪

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 package policy snapshot 的来源从“package/version/hash”推进到“registry record + registry event hash + registry audit anchor”。当 ProjectProfile 的 `default_policy_set_ids[]` 指向 package policy snapshot 时，Governance Audit 和 Workbench 都可以追到对应 registry 事件以及该事件是否已被最新 audit anchor 覆盖。

已完成：

- `registry.package_policy_snapshots[]` 新增 `registry_record_path`、`registry_events[]`、`latest_registry_event_hash` 和 `registry_anchor_ref`。
- `cloud_configs.default_policy_sets.resolution_sources[].source_ref` 透传 package policy snapshot 的 registry event / anchor 来源。
- `generateGovernanceAuditReport()` 返回值补齐 `registry`，调用方无需再读落盘报告才能拿到策略快照来源。
- Workbench snapshot 的 `governance.audit.policy_snapshots[]` 与 Runtime Governance Audit 使用同一套来源口径。
- Cloud Config Center 的默认策略集来源展示增加 registry event hash 摘要和 anchor 状态。
- 测试覆盖真实 `publishPackage -> installPackage -> anchorRegistryAuditLog -> generateGovernanceAuditReport` 链路。

本轮追踪文档：

```text
docs/trace/2026-06-15-package-policy-snapshot-provenance.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "package policy snapshots|default policy set"
node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes|default policy set"
```

下一步优先级：

1. `codeagentcli.execute` 与 ccrt trace provider 的真实 query 级关联已在后续增量落地。
2. 验证 `codeagentcli.execute` 长任务超时、真实模型失败和恢复链路。

## 最新增量：Cloud Config 默认策略集来源审计联动

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Cloud Config Center 中的 ProjectProfile 默认策略集来源项接入 Governance Audit finding detail。用户在配置中心看到 resolved source 或 unresolved policy set 时，可以直接通过现有审计详情机制进入对应 finding。

已完成：

- `renderCloudConfigGovernanceSummary()` 识别 `project_profile_default_policy_set_unresolved` finding。
- 默认策略集 resolved source 节点增加 `detail-link`、`data-audit-report-id`、`data-audit-finding-id`。
- resolved source 节点增加 `data-policy-set-id` 和 `data-policy-source`。
- unresolved policy set 节点也增加同样的审计 detail-link。
- 复用现有 `/api/audit/report/detail` 和 `loadAuditReportDetailFromElement()`，不新增旁路交互。
- 测试覆盖 Audit Detail API 按 finding id 打开，并确认 `refs.resolution_sources[]` 保留。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-policy-source-finding-linkage.md
```

已通过验证：

```text
node --check src\workbench\server.mjs
node --test test\workbench.test.mjs --test-name-pattern "default policy set"
```

下一步优先级：
1. `codeagentcli.execute` 与 ccrt trace provider 的真实 query 级关联已在后续增量落地。
2. 验证 `codeagentcli.execute` 长任务超时、真实模型失败和恢复链路。

## 最新增量：CodeAgentCLI Execute Dogfood Smoke

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把真实 MOCO dogfood 沉淀为可重复执行的 smoke 脚本。后续可以在任意外部项目根目录运行同一套链路，验证 `codeagentcli.execute` 从 Package / Instance / Run / Adapter Invocation / Evidence / Validation 的完整闭环。

已完成：

- 新增 `scripts/dogfood-codeagentcli-execute.mjs`。
- 新增 package script：`npm run dogfood:codeagentcli -- --root <external-repo>`。
- 脚本自动执行 `initWorkspace -> compilePackage -> createInstance -> startRun -> recordAdapterInvocation -> validateRunById`。
- 脚本校验 `adapter_result` Evidence、`codeagentcli_execute` normalized result、Run validation pass 和 `hook.gateway.blocked = 0`。
- 支持真实 `codeagentcli`，也支持测试时传入 fake runtime host。
- 支持 `--write-inputs` 将 dogfood spec/input 持久化到 `.harness/dogfood/codeagentcli-execute/`。
- 支持 `--capture-hooks` 显式打开内层 CodeAgentCLI hook 采集。
- 新增自动化测试覆盖脚本参数解析、fake host dogfood、package script 暴露。

本轮追踪文档：

```text
docs/trace/2026-06-15-codeagentcli-execute-dogfood-smoke.md
```

已通过验证：

```text
node --check scripts\dogfood-codeagentcli-execute.mjs
node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood|package scripts"
```

下一步优先级：
1. package policy snapshot 来源补充 registry event hash 与 audit anchor 引用已在后续增量落地。
2. `codeagentcli.execute` 与 ccrt trace provider 的真实 query 级关联已在后续增量落地。
3. 验证 `codeagentcli.execute` 长任务超时、真实模型失败和恢复链路。

## 最新增量：MOCO CodeAgentCLI Execute 外部项目验证

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮完成 `codeagentcli.execute` 的真实外部项目 dogfood。使用 `git@github.com:tao2years/MOCO.git` 克隆到隔离目录，在 MOCO 中通过当前 Harness_Next 插件执行 `codeagentcli`，生成 `codeagentcli_execute` 归一化 Evidence，并让 Runtime Gate validation pass。

已完成：

- 在 MOCO 外部项目中执行真实 `codeagentcli --plugin-dir D:\harness_repos\Harness_Next`。
- 确认插件命令需要使用 `/harness-next:harness` 前缀。
- 创建 `moco-codeagentcli-execute-dogfood` HarnessSpec，Gate 要求 `adapter_result / codeagentcli external status`。
- 创建 InstanceLock，冻结 `codeagentcli.execute` 权限和 runtime_host adapter binding。
- 执行真实 `recordAdapterInvocation({ executeAdapter: true })`，由 Runtime 调用本机 `codeagentcli`。
- 最终 Run `run-codeagentcli-isolated` 状态为 `validated`，`validateRunById` 返回 pass。
- Evidence `ev-b52d22b3f26ebc96` 为 `adapter_result`，`normalized_result.kind = codeagentcli_execute`，`summary = codeagentcli success`。

Dogfood 发现并修复：

- 内层 CodeAgentCLI hooks 原本会写回外层 latest run，可能产生 `hook.gateway.blocked` side-effect。
- `scripts/hook-bridge.mjs` 新增 `HARNESS_HOOK_BRIDGE_DISABLED` 禁用开关。
- `codeagentcli.execute` 默认向子进程注入 `HARNESS_HOOK_BRIDGE_DISABLED=1`。
- 如需采集内层 hooks，可显式传入 `capture_hooks: true`。
- 修复后干净 Run 的 `hook.gateway.blocked` 计数为 `0`。

本轮追踪文档：

```text
docs/trace/2026-06-15-moco-codeagentcli-execute-dogfood.md
```

已通过验证：

```text
node --check scripts\hook-bridge.mjs
node --check src\runtime\adapter-executor.mjs
node --test test\codeagentcli.test.mjs --test-name-pattern "HookBridge|hook"
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"
MOCO run validate --run-id run-codeagentcli-isolated: pass
```

下一步优先级：
1. package policy snapshot 来源补充 registry event hash 与 audit anchor 引用已在后续增量落地。
2. `codeagentcli.execute` dogfood smoke 已在后续增量落地。
3. Cloud Config 默认策略集来源审计联动已在后续增量落地。

## 最新增量：ProjectProfile 默认策略集来源明细

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 ProjectProfile 默认策略集从“只显示解析数量和 ID”推进为“可解释的来源明细”。Governance Audit Report 现在会为每个已解析策略集输出统一的 `resolution_sources[]`，Workbench Cloud Config ProjectProfile 卡片会展示来源标签、状态、规则数量和来源引用摘要。

已完成：

- `cloud_configs.default_policy_sets.resolved[]` 新增 `source_label` 和 `source_ref`。
- `cloud_configs.default_policy_sets` 新增统一 `resolution_sources[]`。
- `project_profile_default_policy_set_unresolved` finding refs 新增 `resolution_sources[]`。
- Workbench Cloud Config ProjectProfile 条目展示默认策略集来源明细。
- 测试覆盖 Runtime 审计结构和 Workbench snapshot / app shell。

本轮追踪文档：

```text
docs/trace/2026-06-15-project-profile-policy-source-detail.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "default policy set"
node --test test\workbench.test.mjs --test-name-pattern "default policy set"
```

下一步优先级：
1. package policy snapshot 来源补充 registry event hash 与 audit anchor 引用已在后续增量落地。
2. 将真实 dogfood 脚本沉淀为可重复执行的 e2e smoke。
3. Cloud Config 默认策略集来源审计联动已在后续增量落地。

## 最新增量：Auto Driver Daemon 云端配置来源

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Auto Driver Scheduler Daemon 的托管参数接入云端配置契约。ProjectProfile 可以提供项目级 daemon 默认值，RunRequest 可以对单次运行覆盖，Runtime / CLI 显式参数仍拥有最高优先级。daemon session 会记录最终生效参数和每个字段的来源。

已完成：

- ProjectProfile schema 新增 `default_auto_driver_daemon`。
- RunRequest schema 新增 `execution.auto_driver_daemon`。
- 默认 RunRequest 会从 ProjectProfile 推导 daemon 配置。
- `runAutoDriverSchedulerDaemon()` 启动时解析云端配置并支持 `enabled:false`。
- daemon session 记录 `config_source`、`max_runs`、`max_jobs_per_run`、`stale_job_ms` 和 `retry_limit`。
- Workbench snapshot 展示 daemon 生效参数和来源。

本轮追踪文档：

```text
docs/trace/2026-06-15-auto-driver-daemon-cloud-config.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check src\runtime\cloud-config.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\cloud-config.test.mjs test\cloud-config-schema.test.mjs
node --test test\kernel.test.mjs --test-name-pattern "runAutoDriverSchedulerDaemon"
node --test test\workbench.test.mjs --test-name-pattern "Auto Driver scheduler"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

下一步优先级：
1. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
2. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Lifecycle Recovery Governance Audit

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Lifecycle Recovery phase 纳入 Governance Audit 正式覆盖。审计报告现在会采集 lifecycle recovery analysis、phase 状态、recommended actions、latest recovery execution 和 lifecycle event log，并在存在待恢复 phase、人工处理、审批等待或 partial execution 时生成治理 finding。

已完成：

- Governance Audit Report 新增 `lifecycle_recoveries`。
- Coverage 新增 lifecycle recovery 数量、phase 数量、needs recovery、in progress、completed、latest execution、recommended action、failed phase、waiting phase 统计。
- Finding 新增 lifecycle event log invalid、needs recovery、manual required、approval required、partial execution。
- Workbench Governance Audit 面板新增 `Lifecycle Recovery Governance` 卡片。
- Workbench snapshot 的 latest report 摘要带出 lifecycle recovery records。

本轮追踪文档：

```text
docs/trace/2026-06-15-lifecycle-recovery-governance-audit.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "lifecycle recovery phases|GovernanceAuditReport audits"
node --test test\workbench.test.mjs --test-name-pattern "lifecycle recovery phase coverage|Auto Driver scheduler recovery phases|app shell"
```

下一步优先级：
1. Auto Driver Daemon 云端配置来源已在后续增量落地。
2. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
3. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Workbench Approval Signal Autofill

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Stage Execution、Auto Driver pause 和 Recovery Executor 产生的 approval request 纳入 Workbench snapshot 的结构化待审批队列，并让 Approval Decision 表单自动加载最新 pending approval。用户不再需要从 Recovery Center 或运行详情里手工复制 `approval_id`。

已完成：

- Workbench snapshot 新增顶层 `approvals`。
- 每个 run summary 新增 `approvals.records`、`latest_pending` 和 pending / approved / rejected 统计。
- approval record 增加 `source`，区分 `stage_execution`、`auto_driver` 和 `recovery`。
- Workbench `approval-decision-form` 自动填入最新 pending approval 的 `run_id` 和 `approval_id`。
- Workbench 页面新增 `approval-signal` 状态行。
- Runtime run status 的 approval pending 统计修正为读取 `pending` 状态。

本轮追踪文档：

```text
docs/trace/2026-06-15-workbench-approval-signal-autofill.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\workbench.test.mjs --test-name-pattern "pending approval signals|recovery center surfaces approval|required|app shell"
node --test test\kernel.test.mjs --test-name-pattern "recordCommandEvidence requests structured approval|approval decide CLI"
```

下一步优先级：
1. Lifecycle Recovery Governance Audit 已在后续增量落地。
2. Auto Driver Daemon 云端配置来源已在后续增量落地。
3. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
4. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Auto Driver Scheduler Daemon

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Auto Driver scheduler 从“单次 tick”推进为“可托管的调度守护循环”。Runtime 现在可以通过 `runAutoDriverSchedulerDaemon()` 获取部署级 lock，按间隔循环执行 scheduler tick，记录 daemon session、lock 状态和 tick 事件；CLI 与 Workbench snapshot 也已接入该事实链。

已完成：

- 新增 Runtime API `runAutoDriverSchedulerDaemon()`。
- 新增 CLI 子命令 `run auto-driver-daemon`。
- CLI 支持 `--max-ticks`、`--interval-ms`、`--lock-ttl-ms`、`--max-runs`、`--max-jobs-per-run`、`--stale-job-ms`、`--retry-limit` 和 `--actor`。
- 新增 daemon lock：`.harness/scheduler/auto-driver/daemon/lock.json`。
- 新增 daemon session：`.harness/scheduler/auto-driver/daemon/sessions/{daemon_id}.json` 与 `latest.json`。
- Scheduler event ledger 新增 `daemon_lock_acquired`、`daemon_started`、`daemon_tick_completed` 和 `daemon_stopped`。
- 未过期 active lock 会拒绝第二个 daemon，避免重复消费 queue。
- Workbench snapshot 新增 `auto_driver_scheduler.daemon` 与 `auto_driver_scheduler.daemon_lock`。
- Workbench Run 列表展示 daemon 状态与 tick 数。

本轮追踪文档：

```text
docs/trace/2026-06-15-auto-driver-scheduler-daemon.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "runAutoDriverSchedulerDaemon|runAutoDriverScheduler processes"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "Auto Driver scheduler|app shell"
```

下一步优先级：
1. Workbench Approval Signal Autofill 已在后续增量落地。
2. Lifecycle Recovery Governance Audit 已在后续增量落地。
3. Auto Driver Daemon 云端配置来源已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Lifecycle Recover Runtime API

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Lifecycle Recovery 从“可观察的 phase 级视图”推进为“可规划、可执行、可追踪的 Runtime API”。生命周期详情中的 `recommended_actions` 现在可以被 `recoverLifecycleRun()` 消费，并通过 CLI 与 Workbench 执行恢复动作，恢复记录会沉淀到 `.harness/lifecycle/{lifecycle_id}/recovery/`，同时写入 lifecycle event ledger。

已完成：

- 新增 Runtime API `recoverLifecycleRun()`。
- 新增 CLI 子命令 `lifecycle recover`，支持 `--lifecycle-id`、`--execute`、`--no-retry-stale` 和 `--actor`。
- 新增 Workbench API `POST /api/lifecycle/recover`。
- Workbench Lifecycle Detail 新增 `规划恢复` 与 `执行恢复` 操作。
- 新增 lifecycle recovery record：`.harness/lifecycle/{lifecycle_id}/recovery/{recovery_id}.json` 与 `latest.json`。
- `lifecycle.json` 写入 `latest_recovery`，便于读取最新恢复结果。
- Lifecycle event ledger 写入 `lifecycle.recovery_started`、`lifecycle.recovery_action_completed` 和 `lifecycle.recovery_completed`。
- 恢复执行支持消费 `review_auto_driver_stale_failure`、`run_auto_driver_scheduler`、`review_recovery_plan` 和 `resolve_pending_approval`。

本轮追踪文档：

```text
docs/trace/2026-06-15-lifecycle-recover-runtime-api.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "recoverLifecycleRun|lifecycle orchestrator"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "lifecycle recover|lifecycle orchestrator|app shell"
```

下一步优先级：
1. Auto Driver Daemon 云端配置来源已在后续增量落地。
2. Workbench Approval Signal Autofill 已在后续增量落地。
3. Lifecycle Recovery Governance Audit 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Lifecycle Recovery Phase View

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Auto Driver scheduler tick、worker heartbeat、stale retry 和 stale failure 纳入 Lifecycle Detail 的 phase 级恢复视图。生命周期详情现在不只是列出 Run event / Evidence / Recovery，而是输出结构化 `lifecycle_recovery`，按 run、Auto Driver queue、Auto Driver scheduler、Recovery plan 四个 phase 汇总状态、计数和建议动作。

已完成：

- `buildLifecycleDetail()` 新增 `lifecycle_recovery`。
- `lifecycle_recovery.phases[]` 固定覆盖 `run`、`auto_driver_queue`、`auto_driver_scheduler`、`recovery`。
- `auto_driver_queue` phase 汇总 pending / running / failed queue job、heartbeat、requeue、stale failure 和 latest lease。
- `auto_driver_scheduler` phase 汇总 latest scheduler tick、当前 run 的 scheduler result、processed / requeued / failed stale。
- `recovery` phase 汇总 recovery plan、failure code、action count 和 execution count。
- `lifecycle_recovery.status` 汇总为 `completed`、`in_progress`、`needs_recovery` 或 `observed`。
- `lifecycle_recovery.recommended_actions[]` 输出恢复建议动作。
- Workbench Lifecycle Detail 新增 `Lifecycle Recovery` 小节。

本轮追踪文档：

```text
docs/trace/2026-06-15-lifecycle-recovery-view.md
```

已通过验证：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "lifecycle detail|lifecycle orchestrator|app shell|Auto Driver scheduler"
```

下一步优先级：
1. Lifecycle recover Runtime API 已在后续增量落地，后续深化后台托管、审批联动和治理审计。
2. Auto Driver Daemon 云端配置来源已在后续增量落地。
3. Workbench Approval Signal Autofill 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Auto Driver Scheduler / Heartbeat / Stale Retry

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Auto Driver 从“可排队、可由 worker 领取”的运行时任务继续推进为具备跨 run 调度 tick、worker 心跳、stale running job retry 和超限失败事实的调度内核。控制平面现在能记录全局 scheduler tick，并能在 worker 失联后把 queue job 重新排队或失败事实化。

已完成：

- 新增 `.harness/scheduler/auto-driver/{scheduler_id}.json`、`latest.json` 和 `events.jsonl`。
- 新增 Runtime API `runAutoDriverScheduler()` 和 `recordAutoDriverWorkerHeartbeat()`。
- 新增 CLI 子命令 `run auto-driver-scheduler` 和 `run auto-driver-heartbeat`。
- Worker 领取 job 时写入 `attempt_count`、`heartbeat_at`、`heartbeat_by`、`heartbeat_count`。
- Scheduler tick 会跨 `.harness/runs/*` 扫描 Auto Driver queue。
- Stale running job 未超过 `retry_limit` 时重新排队，并写入 `run.auto_driver.scheduler_requeued`。
- Stale running job 达到 `retry_limit` 时进入 failed，并写入 `run.auto_driver.scheduler_failed_stale_job`。
- Scheduler 全局事件写入 `auto_driver.scheduler.tick_started` 和 `auto_driver.scheduler.tick_completed`。
- Workbench snapshot 暴露 `auto_driver_scheduler.latest`、scheduler event log，以及 queue job heartbeat / attempt / stale worker 字段。

本轮追踪文档：

```text
docs/trace/2026-06-15-auto-driver-scheduler-heartbeat.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "Auto Driver scheduler|runAutoDriverScheduler|heartbeats|auto driver scheduler"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/workbench.test.mjs --test-name-pattern "Auto Driver scheduler|app shell"
```

下一步优先级：
1. Lifecycle phase 级恢复视图已在后续增量落地，下一步是 Runtime API 执行动作。
2. Auto Driver Daemon 云端配置来源已在后续增量落地。
3. Workbench Approval Signal Autofill 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Auto Driver Queue / Worker / Lease Renewal

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Auto Driver 从具备 lease / pause / resume 的自动推进对象继续推进为可排队、可由 worker 领取、可续约、可防止 active lease 抢占的运行时任务。自动模式不再只能依赖同步触发；云端或 Workbench 可以先写入 queue，再由 worker 驱动 run，并把领取、完成、失败、续约和过期全部写成运行事实。

已完成：

- 新增 `.harness/runs/{run_id}/executions/auto/queue/{job_id}.json` 队列任务。
- 新增 Runtime API `enqueueRunAutoDriver()`、`runAutoDriverWorker()`、`renewRunAutoDriverLease()`。
- 新增 CLI 子命令 `run queue-auto-driver`、`run auto-driver-worker`、`run renew-auto-driver-lease`。
- 新增 Workbench API `POST /api/runs/queue-auto-driver`、`POST /api/runs/auto-driver-worker`、`POST /api/runs/renew-auto-driver-lease`。
- Workbench Run 操作区新增 `Queue Auto Driver`、`Run Auto Worker`、`Renew Auto Lease`。
- Workbench snapshot 的 run 摘要暴露 `auto_driver.queue_count`、`auto_driver.pending_queue_count` 和最近 queue jobs。
- 新增 `run.auto_driver.queued`、`run.auto_driver.worker_started`、`run.auto_driver.worker_completed`、`run.auto_driver.worker_failed`、`run.auto_driver.lease_renewed`、`run.auto_driver.lease_expired` 事件。
- 未过期 active lease 会阻止新的 Auto Driver 抢占；已过期 active lease 会先标记为 `expired` 再允许接管。

本轮追踪文档：

```text
docs/trace/2026-06-15-auto-driver-worker-lease-renewal.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "AutoDriverWorker|auto driver worker|active leases|resumeRunAutoDriver|executeRunAutoDriver"
```

下一步优先级：
1. Auto Driver scheduler tick、跨 run 调度、worker 心跳和 stale retry 已在后续增量落地。
2. Lifecycle phase 级 resume / recover。
3. Workbench Approval Signal Autofill 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Auto Driver Lease / Resume

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Auto Driver 从同步自动推进循环推进为具备 lease、pause 和 resume 事实的运行时对象。自动驱动遇到 `approval_required` 或 blocked stage 时会暂停并保留 lease；审批通过后可以通过 Runtime API、CLI 或 Workbench 恢复 Auto Driver，恢复时优先 resume 当前 stage execution。

已完成：

- Auto Driver 启动时写入 `.harness/runs/{run_id}/executions/auto/leases/{lease_id}.json`。
- Auto Driver 维护 `leases/latest.json`。
- 新增 `run.auto_driver.lease_acquired`、`run.auto_driver.paused`、`run.auto_driver.resumed`、`run.auto_driver.lease_released` 事件。
- 新增 Runtime API `resumeRunAutoDriver()`。
- 新增 CLI 子命令 `run auto-driver` 和 `run resume-auto-driver`。
- 新增 Workbench API `POST /api/runs/resume-auto-driver`。
- Workbench Run 操作区新增 `Resume Auto Driver`。
- Workbench snapshot 的 run 摘要暴露 `auto_driver.latest_lease` 与最近 driver records。
- 已验证 approval-required Auto Driver pause -> approval decision -> resume -> lease released -> run completed。

本轮追踪文档：

```text
docs/trace/2026-06-15-auto-driver-lease-resume.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "executeRunAutoDriver|resumeRunAutoDriver|approval-required adapter stage"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/workbench.test.mjs --test-name-pattern "app shell|auto-drives automatic cloud RunRequest"
```

下一步优先级：
1. Auto Driver 队列 worker、lease 续约和抢占保护已在后续增量落地。
2. Lifecycle phase 级 resume / recover。
3. Workbench Approval Signal Autofill 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Hook Gateway Approval Wait / Resume

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Runtime 内部 Hook Gateway 的 `require_approval` 从普通阻断中分离出来。`before_capability` 遇到 `require_approval` 时不再写 `hook.gateway.blocked`，而是返回 `approval_required` 信号，让 adapter invocation 继续进入既有 Approval Broker，生成结构化 approval request。审批通过后，`resumeCurrentStageExecution()` 可以继续执行该 capability 并完成 stage。

已完成：

- Runtime 内部 `before_capability` 支持 `approval_required` 状态。
- Runtime 内部 `after_capability` 在 adapter 已恢复成功后回到 `observed`。
- Host hook deny 行为保持不变，仍会写 `hook.gateway.blocked`。
- Stage executor 的 approval-required adapter 可以经过 approval decision 后 resume。
- 测试覆盖 approval-required stage、Hook Gateway deny、adapter approval 和 resume 链路。

本轮追踪文档：

```text
docs/trace/2026-06-15-hook-gateway-approval-wait-resume.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --test test/kernel.test.mjs --test-name-pattern "approval-required adapter stage|Hook Gateway policy denies|adapter invocation approval|resumeCurrentStageExecution"
node --test test/codeagentcli.test.mjs --test-name-pattern "runHookBridge routes denied"
```

下一步优先级：
1. Auto Driver lease / pause / resume 已在后续增量落地。
2. Lifecycle phase 级 resume / recover。
3. Workbench 将 stage execution 的 approval signal 与 Approval Decision 表单自动联动。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Stage Executor Resume

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Runtime Stage Executor 从一次性执行推进到可恢复执行。stage execution 现在会留下最新指针；当 stage 因 validation 缺 evidence 被阻断后，可以补充 evidence，再从上一次 execution 恢复并继续 validation / advance。

已完成：

- `executeCurrentStage()` 写入 `.harness/runs/{run_id}/executions/stages/latest.json`。
- 每个 stage 写入 `{stage_id}.latest.json`，便于后续按 stage 定位恢复来源。
- 新增 `resumeCurrentStageExecution()` Runtime API。
- 新增 CLI 子命令 `run resume-stage`，支持 `--execution-id`，默认使用 `latest`。
- 新增 Workbench API `POST /api/runs/resume-stage`。
- Workbench Run 操作区新增 `Resume Stage` 动作。
- Resume 会复用上次执行输入，并把已经成功产生 evidence / invocation 的 capability 标记为 `reused`，避免重复执行。
- 当前已验证 blocked validation -> 补 evidence -> resume -> completed 的闭环。

本轮追踪文档：

```text
docs/trace/2026-06-15-stage-executor-resume.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "resumeCurrentStageExecution|executeCurrentStage uses|executeRunAutoDriver"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/workbench.test.mjs --test-name-pattern "app shell|stage executor|stage resume"
```

下一步优先级：
1. 内部 Hook Gateway 对 `require_approval` 的 wait / resume 语义已在后续增量落地。
2. Auto Driver Daemon 云端配置来源已在后续增量落地。
3. Lifecycle phase 级 resume / recover。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
5. 默认策略集解析来源展示为更细的来源标签。

## 最新增量：Cloud Config Center 与治理审计联动

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Cloud Config Center 与 Governance Audit Report Detail 接通。配置中心现在不仅展示云端配置草稿，也能展示 ProjectProfile 默认策略集解析结果，并在关联 `cloud_config.*` finding 时提供点击跳转。

已完成：

- Workbench snapshot 的 latest Governance Audit Report 摘要带出 `cloud_configs.default_policy_sets`。
- Cloud Config Center 的 ProjectProfile 条目展示默认策略集总数、已解析数和未解析数。
- ProjectProfile 条目展示 resolved / unresolved policy set ids。
- Cloud Config 条目筛选并展示对应 `cloud_config.*` finding。
- Cloud Config Center 点击 finding 节点会打开 Governance Audit Report Detail。
- 测试覆盖 app shell 渲染入口、snapshot 中的 `default_policy_sets` 摘要和默认策略集 finding。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-config-governance-linkage.md
```

已通过验证：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "app shell|ProjectProfile default policy set audit findings|contract publication governance review blocks failed audit state"
```

下一步优先级：
1. 将默认策略集解析来源展示为更细的来源标签。
2. Stage executor resume / recover。
3. Auto Driver Daemon 云端配置来源已在后续增量落地。
4. Lifecycle recover Runtime API 已在后续增量落地。
5. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：ProjectProfile 默认策略集治理审查

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 `ProjectProfile.default_policy_set_ids` 从云端配置字段推进为治理审查输入。用户或云端保存 ProjectProfile 后，默认策略集会在 Governance Audit Report 中解析到已有治理事实；无法解析的策略集会生成 error finding，并通过 failed audit 进入发布前治理门禁。

已完成：

- Governance Audit Report 新增 `cloud_configs.default_policy_sets`。
- 已保存 ProjectProfile 草稿的 `default_policy_set_ids[]` 会解析到 active Formalized Evolution policy。
- 兼容把 `package_id` 或 `package_id@version` 解析到 registry package policy snapshot。
- 未解析策略集生成 `project_profile_default_policy_set_unresolved` error finding。
- Coverage 新增默认策略集总数、已解析数和未解析数。
- Workbench `Cloud Config Governance` 卡片展示默认策略集解析覆盖度。
- 测试覆盖可解析策略集、缺失策略集、finding 和 Workbench 渲染入口。

本轮追踪文档：

```text
docs/trace/2026-06-15-project-profile-default-policy-sets.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "cloud config schema findings|default policy set"
node --test test/workbench.test.mjs --test-name-pattern "app shell|contract publication governance review blocks failed audit state"
```

下一步优先级：
1. Cloud Config Center 与 Governance Audit finding 已在后续增量建立点击跳转关系。
2. 默认策略集解析结果已在后续增量展示到 Cloud Config Center 的 ProjectProfile 条目。
3. Stage executor resume / recover。
4. Auto Driver Daemon 云端配置来源已在后续增量落地。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：Workbench 云端配置治理面板

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Cloud Config 的治理审计结果接入 Workbench Governance Audit 面板。云端配置不再只是写入 `.harness/cloud-config/` 并进入 Governance Audit Report，工作台现在可以直接看到配置覆盖度、无效数量、事件数和对应 finding。

已完成：

- Workbench snapshot 的 `latest_report.findings` 会从完整 Governance Audit Report 中补齐轻量 finding 摘要。
- Governance Audit 面板新增 `Cloud Config Governance` 卡片。
- 卡片展示 `cloud_config_count`、`cloud_config_valid_count`、`cloud_config_invalid_count`、`cloud_config_default_count`、`cloud_config_draft_count`、`cloud_config_event_count`。
- 卡片筛选并展示 `cloud_config.*` finding。
- 发布治理阻断测试同时覆盖 Cloud Config coverage 与 finding subject。
- App shell 测试覆盖 Cloud Config Governance 渲染入口。

本轮追踪文档：

```text
docs/trace/2026-06-15-workbench-cloud-config-governance-panel.md
```

已通过验证：

```text
node --test test/workbench.test.mjs
```

下一步优先级：
1. ProjectProfile `default_policy_set_ids` 接入正式策略集审查。
2. Cloud Config Center 与 Governance Audit finding 已建立点击跳转关系。
3. Stage executor resume / recover。
4. Auto Driver Daemon 云端配置来源已在后续增量落地。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端配置校验进入治理审查

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把云端配置 schema validation 接入 Governance Audit Report 和发布前治理审查：即使非法配置草稿绕过保存 API 写入，治理报告也会生成 finding，并让发布前审查阻断 Package 发布。

已完成：

- Governance Audit Report 新增 `cloud_configs`。
- Governance coverage 新增 cloud config 总数、有效数、无效数、草稿数、默认数和事件数。
- cloud config event log 损坏会生成 `cloud_config_event_log_invalid` critical finding。
- cloud config schema invalid 会生成 `cloud_config_schema_invalid` error finding。
- `generateGovernanceAuditReport()` 返回摘要新增 `findings` 和 `cloud_configs`。
- Workbench 发布前审查会通过 latest Governance Audit Report 消费 cloud config finding。
- 发布前审查失败后 `/api/changes/publish` 会继续阻断发布。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-config-governance-findings.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "cloud config schema findings|generateGovernanceAuditReport"
node --test test/workbench.test.mjs --test-name-pattern "contract publication governance review blocks failed audit state|governance audit|app shell"
```

下一步优先级：

1. Cloud Config Center 与 Governance Audit finding 已建立点击跳转关系。
2. ProjectProfile 默认策略集已接入发布前治理审查，剩余是配置中心展示解析来源。
3. Stage executor resume / recover。
4. Auto Driver Daemon 云端配置来源已在后续增量落地。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端 ProjectProfile 默认值推导

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把配置中心保存的 `ProjectProfile` 从孤立项目设置推进为默认值推导来源：项目级 runtime、trace、target path 和 owner 现在会进入未保存的 HarnessSpec、InstanceConfig、RunRequest 默认草稿。

已完成：

- `buildCloudConfigCenter()` 默认草稿改为读取有效 `ProjectProfile`。
- `loadCloudConfig()` 默认草稿改为读取有效 `ProjectProfile`。
- HarnessSpec 默认 `capability_bindings`、stage capabilities 和 `trace` 可从 ProjectProfile 推导。
- InstanceConfig 默认 `repo_set`、`target_paths`、`actors`、`permissions` 和 `adapter_bindings` 可从 ProjectProfile 推导。
- RunRequest 默认 `trace` 可从 ProjectProfile 推导。
- RunRequest 默认 `spec_ref` 可从已保存 HarnessSpec 草稿推导。
- 无效 ProjectProfile / HarnessSpec 草稿不会参与默认值推导。
- 新增测试覆盖 ProjectProfile 到 HarnessSpec / InstanceConfig / RunRequest 的默认值映射。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-project-profile-defaults.md
```

已通过验证：

```text
node --check src/runtime/cloud-config.mjs
node --check test/cloud-config.test.mjs
node --test test/cloud-config.test.mjs
```

下一步优先级：

1. ProjectProfile 默认策略集已接入发布前治理审查，剩余是配置中心展示解析来源。
2. 将 schema validation finding 纳入 Governance Audit Report。
3. Stage executor resume / recover。
4. Auto Driver Daemon 云端配置来源已在后续增量落地。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端 RunRequest 草稿启动 Run

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Workbench 配置中心保存的 `RunRequest` 草稿接入 Run 启动链路，云端单次运行输入现在可以直接创建 Runtime Run、写入 Runtime run facts，驱动 Stage Executor 默认输入与自动推进策略，并在 automatic 模式下触发 Runtime 自动执行。

已完成：

- `POST /api/runs/start` 支持 `run_request_source: "cloud_config"`。
- Run start 会读取 cloud `RunRequest.request`。
- Run start 会读取 cloud `RunRequest.instance_ref` 作为 Instance ID。
- Runtime 写入 `.harness/runs/{run_id}/run.request.json`。
- Runtime 追加 `run.request.captured` 事件。
- `RunRequest.spec_ref`、`inputs`、`execution`、`trace` 进入运行事实。
- Workbench snapshot 展示 `run_request` 摘要。
- `executeCurrentStage()` 默认读取 `RunRequest.inputs`。
- `executeCurrentStage()` 默认读取 `RunRequest.execution.auto_advance`。
- Stage execution record 写入 `input_source`。
- Runtime 新增 `executeRunAutoDriver()`。
- automatic + auto_advance 的 RunRequest 启动后会自动执行 stage。
- Auto Driver 写入 `.harness/runs/{run_id}/executions/auto/{driver_id}.json`。
- Auto Driver 写入 `run.auto_driver.started` 和 `run.auto_driver.completed` 事件。
- “启动 Run”表单新增“使用 RunRequest 草稿启动”。
- 新增 Workbench 测试覆盖 cloud `RunRequest` 启动 Run。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-run-request-to-run.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "startRun"
node --test test/kernel.test.mjs --test-name-pattern "executeCurrentStage|RunRequest inputs"
node --test test/kernel.test.mjs --test-name-pattern "executeRunAutoDriver|executeCurrentStage uses RunRequest"
node --test test/workbench.test.mjs --test-name-pattern "cloud RunRequest|app shell"
node --test test/workbench.test.mjs --test-name-pattern "cloud RunRequest|execute stage uses saved cloud|app shell"
node --test test/workbench.test.mjs --test-name-pattern "auto-drives automatic|execute stage uses saved cloud|cloud RunRequest|app shell"
```

下一步优先级：

1. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
2. 将 schema validation finding 纳入发布前治理审查。
3. Stage executor resume / recover。
4. Auto Driver Daemon 云端配置来源已在后续增量落地。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端 InstanceConfig 草稿进入 Instance Wizard

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Workbench 配置中心保存的 `InstanceConfig` 草稿接入实例化链路，云端实例边界现在可以直接生成 InstanceLock。

已完成：

- `POST /api/instances/wizard` 支持 `instance_config_source: "cloud_config"`。
- `POST /api/packages/install` 支持 `instance_config_source: "cloud_config"`。
- API 边界将云端 `repo_set[].path` 映射为 Runtime 内部 `repo_set[].root`。
- “Instance Wizard”表单新增“使用 InstanceConfig 草稿生成”。
- 新增 Workbench 测试覆盖 cloud `InstanceConfig` 生成 InstanceLock。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-instance-config-to-instance.md
```

已通过验证：

```text
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "cloud InstanceConfig|app shell"
```

下一步优先级：

1. 配置中心 RunRequest 已在后续增量接入 Run 启动。
2. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端 HarnessSpec 草稿进入 Runtime 主链路

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把 Workbench 配置中心保存的 `HarnessSpec` 草稿接入 compile / publish / lifecycle，配置草稿现在可以直接进入 `HarnessSpec -> Package -> Instance -> Runtime -> Run` 主链路。

已完成：

- `src/runtime/cloud-config.mjs` 新增 `loadCloudConfig()`。
- `POST /api/packages/publish` 支持 `spec_source: "cloud_config"`。
- `POST /api/lifecycle/start` 支持 `spec_source: "cloud_config"`。
- `POST /api/templates/create` 支持 `spec_source: "cloud_config"`。
- “发布 Package”表单新增“使用 HarnessSpec 草稿发布”。
- “Lifecycle Orchestrator”表单新增“使用 HarnessSpec 草稿启动”。
- 新增 Workbench 测试覆盖 cloud `HarnessSpec` 发布 Package。
- 新增 Workbench 测试覆盖 cloud `HarnessSpec` 启动 Lifecycle 并生成 Run facts。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-harness-spec-to-runtime.md
```

已通过验证：

```text
node --check src/runtime/cloud-config.mjs
node --check src/workbench/server.mjs
node --check test/cloud-config.test.mjs
node --check test/workbench.test.mjs
node --test test/cloud-config.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "cloud HarnessSpec|cloud config|app shell|compiles and publishes"
```

下一步优先级：

1. 配置中心 InstanceConfig 已在后续增量接入 Instance Wizard。
2. 用配置中心 RunRequest 驱动 lifecycle / run 启动。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：Workbench 云端配置契约中心

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把云端配置契约接入 Workbench 和 Runtime 模块，四类用户可编辑配置 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest 现在可以在 Workbench 中查看、编辑、按 schema 校验并保存为可追溯草稿。

已完成：

- 新增 `src/runtime/cloud-config.mjs`。
- Workbench snapshot 新增 `cloud_configs`。
- Workbench API 新增 `GET /api/cloud-config`。
- Workbench API 新增 `POST /api/cloud-config/save`。
- Workbench 首页新增“云端配置契约”面板。
- 配置草稿保存到 `.harness/cloud-config/`。
- 配置保存写入 `.harness/cloud-config/events.jsonl`。
- 配置校验复用本地 `schemas/cloud-config/*.schema.json`。
- 新增 `test/cloud-config.test.mjs`。

本轮追踪文档：

```text
docs/trace/2026-06-15-workbench-cloud-config-center.md
```

已通过验证：

```text
node --check src/runtime/cloud-config.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/cloud-config.test.mjs
node --check test/workbench.test.mjs
node --test test/cloud-config.test.mjs test/cloud-config-schema.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "workbench server serves the app shell and snapshot api"
```

下一步优先级：

1. 配置中心 HarnessSpec 已在后续增量接入 compile / publish / lifecycle。
2. 用配置中心 InstanceConfig 驱动 Instance Wizard。
3. 用配置中心 RunRequest 驱动 lifecycle / run 启动。
4. Stage executor resume / recover。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端配置 JSON Schema

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮把云端用户配置契约推进为机器可校验 JSON Schema，覆盖 ProjectProfile、HarnessSpec、InstanceConfig 和 RunRequest。

已完成：

- 新增 `schemas/cloud-config/project-profile.schema.json`。
- 新增 `schemas/cloud-config/harness-spec.schema.json`。
- 新增 `schemas/cloud-config/instance-config.schema.json`。
- 新增 `schemas/cloud-config/run-request.schema.json`。
- 新增 `test/cloud-config-schema.test.mjs`。
- 测试确认代表性配置可通过 schema。
- 测试确认 `ProjectProfile.default_runtime.command` 不接受旧短命令别名，命令入口保持 `codeagentcli`。

本轮追踪文档：

```text
docs/trace/2026-06-15-cloud-config-json-schema.md
```

已通过验证：

```text
node --check test/cloud-config-schema.test.mjs
node --test test/cloud-config-schema.test.mjs
```

下一步优先级：

1. Workbench 配置面已在后续增量接入云端配置 schema。
2. Stage executor resume / recover。
3. Lifecycle recover Runtime API 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：云端用户配置契约

更新时间：2026-06-15
当前分支：`wt/runtime-kernel-dev`

本轮补齐云端产品对接所需的用户配置项边界：用户配置 ProjectProfile、HarnessSpec、InstanceConfig 和 RunRequest；云端或 Runtime 生成 PackageLock、InstanceLock 和 Run Facts。配置契约明确了 stage、transition、gate、capability binding、policy、context、trace、evolution、delivery、adapter binding 与 secret profile 的字段归属。

本轮追踪文档：

```text
docs/design/cloud-config-contract.md
```

下一步优先级：

1. 云端配置 JSON Schema 已在后续增量落地。
2. 将 Workbench 配置面与 HarnessSpec / InstanceConfig 字段对齐。
3. Stage executor resume 与 Lifecycle recover Runtime API 已落地，后续深化后台托管、审批联动和治理审计。
4. 继续 `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新增量：Stage Executor 内部 Hook Gateway Slots

更新时间：2026-06-15 08:18:47 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Runtime Stage Executor 的 before_stage / after_stage / before_capability / after_capability 接入一等 Hook Gateway，让内部 stage / capability 调度与 CodeAgentCLI host hook 使用同一套 policy、event、evidence、gateway record 和 correlation 事实链。

已完成：

- `executeCurrentStage()` 在 stage 执行前写入 `before_stage` Hook Gateway 事实。
- 每个 capability 调用 adapter 前写入 `before_capability` Hook Gateway 事实。
- 每个 capability adapter 返回后写入 `after_capability` Hook Gateway 事实。
- stage validation / advance 后写入 `after_stage` Hook Gateway 事实。
- 内部 hook 使用 `provider: runtime`，但统一复用 `recordHookGatewayEvent()`。
- `recordHookGatewayEvent()` 支持显式 `stageId`，保证 `after_stage` 在 `advanceRun()` 后仍归属原 stage。
- `internal_slot` 支持 Harness 内部 slot 校验。
- `capability` 支持从 normalized event 显式传入，用于 stage / capability 级 policy 判定。
- stage execution record 新增 `hooks` 摘要。
- `before_capability` policy deny 会阻断真实 adapter 执行，不产生 `adapter_result` evidence，并保持 run blocked。

本轮追踪文档：

```text
docs/trace/2026-06-15-stage-executor-hook-gateway-slots.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check test/kernel.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "executeCurrentStage"
```

下一步优先级：

1. Stage executor resume / recover。
2. Lifecycle recover Runtime API 已在后续增量落地。
3. Hook Gateway blocked 对 CodeAgentCLI host 的同步阻断回传协议深化。
4. Hook Gateway 与 trace provider / Governance Audit Report 的正式关联。
5. `codeagentcli.execute` adapter 与外部项目真实 `codeagentcli --plugin-dir` dogfood。

## 最新增量：Hook Gateway Runtime

更新时间：2026-06-15 09:45:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 CodeAgentCLI hook bridge 从脚本直写 run event，推进为 Runtime Kernel 内的一等 Hook Gateway，形成 host hook -> internal slot -> policy -> event -> evidence -> audit view 的闭环。

已完成：

- Runtime Kernel 新增 `recordHookGatewayEvent()`。
- `scripts/hook-bridge.mjs` 改为调用 Runtime Hook Gateway。
- Gateway 生成 `.harness/runs/{run_id}/hooks/gateway/{hook_event_id}.json`。
- Gateway 写入 `hook.gateway.received` 事件。
- Gateway 复用 Runtime policy decision。
- policy deny 时写入 `hook.gateway.blocked` 和 `run.blocked`。
- Gateway 继续写入 normalized host event。
- Gateway 生成 `hook_gateway` evidence。
- Workbench run snapshot 新增 `hook_gateway` 摘要。
- Workbench governance coverage 新增 Hook Gateway 计数。
- Workbench Run 列表与 Governance Audit 区展示 Hook Gateway 摘要。

本轮追踪文档：
```text
docs/trace/2026-06-15-hook-gateway-runtime.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --check scripts/hook-bridge.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/codeagentcli.test.mjs
node --check test/workbench.test.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "runHookBridge|hook-bridge|hook command"
node --test test/workbench.test.mjs --test-name-pattern "Hook Gateway audit coverage"
```

下一步优先级：
1. Stage executor 内部 slots 已在后续增量接入 Hook Gateway。
2. Stage executor resume / recover。
3. Lifecycle recover Runtime API 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目 dogfood。

## 最新增量：Runtime Stage Executor

更新时间：2026-06-15 09:05:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Runtime 从“单点 adapter invoke + 手动 advance”，推进到“按当前 stage 的 capability plan 自动执行、产出 adapter_result evidence、校验 gate 并推进 run”。

已完成：

- Runtime Kernel 新增 `executeCurrentStage()`。
- CLI 新增 `run execute-stage`。
- CLI 支持 `--input-json` 和 `--no-advance`。
- Workbench API 新增 `POST /api/runs/execute-stage`。
- Workbench Run 操作区新增 Execute Stage 入口。
- Stage executor 会读取当前 stage 的 capability refs，并按 `capability_plan` 调用 adapter executor。
- 执行过程继续复用 policy、Instance boundary、approval、adapter result evidence 和 event chain。
- 新增 `stage.execution.started` / `stage.execution.completed` 事件。
- 新增 `.harness/runs/{run_id}/executions/stages/{execution_id}.json` 执行记录。
- 默认执行后自动 validation，validation pass 后自动 advance。

本轮追踪文档：
```text
docs/trace/2026-06-15-runtime-stage-executor.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --check test/codeagentcli.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "executeCurrentStage|adapter invoke CLI can execute a local ci run_check adapter"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs dispatches supported harness commands"
node --test test/workbench.test.mjs --test-name-pattern "workbench server executes the current stage through runtime stage executor"
```

下一步优先级：
1. Hook Gateway 首层 Runtime 入口和 stage executor 内部 slots 已在后续增量落地。
2. Stage executor resume / recover。
3. Lifecycle recover Runtime API 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目 dogfood。

## 最新增量：Lifecycle Detail 聚合视图

更新时间：2026-06-15 08:10:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Lifecycle 从启动记录扩展为完整主链路观察入口，让一个 lifecycle 能聚合 Run 之后的 Evidence、Trace、Context、Recovery、Evolution 和 Audit 事实。

已完成：

- Workbench model 新增 `buildLifecycleDetail()`。
- Workbench API 新增 `GET /api/lifecycle/detail`。
- Workbench Lifecycle 卡片可点击进入详情。
- Workbench 新增 `#lifecycle-detail` 容器。
- Lifecycle Detail 展示 lifecycle events、run events、evidence、trace、context、recovery、evolution、audit findings。
- 详情中的 Evidence / Trace / Run Event / Audit finding 可复用既有 detail drilldown。
- 新增完整需求当前审计文档。

本轮追踪文档：

```text
docs/review/2026-06-15-full-requirements-current-audit.md
docs/trace/2026-06-15-lifecycle-detail.md
```

已通过验证：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "lifecycle orchestrator|app shell"
```

下一步优先级：

1. Hook Gateway 一等化：统一 codeagentcli hook、policy、trace、evidence。
2. Stage executor resume / recover：支持从 blocked / failed / approval_required 执行恢复。
3. Lifecycle recover Runtime API 已支持从失败 phase 规划和执行恢复。
4. 外部项目 `codeagentcli --plugin-dir` dogfood。

## 最新增量：Lifecycle Orchestrator 成品链路入口

更新时间：2026-06-15 07:35:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Spec -> Package -> Registry -> Instance -> Run 从需要手工串联的离散入口提升为统一 Lifecycle Orchestrator，让成品系统主链路有一个可启动、可追踪、可审计、可在 Workbench 查看的一等入口。

已完成：

- Runtime 新增 `startLifecycleRun()`。
- 初始化 `.harness/lifecycle/` 目录。
- 支持从 package spec 编译 package，也支持复用已有 `package.lock.json`。
- 默认发布 package 到 registry，并把 registry record path 写入 lifecycle record。
- 自动创建 InstanceLock。
- 自动启动 Run。
- 写入 `.harness/lifecycle/{lifecycle_id}/lifecycle.json`。
- 写入 `.harness/lifecycle/{lifecycle_id}/events.jsonl`。
- 写入 `.harness/lifecycle/latest.json`。
- 写入 `.harness/runs/{run_id}/lifecycle_ref.json`。
- Lifecycle events 使用 append-only event chain，Workbench snapshot 会校验链状态。
- CLI 新增 `lifecycle start`。
- CLI 支持 `--lifecycle-id`、`--spec-file`、`--package-lock`、`--publish`、`--no-publish`。
- Workbench 新增 `POST /api/lifecycle/start`。
- Workbench 新增 `Lifecycle Orchestrator` 面板。
- Workbench snapshot 新增 `lifecycles` 列表和事件链摘要。
- 测试覆盖 runtime、Workbench API / app shell、codeagentcli CLI 参数解析。

本轮追踪文档：

```text
docs/trace/2026-06-15-lifecycle-orchestrator.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check scripts/harness-next.mjs
node --test test/kernel.test.mjs --test-name-pattern "lifecycle orchestrator"
node --test test/workbench.test.mjs --test-name-pattern "lifecycle orchestrator|app shell"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

下一步优先级：

1. Lifecycle detail drilldown：把 lifecycle 与 evidence、recovery、trace、evolution 后续状态汇总成单一细节页。
2. Lifecycle recover Runtime API 已支持消费恢复建议动作，后续深化 last completed phase 级重放。
3. 真实外部项目 dogfood：使用 `codeagentcli --plugin-dir` 在 MOCO 或测试项目上执行端到端链路。

## 最新增量：正式化 Evolution 治理运行时接入

更新时间：2026-06-15 06:50:09 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把已经 formalization review / apply 的 Evolution 治理变更接入 Governance Audit coverage、Workbench 治理图谱和 Runtime policy decision，让正式化规则不只“落盘可见”，也能进入后续运行约束。

已完成：

- Governance Audit Report 新增 `formalized_evolution_governance`。
- Governance Audit coverage 新增正式化 rule / policy / template / policy rule 计数。
- Workbench snapshot 新增正式化 Evolution 治理摘要。
- Workbench Governance Audit 面板新增 `Formalized Evolution Governance` 卡片。
- Workbench Trace Graph 新增 `formalized_evolution` 节点与 `formalized_evolution_governance` 边。
- Runtime policy decision 会加载 active formalized Evolution `policy_rules`。
- formalized Evolution policy rule 可以覆盖 package 默认 allow，并触发 `require_approval`。
- JWKS pin mismatch 类 policy draft 默认生成 `anchor_provider_key_refresh` 审批规则。

本轮追踪文档：

```text
docs/trace/2026-06-15-formalized-evolution-governance-runtime.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, Formalized Evolution Governance card visible, policy rules metric visible, formalized_evolution filter checked
```

下一步优先级：

1. formalized template improvement 进入模板版本与发布链路。
2. formalized governance provenance 强审计，反查 candidate / review / draft / apply record / target hash。
3. Lifecycle Orchestrator，把 Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution 串成统一可恢复执行链。

## 最新增量：Evolution Draft Formalization

更新时间：2026-06-15 06:29:07 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Evolution promotion draft 从受审查草案推进到 formalization review / apply，让已批准草案可以变成正式治理文件。

已完成：

- Runtime 新增 `reviewEvolutionDraft()`。
- Runtime 新增 `applyEvolutionDraft()`。
- Workbench 新增 `POST /api/evolution/draft-review`。
- Workbench 新增 `POST /api/evolution/draft-apply`。
- Workbench Evolution 收件箱新增草案评审和草案应用表单。
- 未 accepted 的 draft 不能 apply。
- accepted draft apply 后会写入正式治理文件。
- rules 正式落点为 `.harness/rules/evolution/{rule_id}.json`。
- policies 正式落点为 `.harness/rules/policy/evolution/{policy_id}.json`。
- templates 正式落点为 `.harness/templates/evolution-improvements/{template_id}.json`。
- apply 后会写入 `formalization.applied.json`。
- apply 后会回写 promotion record 的 formalization 状态。
- Workbench snapshot 和 Evolution 列表会展示 formalization 状态和目标路径。
- review / apply 事件写入 `.harness/evo/events.jsonl`。

本轮追踪文档：

```text
docs/trace/2026-06-15-evolution-draft-formalization.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/server.mjs
node --check src/workbench/model.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, draft review/apply forms visible, draft_kind=policies, governance extract form visible
```

下一步优先级：

1. Workbench 增加 draft detail / diff 预览。
2. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
3. 把 formalized policy / rule 纳入 Governance Audit coverage。

## 最新增量：Evolution Promotion Drafts

更新时间：2026-06-15 06:17:20 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Evolution candidate 的晋升出口从 `patterns` / `pitfalls` 扩展到受审查的 rule、template、policy 草案，让 Lessons 可以进入正式治理变更前置层。

已完成：

- `promoteEvolutionCandidate()` 新增 `rule_drafts`、`template_drafts`、`policy_drafts` target。
- 旧 target `patterns` / `pitfalls` 保持兼容。
- 草案写入 `.harness/evo/drafts/{rules|templates|policies}/{candidate_id}/`。
- 每个草案目录生成 `proposal.md` 和 `draft.json`。
- promotion record 新增 `draft_path` 和 `draft_kind`。
- `draft.json` 保留 source、failure、recommendation、finding refs、evidence refs、review reason 和 formalization gate。
- `formalization_gate.status = pending`，草案不会自动成为正式规则、模板或策略。
- Workbench snapshot 新增 `evolution.rule_drafts`、`evolution.template_drafts`、`evolution.policy_drafts`。
- Workbench Evolution 列表会展示 draft kind 和 draft path。
- 测试覆盖 governance candidate 晋升到 `policy_drafts`，并验证不会直接写入正式 `.harness/rules`。

本轮追踪文档：

```text
docs/trace/2026-06-15-evolution-promotion-drafts.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, Evolution section visible, promote target input visible, governance extract form visible
```

下一步优先级：

1. 给 rule / template / policy draft 增加独立详情视图和 diff 预览。
2. 增加 draft formalization review / apply 命令，把已批准草案转成正式治理变更。
3. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。

## 最新增量：Governance Evolution Candidates

更新时间：2026-06-15 06:07:03 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Governance Audit Report 中连续出现的 receipt verification failure、provider trust failure、pin mismatch 和 inclusion proof failure 推进到 Evolution Inbox，形成可审查、可晋升、可回溯的治理经验候选。

已完成：

- Runtime 新增 `extractGovernanceEvolutionCandidates()`。
- Workbench 新增 `POST /api/evolution/extract-governance`。
- Evolution 收件箱新增“提取治理候选”入口。
- Governance candidate 类型为 `governance`，状态从 `proposed` 开始。
- 默认连续阈值为 `min_occurrences = 2`。
- 候选按 reason、subject 和治理 scope 聚合，scope 覆盖 provider/key、endpoint hash、pin、certificate chain、receipt 和 anchor。
- candidate 写入 `.harness/evo/candidates/{candidate_id}.json`。
- candidate source 记录 `governance_audit`、report id、report hash、finding reason、finding scope 和 finding count。
- candidate 摘要新增 `finding_refs` 和 `recommendation`。
- 重复提取同一 report / finding group 不会重复生成 candidate，也不会重复写入 `.harness/evo/events.jsonl`。
- promotion Markdown 已兼容 Governance Audit 来源，并保留 finding refs。
- Workbench snapshot 和 Evolution UI 已兼容非 run 来源 candidate。

本轮追踪文档：

```text
docs/trace/2026-06-15-governance-evolution-candidates.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/server.mjs
node --check src/workbench/model.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, governance evolution form visible, report_id=latest, min_occurrences=2
```

下一步优先级：

1. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
2. Evolution promotion 从 pitfalls/patterns 继续扩展到受审查的 rule、template、policy 草案。
3. Governance candidate 在 Workbench 中增加详情抽屉，展示 finding refs、recommendation 和晋升影响面。

## 最新增量：Governance Trace Graph

更新时间：2026-06-15 05:50:45 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Provider Trust、Receipt 在线重验、X.509、Pin Policy、Provider Refresh / Recovery 和 Audit Finding 从列表式治理视图推进到可导航图谱事实链。

已完成：

- Workbench snapshot 新增 `governance` 图谱。
- 原有 run 级 Trace 图谱保持不变。
- 新增 `governance`、`provider`、`provider_key`、`receipt_verification`、`x509_verification`、`pin_policy`、`provider_refresh`、`provider_recovery`、`audit_finding` 节点类型。
- 新增 `governs_provider`、`provider_key`、`online_receipt_verification`、`x509_verification`、`pin_policy`、`provider_key_refresh`、`provider_refresh_recovery`、`audit_finding` 边关系。
- Workbench Trace 图谱过滤器新增治理节点类型开关。
- 治理图谱节点进入 Trace 图谱节点详情时只展示治理摘要，不调用 run 级详情 API。
- Provider trust / pin policy / refresh / recovery 测试覆盖 governance graph 节点和边。
- Receipt online verification 测试覆盖 `receipt_verification` 节点与 `online_receipt_verification` 边。
- Snapshot 与 verification ledger 继续保证 publish / verify URL token 不落盘。

本轮追踪文档：
```text
docs/trace/2026-06-15-governance-trace-graph.md
```

已通过验证：
```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "receipt online verification|provider trust|app shell|trace graph"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, governance/provider/receipt_verification/provider_recovery/audit_finding Trace filters visible
```

下一步优先级：
1. Evolution 从连续 receipt verification failure、provider trust failure、pin mismatch 和 inclusion proof failure 中生成治理候选。
2. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
3. Context 聚焦 Trace Graph 与历史 Governance Audit Report 对比继续深化。

## 最新增量：Receipt 在线重验与透明日志 Inclusion Proof

更新时间：2026-06-15 05:32:38 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 registry / governance report 远端 anchor receipt 从本地审计复核推进到在线重新取回、重新验签、校验透明日志 inclusion proof，并把事实写入治理账本、Governance Audit 和 Workbench 控制平面。

已完成：

- Runtime 新增 `verifyRemoteAnchorReceipt()`。
- CLI 新增 `audit verify-receipt`。
- 支持 `registry_audit_log` 与 `governance_audit_report` anchor kind。
- 支持通过 `latest` 或显式 anchor id 选择本地 anchor。
- Runtime 会用本地 anchor 的 `remote_receipt` 构造 provider 查询参数。
- Runtime 会比对 provider 返回 receipt 与本地 receipt 的 id、anchor、hash 与 signature 摘要。
- Runtime 复用 provider trust 验签链路重新验证在线 receipt。
- Runtime 新增透明日志 inclusion proof 校验。
- 新增 `.harness/governance/anchor-receipt-verifications.jsonl`。
- Governance Audit Report 新增 `anchor_receipt_verifications`。
- Governance Audit coverage 新增在线重验与 inclusion proof 计数。
- 在线重验失败会生成 `anchor_receipt_online_verification_failed` finding。
- verification ledger hash chain 损坏会生成 `anchor_receipt_verification_log_invalid` critical finding。
- Workbench 新增 `POST /api/audit/receipt/verify`。
- Workbench Governance Audit 视图新增 `Receipt Online Verification` 卡片和在线重验表单。
- verification event 只保存 endpoint origin、path、hash，不持久化完整 URL、query token 或 provider 原始响应。

本轮追踪文档：
```text
docs/trace/2026-06-15-receipt-online-verification.md
```

已通过验证：
```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "online verify|inclusion proof"
node --test test/workbench.test.mjs --test-name-pattern "app shell|governance audit"
npm test
```

下一步优先级：
1. Trace 图谱接入 receipt online verification、provider trust、X.509、pin policy 和 refresh recovery 事实节点。
2. Evolution 从连续 receipt verification failure、provider trust failure 和 inclusion proof failure 中生成治理候选。
3. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。

## 最新增量：Provider X.509 Certificate Chain

更新时间：2026-06-15 02:43:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Provider Trust 的 X.509 证书链验证接入 Runtime 控制平面，让 provider key trust material 可以来自已校验的证书链，并进入 Governance Audit、Workbench 和端到端验签链路。

已完成：

- Runtime 新增 X.509 certificate chain 解析与校验。
- `trust provider-add` 支持 `--x509-chain-file`。
- `trust provider-add` 支持 `--x509-root-ca-file`。
- `trust provider-add` 支持 `--x509-trust-anchor-sha256`。
- `trust provider-add` 支持 `--x509-certificate-host`。
- Runtime 校验证书 issuer、签名、有效期、root fingerprint 和 leaf host。
- leaf certificate SPKI public key 进入 provider key ring。
- remote receipt Ed25519 验签复用 X.509 导出的 SPKI public key。
- 新增 `.harness/governance/anchor-provider-x509-verifications.jsonl`。
- `public_key_source.kind` 新增 `x509_certificate_chain`。
- Governance Audit Report 新增 `anchor_provider_x509_verifications`。
- Governance Audit coverage 新增 X.509 key / verification 计数。
- X.509 source 失效会生成 `x509_certificate_chain_invalid`。
- `evaluateAnchorProviderTrust()` 会把失效 X.509 source 判为 `untrusted`。
- Workbench Provider 管理视图新增 `Provider X.509 Verification`。
- trust bundle、verification ledger 和 Workbench snapshot 不持久化 PEM、证书文件路径、Subject / SAN 原文。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-x509-certificate-chain.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "X.509|x509"
node --test test/workbench.test.mjs --test-name-pattern "app shell|provider trust"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider X.509 Verification / Provider Pin Policy / Provider 管理 / 治理审计可见
```

下一步优先级：

1. Receipt 在线重新验证入口与透明日志 inclusion proof。
2. Trace 图谱接入 provider X.509、pin policy 与 refresh recovery 链路。
3. Evolution 从连续 provider trust failure 中生成治理候选。

## 最新增量：Provider JWKS Pin Policy Rules

更新时间：2026-06-15 02:45:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 remote JWKS pin 从一次性 CLI 参数提升为团队安全规则，让 provider-add、stale refresh、Governance Audit 和 Workbench 都能引用同一条 pin policy。

已完成：

- Runtime 新增 `upsertProviderJwksPinPolicy()`。
- CLI 新增 `trust pin-policy`。
- 新增 `.harness/rules/security/provider-jwks-pin-policy.json`。
- 新增 `.harness/rules/security/provider-jwks-pin-policy.md`。
- 新增 `.harness/governance/anchor-provider-jwks-pin-policies.jsonl`。
- provider-add 会先解析团队 pin policy，再决定 effective pin。
- provider-add 未显式传 pin 时可由团队规则提供 pin。
- 显式 pin 与团队规则冲突时写入 `jwks_pin_policy_mismatch` 并拒绝。
- stale JWKS refresh 会重新解析当前团队 pin policy。
- remote JWKS source 新增 `pin_policy_ref`，只保存 policy id、rule id、rule hash、enforcement 和 status。
- Governance Audit Report 新增 `anchor_provider_jwks_pin_policies`。
- Governance Audit coverage 新增 pin policy rule / active / disabled / change / protected key 计数。
- Workbench Provider 管理视图新增 `Provider Pin Policy` 卡片与 API 表单入口。
- Workbench 新增 `POST /api/trust/jwks-pin-policy`。
- trust bundle、policy、policy ledger、refresh ledger 和 snapshot 不持久化 JWKS query token。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwks-pin-policy-rules.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "pin policy|remote JWKS"
node --test test/workbench.test.mjs --test-name-pattern "provider trust|app shell"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider Pin Policy / Provider 管理 / 治理审计可见
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。
3. Trace 图谱接入 provider pin policy 与 refresh recovery 链路。
4. Evolution 从连续 pin mismatch 中生成安全规则候选。

## 最新增量：Provider JWKS Refresh Failure Recovery Policy

更新时间：2026-06-15 02:10:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 remote JWKS refresh failure 从审计 finding 推进为一等恢复策略，形成 plan、policy、execution、audit、Workbench 可见性闭环。

已完成：

- Runtime 新增 `planAnchorProviderKeyRefreshRecovery()`。
- CLI 新增 `trust recover-jwks-refresh`。
- 新增 `.harness/governance/anchor-provider-key-refresh-recoveries.jsonl`。
- 新增 `.harness/governance/recovery/provider-key-refresh/` 恢复计划目录。
- 恢复策略按 failure reason 生成 `retry_refresh`、`retry_with_explicit_endpoint`、`repair_refresh_endpoint`、`rotate_or_rebind_key_id`、`security_review_pin_policy` 等 action。
- 仅 `retry_refresh` 和带显式 JWKS URL 的 `retry_with_explicit_endpoint` 可自动执行。
- `jwks_missing_kid` 与 `jwks_pin_mismatch` 保持人工治理动作，不自动改 key id 或 pin。
- `jwks_pin_mismatch` 在 Governance Audit 中提升为 critical。
- Governance Audit Report 新增 `anchor_provider_key_refresh_recoveries`。
- Governance Audit coverage 新增 recovery planned / executed / waiting / partial 计数。
- Workbench Provider 管理视图新增 `Provider Refresh Recovery` 卡片与 API 表单入口。
- Workbench 新增 `POST /api/trust/jwks-refresh-recovery`，通过 Runtime 写入事实链。
- Recovery plan、recovery ledger、trust bundle 和 Workbench snapshot 均不持久化 JWKS query token。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwks-refresh-recovery-policy.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "missing kid|stale remote JWKS|remote JWKS"
node --test test/workbench.test.mjs --test-name-pattern "provider trust|app shell"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider Refresh Recovery / Provider 管理 / 治理审计可见
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。
3. Trace 图谱接入 provider refresh recovery 链路。
4. Evolution 从连续 refresh failure 中提取经验候选。

## 最新增量：Provider JWKS Stale Auto Refresh

更新时间：2026-06-15 01:24:21 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 remote JWKS stale cache 从审计发现推进到受控自动刷新，让治理链路能更新过期 key material，并保留刷新事实链。

已完成：

- Runtime 新增 `refreshStaleAnchorProviderJwks()`。
- CLI 新增 `trust refresh-stale-jwks`。
- remote JWKS source 新增脱敏字段 `endpoint_path`。
- 自动刷新使用 `endpoint_origin + endpoint_path` 重建不带 query 的刷新 URL。
- 刷新成功会更新 key 的 `public_key`、`public_key_hash`、`fetched_at` 和 `stale_after`。
- 刷新尝试继续写入 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
- 历史 source 缺少 endpoint path 时写入 `jwks_refresh_url_unavailable` 失败事实。
- Workbench Provider 管理视图展示 remote JWKS endpoint path。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwks-stale-auto-refresh.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "stale remote JWKS"
node --test test/workbench.test.mjs --test-name-pattern "provider trust|app shell"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider 管理 / 治理审计 / Trace 中心 / Evolution 收件箱可见
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Provider Key Status Ledger

更新时间：2026-06-15 01:08:32 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Provider key 状态变更写入独立治理账本，并接入 Governance Audit 与 Workbench Provider 管理视图。

已完成：

- 新增 `.harness/governance/anchor-provider-key-statuses.jsonl`。
- `trust key-status` 更新 trust bundle 后追加 `anchor_provider_key.status_changed` 事件。
- status 事件记录 provider、key、status、reason、previous status、previous active key、active key 和 public key hash。
- CLI 返回 `status_event_hash`，便于追踪本次 key lifecycle 治理动作。
- Governance Audit Report 新增 `anchor_provider_key_statuses`。
- Governance Audit coverage 新增 key status change 与各状态计数。
- status ledger hash chain 损坏时生成 `anchor_provider_key_status_log_invalid` critical finding。
- Workbench Provider 管理视图新增 `Provider Key Status` 卡片。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-key-status-ledger.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/package-registry.test.mjs --test-name-pattern "rotation"
node --test test/workbench.test.mjs --test-name-pattern "app shell|provider trust"
npm test
codeagentcli plugin validate .
浏览器冒烟：http://127.0.0.1:4792 页面存在 Provider Key Status
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Workbench Provider 管理视图

更新时间：2026-06-15 00:55:41 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Provider Trust Bundle、远程 JWKS key source 和 provider key refresh ledger 接入 Workbench，使可信根成为控制平面中可浏览、可对照、可追溯的治理对象。

已完成：

- Workbench snapshot 新增 `governance.audit.anchor_providers`。
- Workbench snapshot 新增 `governance.audit.provider_key_refreshes`。
- Workbench governance coverage 新增 provider、key、remote JWKS、stale key、refresh failure 计数。
- Workbench 页面新增 `Provider 管理` 区域。
- 页面展示 Provider Trust Summary、Provider Key Refresh 和 Provider Trust 列表。
- Provider key 展示 status、hash、source、selected kid、pin hash 和 stale_after。
- Refresh ledger 展示链状态、成功/失败计数、最近刷新和失败原因。
- Snapshot 与页面只使用脱敏 source metadata，不展示完整 JWKS URL 或 query token。

本轮追踪文档：

```text
docs/trace/2026-06-15-workbench-provider-management.md
```

已通过验证：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "app shell|provider trust"
npm test
codeagentcli plugin validate .
浏览器冒烟：http://127.0.0.1:4791 页面存在 Provider 管理、Provider Trust Summary、Provider Key Refresh
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Provider JWKS Stale Cache Policy

更新时间：2026-06-15 00:44:13 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：为 remote JWKS key source 增加 max-age 和 stale_after，使 Governance Audit 可以发现过期的 JWKS key cache。

已完成：

- CLI 新增 `--public-key-jwks-max-age-days <days>`。
- `trust provider-add --public-key-jwks-url` 会写入 `max_age_days`。
- Runtime 根据 `fetched_at + max_age_days` 计算 `stale_after`。
- `public_key_source` summary 新增 `max_age_days` 和 `stale_after`。
- Governance Audit Report 扫描 remote JWKS key source。
- 当前时间超过 `stale_after` 时生成 `jwks_cache_stale` finding。
- Governance Audit coverage 新增 `anchor_provider_remote_jwks_stale_key_count`。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwks-stale-cache-policy.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS|stale"
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Provider JWKS Refresh Findings

更新时间：2026-06-15 00:34:41 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把远程 JWKS refresh 的成功和失败都写入治理事实链，并让 Governance Audit Report 对 missing kid、pin mismatch、HTTP / JSON / fetch failure 生成 finding。

已完成：

- 新增 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
- 远程 JWKS 每次刷新尝试都会写入 hash-chained refresh ledger。
- 成功刷新记录 provider、key、public key hash 和 source metadata。
- 失败刷新记录 provider、key、reason、detail 和脱敏 source metadata。
- 完整 JWKS URL 不进入 ledger，query token 不落盘。
- Governance Audit Report 新增 `anchor_provider_key_refreshes`。
- Governance Audit coverage 新增 refresh 总数、成功数和失败数。
- Governance Audit finding 新增 `jwks_missing_kid`、`jwks_pin_mismatch`、`jwks_http_error`、`jwks_invalid_response`、`jwks_fetch_failed`、`jwks_refresh_failed`。
- refresh ledger hash chain 失效时生成 `anchor_provider_key_refresh_log_invalid`。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwks-refresh-findings.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS|missing kid"
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Provider JWKS Pinning

更新时间：2026-06-15 00:26:02 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：为远程 JWKS 拉取和刷新增加 public key hash pinning，避免从正确 URL 拉到未被预期接受的 key material 后被静默写入 trust bundle。

已完成：

- CLI 新增 `--public-key-pin-sha256 <hash>`。
- Runtime 远程 JWKS 拉取后，按 `key_id / kid` 选出目标 JWK。
- Runtime 按 canonical JWK 字符串计算 sha256。
- pin hash 不一致时阻断 provider-add。
- pin hash 校验通过后写入 `public_key_source.pin_hash`。
- provider trust bundle summary 展示 `public_key_source.pin_hash`。
- 端到端测试覆盖错误 pin 阻断、正确 pin 刷新和 Ed25519 receipt 验签。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwks-pinning.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS"
```

下一步优先级：

1. JWKS missing kid finding。
2. JWKS stale cache / refresh failure finding。
3. X.509 证书链验证。
4. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Provider Remote JWKS Refresh

更新时间：2026-06-15 00:16:48 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Provider Trust Bundle 从本地 JWK / JWKS 输入推进到远程 JWKS URL 拉取和刷新，使 provider key material 可以从组织级 JWKS 端点进入治理事实链。

已完成：

- CLI 新增 `trust provider-add --public-key-jwks-url <url>`。
- Runtime 支持拉取远程 JWKS。
- Runtime 校验远程响应必须是包含 `keys[]` 的 JWKS JSON。
- Runtime 按 `key_id / kid` 从 JWKS 中选择单把 JWK。
- key ring 仍保存选中的 canonical JWK，不保存完整 JWKS。
- key record 新增 `public_key_source`。
- `public_key_source` 摘要进入 provider trust bundle summary。
- 再次执行同一 provider/key 的 `provider-add --public-key-jwks-url` 会重新拉取并刷新 key material。
- 治理文件不保存完整 JWKS URL，避免 query token 落盘。
- 远程 JWKS 刷新后的 key 可以完成 Ed25519 remote receipt 验签。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-remote-jwks-refresh.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS|JWK|ed25519"
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。

## 最新增量：Provider JWK Trust Material

更新时间：2026-06-15 00:01:11 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 provider public key trust material 从 PEM 扩展到 JWK / JWKS 输入，使 Ed25519 remote receipt 可以通过 JSON key material 完成真实验签。

已完成：

- CLI 新增 `--public-key-jwk`。
- CLI 新增 `--public-key-jwks`。
- `--public-key` 继续兼容 PEM。
- Runtime 支持规范化 JWK JSON，并以 canonical JSON 形式持久化。
- Runtime 支持从 JWKS JSON 中按 `key_id / kid` 选择单把 key 写入 key ring。
- Ed25519 receipt 验签支持从 canonical JWK 创建 public key。
- `public_key_hash` 基于规范化后的 PEM 或 JWK material 计算。
- 测试覆盖 JWK public key 注册、remote receipt 签名和 Governance Audit 验签。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-jwk-trust-material.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "JWK|ed25519"
```

下一步优先级：

1. 远程 JWKS URL 拉取、缓存和刷新。
2. JWKS kid 轮换发现与 missing key finding。
3. X.509 证书链验证。
4. Receipt 在线重新验证入口。
5. 透明日志 inclusion proof。

## 最新增量：Provider Key Status Governance

更新时间：2026-06-15 00:01:11 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：让 Provider Trust Bundle 支持单把 key 的治理状态变更，完成 key rotation 后的 revoke / suspend / restore 入口，并保持“密码学验签”和“治理信任判定”的事实分层。

已完成：

- Runtime 新增 `updateAnchorProviderKeyStatus()`。
- CLI 新增 `trust key-status`。
- key 状态支持 `trusted`、`untrusted`、`disabled`、`suspended`、`revoked`。
- key record 新增 `status_reason`、`status_updated_by`、`status_updated_at`。
- trust bundle 摘要输出 key 状态原因和状态更新时间。
- 将 active key 标记为非 trusted 时，会自动切换到下一把 trusted key。
- 将某把 key 恢复为 trusted 时，该 key 成为 active key。
- 被 revoked 的历史 key 仍可完成 Ed25519 验签，但 provider trust 会降级为 untrusted。
- Governance Audit finding 会记录 key revoked 导致的 provider untrusted。

本轮追踪文档：

```text
docs/trace/2026-06-15-provider-key-status-governance.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "rotation"
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口。
3. 透明日志 inclusion proof。

## 最新增量：Provider Key Rotation

更新时间：2026-06-14 23:50:14 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：让 Provider Trust Bundle 支持同一 provider 的多把签名 key，使 key rotation 后新 receipt 能用新 key 验签，历史 receipt 仍能用旧 key 验签。

已完成：

- Provider trust record 新增 `keys[]`。
- `trust provider-add` 对同一 `provider_id` 再次传入新 `key_id/public_key` 时追加或更新 key ring。
- Provider 顶层 `key_id/public_key_hash/public_key` 表示当前 active key。
- Provider 摘要新增 `key_count` 和 key 列表摘要。
- Ed25519 receipt 验签优先按 `signature.key_id` 查找对应 key。
- 兼容旧单 key provider 记录。
- Provider trust 判定纳入 key 级状态和有效期。
- 历史 key 留存后，历史 receipt 可继续验签。

本轮追踪文档：

```text
docs/trace/2026-06-14-provider-key-rotation.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --test test/package-registry.test.mjs --test-name-pattern "ed25519|rotation"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

下一步优先级：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口。
3. 透明日志 inclusion proof。

## 最新增量：Provider Ed25519 真实验签

更新时间：2026-06-14 22:38:36 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 remote anchor receipt 的 provider trust 从“登记与字段匹配”推进到“真实公钥验签”，让 Governance Audit 能区分 receipt hash 验证、provider trusted 和 cryptographic signature verified。

已完成：

- 新增 `ed25519-remote-receipt` 签名算法。
- Provider trust record 保存规范化 public key，并继续对外展示 `public_key_hash`。
- CLI `trust provider-add --public-key` 支持 PEM 公钥。
- 修复 PEM 公钥以 `-----BEGIN` 开头时被 CLI 误判为缺失参数的问题。
- Remote receipt signature 支持 `key_id` 与 `signature_value`。
- Runtime 使用 trust bundle public key 验证 Ed25519 签名。
- Governance Audit 的 anchor remote receipt 摘要新增 `signature_verification_status`。
- Governance Audit coverage 新增 registry/report anchor cryptographic receipt count。
- Workbench remote receipt 摘要展示 `key_id` 与签名摘要。
- Remote receipt 的 `response_hash` 排除 `receipt_hash` 与 `signature`，避免循环哈希，使远端 provider 可以预先计算 receipt hash 并签名。

本轮追踪文档：

```text
docs/trace/2026-06-14-provider-ed25519-verification.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check scripts/harness-next.mjs
node --test test/package-registry.test.mjs --test-name-pattern "remote|ed25519|provider"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

下一步优先级：

1. Provider key rotation：多 key、key 生效窗口、旧 key 留存验证。
2. 证书链 / JWK trust material。
3. Receipt 在线重新验证入口。
4. 透明日志 inclusion proof。
5. 远端 Git / CI provider 与长会话 MCP provider 生命周期。

## 最新增量：Template Registry 治理操作

更新时间：2026-06-14 22:17:38 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Template Registry 从“可发布、可解析”推进到“可治理、可回滚、可废弃、可审计”，让模板版本和 channel 具备与 Package Registry 一致的治理语义。

已完成：

- Runtime 新增 `promoteTemplate()`。
- Runtime 新增 `rollbackTemplate()`。
- Runtime 新增 `deprecateTemplate()`。
- Runtime `resolveTemplate()` 默认拒绝已废弃模板版本，并支持显式 `allowDeprecated`。
- Template channel 文件新增 `previous_version` 与 `history[]`。
- `publishTemplate()`、`promoteTemplate()`、`rollbackTemplate()` 会持续维护 channel history。
- 模板治理动作写入 `registry/events.jsonl`：`template.promoted`、`template.rolled_back`、`template.deprecated`。
- `listTemplates()` 的 registry 摘要新增 channel 数量、channel 列表、上一版本和历史计数。
- CLI 新增 `template promote`、`template rollback`、`template deprecate`。
- Workbench 新增 `/api/templates/promote`、`/api/templates/rollback`、`/api/templates/deprecate`。
- Workbench 模板中心新增治理表单和 channel 摘要展示。

本轮追踪文档：

```text
docs/trace/2026-06-14-template-registry-governance.md
```

已通过验证：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "template registry"
node --test test/codeagentcli.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "app shell|template"
```

下一步优先级：

1. Provider 真实身份验签：真实公钥 / 证书验签、key rotation、provider identity 和失败 finding。
2. 透明日志 inclusion proof 与 receipt 在线重新验证。
3. 模板发布前治理审查：参数 schema、证据契约、policy coverage、实例化预检和 Governance Audit 联动。
4. 模板版本详情视图、签名视图、channel 历史和复用统计。
5. 远端 Git / CI provider 与长会话 MCP provider 生命周期。

## 最新增量：Template Registry 与发布通道

更新时间：2026-06-14 21:57:33 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把模板从工作区草稿推进为可治理发布对象，使模板可以发布到 registry、通过 channel 解析，并在实例化 change workspace 时保留 requested/resolved 版本事实。

已完成：

- 新增 `.harness/registry/templates/{template_id}/versions/{template_version}.json`。
- 新增 `.harness/registry/templates/{template_id}/channels/{channel}.json`。
- Runtime 新增 `publishTemplate()`。
- Runtime 新增 `resolveTemplate()`。
- Runtime `instantiateTemplate()` 支持 `templateVersion`，可以传版本号或 channel。
- 模板版本记录使用本地 registry 签名。
- 同一 `template_id@template_version` 不可用不同 hash 覆盖。
- 模板发布会写入 `registry/events.jsonl` 的 `template.published` 事件。
- `listTemplates()` 合并 registry 摘要，workspace 同名模板也会保留 registry latest/version_count。
- `change.json` 与 `template.instantiation.json` 写入 requested/resolved/channel/registry_record_path。
- CLI 新增 `template publish` 和 `template resolve`。
- CLI `template instantiate` 支持 `--template-version latest|stable|<version>`。
- Workbench 新增模板发布 API、解析 API、发布表单、实例化版本/channel 输入和 registry 摘要显示。

本轮追踪文档：

```text
docs/trace/2026-06-14-template-registry-channel.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs scripts\harness-next.mjs src\workbench\server.mjs src\workbench\model.mjs
node --test test\kernel.test.mjs
node --test test\codeagentcli.test.mjs
node --test test\workbench.test.mjs
```

下一步优先级：

1. 模板治理操作：promote、rollback、deprecate 和 channel 历史。
2. 模板发布前审查：参数 schema、证据契约、policy coverage 和实例化预检。
3. 模板 registry 审计视图：版本历史、签名、channel、复用次数和失败模式。
4. Evolution 回灌模板改进。
5. 参数 schema 驱动的 Workbench 自动表单。

## 最新增量：Template Parameters 与模板版本化

更新时间：2026-06-14 21:35:56 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把模板中心从固定蓝图推进为可配置产品模板，使模板能够携带版本、参数 schema、默认值和实例化参数，并把参数解析结果进入 Package Spec、change workspace 和 snapshot 追溯链路。

已完成：

- Runtime 内置模板新增 `template_version`。
- Runtime 模板记录新增 `parameter_schema` 和 `parameter_defaults`。
- Runtime `createTemplate()` 支持模板版本、参数 schema 和参数默认值。
- Runtime `instantiateTemplate()` 支持 `parameters`。
- Runtime 会校验参数名、类型、必填项和 enum。
- Runtime 会递归替换 Package Spec 中的 `{{parameter_name}}` 占位符。
- 完整占位符替换会保留 JSON 原始类型，例如 boolean。
- 实例化后的 `package.spec.json` 写入 `metadata.template_version` 和 `metadata.template_parameters_hash`。
- `change.json` 的 `template_ref` 写入 `template_version` 和 `parameter_hash`。
- `template.instantiation.json` 写入 schema、defaults、provided、values 和 `parameter_hash`。
- `listTemplates()` 摘要新增 `template_version`、参数数量和参数字段摘要。
- CLI 新增 `--template-version`、`--parameter-json`、`--parameter-file`、`--parameter-schema-file` 和 `--parameter-defaults-json`。
- Workbench 模板中心新增模板版本、参数 schema、参数默认值和实例化参数输入区。
- Workbench snapshot 保留模板参数 hash 和实例化参数记录。

本轮追踪文档：

```text
docs/trace/2026-06-14-template-parameters-versioning.md
```

已通过验证：

```text
node --check src\runtime\kernel.mjs scripts\harness-next.mjs src\workbench\server.mjs src\workbench\model.mjs
node --test test\codeagentcli.test.mjs
node --test test\kernel.test.mjs
node --test test\workbench.test.mjs
```

下一步优先级：

1. 模板发布通道：workspace template -> governed template registry/channel。
2. 参数 schema 驱动的 Workbench 自动表单，而不是手写 JSON。
3. Package publish / install / wizard 的统一编排。
4. 模板质量评分、复用统计和 Evolution 回灌。
5. Contract Editor 图形化编排和策略模板。

## 最新增量：Instance Wizard

更新时间：2026-06-14 21:18:42 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把模板实例化后的变更工作区继续推进到可运行实例边界，闭合 `Template -> Change -> Package -> Instance -> Runtime`。

已完成：

- Runtime 新增 `createInstanceWizard()`。
- Runtime `createInstance()` 支持写入 `source_ref`。
- Instance Wizard 可从 `.harness/changes/{change_id}/template.instantiation.json` 解析 PackageLock。
- 无模板实例化记录时，可从 `.harness/changes/{change_id}/package.spec.json` 重新编译 PackageLock。
- Instance Wizard 可直接接受显式 `packageLockPath`。
- Instance Wizard 写入 `.harness/instances/{instance_id}/wizard.json`。
- Instance Wizard 写入 `.harness/changes/{change_id}/instance.wizard.json`。
- CLI 新增 `instance wizard`，支持 `--change-id`、`--package-lock`、`--environment` 和既有 instance config 参数。
- Workbench 新增 `POST /api/instances/wizard`。
- Workbench 新增 `Instance Wizard` 面板，支持 repo set、target paths、permissions、adapter bindings、secret profile、delivery settings。
- Workbench snapshot 的 `instances[]` 新增 `source_ref` 和 `wizard`。
- Workbench Instance 卡片展示来源 change、来源 template 和 wizard 状态。
- `POST /api/packages/install` 透传结构化 `instance_config`，使 registry install 和 wizard 共享边界配置模型。

本轮追踪文档：

```text
docs/trace/2026-06-14-instance-wizard.md
```

下一步优先级：

1. 模板参数 schema、变量替换和模板版本化。
2. Instance Wizard 可视化步骤状态、配置校验提示和推荐值。
3. Package publish / install / wizard 的统一编排。
4. Contract Editor 图形化编排和策略模板。
5. Secret provider、delivery 自动推进策略和远程 Git / CI / MCP provider。

## 最新增量：Template Center 与模板实例化

更新时间：2026-06-14 21:03:22 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 `.harness/templates/` 从目录占位推进为可用模板中心，让模板能够被创建、列出，并实例化为可编译、可发布、可治理的 change workspace。

已完成：

- Runtime 新增内置模板 `frontend-feature-delivery` 与 `refactor-standard`。
- Runtime 新增 `listTemplates()`、`createTemplate()`、`instantiateTemplate()`。
- 工作区模板持久化到 `.harness/templates/{template_id}/template.json`。
- 模板实例化写入 `.harness/changes/{change_id}/` 下的 spec/design/test/proposal/tasks 文档。
- 模板实例化写入 `package.spec.json`、`contract.preview.json`、`contract.diff.json` 和 `template.instantiation.json`。
- 模板实例化会同步编译 PackageLock，进入 `.harness/packages/{package_id}/{version}/package.lock.json`。
- CLI 新增 `template list`、`template create`、`template instantiate`。
- Workbench snapshot 新增 `templates[]`，change 摘要新增 `template_ref` 和 `template_instantiation`。
- Workbench 新增“模板中心”面板、模板创建 API 和模板实例化 API。
- 测试覆盖 CLI 参数解析、Workbench 壳层、模板创建、模板实例化、实例化产物和 snapshot 回显。

本轮追踪文档：

```text
docs/trace/2026-06-14-template-center-instantiation.md
```

下一步优先级：

1. 模板参数 schema、变量替换、模板版本化和发布通道。
2. Instance Wizard：从模板实例化后的 Package 继续生成 InstanceLock。
3. Contract Editor 图形化编排和策略模板。
4. 模板质量评分、复用统计和 Evolution 回灌。
5. 远程 Git / CI provider 与长会话 MCP provider。

## 最新增量：Provider Trust Bundle

更新时间：2026-06-14 22:45:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 remote anchor receipt 从“内容完整性可验证”推进为“来源身份可治理”，让 Governance Audit Report 能区分 receipt verified 与 provider trusted。

已完成：

- 用户项目初始化新增 `.harness/governance/`。
- 新增 `.harness/governance/anchor-providers.json` 作为项目级 anchor provider 可信根。
- Runtime 新增 `upsertAnchorProviderTrust()`，可写入 provider id、endpoint origin、signer、algorithm、key id、公钥材料摘要、可信窗口和状态。
- CLI 新增 `trust provider-add`。
- Governance Audit Report 生成时读取 provider trust bundle。
- `registry.anchors[]` 与 `report_anchors.anchors[]` 的 remote receipt 新增 `provider_trust` 摘要。
- provider trust 匹配 endpoint origin、signer、algorithm、status 和有效期。
- 新增 finding：`registry_anchor_provider_untrusted`、`report_anchor_provider_untrusted`。
- Coverage 新增 registry/report anchor receipt trusted / untrusted 计数。
- Workbench Governance Audit Report 卡片和详情页展示 receipt verified、trusted、untrusted、failed。
- 测试覆盖未登记 provider 的 warning、登记 provider 后 trusted count、trust bundle 持久化、CLI 参数解析和 Workbench 回归。

本轮追踪文档：

```text
docs/trace/2026-06-14-provider-trust-bundle.md
```

下一步优先级：

1. 真实公钥 / 证书链验签和 key rotation。
2. 透明日志 inclusion proof 与 receipt 在线重新验证入口。
3. Governance Console 的 provider 管理视图。
4. 远端 Git / CI provider 与长会话 MCP provider。

## 最新增量：Anchor Receipt Verification

更新时间：2026-06-14 22:05:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 remote anchor receipt 从“可展示字段”推进为 Governance Audit Report 可验证的治理事实。

已完成：

- Governance Audit Report 采集 `registry.anchors[]` 和 `report_anchors.anchors[]`。
- Runtime 重算 anchor hash，校验 anchor 文件是否漂移。
- Runtime 校验 remote receipt 的 `anchor_hash` 是否匹配本地 anchor。
- Runtime 重算 remote receipt 的 `receipt_hash`。
- Runtime 校验 receipt signature 的 `payload_hash`。
- Runtime 支持确定性 `sha256-remote-receipt` 签名摘要验证。
- 未知签名算法进入 `unsupported`，不会被当作已验证。
- 新增审计 finding：`registry_anchor_receipt_invalid`、`registry_anchor_signature_unsupported`、`report_anchor_receipt_invalid`、`report_anchor_signature_unsupported`。
- Governance Audit Report coverage 新增 registry/report anchor receipt verified / failed / unsupported 计数。
- Workbench Governance Audit Report 卡片和详情展示 receipt 验证计数。
- 测试覆盖 registry receipt 验证成功、receipt 篡改失败 finding、report anchor receipt verified count、发布前审查携带 remote receipt。

本轮追踪文档：
```text
docs/trace/2026-06-14-anchor-receipt-verification.md
```

下一步优先级：
1. Provider trust bundle：公钥/证书、key rotation、provider identity。
2. 透明日志查询与 receipt inclusion proof。
3. Report anchor chain drilldown 和 receipt 重新验证入口。
4. 远端 Git / CI provider 与长会话 MCP provider。

## 最新增量：Remote Anchor Provider

更新时间：2026-06-14 21:30:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 registry audit anchor 和 Governance Audit Report anchor 接入远端 append-only provider，形成“本地 anchor chain + 远端 receipt”的双层治理事实。

已完成：

- Runtime 的 `anchorRegistryAuditLog()` 支持 `providerUrl`。
- Runtime 的 `anchorGovernanceAuditReport()` 支持 `providerUrl`。
- CLI 新增通用参数 `--provider-url`。
- 可通过 `HARNESS_ANCHOR_PROVIDER_URL` 提供默认远端 endpoint。
- Runtime 向远端 provider POST anchor payload，并校验远端返回的 `anchor_hash`。
- 远端 receipt 写回 registry anchor、report anchor、latest pointer 和 report 文件。
- receipt 摘要只保存 endpoint origin / hash、receipt id/hash、log index、签名摘要，不保存完整 URL、query token 或远端原始响应。
- Workbench report anchor 表单新增 `Provider URL`。
- Workbench snapshot 和治理审计 UI 展示 registry/report anchor 的 remote receipt。
- 发布前治理审查的 `checks.audit_report.latest_anchor` 可携带 remote receipt。
- 测试覆盖 registry CLI 远端 receipt、Workbench report anchor 远端 receipt、snapshot、report detail 和发布前审查。

本轮追踪文档：
```text
docs/trace/2026-06-14-remote-anchor-provider.md
```

下一步优先级：
1. Provider trust bundle：公钥/证书、key rotation、provider identity。
2. 透明日志查询与 receipt inclusion proof。
3. Report anchor chain drilldown 和 receipt 重新验证入口。
4. 远端 Git / CI provider 与长会话 MCP provider。

## 最新增量：Governance Audit Report Hash 锁定

更新时间：2026-06-14 20:45:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Governance Audit Report 的 `report_hash` 纳入 append-only anchor 链，让审计报告不只可生成、可钻取，也能被独立锁定并进入发布前治理审查。

已完成：

- Runtime 新增 `anchorGovernanceAuditReport()`。
- CLI 新增 `audit anchor-report`。
- Workbench API 新增 `POST /api/audit/report/anchor`。
- Workbench 治理审计面板新增 `锁定报告 hash` 表单。
- Governance Audit Report 卡片和详情展示最新 report anchor。
- Report anchor 写入 `.harness/reports/governance-audit/anchors/{anchor-id}.json` 和 `anchors/latest.json`。
- 连续锁定通过 `previous_anchor_hash` 形成 report anchor chain。
- 锁定前校验 `report_hash`，报告主体漂移会阻断锁定。
- Workbench snapshot 暴露 `latest_report.latest_anchor`、`latest_report_anchor`、`report_anchor_chain` 和 `coverage.report_anchor_count`。
- 发布前治理审查新增 `audit_report_anchor_missing` warning 和 `audit_report_anchor_mismatch` error。
- 测试覆盖 Workbench API、CLI、anchor chain、snapshot、报告详情和发布前审查。

本轮追踪文档：
```text
docs/trace/2026-06-14-governance-report-anchor.md
```

下一步优先级：
1. 外部签名验证：provider 公钥/证书、receipt signature verify、失败 finding。
2. Report anchor chain drilldown 与 receipt 重新验证入口。
3. 远端 Git / CI provider 与长会话 MCP provider。
4. Contract Editor 图形化编排和策略模板。

## 最新增量：Workbench Context 详情联动

更新时间：2026-06-14 20:10:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Context Lifecycle 从状态看板推进为事实追溯入口，让 context item 可以联动生命周期事件、Evidence、Trace、Recovery 和 Governance Audit finding。

已完成：

- Workbench model 新增 `buildContextDetail()`。
- Workbench API 新增 `GET /api/contexts/detail?run_id=<run-id>&context_id=<context-id>`。
- Workbench 页面新增 `Context 详情` 面板。
- Context Lifecycle item 支持点击和 Enter 进入详情。
- Context 详情展示 context 基本信息、hash、stage refs、summary、drift 和 governance 状态。
- Context 详情展示生命周期事件，并可继续跳转 Event Detail。
- Context 详情展示相关 Evidence，并可继续跳转 Evidence Detail。
- Context 详情展示相关 Trace，并可继续跳转 Trace Detail。
- Context 详情展示相关 Recovery plan / execution 摘要。
- Context 详情展示最新 Governance Audit Report 中引用该 context 的 finding，并可继续跳转 Governance Audit Report Detail。
- 测试覆盖 app shell、`/api/contexts/detail`、Context -> Evidence、Context -> Trace、Context -> Recovery、Context -> Audit finding。

本轮追踪文档：
```text
docs/trace/2026-06-14-workbench-context-detail-linkage.md
```

下一步优先级：
1. 远端 append-only provider 与外部签名验证。
2. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。
3. Contract Editor 图形化编排和策略模板。
4. Context 聚焦 Trace Graph 与历史审计报告对比。

## 最新增量：Contract Review Explainability

更新时间：2026-06-14 19:25:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把发布前治理审查门从“能阻断”推进到“能解释、能定位、能复核”，让 Workbench 能展开 PackageLock 字段级 diff，并从 change 卡片中的 audit finding 跳到 Governance Audit Report Detail。

已完成：

- `contract.diff.json` 的每个 section 新增 `fields[]` 字段级变化摘要。
- 对象型 section 按对象 key 比较字段变化。
- 数组型 section 优先按 `stage_id`、`gate_id`、`capability_id`、`context_id`、`package_id`、`from -> to` 等稳定业务键比较。
- `publish.review.json` 的 `checks.package_lock_diff` 保留 section / field diff。
- Workbench snapshot 的 `changes[].contract.diff_sections` 暴露字段级 diff。
- Workbench snapshot 的 `changes[].publish_review.diff_sections` 暴露发布审查引用的字段级 diff。
- Workbench snapshot 的 `changes[].publish_review.audit_findings` 暴露可定位的 Governance Audit Report findings。
- Workbench change 卡片展示 changed section、字段变化、review findings 和 audit findings。
- change 卡片中的 audit finding 支持点击或 Enter，直接加载 Governance Audit Report Detail 并选中对应 finding。
- 测试覆盖 `policy_bundle.rules`、`recovery_plan.stages` 字段变化、snapshot diff sections、review diff sections 和 audit finding 定位数据。

本轮追踪文档：

```text
docs/trace/2026-06-14-contract-review-explainability.md
```

下一步优先级：

1. Context 与 Evidence / Trace / Recovery 详情联动。
2. 远端 append-only provider 与外部签名验证。
3. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。
4. Contract Editor 图形化编排和策略模板。

## 最新增量：Contract Publication Governance Review

更新时间：2026-06-14 18:53:13 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Contract Editor 的发布链路接入发布前治理审查门，让 Change Workspace 在写入 Registry 前必须先形成可持久化、可复核、可阻断的 `publish.review.json`。

已完成：

- Workbench API 新增 `POST /api/changes/review`。
- `POST /api/changes/publish` 现在先执行同一套治理审查，再决定是否发布。
- 每个 change workspace 可持久化 `.harness/changes/{change_id}/publish.review.json`。
- 发布成功后的 `publish.json` 记录 `review_id`、`review_status` 和 `review_path`。
- 审查覆盖 PackageLock diff、Policy bundle、Context plan、最新 Governance Audit Report 和 report findings。
- 最新 Governance Audit Report 为 `fail` 时，发布被阻断，Registry 不写入新版本。
- Contract preview hash 与重新编译结果不一致时，发布被阻断。
- 无审计报告、无显式 policy、context 未审计等情况标记为 `warn`，不阻断但保留 finding。
- Workbench Design Studio 新增“发布前审查”按钮。
- Workbench change 列表展示审查状态、allowed、finding 数、blocking 数、warning 数、review id 和 audit report id。
- Workbench snapshot 新增 `changes[].publish_review` 摘要。
- 测试覆盖 warn 允许发布、fail 阻断发布、阻断响应携带 review、阻断后目标 Package 不写入。

本轮追踪文档：

```text
docs/trace/2026-06-14-contract-publication-governance-review.md
```

下一步优先级：

1. Context 与 Evidence / Trace / Recovery 详情联动。
2. 远端 append-only provider 与外部签名验证。
3. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。
4. Contract Editor 图形化编排和策略模板。

## 最新增量：Governance Audit Report Detail 与 Finding Drilldown

更新时间：2026-06-14 18:20:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Governance Audit Report 从摘要卡片推进为可复核的审计详情层，并为后续 Contract Editor 发布前治理审查门准备可引用的 finding 证据对象。

已完成：

- Runtime audit findings 新增稳定 `finding_id`。
- Runtime audit findings 新增 typed `refs`，可指向 evidence、context、recovery、event log、anchor、target path、adapter 和 operation。
- Workbench model 新增 `buildGovernanceAuditReportDetail()`。
- Workbench API 新增 `/api/audit/report/detail`。
- Workbench 页面新增 `审计报告详情` 面板。
- 生成 Governance Audit Report 成功后自动加载报告详情。
- Governance Audit Report 卡片支持点击加载详情。
- Finding 列表支持点击和 Enter drilldown。
- Drilldown 展示 selected finding、refs、关联 Run、Evidence、Context、Recovery、Policy Violation 或 Registry 事实。
- 测试覆盖 app shell、HTTP detail API、finding id、非法 index、context drift drilldown 和 policy violation related evidence。

本轮追踪文档：

```text
docs/trace/2026-06-14-governance-audit-drilldown.md
```

下一步优先级：

1. Contract Editor 发布前治理审查门：把 PackageLock diff、Policy、governed context、Governance Audit Report 和 finding drilldown 合成发布前检查。
2. Context 与 Evidence / Trace / Recovery 详情联动。
3. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。
4. Report anchor 后续治理：接入远端 append-only provider、外部签名和组织级验证。

## 最新增量：Promoted Context Governance

更新时间：2026-06-14 17:45:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 promoted context 从“写入参考文档”推进为“经过结构化评审后进入规则库、团队偏好库或长期规格库”的治理闭环。

已完成：

- Runtime 新增 `governPromotedContext()`。
- CLI 新增 `context govern`。
- Workbench API 新增 `/api/contexts/govern`。
- Workbench Context 动作表单支持 `govern`。
- approved 时写入 `.harness/rules/preference|design|code/` 或 `.harness/specs/references/`。
- rejected 时写入治理评审记录但不写入长期资产。
- drift 状态为 `fail` 时禁止 approve。
- Runtime 写入 `context.governed` 事件。
- Workbench snapshot 暴露 `governed_count`、`governance_approved_count`、`governance_rejected_count` 和 item governance 信息。
- Governance Audit Report 新增 context governance coverage 和 unreviewed / rejected findings。
- 测试覆盖 CLI、Workbench API、规则库写入、drift 门禁、snapshot 和 audit report coverage。

本轮追踪文档：

```text
docs/trace/2026-06-14-promoted-context-governance.md
```

下一步优先级：

1. Contract Editor 发布前审查：把 PackageLock diff、policy、context governance 和 audit report 合成发布前检查。
2. Audit report 后续治理：深化远端 append-only provider、外部签名和组织级验证。
3. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。
4. Context 与 Evidence / Trace / Recovery 详情联动。

## 最新增量：Governance Audit Report

更新时间：2026-06-14 17:20:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把治理审计从 Workbench 快照摘要推进为 Runtime 可持久化审计报告，联动 Registry、Instance、Run、Evidence、Trace、Recovery、Approval、Context Drift 和 Policy Violation。

已完成：

- Runtime 新增 `generateGovernanceAuditReport()`。
- CLI 新增 `audit report`。
- Workbench API 新增 `/api/audit/report`。
- Workbench 治理审计面板新增“生成审计报告”入口。
- 报告写入 `.harness/reports/governance-audit/{report_id}.json` 和 `latest.json`。
- 报告生成后向被审计 Run 写入 `governance.audit_report_generated` 事件。
- 报告覆盖 registry event ledger、audit anchor、package policy snapshot、Instance scope、Run event ledger、Evidence、Trace、Recovery、Approval、Context Drift 和 Policy Violation。
- 报告输出 `findings[]` 与 `coverage`，并给出 `pass / warn / fail` 状态。
- Workbench snapshot 暴露 `governance.audit.latest_report`。
- 测试覆盖 app shell、Workbench API、Context drift 进入报告 coverage、policy violation 进入 report findings。

本轮追踪文档：

```text
docs/trace/2026-06-14-governance-audit-report.md
```

下一步优先级：

1. Contract Editor 后续产品化：流程图编辑、策略模板、字段级 diff 展开和发布前审查。
2. Context 与 Evidence / Trace / Recovery 详情联动。
3. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。
4. Audit report 后续治理：深化远端 append-only provider、外部签名和组织级验证。

## 最新增量：Context Drift Validation

更新时间：2026-06-14 16:40:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Context Lifecycle 的 drift validation 接入 Runtime、CLI、Workbench API 和 Workbench 控制面。

已完成：

- Runtime 新增 `validateContextDrift()`。
- CLI 新增 `context validate-drift`。
- Workbench API 新增 `/api/contexts/validate-drift`。
- Workbench Context 动作表单支持 `validate-drift`。
- Drift validation 校验 source、frozen、distilled、promoted source 和 promoted target。
- Drift report 写入 `.harness/runs/{run_id}/context/drift/{context_id}.json` 和 `latest.json`。
- Runtime 写入 `context.drift_validated` 事件。
- Workbench snapshot 暴露 `drift_validation_count`、`drift_status`、`drift_failure_count`、item drift surfaces 和 failures。
- 测试覆盖无漂移 pass、source drift、promoted target drift、Workbench API、snapshot 和 app shell。

本轮追踪文档：

```text
docs/trace/2026-06-14-context-drift-validation.md
```

下一步优先级：

1. Audit report：导出 governance audit report 并联动 Evidence / Trace / Recovery / Context / Drift。
2. Context 与 Evidence / Trace / Recovery 详情联动。
3. Contract Editor 后续产品化：流程图编辑、策略模板、字段级 diff 展开和发布前审查。
4. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。

## 最新增量：Context 生命周期动作产品化

更新时间：2026-06-14 16:26:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Context Lifecycle 从可观察事实推进到可操作控制能力，补齐 distill、unload、promote 三类动作。

已完成：

- Runtime 新增 `distillContext()`、`unloadContext()`、`promoteContext()`。
- CLI 新增 `context distill`、`context unload`、`context promote`。
- Workbench API 新增 `/api/contexts/distill`、`/api/contexts/unload`、`/api/contexts/promote`。
- Workbench Context 面板新增动作表单。
- Runtime 写入 `context.distilled`、`context.unloaded`、`context.promoted` 事件。
- Runtime 写入 `.harness/runs/{run_id}/context/distilled|unloaded|promoted/{context_id}.json`。
- Context promote 写入 `.harness/specs/references/{context_id}.md`。
- Workbench snapshot 暴露 distilled / unloaded / promoted 计数、summary、target path 和事件引用。
- 测试覆盖 Runtime action、Workbench API、snapshot 和 app shell。

本轮追踪文档：

```text
docs/trace/2026-06-14-context-lifecycle-actions.md
```

下一步优先级：

1. Audit report：导出 governance audit report 并联动 Evidence / Trace / Recovery / Context。
2. Context 与 Evidence / Trace / Recovery 详情联动。
3. Contract Editor 后续产品化：流程图编辑、策略模板、字段级 diff 展开和发布前审查。
4. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。

## 最新增量：Workbench 契约治理与 PackageLock 差异预览

更新时间：2026-06-14 17:00:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Contract Editor 从结构化契约保存推进到治理可审视，显式编辑 Policy JSON，并生成编译后锁定契约的 section-level PackageLock diff preview。

已完成：

- Contract Editor 新增 `Policy JSON` 编辑区。
- `/api/changes/contract` 接收并校验 `policy_json`，要求显式策略是对象且包含 `rules[]`。
- `policy_json` 写入 `package.spec.json`，并通过 Assembler 编译进 `policy_bundle`。
- `contract.preview.json` 新增 `spec_snapshot`、`policy_bundle`、`checkpoint_plan`、`recovery_plan`、`context_plan`、`dependencies` 和 `gates` 等编译后契约字段。
- 每次保存契约会读取上一版 `contract.preview.json`，生成 `.harness/changes/{change_id}/contract.diff.json`。
- diff 覆盖 `spec_snapshot`、Runtime、Stage、Capability、Evidence、Policy、Checkpoint、Recovery、Context、Trace、Evolution、Dependencies 和 Gates。
- Workbench preview 展示 Policy 规则数、PackageLock Diff 状态和 changed sections。
- Workbench changes 列表持久展示 Policy 规则数、diff 状态和 changed sections。
- 测试覆盖首次保存 created diff、Policy 变化、Recovery plan 变化、非法 Policy JSON 拒绝、snapshot 摘要和变更发布链路。

本轮追踪文档：

```text
docs/trace/2026-06-14-workbench-contract-policy-diff.md
```

下一步优先级：

1. Contract Editor 后续产品化：流程图编辑、策略模板、字段级 diff 展开和发布前审查。
2. Context governance：promoted context 进入规则库和团队偏好库的审批晋升流程。
3. Audit report：导出 governance audit report 并联动 Evidence / Trace / Recovery。
4. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。

## 最新增量：Instance-aware Policy Violation Evidence

更新时间：2026-06-14 16:35:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 InstanceLock 中冻结的 permission、adapter binding、target path、secret profile 纳入 Runtime policy validation，并形成 violation evidence。

已完成：

- `recordCommandEvidence()` 支持 `targetPath` 和 `secretProfileId`。
- `recordAdapterInvocation()` 支持 `targetPath` 和 `secretProfileId`。
- CLI 新增 `--target-path` 和 `--secret-profile-id`。
- Workbench API 支持 `target_path` 和 `secret_profile_id`。
- Runtime 在 Package policy 通过后继续校验 Instance permission、adapter binding、target path 和 secret profile。
- Violation 会写入 `policy_violation` evidence，并产生 `action.blocked`、`evidence.created`、`run.blocked` 事件。
- Workbench Governance / Audit 新增 `Instance Policy Violations` 汇总。
- 测试覆盖 command target 越界、adapter binding 不匹配、mcp resource workspace 越界和 Workbench violation 汇总。
- 全量 `npm test` 通过，当前 140 条测试全部成功。
- `codeagentcli plugin validate D:\harness_repos\Harness_Next` 通过。
- 浏览器验证确认 Governance / Audit 面板渲染 `Instance Policy Violations`、target path 和 violation reason，控制台错误为 0。

本轮追踪文档：

```text
docs/trace/2026-06-14-instance-aware-policy-violation.md
```

下一步优先级：

1. Contract Editor 后续产品化：流程图编辑、策略模板、字段级 diff 展开和发布前审查。
2. Context governance：promoted context 进入规则库和团队偏好库的审批晋升流程。
3. Audit report：导出 governance audit report 并联动 Evidence / Trace / Recovery。
4. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。

## 最新增量：Workbench Context 生命周期控制面

更新时间：2026-06-14 16:05:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Context Lifecycle 从 Runtime 事实链推进到 Workbench 可审视控制面。

已完成：

- Workbench snapshot 新增 `contexts[]`。
- 按 Run 汇总 `context/plan.json`、`context.loaded`、`context.injected`、`context.frozen` 和 frozen context 文件。
- Context item 暴露 source、path、required、lifecycle、stage refs、status、context hash、source path、frozen time 和事件摘要。
- Workbench 页面新增“Context 生命周期”面板。
- 测试覆盖 `snapshot summarizes` 和 `serves the app shell` 两条 Workbench 主测试路径。
- 全量 `npm test` 通过，当前 137 条测试全部成功。
- `codeagentcli plugin validate D:\harness_repos\Harness_Next` 通过。
- 浏览器验证确认 Context 面板渲染 loaded / injected / frozen、context hash 摘要和 context item，控制台错误为 0。

本轮追踪文档：

```text
docs/trace/2026-06-14-workbench-context-lifecycle.md
```

下一步优先级：

1. Policy 与 Instance 边界联动：把 target path、permission、adapter binding、secret profile 纳入运行时 violation evidence。
2. Contract Editor 深化：补齐 policy editor、PackageLock diff preview 和流程图编辑。
3. Context governance：promoted context 进入规则库和团队偏好库的审批晋升流程。
4. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。

## 最新增量：Workbench 治理审计控制面

更新时间：2026-06-14 15:45:00 +08:00
当前分支：`wt/runtime-kernel-dev`

本轮推进目标：把 Governance / Audit 从 registry 事实能力推进到 Workbench 可审视控制面。

已完成：

- Workbench snapshot 新增 `governance.audit`。
- Registry event ledger 校验状态、事件数、head event hash 进入控制面。
- Audit anchor latest pointer 与完整 anchor chain 进入控制面。
- Package policy snapshot、dependency graph policy、签名状态进入控制面。
- Instance 冻结范围与 Run 运行范围进入治理审计摘要。
- Workbench 页面新增“治理审计”面板。
- 测试覆盖 `snapshot summarizes` 和 `serves the app shell` 两条 Workbench 主测试路径。
- 全量 `npm test` 通过，当前 137 条测试全部成功。
- `codeagentcli plugin validate D:\harness_repos\Harness_Next` 通过。
- 浏览器验证确认治理审计面板渲染 ledger、anchor、Package audit event、policy snapshot、Instance scope，控制台错误为 0。

本轮追踪文档：

```text
docs/trace/2026-06-14-workbench-governance-audit.md
```

下一步优先级：

1. Context Lifecycle 控制面：展示 context plan、loaded、injected、frozen 和 frozen hash。
2. Policy 与 Instance 边界联动：把 target path、permission、adapter binding、secret profile 纳入运行时 violation evidence。
3. Contract Editor 深化：补齐 policy editor、PackageLock diff preview 和流程图编辑。
4. Remote provider：补齐 remote audit anchor provider、远端 Git / CI provider 和长会话 MCP provider。

最后更新：2026-06-14 15:12:00 +08:00
当前分支：`wt/runtime-kernel-dev`
当前状态：核心 Runtime、Package/Instance 治理、Workbench 主操作面、Trace、Recovery、Evolution、Adapter Manifest Registry、Runtime Adapter invocation、Adapter result 归一化、Git / CI / MCP / Human Approval Adapter 真实执行器、Workbench Adapter 真实执行输入、Adapter 与 Trace Record 级关联、Workbench Evidence / Trace 详情关联、页面内点击加载详情、Trace 图谱、Trace 图谱节点联动、Event Detail、Recovery action 图谱节点、Trace 图谱视图控制、trace_record 节点身份去重、Package Registry audit anchor、Context Lifecycle 运行事实、Instance 冻结范围深化、adapter result 归一化详情展示、Recovery artifact restore 审批保护、Workbench 审批决策入口和 Contract Editor 已形成可运行产品主链；最近完成 Package Registry 审计锚点、Context Lifecycle loaded/injected/frozen 事件和 InstanceLock repo/workspace/target/permission/adapter/secret/delivery 冻结，下一步推进 Governance / Audit 视图和 Context Lifecycle 后续动作产品化。

## 1. 当前结论

Harness_Next 的产品定位保持不变：

```text
Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。
```

核心链路继续按成品系统目标推进：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

当前代码已经跑通到：

```text
Design Studio / Design / Spec
-> Change Workspace
-> Assembler
-> Package Registry
-> Package Promote
-> Multi-scope Resolution
-> Registry Install
-> Package Dependency Graph
-> Dependency Graph Policy Validation
-> Package / Instance 文件锁
-> Instance Scope Freeze
-> Runtime Run
-> CodeAgentCLI Host Adapter
-> Hook Gateway
-> Event Ledger
-> Policy
-> Approval
-> Evidence
-> Checkpoint
-> Stage Advance
-> Conditioned Transition
-> Trace Ref
-> Trace Import
-> Trace Provider Pull
-> Validation
-> Recovery Plan
-> Recovery Execute
-> Lessons
-> Evolution
-> Adapter Manifest Registry
-> Runtime Adapter Invocation
-> Adapter Result 归一化
-> Git Adapter 真实执行器
-> CI Adapter 真实执行器
-> MCP Adapter 真实执行器
-> MCP Resource 真实执行器
-> Human Approval Adapter 真实执行器
-> Human Approval Request 真实执行器
-> Workbench Adapter 真实执行输入
-> Adapter Trace Record Correlation
-> Workbench Evidence / Trace 详情关联
-> Workbench Trace Graph
-> Workbench Trace Graph Node Detail
-> Workbench Event Detail
-> Workbench Recovery Action Graph
-> Workbench Recovery Approval
-> Workbench Contract Editor
-> Workbench Control Plane
```

最重要的进展：Workbench Trace Explorer 已具备图谱详情联动和视图控制；Package Registry 新增本地文件型 audit anchor；Context Lifecycle 已进入 PackageLock 和 Run 事件事实链；InstanceLock 已把 repo set、workspace、target path、permission、adapter binding、secret profile 和 delivery setting 纳入运行边界冻结。

## 2. 最近 checkpoint

最近已提交 checkpoint：

```text
e10c27b feat: add workbench trace center
3d85ac2 feat: harden package registry governance
9f1c9a0 feat: add adapter manifest registry
ab82aba feat: surface adapter registry in workbench
d558a42 feat: add runtime adapter invocation
da363b3 feat: normalize adapter results
21db6d8 feat: execute git adapter commits
33b471a feat: correlate workbench evidence and trace details
7d60008 feat: execute ci adapter checks
a230bed feat: execute mcp adapter tools
6c0faf2 feat: execute mcp resource reads
82e3f00 feat: execute human approval decisions
56a43fc feat: execute human approval requests
c2f8b32 feat: execute adapters from workbench
057f57a feat: correlate adapter traces by record
6da080e docs: sync harness progress checkpoint
14734ee feat: resolve package dependency graphs
e7cb73d docs: sync package registry progress
725dc3e feat: promote packages across scopes
94a33f4 docs: sync package promote progress
81b86bc feat: validate package dependency graph policies
1ed7f50 docs: sync dependency policy progress
f98b4c6 feat: replay recovery checkpoints and restore artifacts
ed5e5b2 docs: sync recovery progress
211204f feat: expose workbench stage graph and recovery actions
d5fddb2 feat: deepen workbench trace and recovery controls
2d23518 feat: add workbench contract editor
882ba20 feat: link trace graph nodes to details
2740a74 feat: link workbench events and recovery graph details
94dfd16 feat: add trace graph view controls
97c4535 feat: anchor package registry audit log
f7710e7 feat: materialize context lifecycle facts
```

本轮 checkpoint 主题：

```text
Instance 冻结范围深化
```

涉及文件：

```text
src/runtime/kernel.mjs
scripts/harness-next.mjs
src/workbench/model.mjs
src/workbench/server.mjs
test/kernel.test.mjs
test/workbench.test.mjs
docs/PROGRESS.md
docs/INDEX.md
docs/READING_ORDER.md
docs/context/project-memory.md
docs/review/2026-06-14-product-completion-gap-matrix.md
docs/trace/2026-06-14-instance-scope-freeze.md
```

## 3. 本轮新增能力

- Workbench snapshot 的 `runs[]` 新增 `stage_graph`。
- `stage_graph` 汇总 Runtime PackageLock 的 stage、transition、gate、checkpoint 和 recovery route。
- Workbench 页面新增 `Stage Graph` 面板，展示 current/completed/pending stage。
- Recovery Center 展示 checkpoint replay、affected artifact 和 execution action 明细。
- Workbench server 对 `/favicon.ico` 返回 204，浏览器验证 console 保持干净。
- Evidence Browser 卡片可点击或回车加载 Evidence Detail。
- Trace Center 卡片可点击或回车加载 Trace Detail。
- Evidence / Trace 详情卡片新增 hover/focus 状态，页面交互更明确。
- Evidence Detail 对 `adapter_result` 展示 `normalized_result`、refs、metrics、diagnostics 和 correlation 摘要。
- Workbench snapshot 新增 `trace_graphs[]`，把 event、Evidence、Trace bundle、Trace record 和 correlation 组织成只读图谱。
- Workbench 页面新增 `Trace 图谱` 面板，展示节点、边、`event_trace_ref` 和 `correlates` 关系。
- Recovery artifact snapshot restore 需要审批后才能执行；未审批时返回 `approval_required`，不恢复产物快照。
- Workbench 新增 `审批决策` 面板和 `/api/approvals/decide` 入口，可记录 Recovery approval decision。
- Workbench 主操作面已改为中文主文案，同时保留 Spec、Package、Instance、Run、Evidence、Trace、Recovery、Adapter 等稳定对象名。
- Workbench 新增 `契约编辑器` 面板和 `/api/changes/contract`，可结构化编辑 stage、transition、gate、capability binding、Trace 与 Evolution 配置。
- Contract Editor 保存 `.harness/changes/{change_id}/package.spec.json`，并写入 `contract.preview.json` 作为 Assembler 编译预览。
- Workbench snapshot 的 `changes[]` 新增 contract 摘要，展示 stage、transition、gate、capability 数量。
- Trace 图谱节点支持点击和回车进入节点详情。
- Trace 图谱 evidence 节点联动 Evidence Detail，trace / trace_record 节点联动 Trace Detail。
- `trace_record` 图谱节点新增 `trace_id`，可定位所属 trace bundle。
- Workbench 新增 `Event 详情` 面板和 `/api/events/detail`。
- Trace 图谱 event 节点联动 Event Detail。
- Trace 图谱新增 `recovery_execution` 和 `recovery_action` 节点。
- `trace_graphs[]` 覆盖所有 run，使 recovery-only run 也能进入图谱。
- Trace 图谱新增节点类型筛选，覆盖 run、event、evidence、trace、trace_record、recovery_execution 和 recovery_action。
- Trace 图谱新增边关系折叠、节点摘要展开和缩放控制。
- Trace 图谱边关系只展示两端节点都在当前视图中的关系。
- `trace_record` 节点 ID 包含 `trace_id`，避免同一 run 内不同 trace bundle 的同名 record 被合并。
- Package Registry 新增 `anchorRegistryAuditLog()` Runtime API。
- CLI 新增 `package audit-anchor`，可对 `.harness/registry/events.jsonl` 生成本地文件型审计锚点。
- 审计锚点写入 `.harness/registry/audit-anchors/{anchor-id}.json` 和 `latest.json`。
- 连续锚定时通过 `previous_anchor_hash` 形成锚点链。
- Assembler 新增 `context_plan` PackageLock 输出。
- Runtime `startRun` 物化 `.harness/runs/{run-id}/context/plan.json`。
- Runtime `startRun` 根据 context lifecycle 记录 `context.loaded`、`context.injected` 和 `context.frozen` 事件。
- Context freeze 写入 `.harness/runs/{run-id}/context/frozen/{context-id}.json`，并保存 source path 与内容 hash。
- InstanceLock 新增 `repo_set`、`branch`、`workspace`、`target_paths`、`permissions`、`adapter_bindings`、`secret_profile`、`policy_overrides` 和 `delivery_settings`。
- Instance hash 覆盖扩展后的运行边界，Run 启动时复制同一份冻结契约。
- CLI `instance create` 与 `package install` 新增 `--instance-config-json` 和 `--instance-config-file`。
- Instance workspace 与 target path 必须解析在 Harness root 内，越界路径会被拒绝。
- Workbench snapshot 暴露 Instance 冻结字段，Instances 面板展示 Repo、Branch、Target、Permission、Adapter 和 Secret 摘要。

## 4. 模块进度

| 模块 | 状态 | 当前结论 |
|---|---|---|
| 产品系统设计 | 已完成主设计 | 主设计文档是 `docs/design/harness-next-product-architecture.md`。 |
| 中文文档体系 | 持续维护 | `docs/PROGRESS.md`、`docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/context/project-memory.md` 作为入口。 |
| Runtime Kernel | 已形成可运行主链 | 支持 run、hash-chained event ledger、checkpoint、evidence、trace、validation、policy、approval、recovery、adapter invocation 和 Adapter executor。 |
| Event Ledger | 已加固 | 支持 `seq`、`prev_event_hash`、`event_hash` 和文件锁保护。 |
| Evidence Gate | 已接入主链 | command evidence、file artifact evidence、adapter result evidence、artifact snapshot、drift validation 已接入；adapter result 已使用归一化结果契约。 |
| Policy | 已接入执行链路 | PackageLock `policy_bundle` 已进入 command evidence 和 adapter invocation 链路。 |
| Approval Broker | 已闭环 | 支持 command、adapter invocation 和 recovery artifact restore 的 approval request、decision、validation 引用校验。 |
| Stage Transition | 已实现条件语义 | 支持 gate、validation、evidence、all/any/not/always。 |
| Checkpoint | 已记录恢复锚点 | checkpoint 绑定 event、package、instance、state hash。 |
| Recovery | 已具备执行链路 | 支持 recovery plan、checkpoint replay、artifact snapshot restore、execute、rerun validation、execution 文件、恢复事件和 artifact restore 审批保护。 |
| Trace | 已支持 ccrt 导入、拉取、详情关联、record 级 correlation、图谱视图、节点详情联动、Event Detail、recovery action 图谱节点、节点筛选、边折叠、摘要展开和缩放 | 支持 JSON/JSONL、SQLite、REST，Workbench Trace Center、Trace Detail、Event Detail、Trace 图谱、节点联动和视图控制已接入。 |
| CodeAgentCLI Adapter | 已真实宿主验证 | 本机命令使用 `codeagentcli`，manifest 和 hook bridge 已验证。 |
| MOCO Dogfood | 已完成首轮真实项目验证 | 在 MOCO 副本完成多阶段 run、evidence、validation、completion。 |
| Assembler | 已产品化 | 可将多阶段 Spec 编译为稳定 PackageLock，并校验 Adapter coverage。 |
| Package Registry | 已具备治理能力 | 支持 publish、resolve、list、deprecate、rollback、promote、pin、unpin、多级 scope resolution、compatibility check、install、签名、直接依赖、递归依赖图、循环依赖检测、dependency graph policy validation、安装事件账本和 audit anchor。 |
| Governance / Audit | 已具备首批治理能力 | 支持 Registry audit anchor、Governance Audit Report、finding drilldown、report hash 本地 append-only anchor、远端 append-only receipt、receipt 确定性签名验证、provider trust bundle、Workbench 展示和发布前审查门；真实公钥验签、透明日志查询和 receipt drilldown 仍需深化。 |
| Instance Lock | 已深化冻结范围 | InstanceLock 已冻结 repo set、branch、workspace、target path、environment、actor、approver、permission、adapter binding、secret profile、policy override 和 delivery setting，并纳入 `instance_hash`。 |
| Workbench UI | 已进入可操作阶段 | 支持中文主文案、Design Studio、Contract Editor、Package publish/install、Run actions、Stage Graph、Evidence、Evidence Detail、Event Detail、Recovery、Recovery action detail、Recovery approval decision、Evolution、Trace、Trace Detail、Trace 图谱、Trace 图谱节点联动、Trace 图谱视图控制、Recovery action 图谱节点、Adapter Registry、Adapter invoke、真实 Adapter execute 输入和 record 级 detail correlation。 |
| Evolution Governance | 已闭环 | candidate/review/promotion 已接入 Runtime 和 Workbench。 |
| 多 Adapter Runtime | 已进入执行链路 | CodeAgentCLI、MCP、Git、CI、Human Approval manifest 已进入 registry；Runtime 已有统一 invocation 入口、结果归一化契约、Git commit、CI run_check、MCP invoke、MCP read_resource、Human Approval record_decision 和 request_decision 执行器。 |
| Context Lifecycle | 已满足首批 | PackageLock 输出 `context_plan`，Run 写入 context.loaded、context.injected、context.frozen、context.distilled、context.unloaded、context.promoted、context.drift_validated 和 context.governed；Workbench 支持 Context Detail，并联动 Event / Evidence / Trace / Recovery / Audit finding。 |

## 5. 当前可用入口

CLI：

```powershell
node scripts/harness-next.mjs init --root <repo>
node scripts/harness-next.mjs compile --root <repo> --spec-file <harness.spec.json>
node scripts/harness-next.mjs package publish --root <repo> --package-lock <package.lock.json> --channel latest --source workbench
node scripts/harness-next.mjs instance create --root <repo> --package-lock <package.lock.json> --request <text> --instance-config-file <instance.config.json>
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --scope project --runtime-schema-version 1 --request <text> --instance-config-json "<json>"
node scripts/harness-next.mjs run start --root <repo> --request <text> --instance-lock <instance.lock.json>
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id ci --operation run_check --capability ci.run_check --subject "ci check" --status success --output-json "{}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id ci --operation run_check --capability ci.run_check --subject "ci check" --execute-adapter --input-json "{`"check`":`"unit`",`"command`":`"node`",`"args`":[`"-e`",`"console.log('ci-ok')`"]}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id git --operation commit --capability git.commit --subject "git commit" --execute-adapter --input-json "{`"message`":`"harness managed commit`"}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id mcp --operation invoke --capability mcp.invoke --subject "mcp tool" --execute-adapter --input-json "{`"tool`":`"repo.inspect`",`"command`":`"node`",`"args`":[`"-e`",`"console.log('mcp-ok')`"]}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id mcp --operation read_resource --capability mcp.read_resource --subject "mcp resource" --execute-adapter --input-json "{`"resource`":`"context/design.md`",`"path`":`"context/design.md`"}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id human_approval --operation record_decision --capability human_approval.record_decision --subject "human decision" --execute-adapter --input-json "{`"decision`":`"approved`",`"approver`":`"architect`",`"reason`":`"design accepted`",`"scope`":`"implementation`"}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id human_approval --operation request_decision --capability human_approval.request_decision --subject "approval request" --execute-adapter --input-json "{`"request`":`"Review implementation plan`",`"approver_group`":`"architecture`",`"scope`":`"implementation`"}"
node scripts/harness-next.mjs evidence command-result --root <repo> --run-id latest --subject "npm test" --exit-code 0
node scripts/harness-next.mjs evidence file-artifact --root <repo> --run-id latest --subject design.md --path <repo>\design.md
node scripts/harness-next.mjs run validate --root <repo> --run-id latest
node scripts/harness-next.mjs run advance --root <repo> --run-id latest
node scripts/harness-next.mjs run recover --root <repo> --run-id latest --execute
node scripts/harness-next.mjs trace import --root <repo> --run-id latest --provider ccrt --path <trace.jsonl> --label <label>
node scripts/harness-next.mjs trace pull --root <repo> --run-id latest --provider ccrt --from sqlite --db-path <traces.db> --session-id <session-id> --label <label>
node scripts/harness-next.mjs trace pull --root <repo> --run-id latest --provider ccrt --from rest --base-url http://127.0.0.1:3001 --session-id <session-id> --label <label>
npm run workbench -- --root <repo> --host 127.0.0.1 --port 4788
```

本机 CodeAgentCLI：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

已确认本机路径：

```text
C:\Program Files\CodeAgentCLI\codeagentcli.exe
```

注意：本机命令使用 `codeagentcli`。

## 6. 当前验证记录

当前局部验证：

```text
node --test test\kernel.test.mjs
tests 33
pass 33
fail 0

node --test test\workbench.test.mjs
tests 24
pass 24
fail 0

node --test test\package-registry.test.mjs
tests 17
pass 17
fail 0

node --test test\kernel.test.mjs test\workbench.test.mjs
tests 55
pass 55
fail 0
```

本轮提交前已刷新：

```text
node --test test\workbench.test.mjs --test-name-pattern "event detail|recovery action"
tests 25
pass 25
fail 0

npm test
tests 135
pass 135
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed

git diff --check
exit: 0
only LF/CRLF working-copy warnings

Workbench browser verification
title: Harness_Next Workbench
has Trace 图谱: true
has Event 详情: true
event_node_count: 11
recovery_action_count: 3
replay_checkpoint_state node click: details rendered
recovery.executed event click: Event Detail rendered
trace graph controls: true
trace graph node filter: 19 -> 7
trace graph edge collapse: 19 -> 0
trace graph zoom: 130%
console_errors: []

package registry audit anchor
provider: local_file
event_count: 1
anchor signature: sha256-local
anchor chain: previous_anchor_hash verified

context lifecycle runtime facts
context_plan: package lock
events: context.loaded/context.injected/context.frozen
frozen context hash: sha256

instance scope freeze
node --test test\kernel.test.mjs --test-name-pattern "Instance|instance|startRun writes"
tests 35
pass 35
fail 0

node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes"
tests 27
pass 27
fail 0

npm test
tests 137
pass 137
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed

Workbench browser verification
title: Harness_Next Workbench
Instance summary: Repo / Branch / Target / Permission / Adapter / Secret rendered
console_errors: []
```

## 7. 已关闭的关键问题

1. 本机命令统一为 `codeagentcli`，不再使用旧别名作为命令示例。
2. CodeAgentCLI manifest 不接收 Harness 内部 `capabilities` 字段，已移入 `adapters/codeagentcli.manifest.json`。
3. hook command 在真实宿主中找不到插件根目录，已兼容 CodeAgentCLI 和 Claude 风格环境变量。
4. hook append 后 `state.json` 未刷新导致 projection hash mismatch，已在 hook bridge 中同步刷新。
5. `compilePackage` 曾只支持单阶段 package，已支持多阶段协议对象。
6. Windows UTF-8 BOM Spec 会导致 JSON 解析失败，已在 CLI 读取时处理。
7. validation 曾按全包 gate 判断，已改为优先按当前 stage contract 判断。
8. Runtime 曾没有 stage advance，已新增 `advanceRun` 和 CLI `run advance`。
9. Runtime 曾没有 file artifact evidence，已新增 `recordFileArtifactEvidence` 和 artifact snapshot。
10. Package policy 曾未进入 command evidence 链路，已接入 `recordCommandEvidence`。
11. `require_approval` 曾只能阻断，已形成结构化 approval request/decision 链路。
12. recovery 曾只能生成 plan，已新增可执行恢复链路。
13. trace 曾只能 attach 引用，已新增 ccrt JSON/JSONL 导入和 provider pull。
14. Package 曾无法发布、解析、安装，已新增本地 Registry 和 InstanceLock 链路。
15. Workbench 曾只能查看状态，已补齐首批写入动作和 Design Studio。
16. Adapter 曾只停留在文档概念，已进入 manifest registry、编译期校验、Workbench 审视入口和 Runtime invocation。
17. `adapter_result` 曾依赖 Adapter 私有输出字段，已改为保存 `normalized_result` 和 `output_hash`。
18. Adapter invocation 曾只能由调用方提供结果，已接入首个本地真实执行器 `git.commit`。
19. Workbench 曾只能展示 evidence / trace 摘要，已新增 Evidence Detail 与 Trace Detail 关联查询。
20. CI result 曾只能手填，已接入本地命令型 `ci.run_check` 执行器。
21. MCP call 曾只能手填，已接入本地工具型 `mcp.invoke` 执行器。
22. MCP resource 曾只能停留在 manifest 覆盖，已接入 root 内本地资源读取执行器和越界路径保护。
23. Human decision 曾只能停留在 manifest 覆盖，已接入 `human_approval.record_decision` 执行器和非法 decision 保护。
24. Human approval request 曾只能停留在 manifest 覆盖，已接入 `human_approval.request_decision` 执行器和缺少审批责任方保护。
25. Workbench Adapter invoke 曾只能手填输出，已接入真实执行开关和 Input JSON。
26. Adapter invocation 曾只能与 trace bundle 粗粒度关联，已接入 `correlation_id` 并支持 trace record 级定位。
27. Package install 曾只能冻结直接依赖，已新增递归依赖图和循环依赖检测。
28. Package Registry 曾没有 promote 和父级 scope pin 继承，已新增 `package promote` 和多级 scope resolution。
29. Package install 曾只生成依赖图但不校验 root package 的 graph policy，已新增 denied package 和 max depth validation。
30. Recovery 曾只记录 checkpoint id 和 artifact drift，已新增 checkpoint replay 校验、artifact snapshot restore 和对应恢复事件。
31. Workbench 曾缺少 stage graph 和 Recovery action detail，已新增 Stage Graph 面板与 replay/restore 动作展示。
32. Workbench 曾只能手工打开 evidence / trace detail API，已新增页面内点击和键盘加载详情。
33. Workbench Evidence Detail 曾不展开 adapter result 归一化字段，已新增 normalized result、refs、metrics、diagnostics 和 correlation 摘要。
34. Recovery artifact snapshot restore 曾可直接执行，已新增 approval_required 保护和审批通过后的恢复执行链路。
35. Workbench 曾中英混排，已改为中文主文案并保留核心英文对象名作为稳定领域术语。
36. Workbench Trace 曾停留在列表和详情关联，已新增 `trace_graphs[]` 和 `Trace 图谱` 面板。
37. Workbench 曾只能按固定模板生成 Package Spec，已新增 Contract Editor、结构化契约保存和 Package 编译预览。
38. Workbench Trace 图谱曾只能展示摘要，已新增节点详情联动 Evidence Detail 和 Trace Detail。
39. Workbench Trace 图谱曾无法进入事件事实与恢复动作，已新增 Event Detail、recovery execution 节点和 recovery action 节点。
40. Workbench Trace 图谱曾只能静态展示当前图谱，已新增节点类型筛选、边关系折叠、节点摘要展开和缩放。
41. Workbench Trace record 图谱节点曾可能按 record ref 合并，已改为按 `trace_id + record ref` 形成节点身份。
42. Package Registry 曾只有本地签名和 registry event ledger，已新增 audit anchor 文件和连续锚点链。
43. Context Lifecycle 曾停留在设计层，已进入 PackageLock 和 Run event ledger，并生成 frozen context hash。
44. Context Lifecycle 曾只能展示状态和执行动作，已新增 Context Detail，并联动 Event、Evidence、Trace、Recovery 和 Governance Audit finding。
45. Governance Audit Report 曾只有 `report_hash`，已新增 report anchor chain、CLI / Workbench 锁定入口和发布前审查门校验。
46. Registry / Report anchor 曾只有本地文件链，已新增 remote append-only provider receipt。
47. Remote receipt 曾只作为展示字段，已新增 anchor hash、receipt hash、signature payload 和 `sha256-remote-receipt` 验证，并接入 Governance Audit finding。
48. InstanceLock 曾只冻结 request、environment、actor、approver 和 adapter 摘要，已扩展为 repo/workspace/target/permission/adapter/secret/policy/delivery 的完整运行边界。

## 8. 下一批执行顺序

1. 深化 X.509 证书链验证。
2. 深化 receipt 在线重新验证入口与透明日志 inclusion proof。
3. 深化 Trace 图谱中的 provider pin policy 与 refresh recovery 链路。
4. 深化 Evolution 对连续 pin mismatch / refresh failure 的经验候选提取。

## 9. 阅读顺序

建议按以下顺序阅读：

1. `docs/PROGRESS.md`
2. `docs/INDEX.md`
3. `docs/READING_ORDER.md`
4. `docs/design/harness-next-product-architecture.md`
5. `docs/implementation/harness-next-delivery-plan.md`
6. `docs/context/project-memory.md`
7. `docs/trace/2026-06-15-provider-jwks-stale-cache-policy.md`
7. `docs/trace/2026-06-15-provider-jwks-refresh-findings.md`
7. `docs/trace/2026-06-15-provider-jwks-pinning.md`
7. `docs/trace/2026-06-15-provider-remote-jwks-refresh.md`
7. `docs/trace/2026-06-15-provider-jwk-trust-material.md`
7. `docs/trace/2026-06-15-provider-key-status-governance.md`
7. `docs/trace/2026-06-14-provider-key-rotation.md`
7. `docs/trace/2026-06-14-provider-ed25519-verification.md`
7. `docs/trace/2026-06-14-template-registry-governance.md`
7. `docs/trace/2026-06-14-recovery-checkpoint-artifact-rollback.md`
8. `docs/trace/2026-06-14-adapter-manifest-registry.md`
9. `docs/trace/2026-06-14-workbench-adapter-registry.md`
10. `docs/trace/2026-06-14-runtime-adapter-invocation.md`
11. `docs/trace/2026-06-14-adapter-result-normalization.md`
12. `docs/trace/2026-06-14-git-adapter-executor.md`
13. `docs/trace/2026-06-14-ci-adapter-executor.md`
14. `docs/trace/2026-06-14-mcp-adapter-executor.md`
15. `docs/trace/2026-06-14-mcp-resource-executor.md`
16. `docs/trace/2026-06-14-human-approval-adapter-executor.md`
17. `docs/trace/2026-06-14-human-approval-request-executor.md`
18. `docs/trace/2026-06-14-workbench-adapter-execute-input.md`
19. `docs/trace/2026-06-14-adapter-trace-correlation.md`
20. `docs/trace/2026-06-14-workbench-evidence-trace-detail.md`
21. `docs/trace/2026-06-14-workbench-evidence-trace-click-detail.md`
22. `docs/trace/2026-06-14-workbench-trace-graph.md`
23. `docs/trace/2026-06-14-workbench-recovery-approval.md`
24. `docs/trace/2026-06-14-workbench-contract-editor.md`
25. `docs/trace/2026-06-14-workbench-trace-graph-node-detail.md`
26. `docs/trace/2026-06-14-workbench-event-recovery-graph-detail.md`
27. `docs/trace/2026-06-14-workbench-trace-graph-view-controls.md`
28. `docs/trace/2026-06-14-package-registry-audit-anchor.md`
29. `docs/trace/2026-06-14-context-lifecycle-runtime-facts.md`
30. `docs/trace/2026-06-14-instance-scope-freeze.md`
31. `docs/trace/2026-06-14-package-registry-signature-dependencies.md`
32. `docs/trace/2026-06-14-package-registry-dependency-graph.md`
33. `docs/trace/2026-06-14-package-registry-dependency-graph-policy.md`
34. `docs/trace/2026-06-14-package-registry-promote-scope.md`
35. `docs/trace/2026-06-14-workbench-trace-center.md`
36. `docs/trace/2026-06-14-workbench-stage-graph-recovery-ops.md`
37. `docs/review/2026-06-14-product-completion-gap-matrix.md`

## 10. 当前主要风险

- Runtime Adapter invocation、结果归一、Git / CI / MCP / Human Approval 真实执行器、Workbench 真实执行输入和 record 级 trace correlation 已形成统一事实链。
- Workbench 已进入可操作阶段，Contract Editor、Stage Graph、Recovery replay/rollback 动作详情、Recovery approval、Evidence / Trace 页面内点击加载详情、Event Detail、Trace 图谱、Trace 图谱节点联动、Trace 图谱视图控制、Recovery action 图谱节点、Instance 冻结摘要、adapter result normalized detail 和中文主文案已接入；后续重点是 Governance / Audit 视图和 Context Lifecycle 展示。
- Trace 已支持 ccrt JSON/JSONL 导入、SQLite / REST 拉取、Workbench 详情关联和 record 级调用定位。
- Package Registry 已补签名、直接依赖解析、递归依赖图、循环依赖检测、dependency graph policy validation、promote、多级 scope resolution、install event ledger 和 audit anchor；仍需远端 append-only provider 与 Governance / Audit 视图。
- 当前本地文件事实链具备 tamper-evident 能力，不等同于 tamper-proof 存储。
