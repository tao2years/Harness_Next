# Harness_Next 项目记忆

## 最新记忆：验证策略收敛

更新时间：2026-06-15

用户明确要求不要每一步都跑测试，也不要把 dogfood 当作每个小步骤后的机械动作。后续验证策略按大粒度阶段执行：

- 中间小步骤不跑 dogfood，不跑全量测试，也不因为每个文档同步或小修重复验证。
- 只有完成一个大粒度阶段 checkpoint 时，才统一跑该阶段需要的验证。
- dogfood 只用于成品级验收、外部项目端到端闭环或用户明确要求，不作为日常小改后的默认动作。
- Runtime / adapter / scheduler / recovery 等核心改动先完成实现和记录，阶段收口时再集中跑定向测试或全量测试。
- 提交前不机械追加验证命令；是否验证由当前阶段风险和交付边界决定。

## 最新记忆：Workbench Task DAG Readiness

更新时间：2026-06-15

Workbench Lifecycle Detail 已经展示 Task DAG readiness。

追踪文档：

```text
docs/trace/2026-06-15-workbench-task-dag-readiness.md
```

当前事实：

- `runs[].task_graph` 暴露 task DAG 运行态。
- `buildLifecycleDetail()` 返回 `task_graph`。
- `task_graph` 合并 PackageLock task DAG、最新 stage execution、task queue 和 task lease。
- Lifecycle Detail 展示 `Task DAG Readiness`。
- task 节点可显示 constraint / acceptance 失败原因。

当前仍待深化：

- Task graph 与 trace graph / evidence / event detail 的节点联动。
- constraint / acceptance 失败后的恢复或补证据操作入口。
- per-stage / per-capability 的细粒度并发预算。

## 最新记忆：Task Scheduler Parallel Ready Budget

更新时间：2026-06-15

Task Scheduler 已经支持同一 DAG 层多个 ready task 的预算化续队。

追踪文档：

```text
docs/trace/2026-06-15-task-scheduler-parallel-ready-budget.md
```

当前事实：

- `next_action.task_id` 保持兼容，仍指向第一个 ready task。
- `next_action.task_ids` 表示当前全部 ready task。
- `enqueueNextTaskFromProjection()` 可以批量续队 ready task。
- Scheduler 根据 `maxJobsPerRun` 的剩余预算决定本 tick 可继续消费多少 task。
- 分叉 DAG `prepare -> lint/unit -> package` 已有回归测试覆盖。

当前仍待深化：

- Workbench 展示 Task graph / DAG readiness。
- Task Runtime UI 展示 constraint / acceptance 失败细节。
- per-stage / per-capability 的细粒度并发预算。

## 最新记忆：Workbench Task Runtime Detail

更新时间：2026-06-15

Lifecycle Detail 已经可以展示 Task Runtime 下钻信息。

追踪文档：

```text
docs/trace/2026-06-15-workbench-task-runtime-detail.md
```

当前事实：

- `buildLifecycleDetail()` 返回 `task_runtime`。
- `task_runtime` 读取当前 Run 的 task queue 与 task lease。
- Lifecycle Detail 展示 `Task Runtime` 小节。
- 详情页可以逐条查看 queue job 的状态、worker、reason、conflicting lease。
- 详情页可以逐条查看 lease 的状态、worker、expires、released 或 expired。

当前仍待深化：

- 复杂 DAG 下并行 ready task 的预算分配策略。
- Task graph / DAG readiness 可视化下钻。
- constraint / acceptance 失败细节继续进入 Task Runtime UI。

## 最新记忆：Workbench Task Scheduler Governance

更新时间：2026-06-15

Task Scheduler / Task Worker 的治理事实已经进入 Workbench。

追踪文档：
```text
docs/trace/2026-06-15-workbench-task-scheduler-governance.md
```

当前事实：
- `runs[].task_runtime` 暴露 task queue / lease 摘要。
- `governance.audit.latest_report.task_scheduler` 暴露正式审计报告中的 scheduler / daemon 事实。
- `governance.audit.latest_report.task_runtime_runs[]` 暴露正式审计报告中的 run task runtime 摘要。
- Run 列表显示 Task Queue、Task Lease、conflicts、expired、skipped。
- Governance Audit 面板显示 `Task Scheduler Governance` 卡片和 task 相关 findings。

当前仍待深化：
- Run 详情页可以继续增加 task queue / lease 逐条展开视图。
- 复杂 DAG 需要继续设计并行 ready task 的预算分配策略。

## 最新记忆：Task Scheduler Governance Audit

更新时间：2026-06-15

Task Scheduler / Task Worker 的失败与冲突事实已经进入 Governance Audit。

追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-governance-audit.md
```

当前事实：
- Governance Audit 报告新增 `task_scheduler`。
- Run 审计新增 `runs[].task_runtime`。
- Coverage 覆盖 stale task failure、daemon failed、lease conflict、expired lease、duplicate skip。
- Findings 覆盖 `task_scheduler_daemon_failed`、`task_scheduler_stale_job_failed`、`task_worker_lease_conflict`、`task_lease_expired`、`task_duplicate_completed_skipped`。
- 计数对文件事实与事件事实取最大值，避免同一事实重复计算。

当前仍待深化：
- Run 详情页可以继续增加 task queue / lease 逐条展开视图。
- 复杂 DAG 需要继续设计并行 ready task 的预算分配策略。

## 最新记忆：Task Scheduler 同 Tick 连续消费

更新时间：2026-06-15

Task Scheduler 已经支持在同一个 tick 内按 `maxJobsPerRun` 预算连续消费自动续队任务。

追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-same-tick-drain.md
```

当前事实：
- `runTaskScheduler()` 会在每个 eligible run 内循环读取 pending task job。
- worker 产生 `execution.status = task_completed` 后，scheduler 才会根据 `next-action.json` 自动续队。
- 自动续队的新 task job 可以在同一 tick 内继续被消费。
- blocked / skipped / idle worker 不会触发自动续队，避免 stale projection 造成重复入队。
- Scheduler record 新增 `results[].auto_enqueues[]`，并保留 `results[].auto_enqueue` 兼容字段。
- 当前测试证明 `prepare -> verify` 可在 `maxJobsPerRun = 2` 的单 tick 内完成。

当前仍待深化：
- Workbench 可见面已在 `docs/trace/2026-06-15-workbench-task-scheduler-governance.md` 落地。
- Run 详情页可以继续增加 task queue / lease 逐条展开视图。
- 复杂 DAG 需要继续设计并行 ready task 的预算分配策略。

## 最新记忆：Task 并发 Lease 冲突控制

更新时间：2026-06-15

Task Worker 已经用 task lease 保护同一 task 的并发执行。

追踪文档：
```text
docs/trace/2026-06-15-task-concurrency-lease-guard.md
```

当前事实：
- `runTaskWorker()` 执行 pending job 前会检查同 `stage_id + task_id` active lease。
- 未过期 active lease 会阻止第二个 worker 执行，job 标记为 `blocked`。
- 冲突阻断写入 `task.worker.blocked`。
- 过期 active lease 会被标记为 `expired`，写入 `task.lease_expired`。
- 已完成 task 被重复 queue 时，job 标记为 `skipped`，写入 `task.worker.skipped`。
- 完成态判断复用同 stage 最新 execution record。

当前仍待深化：
- Workbench 可见面已在 `docs/trace/2026-06-15-workbench-task-scheduler-governance.md` 落地。
- Run 详情页可以继续增加 task queue / lease 逐条展开视图。
- 复杂 DAG 需要继续设计并行 ready task 的预算分配策略。

## 最新记忆：Task Scheduler Daemon 云端配置来源

更新时间：2026-06-15

Task Scheduler Daemon 已经接入云端配置来源，并进入 Workbench snapshot。

追踪文档：
```text
docs/trace/2026-06-15-task-scheduler-daemon-cloud-config.md
```

当前事实：
- Runtime API 新增 `runTaskSchedulerDaemon()`。
- CLI 新增 `run task-scheduler-daemon`。
- ProjectProfile 新增 `default_task_scheduler_daemon`。
- RunRequest 新增 `execution.task_scheduler_daemon`。
- 默认 RunRequest 会从 ProjectProfile 推导 task scheduler daemon 配置。
- daemon 启动时按内置默认、ProjectProfile、RunRequest 草稿、显式参数的顺序解析配置。
- `enabled:false` 会写入 disabled daemon session，不抢 lock。
- daemon session 记录最终生效参数和 `config_source`。
- Workbench snapshot 暴露 `task_scheduler.latest`、`task_scheduler.daemon`、`task_scheduler.daemon_lock` 和 `task_scheduler.event_log`。

当前仍待深化：
- Workbench 可见面已在 `docs/trace/2026-06-15-workbench-task-scheduler-governance.md` 落地。
- Run 详情页可以继续增加 task queue / lease 逐条展开视图。
- 更复杂 DAG 需要继续设计并行 ready task 的预算分配策略。

## 最新记忆：Auto Driver Daemon 云端配置来源

更新时间：2026-06-15

Auto Driver Scheduler Daemon 的托管参数已经接入云端配置来源。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-daemon-cloud-config.md
```

当前事实：
- ProjectProfile 新增 `default_auto_driver_daemon`。
- RunRequest 新增 `execution.auto_driver_daemon`。
- 默认 RunRequest 会从 ProjectProfile 推导 daemon 配置。
- Runtime daemon 启动时按内置默认、ProjectProfile、RunRequest 草稿、显式参数的顺序解析配置。
- `enabled:false` 会写入 disabled daemon session，不抢 lock。
- daemon session 记录最终生效参数和 `config_source`。
- Workbench snapshot 暴露 daemon 参数与来源。

当前仍待深化：
- `codeagentcli.execute` adapter 需要真实外部项目 dogfood。
- 默认策略集解析来源展示需要继续细化。

## 最新记忆：Lifecycle Recovery Governance Audit

更新时间：2026-06-15

Lifecycle Recovery phase 已经进入 Governance Audit 正式覆盖。

追踪文档：
```text
docs/trace/2026-06-15-lifecycle-recovery-governance-audit.md
```

当前事实：
- Governance Audit Report 输出 `lifecycle_recoveries`。
- Coverage 统计 lifecycle recovery 数量、phase 数量、needs recovery、in progress、completed、latest execution、recommended action、failed phase 和 waiting phase。
- Finding 覆盖 lifecycle event log invalid、needs recovery、manual required、approval required、partial execution。
- Workbench Governance Audit 面板展示 `Lifecycle Recovery Governance`。
- Workbench snapshot 的 latest report 摘要带出 lifecycle recovery records。

当前仍待深化：
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- `codeagentcli.execute` adapter 需要真实外部项目 dogfood。
- 默认策略集解析来源展示需要继续细化。

## 最新记忆：Workbench Approval Signal Autofill

更新时间：2026-06-15

Workbench 已经能从运行事实自动加载最新待审批信号。

追踪文档：
```text
docs/trace/2026-06-15-workbench-approval-signal-autofill.md
```

当前事实：
- Workbench snapshot 顶层新增 `approvals`。
- 每个 run summary 新增 approval 统计、`records` 和 `latest_pending`。
- approval 来源可区分 `stage_execution`、`auto_driver` 和 `recovery`。
- `approval-decision-form` 会自动填入最新 pending approval 的 `run_id` 与 `approval_id`。
- Runtime run status 的 pending approval 统计已修正为读取 `pending`。

当前仍待深化：
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- `codeagentcli.execute` adapter 需要真实外部项目 dogfood。

## 最新记忆：Auto Driver Scheduler Daemon

更新时间：2026-06-15

Auto Driver scheduler 已经从单次 tick 推进为可托管的调度守护循环。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-scheduler-daemon.md
```

当前事实：
- `runAutoDriverSchedulerDaemon()` 会获取 `.harness/scheduler/auto-driver/daemon/lock.json`。
- daemon 会按 `interval_ms` 循环调用 `runAutoDriverScheduler()`。
- 支持 `max_ticks`，云端定时任务可以用 `max_ticks = 1` 执行单次托管 tick。
- 未过期 active lock 会拒绝新 daemon，避免重复消费 queue。
- daemon session 写入 `.harness/scheduler/auto-driver/daemon/sessions/{daemon_id}.json` 与 `latest.json`。
- Scheduler event ledger 会写入 daemon lock、start、tick completed 和 stopped 事件。
- Workbench snapshot 暴露 `auto_driver_scheduler.daemon` 与 `auto_driver_scheduler.daemon_lock`。
- Workbench Run 列表展示 daemon 状态与 tick 数。

当前仍待深化：
- Workbench Approval Signal Autofill 已在后续增量落地。
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Auto Driver Daemon 云端配置来源已在后续增量落地。

## 最新记忆：Lifecycle Recover Runtime API

更新时间：2026-06-15

Lifecycle Recovery 已经从 phase 级观察推进为可规划、可执行、可追踪的 Runtime API。

追踪文档：
```text
docs/trace/2026-06-15-lifecycle-recover-runtime-api.md
```

当前事实：
- `recoverLifecycleRun()` 会读取 lifecycle 记录并分析对应 run 的恢复状态。
- CLI 已有 `lifecycle recover`，支持 `--lifecycle-id`、`--execute`、`--no-retry-stale` 和 `--actor`。
- Workbench 已有 `POST /api/lifecycle/recover`。
- Workbench Lifecycle Detail 已有 `规划恢复` 和 `执行恢复` 操作。
- 恢复记录写入 `.harness/lifecycle/{lifecycle_id}/recovery/{recovery_id}.json` 与 `latest.json`。
- `lifecycle.json` 会写入 `latest_recovery`。
- Lifecycle event ledger 会写入 `lifecycle.recovery_started`、`lifecycle.recovery_action_completed` 和 `lifecycle.recovery_completed`。
- 恢复动作已覆盖 Auto Driver stale failure retry、scheduler tick、run recovery plan 执行和 pending approval resume。

当前仍待深化：
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Workbench Approval Signal Autofill 已在后续增量落地。
- Lifecycle Recovery Governance Audit 已在后续增量落地。

## 最新记忆：Lifecycle Recovery Phase View

更新时间：2026-06-15

Lifecycle Detail 已经具备 phase 级恢复汇总。

追踪文档：
```text
docs/trace/2026-06-15-lifecycle-recovery-view.md
```

当前事实：
- `buildLifecycleDetail()` 返回 `lifecycle_recovery`。
- `lifecycle_recovery.phases[]` 覆盖 `run`、`auto_driver_queue`、`auto_driver_scheduler`、`recovery`。
- Auto Driver queue phase 汇总 pending / running / failed、heartbeat、requeue、stale failure 和 latest lease。
- Auto Driver scheduler phase 汇总 latest scheduler tick 和当前 run 的 scheduler result。
- Recovery phase 汇总 recovery plan、failure code、actions 和 executions。
- `lifecycle_recovery.status` 可以汇总为 `completed`、`in_progress`、`needs_recovery` 或 `observed`。
- `lifecycle_recovery.recommended_actions[]` 会给出 `review_auto_driver_stale_failure`、`run_auto_driver_scheduler`、`review_recovery_plan`、`resolve_pending_approval` 等建议动作。
- Workbench Lifecycle Detail 已展示 `Lifecycle Recovery` 小节。

当前仍待深化：
- Lifecycle recover Runtime API 已在后续增量落地，后续深化后台托管、审批联动和治理审计。
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Workbench 可以增加 phase drilldown。

## 最新记忆：Auto Driver Scheduler / Heartbeat / Stale Retry

更新时间：2026-06-15

Auto Driver 已经具备 scheduler tick、worker heartbeat、stale retry 和 stale failure 事实链。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-scheduler-heartbeat.md
```

当前事实：
- `runAutoDriverScheduler()` 会扫描 `.harness/runs/*/executions/auto/queue/*.json`。
- Scheduler tick 写入 `.harness/scheduler/auto-driver/{scheduler_id}.json`、`latest.json` 和 hash-chained `events.jsonl`。
- Scheduler 全局事件为 `auto_driver.scheduler.tick_started` 和 `auto_driver.scheduler.tick_completed`。
- `recordAutoDriverWorkerHeartbeat()` 会更新 running job 的 `heartbeat_at`、`heartbeat_by` 和 `heartbeat_count`。
- Worker 领取 job 时会写入 `attempt_count` 和首次 `heartbeat_at`。
- stale running job 未超过 `retry_limit` 时重新排队，并写入 `run.auto_driver.scheduler_requeued`。
- stale running job 达到 `retry_limit` 时进入 failed，并写入 `run.auto_driver.scheduler_failed_stale_job`。
- CLI 已有 `run auto-driver-scheduler` 和 `run auto-driver-heartbeat`。
- Workbench snapshot 暴露 `auto_driver_scheduler.latest`、scheduler event log 和 queue heartbeat 字段。

当前仍待深化：
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle phase 级恢复视图已在后续增量落地。
- Workbench 可以继续扩展 Scheduler Console。

## 最新记忆：Auto Driver Queue / Worker / Lease Renewal

更新时间：2026-06-15

Auto Driver 已经具备 queue、worker、lease renewal 和 active lease 抢占保护事实链。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-worker-lease-renewal.md
```

当前事实：
- `enqueueRunAutoDriver()` 写入 `executions/auto/queue/{job_id}.json`。
- `runAutoDriverWorker()` 会领取 pending job，执行 `executeRunAutoDriver()` 或 `resumeRunAutoDriver()`，并写入 completed / failed 结果。
- `renewRunAutoDriverLease()` 可以续约 active lease，并记录 `renewed_by`、`renewed_at` 和新的 `expires_at`。
- Auto Driver 启动前会拒绝覆盖未过期 active lease。
- 已过期 active lease 会被标记为 `expired`，并写入 `run.auto_driver.lease_expired`。
- CLI 已有 `run queue-auto-driver`、`run auto-driver-worker`、`run renew-auto-driver-lease`。
- Workbench 已有对应 API 和 `Queue Auto Driver`、`Run Auto Worker`、`Renew Auto Lease` 操作。
- Workbench snapshot 暴露 `auto_driver.queue_count`、`auto_driver.pending_queue_count` 和最近 queue jobs。

当前仍待深化：
- scheduler tick、跨 run 扫描、worker 心跳、stale retry 和 stale failure 已在后续增量落地。
- Lifecycle 需要纳入 Auto Driver queue / worker / lease renewal / lease expired 状态。
- `codeagentcli.execute` adapter 需要在外部项目 dogfood 中验证长任务真实执行链路。

## 最新记忆：Auto Driver Lease / Resume

更新时间：2026-06-15

Auto Driver 已经具备 lease、pause 和 resume 事实链。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-lease-resume.md
```

当前事实：
- Auto Driver 启动时创建 `executions/auto/leases/{lease_id}.json`。
- `executions/auto/leases/latest.json` 指向当前 lease 状态。
- 遇到 `approval_required` 或 blocked stage 时，driver record 和 lease 会进入 `paused`。
- 审批通过后，`resumeRunAutoDriver()` 会读取 paused lease，先 resume 当前 stage execution，再继续自动推进。
- 完成后 lease 变为 `released`。
- CLI 已有 `run auto-driver` 和 `run resume-auto-driver`。
- Workbench 已有 `POST /api/runs/resume-auto-driver` 和 `Resume Auto Driver`。
- Workbench snapshot 暴露 `auto_driver.latest_lease` 和最近 driver records。

当前仍待深化：
- 队列 worker、lease 续约和 active lease 抢占保护已在后续增量落地。
- Lifecycle 需要纳入 Auto Driver lease / pause / resume 状态。

## 最新记忆：Hook Gateway Approval Wait / Resume

更新时间：2026-06-15

Runtime 内部 Hook Gateway 的 `require_approval` 已经从普通阻断中分离出来。

追踪文档：
```text
docs/trace/2026-06-15-hook-gateway-approval-wait-resume.md
```

当前事实：
- Runtime 内部 `before_capability` 遇到 `require_approval` 时返回 `approval_required`。
- Runtime 内部 `require_approval` 不再写入 `hook.gateway.blocked`。
- `recordAdapterInvocation()` 继续生成 `approval.requested` 和 pending approval 文件。
- 审批通过后，`resumeCurrentStageExecution()` 可以继续执行 adapter 并完成 stage。
- CodeAgentCLI host hook deny 行为保持不变。

当前仍待深化：
- Auto Driver approval wait 后的 lease 与 resume 已在后续增量落地。
- Lifecycle 需要汇总 phase 级 approval wait / resume 状态。
- Workbench 可以把 stage execution 中的 approval signal 自动带入 Approval Decision 表单。

## 最新记忆：Stage Executor Resume

更新时间：2026-06-15

Runtime Stage Executor 已经具备 blocked validation 恢复闭环。

追踪文档：
```text
docs/trace/2026-06-15-stage-executor-resume.md
```

当前事实：
- `executeCurrentStage()` 会写入 stage execution 最新指针。
- `resumeCurrentStageExecution()` 可以读取 latest 或指定 execution id 作为恢复来源。
- `run resume-stage` 已进入 CLI。
- Workbench 已新增 `POST /api/runs/resume-stage` 和 `Resume Stage` 操作。
- Resume 会合并上次输入和新输入。
- 已成功产生 evidence / invocation 的 capability 会标记为 `reused`，避免重复执行。
- 已验证 blocked validation -> 补 evidence -> resume -> completed 的链路。

当前仍待深化：
- 内部 Hook Gateway 对 `require_approval` 的 wait / resume 语义已在后续增量落地。
- Auto Driver 需要后台队列、租约、暂停和自动 resume。
- Lifecycle 需要 phase 级 resume / recover。

## 最新记忆：Cloud Config Center 与治理审计联动

更新时间：2026-06-15

Cloud Config Center 已经与 Governance Audit Report Detail 建立联动。

追踪文档：
```text
docs/trace/2026-06-15-cloud-config-governance-linkage.md
```

当前事实：
- Workbench latest report 摘要带出 `cloud_configs.default_policy_sets`。
- ProjectProfile 配置条目展示默认策略集总数、已解析数和未解析数。
- ProjectProfile 配置条目展示 resolved / unresolved policy set ids。
- Cloud Config 条目会展示对应 `cloud_config.*` finding。
- 在 Cloud Config Center 点击 finding 节点会打开 Governance Audit Report Detail。

当前仍待深化：
- 默认策略集解析来源需要更细的来源标签。
- Cloud Config Center 仍可继续增强为字段级 schema / governance 双重定位。

## 最新记忆：ProjectProfile 默认策略集治理审查

更新时间：2026-06-15

`ProjectProfile.default_policy_set_ids` 已经进入 Governance Audit Report 和发布前治理门禁。

追踪文档：
```text
docs/trace/2026-06-15-project-profile-default-policy-sets.md
```

当前事实：
- Governance Audit Report 输出 `cloud_configs.default_policy_sets`。
- 只审查已保存的 ProjectProfile 草稿，不审查内置默认样例。
- 默认策略集可解析到 active Formalized Evolution policy。
- 默认策略集也兼容解析到 registry package policy snapshot。
- 未解析策略集生成 `project_profile_default_policy_set_unresolved` error finding。
- Coverage 暴露默认策略集总数、已解析数和未解析数。
- Workbench `Cloud Config Governance` 卡片展示默认策略集解析覆盖度。

当前仍待深化：
- Cloud Config Center 到 Governance finding 的点击跳转已完成。
- ProjectProfile 条目已展示默认策略集 resolved / unresolved，解析来源仍需更细标签。
- 默认策略集解析结果与 Runtime policy decision 的更细粒度解释。

## 最新记忆：Workbench 云端配置治理面板

更新时间：2026-06-15

Workbench Governance Audit 面板已经展示 Cloud Config 治理结果。

追踪文档：
```text
docs/trace/2026-06-15-workbench-cloud-config-governance-panel.md
```

当前事实：
- `readLatestGovernanceAuditReport()` 会从完整 Governance Audit Report 中补齐轻量 findings。
- `renderGovernanceAudit()` 已新增 `Cloud Config Governance` 卡片。
- 卡片展示 Cloud Config 总数、有效数、无效数、默认数、草稿数和事件数。
- 卡片会筛选 `cloud_config.*` finding 并展示错误原因。
- Workbench 测试已覆盖渲染入口、coverage 和 finding subject。

当前仍待深化：
- Cloud Config Center 到对应 Governance finding 的点击跳转已完成。
- ProjectProfile `default_policy_set_ids` 已进入正式策略集审查。
- 外部项目 dogfood 中验证云端配置审计视图的真实可读性。

## 最新记忆：云端配置校验进入治理审查

更新时间：2026-06-15

Cloud config schema validation 已接入 Governance Audit Report 和发布前治理审查。

追踪文档：

```text
docs/trace/2026-06-15-cloud-config-governance-findings.md
```

当前事实：

- `generateGovernanceAuditReport()` 会写入 `report.cloud_configs`。
- Coverage 新增 `cloud_config_count`、`cloud_config_valid_count`、`cloud_config_invalid_count`、`cloud_config_draft_count`、`cloud_config_default_count`、`cloud_config_event_count`。
- schema invalid 生成 `cloud_config_schema_invalid` error finding。
- cloud config event log invalid 生成 `cloud_config_event_log_invalid` critical finding。
- 发布前审查通过 latest Governance Audit Report 消费 cloud config finding，并可阻断 Package 发布。

当前仍待深化：

- Workbench Governance Audit 面板已经展示 Cloud Config coverage。
- 配置中心 UI 跳转对应 Governance finding 已完成。
- ProjectProfile `default_policy_set_ids` 接入正式策略集审查。

## 最新记忆：云端 ProjectProfile 默认值推导

更新时间：2026-06-15

配置中心保存的 `ProjectProfile` 已经进入默认值推导链路，项目级 runtime、trace、target path 和 owner 会影响未保存的 HarnessSpec、InstanceConfig、RunRequest 默认草稿。

追踪文档：

```text
docs/trace/2026-06-15-cloud-project-profile-defaults.md
```

当前映射：

- `default_runtime.adapter_id` -> 默认 capability `{adapter_id}.execute`、HarnessSpec capability binding、InstanceConfig adapter binding。
- `default_trace` -> HarnessSpec trace、RunRequest trace。
- `workspace.default_target_paths[]` -> InstanceConfig target paths。
- `team.owners[]` -> InstanceConfig actors。
- 已保存 HarnessSpec `package_id/version` -> RunRequest `spec_ref`。

当前边界：

- 只影响未保存的默认草稿，不覆盖用户已经保存的草稿。
- 无效 ProjectProfile / HarnessSpec 草稿不会参与默认值推导。
- `default_policy_set_ids` 仍需接入发布前治理审查和 Governance Audit Report。

## 最新记忆：云端 RunRequest 草稿启动 Run

更新时间：2026-06-15

配置中心保存的 `RunRequest` 草稿已经可以进入 Run 启动链路、写入 Runtime run facts，驱动 Stage Executor，并在 automatic 模式下触发 Runtime 自动执行：

```text
docs/trace/2026-06-15-cloud-run-request-to-run.md
```

已接入：

- `POST /api/runs/start`

调用方式：

```json
{
  "run_request_source": "cloud_config"
}
```

当前已使用字段：

- `request`
- `instance_ref`
- `spec_ref`
- `inputs`
- `execution`
- `trace`

运行事实落点：

```text
.harness/runs/{run_id}/run.request.json
run.request.captured
```

Stage Executor 行为：

- 未显式传入 stage inputs 时，使用 `RunRequest.inputs`。
- 显式传入 stage inputs 时，同名顶层 key 覆盖 `RunRequest.inputs`。
- 未显式传入 `autoAdvance` 时，使用 `RunRequest.execution.auto_advance`。
- Stage execution record 写入 `input_source`。

Auto Driver：

- Runtime 导出 `executeRunAutoDriver()`。
- `execution.mode: automatic` 且 `auto_advance: true` 时，Workbench Run start 会触发自动执行。
- Auto Driver 写入 `run.auto_driver.started` / `run.auto_driver.completed`。
- Auto Driver 记录写入 `.harness/runs/{run_id}/executions/auto/{driver_id}.json`。

当前最高优先级：

1. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
2. 将 schema validation finding 纳入发布前治理审查。
3. Stage executor resume / recover。
4. Auto Driver Daemon 云端配置来源已在后续增量落地。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：云端 InstanceConfig 草稿进入 Instance Wizard

更新时间：2026-06-15

配置中心保存的 `InstanceConfig` 草稿已经可以进入实例化链路：

```text
docs/trace/2026-06-15-cloud-instance-config-to-instance.md
```

已接入：

- `POST /api/instances/wizard`
- `POST /api/packages/install`

调用方式：

```json
{
  "instance_config_source": "cloud_config"
}
```

注意字段映射：

- 云端契约字段：`repo_set[].path`
- Runtime 内部字段：`repo_set[].root`

当前最高优先级：

1. 配置中心 RunRequest 已在后续增量接入 Run 启动。
2. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：云端 HarnessSpec 草稿进入 Runtime 主链路

更新时间：2026-06-15

配置中心保存的 `HarnessSpec` 草稿已经可以进入 Runtime 主链路：

```text
docs/trace/2026-06-15-cloud-harness-spec-to-runtime.md
```

已接入：

- `POST /api/packages/publish`
- `POST /api/lifecycle/start`
- `POST /api/templates/create`

调用方式：

```json
{
  "spec_source": "cloud_config"
}
```

当前最高优先级：

1. 配置中心 InstanceConfig 已在后续增量接入 Instance Wizard。
2. 用配置中心 RunRequest 驱动 lifecycle / run 启动。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：Workbench 云端配置契约中心

更新时间：2026-06-15

Workbench 已经接入云端配置契约中心：

```text
src/runtime/cloud-config.mjs
docs/trace/2026-06-15-workbench-cloud-config-center.md
```

当前可编辑并可按 schema 校验的用户配置：

- `ProjectProfile`
- `HarnessSpec`
- `InstanceConfig`
- `RunRequest`

Workbench snapshot 字段：

```text
cloud_configs
```

Workbench API：

```text
GET  /api/cloud-config
POST /api/cloud-config/save
```

草稿和事件账本：

```text
.harness/cloud-config/
.harness/cloud-config/events.jsonl
```

当前最高优先级：

1. 配置中心 HarnessSpec 已在后续增量接入 compile / publish / lifecycle。
2. 用配置中心 InstanceConfig 驱动 Instance Wizard。
3. 用配置中心 RunRequest 驱动 lifecycle / run 启动。
4. Stage executor resume / recover。
5. Lifecycle recover Runtime API 已在后续增量落地。
6. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：云端配置 JSON Schema

更新时间：2026-06-15

云端用户配置契约已经有机器可校验 schema：

```text
schemas/cloud-config/project-profile.schema.json
schemas/cloud-config/harness-spec.schema.json
schemas/cloud-config/instance-config.schema.json
schemas/cloud-config/run-request.schema.json
```

验证测试：

```text
test/cloud-config-schema.test.mjs
```

关键约束：

- `ProjectProfile.default_runtime.command` 固定为 `codeagentcli`。
- HarnessSpec 覆盖 stage、transition、gate、capability binding、policy、context、trace、evolution。
- InstanceConfig 覆盖 repo、target paths、permissions、adapter bindings、secret profile、delivery settings。
- RunRequest 覆盖 request、spec ref、instance ref、inputs、execution、trace。

当前最高优先级：

1. Workbench 配置面已在后续增量接入云端配置 schema。
2. Stage executor resume / recover。
3. Lifecycle recover Runtime API 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：云端用户配置契约

更新时间：2026-06-15

云端产品对接的用户配置边界已整理为正式契约：

```text
docs/design/cloud-config-contract.md
```

配置分层：

- `ProjectProfile`：项目、团队、仓库、默认 runtime / trace / policy。
- `HarnessSpec`：用户核心编排意图，包含 stage、transition、gate、capability binding、policy、context、trace、evolution。
- `InstanceConfig`：实例化边界，包含 repo、target paths、actors、permissions、adapter bindings、secret profile、delivery settings。
- `RunRequest`：单次运行输入，包含 request、spec ref、instance ref、inputs、execution 与 trace。
- `PackageLock`、`InstanceLock`、Run facts 是生成产物和运行事实，用户不直接修改。

当前最高优先级：

1. 云端配置 JSON Schema 已在后续增量落地。
2. 将 Workbench 配置面与 HarnessSpec / InstanceConfig 字段对齐。
3. Stage executor resume / recover。
4. Lifecycle recover Runtime API 已在后续增量落地。
5. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：Stage Executor 内部 Hook Gateway Slots

更新时间：2026-06-15

Runtime Stage Executor 的内部 Hook Gateway slots 已经接入：

- `before_stage` 在 stage 执行前进入 Hook Gateway。
- `before_capability` 在 adapter 调用前进入 Hook Gateway。
- `after_capability` 在 adapter 返回后进入 Hook Gateway。
- `after_stage` 在 validation / advance 后进入 Hook Gateway。
- 内部 hook 使用 `provider: runtime`，复用 `recordHookGatewayEvent()`。
- `after_stage` 显式传入原始 `stageId`，避免 advance 后归属错误。
- stage execution record 新增 `hooks` 摘要。
- `before_capability` policy deny 会阻断真实 adapter 执行，不产生 `adapter_result` evidence。

追踪文档：

```text
docs/trace/2026-06-15-stage-executor-hook-gateway-slots.md
```

当前最高优先级：

1. Stage executor resume / recover。
2. Lifecycle recover Runtime API 已在后续增量落地。
3. Hook Gateway blocked 对 CodeAgentCLI host 的同步阻断回传协议深化。
4. Hook Gateway 与 trace provider / Governance Audit Report 的正式关联。
5. `codeagentcli.execute` adapter 与外部项目真实 dogfood。

## 最新记忆：Hook Gateway Runtime

更新时间：2026-06-15

Hook Gateway 首层 Runtime 入口已经落地：

- Runtime 入口为 `recordHookGatewayEvent()`。
- CodeAgentCLI hook bridge 现在调用 Runtime Hook Gateway。
- Gateway 记录路径为 `.harness/runs/{run_id}/hooks/gateway/{hook_event_id}.json`。
- Gateway 会写入 `hook.gateway.received`。
- policy deny 时会写入 `hook.gateway.blocked` 与 `run.blocked`。
- Gateway 会继续写入 normalized host event。
- Gateway 会生成 `hook_gateway` evidence。
- Workbench run snapshot 暴露 `hook_gateway` 摘要。
- Workbench governance coverage 暴露 `hook_gateway_record_count` 与 `hook_gateway_blocked_count`。
- Workbench Run 列表和 Governance Audit 区已展示 Hook Gateway 摘要。

当前最高优先级：
1. Stage executor 内部 slots 已接入，继续深化 host 同步阻断回传。
2. Stage executor resume / recover。
3. Lifecycle recover Runtime API 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 `codeagentcli --plugin-dir` dogfood。

## 最新记忆：Runtime Stage Executor

更新时间：2026-06-15

Runtime Stage Executor 已经落地：

- Runtime 入口为 `executeCurrentStage()`。
- CLI 入口为 `run execute-stage`。
- Workbench API 为 `POST /api/runs/execute-stage`。
- Workbench Run 操作区有 Execute Stage 入口。
- 执行器读取当前 stage 的 capability refs，再从 `capability_plan` 找到 adapter operation。
- 执行器复用 `recordAdapterInvocation()`，因此继承 policy、Instance boundary、approval、adapter executor、adapter_result evidence 和 event chain。
- 执行事实写入 `.harness/runs/{run_id}/executions/stages/{execution_id}.json`。
- 事件链新增 `stage.execution.started` 和 `stage.execution.completed`。
- 默认执行后自动 validation，validation pass 后自动 advance。
- 当前已用真实 `ci.run_check` adapter executor 覆盖测试。

当前最高优先级：
1. Hook Gateway 内部 stage / capability slots 已在后续增量落地。
2. Stage executor resume / recover。
3. Lifecycle recover Runtime API 已在后续增量落地。
4. `codeagentcli.execute` adapter 与外部项目真实 `codeagentcli --plugin-dir` dogfood。

## 最新记忆：Lifecycle Detail 与完整需求审计

更新时间：2026-06-15

Lifecycle 已从启动入口扩展为主链路观察入口：

- Workbench model 入口为 `buildLifecycleDetail()`。
- Workbench API 为 `GET /api/lifecycle/detail?lifecycle_id={id}`。
- Workbench 页面中 Lifecycle 卡片可点击。
- 详情容器为 `#lifecycle-detail`。
- Detail 聚合 lifecycle events、run events、evidence、trace、context、recovery、evolution、audit findings。
- 详情中的 Evidence / Trace / Run Event / Audit finding 复用既有 drilldown。

完整需求当前审计已落地：

```text
docs/review/2026-06-15-full-requirements-current-audit.md
```

当前最高优先级：

1. Stage executor resume / recover。
2. Lifecycle recover Runtime API 已在后续增量落地。
3. Template evolution versioning。
4. Hook Gateway trace / report 深化。
5. 外部项目真实 `codeagentcli --plugin-dir` dogfood。

## 最新记忆：Lifecycle Orchestrator 成品链路入口

更新时间：2026-06-15

Lifecycle Orchestrator 已经成为成品系统主链路的一等入口：

- Runtime 入口为 `startLifecycleRun()`。
- CLI 入口为 `lifecycle start`。
- Workbench API 为 `POST /api/lifecycle/start`。
- Workbench 页面有 `Lifecycle Orchestrator` 面板。
- Lifecycle 目录为 `.harness/lifecycle/`。
- 单次生命周期记录为 `.harness/lifecycle/{lifecycle_id}/lifecycle.json`。
- 单次生命周期事件链为 `.harness/lifecycle/{lifecycle_id}/events.jsonl`。
- 最新生命周期指针为 `.harness/lifecycle/latest.json`。
- Run 反向引用为 `.harness/runs/{run_id}/lifecycle_ref.json`。
- 事件链包括 `lifecycle.started`、`lifecycle.package_compiled`、`lifecycle.package_published`、`lifecycle.instance_created`、`lifecycle.run_started`。
- 本机真实宿主命令继续使用 `codeagentcli`，不要再写旧短命令别名。

当前仍待深化：

- Lifecycle detail drilldown。
- Lifecycle recover Runtime API 已在后续增量落地。
- Lifecycle 与 Evidence / Recovery / Trace / Evolution 的汇总视图。
- 外部项目真实 dogfood。

## 最新记忆：正式化 Evolution 治理运行时接入

更新时间：2026-06-15

Formalized Evolution governance 已经进入审计与运行时约束：

- Governance Audit Report 新增 `formalized_evolution_governance`。
- Governance Audit coverage 新增 formalized rule / policy / template / policy rule 计数。
- Workbench snapshot 和 Governance Audit 面板可见 formalized Evolution governance。
- Workbench Trace Graph 新增 `formalized_evolution` 节点。
- Runtime policy decision 会加载 active formalized Evolution `policy_rules`。
- formalized policy rule 可以覆盖 package 默认 allow，并触发 `require_approval`。
- JWKS pin mismatch 类 policy draft 默认生成 `anchor_provider_key_refresh` 审批规则。

当前仍待深化：

- formalized template improvement 进入模板版本和发布链路。
- formalized governance provenance 强审计。
- Lifecycle Orchestrator 串起完整成品链路。

## 最新记忆：Evolution Draft Formalization

更新时间：2026-06-15

Evolution draft 已经支持 formalization review / apply：

- Runtime 入口为 `reviewEvolutionDraft()`。
- Runtime 入口为 `applyEvolutionDraft()`。
- Workbench API 为 `POST /api/evolution/draft-review`。
- Workbench API 为 `POST /api/evolution/draft-apply`。
- Workbench Evolution 收件箱有草案评审和草案应用表单。
- `reviewEvolutionDraft()` 写入 `formalization.review.json`。
- `applyEvolutionDraft()` 要求 `formalization_gate.status = accepted`。
- apply 后写入 `formalization.applied.json`。
- apply 后回写 promotion record 的 `formalization_status`、`formalization_ref`、`formalized_at`、`formalized_target_path`。
- apply 后 Workbench snapshot 可以看到 formalization 状态。
- rules 落到 `.harness/rules/evolution/{rule_id}.json`。
- policies 落到 `.harness/rules/policy/evolution/{policy_id}.json`。
- templates 落到 `.harness/templates/evolution-improvements/{template_id}.json`。
- review / apply 事件进入 `.harness/evo/events.jsonl`。

当前仍待深化：

- Workbench 增加 draft detail / diff 预览。
- Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
- formalized policy / rule 纳入 Governance Audit coverage。

## 最新记忆：Evolution Promotion Drafts

更新时间：2026-06-15

Evolution promotion 已经支持受审查草案：

- `promoteEvolutionCandidate()` 支持 `rule_drafts`、`template_drafts`、`policy_drafts`。
- 旧 target `patterns` / `pitfalls` 保持兼容。
- 草案写入 `.harness/evo/drafts/{rules|templates|policies}/{candidate_id}/`。
- 每个草案目录包含 `proposal.md` 和 `draft.json`。
- promotion record 暴露 `draft_path` 和 `draft_kind`。
- Workbench snapshot 暴露 `evolution.rule_drafts`、`evolution.template_drafts`、`evolution.policy_drafts`。
- Workbench Evolution 列表显示 draft kind 和 draft path。
- `draft.json` 中有 `formalization_gate.status = pending`。
- 草案不会自动写入正式 `.harness/rules`，不会自动发布 template，也不会自动修改 package / organization policy。

当前仍待深化：

- 给 rule / template / policy draft 增加详情视图和 diff 预览。
- 增加 draft formalization review / apply 命令，把已批准草案转成正式治理变更。
- Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。

## 最新记忆：Governance Evolution Candidates

更新时间：2026-06-15

Governance Audit Report 中的连续治理失败已经可以进入 Evolution Inbox：

- Runtime 入口为 `extractGovernanceEvolutionCandidates()`。
- Workbench API 为 `POST /api/evolution/extract-governance`。
- Workbench Evolution 收件箱新增治理候选提取表单。
- 默认连续阈值为 `min_occurrences = 2`。
- 当前治理候选覆盖 receipt online verification failure、provider untrusted、anchor receipt invalid、JWKS pin mismatch、pin policy mismatch 和 X.509 certificate chain invalid。
- 候选类型为 `governance`，初始状态为 `proposed`。
- 候选 source 使用 `kind: governance_audit`，记录 report id、report hash、finding reason、finding scope 和 finding count。
- 候选保留 `finding_refs` 与 `recommendation`。
- 稳定 candidate id 由 report hash、reason、subject、scope 和 finding ids 生成。
- 重复提取不会重复创建 candidate，也不会重复写入 `.harness/evo/events.jsonl`。
- promotion Markdown 已兼容 Governance Audit 来源并记录 finding refs。
- 治理边界保持不变：candidate 必须 review 为 accepted 后才能 promotion，不会自动修改正式规则、模板、包或策略。

当前仍待深化：

- Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
- Evolution promotion 从 pitfalls/patterns 扩展到受审查的 rule、template、policy 草案。
- Workbench candidate 详情抽屉展示 finding refs、recommendation 和晋升影响面。

## 最新记忆：Governance Trace Graph

更新时间：2026-06-15

治理事实已经进入 Workbench Trace 图谱：

- Workbench snapshot 会额外生成 `graph_kind: governance` 的图谱。
- run 级 Trace 图谱保持原语义，不把全局治理事实归属到单个 run。
- 新增节点类型为 `governance`、`provider`、`provider_key`、`receipt_verification`、`x509_verification`、`pin_policy`、`provider_refresh`、`provider_recovery`、`audit_finding`。
- 新增边关系为 `governs_provider`、`provider_key`、`online_receipt_verification`、`x509_verification`、`pin_policy`、`provider_key_refresh`、`provider_refresh_recovery`、`audit_finding`。
- 图谱数据来自 provider trust、receipt verification、X.509 verification、pin policy、key refresh、refresh recovery 和 latest audit report finding。
- Workbench Trace 图谱过滤器已支持治理节点类型。
- 治理节点详情只展示摘要，不调用 run 级 detail API。
- Snapshot 和 ledger 继续不保存 provider 原始响应、JWKS query token、receipt verification URL query 或 raw trace body。

当前仍待深化：

- Evolution 从连续 receipt verification failure、provider trust failure、pin mismatch 和 inclusion proof failure 中生成治理候选。
- Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
- Context 聚焦 Trace Graph 与历史 Governance Audit Report 对比继续深化。

## 最新记忆：Receipt 在线重验与透明日志 Inclusion Proof

更新时间：2026-06-15

Receipt 在线重验已经进入 Runtime / CLI / Governance Audit / Workbench 闭环：

- Runtime 入口为 `verifyRemoteAnchorReceipt()`。
- CLI 入口为 `audit verify-receipt`。
- Workbench API 为 `POST /api/audit/receipt/verify`。
- Workbench Governance Audit 视图新增 `Receipt Online Verification`。
- 支持 `registry_audit_log` 与 `governance_audit_report`。
- 支持 `latest` 与显式 anchor id。
- 本地 anchor 中必须已有 `remote_receipt`。
- Runtime 会向 provider 查询 receipt，并自动带上 `receipt_id`、`anchor_id`、`anchor_hash`。
- Runtime 会比对在线 receipt 与本地 receipt 的核心字段和 signature 摘要。
- Runtime 会复用 provider trust 验签链路重新验证在线 receipt。
- Runtime 会校验透明日志 inclusion proof。
- verification event 写入 `.harness/governance/anchor-receipt-verifications.jsonl`。
- Governance Audit Report 暴露 `anchor_receipt_verifications`。
- Governance Audit coverage 暴露 online verification 与 inclusion proof 计数。
- 在线重验失败进入 `anchor_receipt_online_verification_failed` finding。
- verification ledger 损坏进入 `anchor_receipt_verification_log_invalid` critical finding。
- verification event 不保存完整 verification URL、query token 或 provider 原始响应。

当前仍待深化：

- Trace 图谱接入 receipt online verification、provider trust、X.509、pin policy 和 refresh recovery。
- Evolution 从连续 receipt verification failure、provider trust failure 和 inclusion proof failure 中生成治理候选。
- Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。

## 最新记忆：Provider X.509 Certificate Chain

更新时间：2026-06-15

Provider Trust 已支持 X.509 证书链 trust material：

- CLI 入口仍是 `trust provider-add`。
- 新增参数为 `--x509-chain-file`、`--x509-root-ca-file`、`--x509-trust-anchor-sha256`、`--x509-certificate-host`。
- Runtime 校验证书 issuer、签名、有效期、root fingerprint 和 leaf host。
- leaf certificate SPKI public key 进入 provider key ring。
- X.509 verification 事实写入 `.harness/governance/anchor-provider-x509-verifications.jsonl`。
- `public_key_source.kind` 新增 `x509_certificate_chain`。
- Governance Audit Report 暴露 `anchor_provider_x509_verifications`。
- Governance Audit coverage 暴露 X.509 key / verification 计数。
- X.509 source 失效会生成 `x509_certificate_chain_invalid`。
- `evaluateAnchorProviderTrust()` 会把失效 X.509 source 判为 `untrusted`。
- Workbench Provider 管理视图新增 `Provider X.509 Verification`。
- trust bundle、verification ledger 和 Workbench snapshot 不持久化 PEM、证书文件路径、Subject / SAN 原文。

当前仍待深化：

- Receipt 在线重新验证。
- 透明日志 inclusion proof。
- Trace 图谱接入 provider X.509、pin policy 与 refresh recovery 链路。
- Evolution 从连续 provider trust failure 中生成治理候选。

## 最新记忆：Provider JWKS Pin Policy Rules

更新时间：2026-06-15

Provider JWKS pin 已从一次性 CLI 参数提升为团队安全规则：

- Runtime 入口为 `upsertProviderJwksPinPolicy()`。
- CLI 入口为 `trust pin-policy`。
- 规则文件为 `.harness/rules/security/provider-jwks-pin-policy.json`。
- Markdown 摘要为 `.harness/rules/security/provider-jwks-pin-policy.md`。
- 变更账本为 `.harness/governance/anchor-provider-jwks-pin-policies.jsonl`。
- provider-add 会先解析团队 pin policy，再决定 effective pin。
- provider-add 未显式传 pin 时可由团队规则提供 pin。
- 显式 pin 与团队规则冲突时写入 `jwks_pin_policy_mismatch` 并拒绝。
- stale JWKS refresh 会重新解析当前团队 pin policy。
- remote JWKS source 新增 `pin_policy_ref`。
- Governance Audit Report 暴露 `anchor_provider_jwks_pin_policies`。
- Workbench Provider 管理视图新增 `Provider Pin Policy`。
- trust bundle、policy、policy ledger、refresh ledger 和 snapshot 不持久化 JWKS query token。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。
- Trace 图谱接入 provider pin policy 与 refresh recovery 链路。
- Evolution 从连续 pin mismatch 中生成安全规则候选。

## 最新记忆：Provider JWKS Refresh Failure Recovery Policy

更新时间：2026-06-15

Provider JWKS refresh failure 已从审计 finding 推进为一等恢复策略：

- Runtime 入口为 `planAnchorProviderKeyRefreshRecovery()`。
- CLI 入口为 `trust recover-jwks-refresh`。
- 恢复策略事实写入 `.harness/governance/anchor-provider-key-refresh-recoveries.jsonl`。
- 恢复计划写入 `.harness/governance/recovery/provider-key-refresh/`。
- Workbench Provider 管理视图新增 `Provider Refresh Recovery` 卡片。
- Workbench API 为 `POST /api/trust/jwks-refresh-recovery`。
- `jwks_http_error`、`jwks_fetch_failed`、`jwks_invalid_response`、`jwks_refresh_failed` 可自动 retry。
- `jwks_refresh_url_unavailable` 只有传入显式 JWKS URL 时可自动执行。
- `jwks_missing_kid` 和 `jwks_pin_mismatch` 需要人工治理。
- `jwks_pin_mismatch` 在 Governance Audit 中按 critical 处理。
- recovery plan、recovery ledger、trust bundle 和 Workbench snapshot 不持久化 JWKS query token。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。
- Trace 图谱接入 provider refresh recovery 链路。
- Evolution 从连续 refresh failure 中提取经验候选。

## 最新记忆：Provider JWKS Stale Auto Refresh

更新时间：2026-06-15

remote JWKS stale cache 已从审计发现推进到受控刷新：

- Runtime 入口为 `refreshStaleAnchorProviderJwks()`。
- CLI 入口为 `trust refresh-stale-jwks`。
- source 新增脱敏字段 `endpoint_path`。
- 自动刷新使用 `endpoint_origin + endpoint_path` 重建不带 query 的 JWKS URL。
- 刷新成功会更新 key material、public key hash、`fetched_at` 和 `stale_after`。
- 刷新尝试继续写入 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
- 历史 source 缺少 endpoint path 时，写入 `jwks_refresh_url_unavailable` 失败事实。
- Workbench Provider 管理视图展示 remote JWKS endpoint path。
- 完整 JWKS URL 和 query token 仍不进入治理文件。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider Key Status Ledger

更新时间：2026-06-15

Provider key 生命周期状态变更已经进入独立治理账本：

- 账本路径为 `.harness/governance/anchor-provider-key-statuses.jsonl`。
- `trust key-status` 会追加 `anchor_provider_key.status_changed` 事件。
- 事件记录 provider、key、status、reason、previous status、previous active key、active key 和 public key hash。
- CLI 返回 `status_event_hash`。
- Governance Audit Report 暴露 `anchor_provider_key_statuses`。
- Governance Audit coverage 暴露 status change 与各状态计数。
- status ledger hash chain 损坏时生成 `anchor_provider_key_status_log_invalid`。
- Workbench Provider 管理视图展示 `Provider Key Status`。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Workbench Provider 管理视图

更新时间：2026-06-15

Workbench 已能直接展示 Provider Trust Bundle 和 provider key refresh ledger：

- Snapshot 字段为 `governance.audit.anchor_providers`。
- Snapshot 字段为 `governance.audit.provider_key_refreshes`。
- Provider Trust Summary 展示 provider、trusted provider、key、trusted key、remote JWKS key 和 stale key 数量。
- Provider Trust 列表展示 endpoint origin、signer、algorithm、active key 和 key ring。
- Provider key 展示 status、public key hash、source kind、selected kid、pin hash、fetched_at 和 stale_after。
- Provider Key Refresh 展示 ledger 状态、refresh 总数、成功数、失败数、最近刷新和失败 reason。
- Snapshot 不展示完整 JWKS URL，不展示 query token。
- 真实链路测试通过 `trust provider-add --public-key-jwks-url` 生成成功 refresh，再通过错误 pin 生成失败 refresh，由 Workbench snapshot 读取。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider JWKS Stale Cache Policy

更新时间：2026-06-15

远程 JWKS key source 已支持审计级 stale cache policy：

- CLI 入口为 `--public-key-jwks-max-age-days <days>`。
- remote JWKS source 持久化 `max_age_days`。
- Runtime 根据 `fetched_at + max_age_days` 计算 `stale_after`。
- provider trust bundle summary 展示 `max_age_days` 和 `stale_after`。
- Governance Audit Report 会扫描 remote JWKS key source。
- 过期 key source 生成 `jwks_cache_stale` finding。
- Audit coverage 暴露 `anchor_provider_remote_jwks_stale_key_count`。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider JWKS Refresh Findings

更新时间：2026-06-15

远程 JWKS 刷新失败已经进入治理事实链：

- refresh ledger 路径为 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
- 每次 `trust provider-add --public-key-jwks-url` 都会写入 refresh attempt。
- 成功事件记录 provider、key、public key hash 和 source metadata。
- 失败事件记录 reason、detail 和脱敏 source metadata。
- missing kid 会进入 `jwks_missing_kid` finding。
- pin mismatch 会进入 `jwks_pin_mismatch` finding。
- HTTP、JSON、fetch failure 也会进入对应 finding。
- 完整 JWKS URL 不落盘，query token 不进入 ledger。
- Governance Audit coverage 会统计 refresh 总数、成功数和失败数。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider JWKS Pinning

更新时间：2026-06-15

Provider Trust Bundle 已支持远程 JWKS public key hash pinning：

- CLI 入口为 `--public-key-pin-sha256 <hash>`。
- pin 只作用于远程 JWKS 拉取结果。
- Runtime 先按 `key_id / kid` 选择 JWK，再按 canonical JWK 字符串计算 sha256。
- pin hash 不一致时阻断 provider-add。
- pin hash 校验通过后写入 `public_key_source.pin_hash`。
- 远程 JWKS 刷新仍能完成 Ed25519 remote receipt 验签。

当前仍待深化：

- JWKS missing kid finding。
- JWKS stale cache / refresh failure finding。
- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider Remote JWKS Refresh

更新时间：2026-06-15

Provider Trust Bundle 已支持远程 JWKS URL 拉取和刷新：

- CLI 入口为 `trust provider-add --public-key-jwks-url <url>`。
- Runtime 拉取远程 JWKS 并校验 `keys[]`。
- Runtime 按 `key_id / kid` 选择单把 JWK 写入 key ring。
- key ring 内仍持久化 canonical JWK，不保存完整 JWKS。
- key record 保存 `public_key_source`，记录 `remote_jwks`、origin、endpoint hash、key count、selected kid 和 fetched time。
- 再次执行同一 provider/key 的 provider-add 会重新拉取并刷新 key material。
- 治理文件不保存完整 JWKS URL，避免 query token 落盘。
- 刷新后的远程 JWKS key 能完成 Ed25519 remote receipt 验签。

当前仍待深化：

- JWKS missing kid finding。
- JWKS stale cache / refresh failure finding。
- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider JWK Trust Material

更新时间：2026-06-15

Provider Trust Bundle 已支持 JWK / JWKS 输入：

- `trust provider-add --public-key` 继续兼容 PEM。
- `trust provider-add --public-key-jwk` 支持单把 JWK JSON。
- `trust provider-add --public-key-jwks` 支持 JWKS JSON。
- JWKS 输入会按 `key_id / kid` 选择单把 key 写入 key ring。
- key ring 内持久化 canonical JWK。
- Ed25519 receipt 验签可以从 JWK 创建 public key。
- `public_key_hash` 基于规范化后的 key material 计算。

当前仍待深化：

- 远程 JWKS URL 拉取、缓存和刷新。
- JWKS kid 轮换发现。
- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider Key Status Governance

更新时间：2026-06-15

Provider Trust Bundle 已支持单把 key 的治理状态变更：

- Runtime 入口为 `updateAnchorProviderKeyStatus()`。
- CLI 入口为 `trust key-status`。
- key 状态包含 `trusted`、`untrusted`、`disabled`、`suspended`、`revoked`。
- key record 持久化 `status_reason`、`status_updated_by`、`status_updated_at`。
- trust bundle 摘要会展示 key 状态原因。
- 当前 active key 被标记为非 trusted 时，会自动选择下一把 trusted key。
- 某把 key 被恢复为 trusted 时，该 key 会成为 active key。
- revoked 历史 key 仍能用于 Ed25519 签名验签，但 provider trust 判定会降级为 untrusted。

当前仍待深化：

- X.509 证书链。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider Key Rotation

更新时间：2026-06-14

Provider Trust Bundle 已支持 key rotation：

- provider record 包含 `keys[]`。
- 同一 `provider_id` 再次 `trust provider-add --key-id <new>` 会追加或更新 key ring。
- 顶层 `key_id` 表示 active key。
- Ed25519 验签按 receipt `signature.key_id` 选择 key。
- 旧 key 保留后，历史 receipt 仍可验签。
- key 级 `status`、`valid_from`、`valid_until` 会进入 trust 判定。
- Audit coverage 可以同时统计多条 cryptographic receipt。

当前仍待深化：

- key revocation / suspended 状态治理入口。
- JWK / JWKS。
- X.509 证书链。
- receipt 在线重新验证。
- 透明日志 inclusion proof。

## 最新记忆：Provider Ed25519 真实验签

更新时间：2026-06-14

Remote anchor provider trust 已经从登记匹配推进到真实公钥验签：

- 新增 `ed25519-remote-receipt`。
- Provider trust record 保存规范化 public key。
- 摘要视图仍展示 `public_key_hash`，避免重复暴露完整 key。
- CLI `trust provider-add --public-key` 支持 PEM。
- Remote receipt signature 支持 `key_id` 和 `signature_value`。
- Audit 验证时会用 trust bundle public key 验证 receipt hash 的 Ed25519 签名。
- Anchor 摘要新增 `signature_verification_status`。
- Audit coverage 新增 cryptographic receipt count。
- Workbench remote receipt 摘要显示 key id 与签名摘要。

当前仍待深化：

- Provider key rotation。
- 证书链 / JWK trust material。
- Receipt 在线重新验证。
- 透明日志 inclusion proof。
- 远端 Git / CI provider 与长会话 MCP provider 的统一 provider identity。

## 最新记忆：Template Registry 治理操作

更新时间：2026-06-14

模板 registry 已经具备受治理版本生命周期：

- Runtime 提供 `promoteTemplate()`、`rollbackTemplate()`、`deprecateTemplate()`。
- `resolveTemplate()` 默认拒绝已废弃模板版本，显式 `allowDeprecated` 才能读取。
- 模板 channel 文件维护 `previous_version` 与 `history[]`。
- `publishTemplate()`、`promoteTemplate()`、`rollbackTemplate()` 都会维护 channel history。
- 模板治理动作进入 `registry/events.jsonl`：
  - `template.promoted`
  - `template.rolled_back`
  - `template.deprecated`
- CLI 提供 `template promote`、`template rollback`、`template deprecate`。
- Workbench 提供模板治理 API 和模板中心治理表单。
- Workbench snapshot 的 `templates[].registry` 暴露 channel 数量、channel 列表和历史计数。

当前仍待深化：

- 模板发布前治理审查。
- 模板版本详情和签名 / channel 历史视图。
- 模板质量评分、复用统计和 Evolution 回流。
- 根据审视代理结论，下一条全局优先主线是 Provider 真实公钥 / 证书验签、key rotation 和 provider identity。

## 最新记忆：Template Registry 与发布通道

更新时间：2026-06-14

模板已经具备首层发布治理能力：

- 模板 registry 路径为 `.harness/registry/templates/{template_id}/`。
- 模板版本记录在 `versions/{template_version}.json`。
- 模板 channel 指针记录在 `channels/{channel}.json`。
- Runtime 提供 `publishTemplate()` 和 `resolveTemplate()`。
- `instantiateTemplate()` 可以通过 `templateVersion` 解析 channel 或具体版本。
- 模板版本记录使用本地 registry 签名。
- 同一模板版本不可被不同 hash 覆盖。
- 模板发布写入 `registry/events.jsonl` 的 `template.published` 事件。
- CLI 提供 `template publish` 和 `template resolve`。
- `template instantiate --template-version latest` 可以从 registry latest 实例化。
- Workbench 提供模板发布表单和 `/api/templates/publish`。
- Workbench change 摘要会展示模板 requested/resolved/channel。

当前仍待深化：模板 promote、rollback、deprecate、模板发布前审查、模板版本历史视图、模板质量评分、复用统计和 Evolution 回灌模板改进。

## 最新记忆：Template Parameters 与模板版本化

更新时间：2026-06-14

模板中心已经从固定蓝图推进为可配置产品模板：

- 模板记录包含 `template_version`。
- 模板记录包含 `parameter_schema` 和 `parameter_defaults`。
- 内置 `frontend-feature-delivery` 支持 `test_command`、`trace_provider` 和 `trace_required`。
- Runtime `createTemplate()` 支持创建带参数契约的工作区模板。
- Runtime `instantiateTemplate()` 支持传入 `parameters`。
- Runtime 会校验参数名、类型、必填项和 enum。
- Runtime 会递归替换 Package Spec 里的 `{{parameter_name}}`。
- 完整占位符会保留原始 JSON 类型，因此 `trace.required` 这类 boolean 可以正确落盘。
- `package.spec.json` 写入 `metadata.template_version` 和 `metadata.template_parameters_hash`。
- `change.json` 的 `template_ref` 写入 `template_version` 和 `parameter_hash`。
- `template.instantiation.json` 保存 schema、defaults、provided、values 和参数 hash。
- CLI 支持 `--template-version`、`--parameter-json`、`--parameter-file`、`--parameter-schema-file` 和 `--parameter-defaults-json`。
- Workbench 模板中心支持模板版本、参数 schema、参数默认值和实例化参数输入。
- Workbench snapshot 暴露模板参数摘要、change 的参数 hash 和实例化参数记录。

当前仍待深化：模板发布通道、参数 schema 自动表单、模板质量评分、模板复用统计、Evolution 对模板改进的回灌、Package publish/install/wizard 统一编排。

## 最新记忆：Instance Wizard

更新时间：2026-06-14

Instance Wizard 已经接入模板/变更工作区到运行实例边界：

- Runtime 提供 `createInstanceWizard()`。
- CLI 提供 `instance wizard`。
- Workbench 提供 `POST /api/instances/wizard` 和 `Instance Wizard` 面板。
- Wizard 可以从 `.harness/changes/{change_id}/template.instantiation.json` 解析 PackageLock。
- Wizard 可以从 `.harness/changes/{change_id}/package.spec.json` 重新编译 PackageLock。
- Wizard 可以直接接受显式 `packageLockPath`。
- 生成的 InstanceLock 带有 `source_ref`，保留 change、template、package 和 package lock 来源。
- Wizard 记录持久化到 `.harness/instances/{instance_id}/wizard.json`。
- 如果来源是 change workspace，也会写入 `.harness/changes/{change_id}/instance.wizard.json`。
- Workbench snapshot 的 `instances[]` 暴露 `source_ref` 和 `wizard`。
- Workbench Instance 卡片展示来源 change、模板 id 和 wizard 状态。

当前仍待深化：wizard 步骤状态、配置校验提示、模板参数 schema、Package publish / install / wizard 统一编排、secret provider 和 delivery 自动推进策略。

## 最新记忆：Template Center 与模板实例化

更新时间：2026-06-14

模板中心已经具备首批可用能力：

- `.harness/templates/` 不再只是占位目录。
- Runtime 提供 `listTemplates()`、`createTemplate()`、`instantiateTemplate()`。
- 内置模板包括 `frontend-feature-delivery` 和 `refactor-standard`。
- 工作区模板持久化为 `.harness/templates/{template_id}/template.json`。
- CLI 提供 `template list`、`template create`、`template instantiate`。
- Workbench snapshot 暴露 `templates[]`。
- Workbench 提供模板中心面板、`/api/templates/create` 和 `/api/templates/instantiate`。
- 模板实例化会生成 `.harness/changes/{change_id}/`，包含 spec/design/test/proposal/tasks、`package.spec.json`、`contract.preview.json`、`contract.diff.json` 和 `template.instantiation.json`。
- 模板实例化会同步编译 `.harness/packages/{package_id}/{version}/package.lock.json`，使模板产物进入现有 Package / Instance / Runtime 主链路。
- Change 摘要可以看到 `template_ref` 和 `template_instantiation`。

当前仍待深化：模板参数 schema、变量替换、模板版本化、模板发布通道、Instance Wizard、模板质量评分与 Evolution 回灌。

## 最新记忆：Provider Trust Bundle

更新时间：2026-06-14

Remote anchor receipt 已经接入项目级 provider 可信根：

- 用户项目初始化会创建 `.harness/governance/`。
- provider 可信配置持久化在 `.harness/governance/anchor-providers.json`。
- CLI 提供 `trust provider-add`。
- Runtime 提供 `upsertAnchorProviderTrust()`。
- Governance Audit Report 会输出 `anchor_provider_trust` 摘要。
- Registry/report anchor 的 `remote_receipt.provider_trust` 会标记 `trusted` 或 `untrusted`。
- 新增 finding：`registry_anchor_provider_untrusted`、`report_anchor_provider_untrusted`。
- Coverage 暴露 registry/report anchor receipt trusted / untrusted 计数。
- Workbench Governance Audit Report 卡片和详情页展示 receipt verified 与 provider trusted 的区别。

当前仍待深化：真实公钥 / 证书链验签、key rotation、透明日志 inclusion proof、receipt 在线重新验证入口、Governance Console provider 管理视图、远端 Git / CI provider 和长会话 MCP provider。

## 最新记忆：Anchor Receipt Verification

更新时间：2026-06-14

Remote anchor receipt 已经进入 Governance Audit Report 的验证链路：

- Governance Audit Report 采集 `registry.anchors[]` 和 `report_anchors.anchors[]`。
- Runtime 会重算 anchor hash、receipt hash，并校验 remote receipt 的 `anchor_hash`。
- Runtime 会校验 receipt signature 的 `payload_hash`。
- 当前支持确定性 `sha256-remote-receipt` 签名摘要验证。
- 未知签名算法进入 `unsupported`，不会被标记为已验证。
- 新增 finding：`registry_anchor_receipt_invalid`、`registry_anchor_signature_unsupported`、`report_anchor_receipt_invalid`、`report_anchor_signature_unsupported`。
- Coverage 暴露 registry/report anchor receipt verified / failed / unsupported 计数。
- Workbench Governance Audit Report 卡片和详情展示 receipt 验证计数。
- 测试覆盖 receipt 验证成功、receipt 篡改失败 finding、report anchor receipt verified count 和发布前审查 remote receipt。

当前仍待深化：真实公钥/证书验证、key rotation、透明日志 inclusion proof、receipt 重新验证入口和 report anchor chain drilldown。

## 最新记忆：Remote Anchor Provider

更新时间：2026-06-14

Registry audit anchor 和 Governance Audit Report anchor 已支持远端 append-only provider receipt：

- `anchorRegistryAuditLog()` 支持 `providerUrl`。
- `anchorGovernanceAuditReport()` 支持 `providerUrl`。
- CLI 通用参数为 `--provider-url`。
- 默认 endpoint 可通过 `HARNESS_ANCHOR_PROVIDER_URL` 注入。
- Runtime POST anchor payload 到远端 provider，并校验返回的 `anchor_hash`。
- receipt 写回 anchor 文件、latest pointer 和 Governance Audit Report 文件。
- receipt 摘要只保存 endpoint origin / hash、receipt id/hash、log index、签名摘要，不保存完整 URL、query token 或远端原始响应。
- Workbench report anchor 表单支持 `Provider URL`。
- Workbench snapshot 和治理审计 UI 展示 remote receipt。
- 发布前治理审查可看到 `checks.audit_report.latest_anchor.remote_receipt`。

当前仍待深化：真实公钥/证书验证、key rotation、透明日志 inclusion proof、receipt 重新验证入口、report anchor chain drilldown、远端 Git / CI provider 和长会话 MCP provider。

## 最新记忆：Governance Audit Report Hash 锁定

更新时间：2026-06-14

Governance Audit Report 已经进入 report anchor 锁定链：

- Runtime 提供 `anchorGovernanceAuditReport()`。
- CLI 提供 `audit anchor-report`。
- Workbench 提供 `POST /api/audit/report/anchor`。
- Workbench 治理审计面板提供 `锁定报告 hash` 表单。
- report anchor 写入 `.harness/reports/governance-audit/anchors/{anchor-id}.json` 和 `anchors/latest.json`。
- report anchor 覆盖 `report_id`、`report_hash`、状态、finding 数、provider、actor、前序 anchor hash 和签名摘要。
- 连续锁定通过 `previous_anchor_hash` 形成链。
- 锁定前校验 `report_hash`，报告主体漂移会阻断锁定。
- Workbench snapshot 暴露 latest report anchor、report anchor chain 和 report anchor count。
- 发布前治理审查已检查 report anchor：缺失为 warning，hash 不匹配为 error。

当前仍待深化：外部签名验证、receipt 重新验证入口、Contract Editor 图形化编排和策略模板、Context 聚焦 Trace Graph 与历史审计报告对比。

## 最新记忆：Workbench Context 详情联动

更新时间：2026-06-14

Context Lifecycle 已经成为事实追溯入口：

- Workbench model 提供 `buildContextDetail()`。
- Workbench API 提供 `GET /api/contexts/detail?run_id=<run-id>&context_id=<context-id>`。
- Workbench 页面新增 `Context 详情` 面板。
- Context Lifecycle item 可点击或按 Enter 加载详情。
- Context 详情关联 lifecycle events、Evidence、Trace、Recovery 和 Governance Audit finding。
- Context 详情内的 event、evidence、trace、audit finding 可继续跳转到已有详情面板。
- 关联规则覆盖 context id、context path、context hash、event refs、artifact refs、trace correlation、recovery plan / execution 和 audit typed refs。

当前仍待深化：远端 append-only provider、外部签名验证、Contract Editor 图形化编排和策略模板、Context 聚焦 Trace Graph 与历史审计报告对比。

## 最新记忆：Contract Review Explainability

更新时间：2026-06-14

Contract Publication Governance Review 已经具备解释层：

- `contract.diff.json` 的 section 包含 `fields[]` 字段级变化摘要。
- 对象 section 按 key 比较；数组 section 优先按 `stage_id`、`gate_id`、`capability_id`、`context_id`、`package_id`、`from -> to` 等稳定业务键比较。
- `publish.review.json` 的 `checks.package_lock_diff.sections` 保留字段级 diff。
- Workbench snapshot 暴露 `changes[].contract.diff_sections` 和 `changes[].publish_review.diff_sections`。
- Workbench snapshot 暴露 `changes[].publish_review.audit_findings`。
- Workbench change 卡片展示 changed section、字段变化、review findings 和 audit findings。
- audit finding 可从 change 卡片点击进入 Governance Audit Report Detail，并选中对应 finding。

当前仍待深化：远端 append-only provider、外部签名验证、Contract Editor 图形化编排和策略模板、Context 聚焦 Trace Graph 与历史审计报告对比。

## 最新记忆：Contract Publication Governance Review

更新时间：2026-06-14

Contract Editor 发布链路已经接入发布前治理审查门：

- Workbench API 提供 `POST /api/changes/review`。
- `POST /api/changes/publish` 会先生成同一份 review，再决定是否发布。
- review 持久化到 `.harness/changes/{change_id}/publish.review.json`。
- 发布成功后 `publish.json` 记录 `review_id`、`review_status` 和 `review_path`。
- review 覆盖 PackageLock diff、Policy bundle、Context plan、最新 Governance Audit Report 和 report findings。
- `contract_preview_drift` 与 `audit_report_failed` 会将 review 标记为 `fail` 并阻断发布。
- 无审计报告、无显式 policy、context 未审计等情况标记为 `warn`，不阻断但保留 finding。
- Workbench Design Studio 新增“发布前审查”按钮。
- Workbench snapshot 暴露 `changes[].publish_review`。

当前仍待深化：远端 append-only provider、外部签名验证、Contract Editor 图形化编排和策略模板。

## 最新记忆：Governance Audit Report Detail 与 Finding Drilldown

更新时间：2026-06-14

Governance Audit Report 已从摘要卡片推进到可复核详情层：

- Runtime findings 现在包含 `finding_id`。
- Runtime findings 现在包含 typed `refs`，可指向 evidence、context、recovery、event log、anchor、target path、adapter 和 operation。
- Workbench model 提供 `buildGovernanceAuditReportDetail()`。
- Workbench API 提供 `/api/audit/report/detail`。
- Workbench 新增 `审计报告详情` 面板。
- 生成报告后自动加载详情。
- 报告卡片可点击加载详情。
- finding 可点击或按 Enter 进入 drilldown。
- drilldown 展示 selected finding、refs、关联 Run、Evidence、Context、Recovery、Policy Violation 或 Registry 事实。

当前仍待深化：远端 append-only audit provider、外部签名验证、Contract Editor 图形化编排和策略模板、Context 聚焦 Trace Graph 与历史审计报告对比。

## 最新记忆：Promoted Context Governance

更新时间：2026-06-14

Promoted context 已接入结构化治理评审：

- Runtime 提供 `governPromotedContext()`。
- CLI 提供 `context govern`。
- Workbench 提供 `/api/contexts/govern`。
- Workbench Context 动作表单支持 `govern`。
- approved 时写入 `.harness/rules/preference|design|code/` 或 `.harness/specs/references/`。
- rejected 时只写入治理评审记录，不写入长期资产。
- latest drift 状态为 `fail` 时禁止 approve。
- Runtime 写入 `context.governed` 事件。
- Workbench snapshot 暴露 context governance 状态、reviewer、target kind、target path 和事件。
- Governance Audit Report 覆盖 context governance approved / rejected / unreviewed。

当前仍待深化：Contract Editor 发布前审查接入 governed context 和 Governance Audit Report drilldown、governed context 与 Evidence / Trace / Recovery 详情联动。

## 最新记忆：Governance Audit Report

更新时间：2026-06-14

Governance / Audit 已从 Workbench 快照摘要推进到 Runtime 可持久化报告：

- Runtime 提供 `generateGovernanceAuditReport()`。
- CLI 提供 `audit report`。
- Workbench 提供 `/api/audit/report`。
- Workbench 治理审计面板提供“生成审计报告”入口。
- 报告写入 `.harness/reports/governance-audit/{report_id}.json` 和 `latest.json`。
- 报告生成后向被审计 Run 写入 `governance.audit_report_generated`。
- 报告覆盖 registry event ledger、audit anchor、package policy snapshot、Instance scope、Run event ledger、Evidence、Trace、Recovery、Approval、Context drift 和 policy violation。
- 报告输出 `findings[]`、`coverage` 和 `pass / warn / fail` 状态。

当前仍待深化：远端 append-only audit provider、外部签名验证、report anchor chain drilldown 和组织级留存策略。

## 最新记忆：Context Drift Validation

更新时间：2026-06-14

Context Lifecycle 已接入 drift validation：

- Runtime 提供 `validateContextDrift()`。
- CLI 提供 `context validate-drift`。
- Workbench 提供 `/api/contexts/validate-drift`。
- Workbench Context 动作表单支持 `validate-drift`。
- Drift validation 校验 source、frozen、distilled、promoted source 和 promoted target。
- Drift report 写入 `context/drift/{context_id}.json` 和 `context/drift/latest.json`。
- Runtime 写入 `context.drift_validated` 事件。
- Workbench snapshot 暴露 drift status、failure count、surfaces 和 failures。

当前仍待深化：Context 与 Evidence / Trace / Recovery 详情联动。

## 最新记忆：Context 生命周期动作

更新时间：2026-06-14

Context Lifecycle 已从观察面板推进到运行控制动作：

- Runtime 提供 `distillContext()`、`unloadContext()`、`promoteContext()`。
- CLI 提供 `context distill`、`context unload`、`context promote`。
- Workbench 提供 `/api/contexts/distill`、`/api/contexts/unload`、`/api/contexts/promote`。
- Workbench Context 面板提供动作表单。
- Runtime 写入 `context.distilled`、`context.unloaded`、`context.promoted` 事件。
- Runtime 持久化 `context/distilled`、`context/unloaded`、`context/promoted` JSON。
- promote 将摘要写入 `.harness/specs/references/{context_id}.md`。

当前仍待深化：Context 与 Evidence / Trace / Recovery 详情联动。

## 最新记忆：Contract Editor 契约治理与差异预览

更新时间：2026-06-14

Workbench Contract Editor 已接入显式策略编辑和编译后锁定契约差异预览：

- 表单新增 `Policy JSON`，前端提交 `policy_json`。
- 服务端校验显式策略必须是对象且包含 `rules[]`。
- `package.spec.json` 保存用户编辑的 `policy`。
- `contract.preview.json` 保存编译后的 `policy_bundle`、`checkpoint_plan`、`recovery_plan`、`context_plan`、`dependencies`、`gates` 和 `spec_snapshot`。
- `contract.diff.json` 保存相对上一版 contract preview 的 section-level PackageLock diff preview。
- Workbench preview 和 changes 列表展示 Policy 规则数、diff 状态和 changed sections。

当前仍待深化：流程图编辑、策略模板、字段级 diff 展开、发布前审查、Contract Editor 与 Governance / Audit report 联动。

## 最新记忆：Instance-aware Policy Violation

更新时间：2026-06-14

Runtime 已把 InstanceLock 冻结边界纳入 policy validation：

- command evidence 和 adapter invocation 支持 `targetPath` / `target_path` 与 `secretProfileId` / `secret_profile_id`。
- CLI 支持 `--target-path` 和 `--secret-profile-id`。
- Runtime 校验 Instance permission、adapter binding、target path 和 secret profile。
- Violation 会写入 `policy_violation` evidence。
- Violation 会写入 `action.blocked`、`evidence.created` 和 `run.blocked`。
- Workbench Governance / Audit 汇总 `policy_violations[]`，并在页面显示 `Instance Policy Violations`。

当前仍待深化：violation evidence 与 Evidence Detail / Trace Graph / Audit Report 联动、secret profile 外部签名校验。

## 最新记忆：Context 生命周期控制面

更新时间：2026-06-14

Workbench 已接入 Context Lifecycle 视图：

- `snapshot.contexts[]` 按 Run 汇总 context 生命周期事实。
- `context/plan.json` 进入控制面，展示 context item、source、path、required、lifecycle 和 stage refs。
- `context.loaded`、`context.injected`、`context.frozen` 事件进入 context item events。
- `context/frozen/{context_id}.json` 进入控制面，展示 frozen status、context hash、source path、frozen time 和 reason。
- Workbench 页面新增“Context 生命周期”面板。

当前仍待深化：Context 与 Governance / Audit 联动、context hash 与 Evidence / Trace / Recovery 详情联动。

## 最新记忆：Governance / Audit 控制面

更新时间：2026-06-14

Workbench 已接入治理审计视图：

- `governance.audit.registry_event_log` 读取并校验 `.harness/registry/events.jsonl`。
- `governance.audit.latest_anchor` 读取 `.harness/registry/audit-anchors/latest.json`。
- `governance.audit.anchor_chain` 读取完整 anchor 文件，并保留签名摘要。
- `governance.audit.policy_snapshots` 汇总 registry package version record 中的 policy bundle 和 dependency graph policy。
- `governance.audit.instance_scopes` 汇总 InstanceLock 的 repo、target、permission、adapter、secret 和 delivery 冻结范围。
- `governance.audit.run_scopes` 汇总 Run 继承的 instance hash、event、evidence、trace、target 和 adapter 范围。

当前仍待深化：remote append-only audit provider、audit report export、Context Lifecycle 与治理审计视图联动、Instance-aware policy violation evidence。

更新时间：2026-06-14

## 1. 核心定位

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

用户表达工程流程意图：workflow、stage、transition、capability binding、产物、实例参数和策略选择。平台补齐治理能力：Context、Policy、Hook Gateway、Checkpoint、Evidence、Recovery、Trace、Approval、Evolution。

规范链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

主设计入口：

`docs/design/harness-next-product-architecture.md`

## 2. 本地参考材料

- 原始需求材料：`C:\Users\taos\.codex\attachments\cd98324c-487e-46d1-834f-ab5ba95ab9ef\pasted-text.txt`
- 旧 Harness plugin：`D:\harness_repos\Harness_Next\ref_material\harness`
- CodeAgentCLI 参考源码：`D:\harness_repos\Harness_Next\ref_material\CodeAgent`
- LLM Router / ccrt：`D:\harness_repos\Harness_Next\ref_material\llm_router`
- MOCO dogfood 项目：`D:\harness_repos\Harness_Next\ref_material\MOCO`
- 原始 Harness worktree：`C:\Users\taos\.codex\worktrees\0aff\harness`
- 原始参考目录 `C:\Users\taos\.codex\worktrees\0aff\harness\ref` 已检查，当前不存在。

## 3. Runtime 测试命令

CodeAgentCLI inline plugin：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

ccrt 透传 CodeAgentCLI：

```powershell
$env:CCRT_TARGET = "codeagentcli"
ccrt --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

MOCO dogfood：

```powershell
cd D:\harness_repos\Harness_Next\ref_material\MOCO
Set-Content -Path .harness\request.txt -Value "重构本项目" -Encoding UTF8
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness run --request-file .harness\request.txt"
```

## 4. CodeAgentCLI 约束

- 本机主执行入口是 `codeagentcli`，路径为 `C:\Program Files\CodeAgentCLI\codeagentcli.exe`；不要再使用旧短命令别名作为本机命令示例。
- `--plugin-dir` 加载 session-only inline plugin。
- inline plugin source 会变成 `{plugin.name}@inline`。
- inline plugin 可覆盖同名 marketplace plugin，除非被 managed settings 锁定。
- `.cac-plugin/plugin.json` 是主 manifest。
- `.claude-plugin/plugin.json` 只做兼容。
- 不要把 `.harness/` 当 plugin metadata。
- hook/script 优先解析 `CODEAGENT3_PLUGIN_ROOT`，并兼容 `CLAUDE_PLUGIN_ROOT`。
- CodeAgent native hook key 是 adapter event。
- Harness internal hook slot，例如 `before_stage`、`before_task`、`before_tool`，只属于 Runtime Kernel，不能注册成 CodeAgent 顶级 hook key。

## 5. ccrt 角色

ccrt 不是 Harness Runtime Kernel 的一部分。它只是 trace provider 和调试适配器。

Harness 默认只记录：

- session id
- trace/query id
- API/Web URL
- DB hint
- summary path

默认不把 raw prompt、raw response、headers、完整上下文复制进 evidence。ccrt trace link 不能替代 command result、diff、human decision 等 gate evidence。

当前 Harness 支持三类 ccrt 接入：

- `trace import --path <json-or-jsonl>`：导入已导出的 ccrt trace 文件。
- `trace pull --from sqlite --db-path <traces.db>`：从 ccrt SQLite 数据库拉取。
- `trace pull --from rest --base-url http://127.0.0.1:3001`：从 ccrt REST API 拉取。

trace pull 生成 `trace.pulled` event。无论来源是 SQLite 还是 REST，Harness bundle 都只保存 raw body hash，不保存 raw prompt 或 raw response。

Workbench 已接入 Trace Center：

- `POST /api/traces/pull` 调用 Runtime `pullTraceProvider`。
- snapshot 暴露 `traces[]` 和 `runs[].trace_count`。
- 页面展示 provider、source、record count、token、session、model 摘要。
- 页面和 snapshot 不暴露 raw prompt 或 raw response。

## 6. 产品边界

用户配置：

- stage graph 和 transition
- stage goal、input、output、acceptance criteria
- capability binding：agent、skill、tool、MCP、human approval
- instance 参数：repo set、branch、workspace、target path、owner、approver、environment、permission、adapter binding、secret profile、policy override、delivery setting
- strategy choice：auto-advance、approval、rollback/retry limit

平台提供：

- Context governance
- Policy / permission bundle
- Hook Gateway
- Checkpoint strategy
- Evidence requirement
- Recovery routing
- Guidance / rules injection
- Trace、validation、evolution

## 7. 首批 Runtime 集成边界

首批 Runtime 集成用于验证完整目标架构中的可信运行主链。

集成契约：

- 本地 Windows-friendly CodeAgentCLI 插件。
- 一个 repo、一个 agent、一次 Run 的可信控制闭环。
- 沿用完整目标链路：Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution。
- 本地运行是 tamper-evident，不是 tamper-proof。
- hook-mediated enforcement + post-fact validation，不等同于 OS-level sandbox。
- `events.jsonl` 是权威，`state.json` 是 projection。
- event 必须带 `seq`、`prev_event_hash`、`event_hash`。
- policy decision 标注 `enforced`、`observed`、`unsupported`。
- checkpoint 是 recovery anchor；当前已支持 checkpoint replay 校验，但不截断事件账本。
- artifact rollback 当前恢复 run 内 evidence snapshot，不直接改写用户工作区文件。
- MOCO dogfood 成功标准是可信 Run，而不是伪造完成。
- 非 ASCII request 优先使用 `--request-file`。

不承诺：

- 完整控制 shell 内部副作用。
- 保证拦截所有 MCP mutation。
- ccrt 必然可用。
- raw trace 是 evidence truth。
- automatic delivery。
- lossless legacy Harness migration。

## 8. Workbench 当前入口

本地 Workbench：

```powershell
npm run workbench -- --root D:\harness_repos\Harness_Next --host 127.0.0.1 --port 4788
```

当前已接入：

- Workbench 采用中文主文案，保留 `Spec`、`Package`、`Instance`、`Run`、`Evidence`、`Trace`、`Recovery`、`Adapter` 等核心英文对象名。
- `设计工作台`：创建 `.harness/changes/{change_id}/`，生成 `package.spec.json`，并通过 `发布变更 Package` 发布 Package。
- `契约编辑器`：通过 `POST /api/changes/contract` 结构化编辑 stage、transition、gate、capability binding、Trace 和 Evolution 配置，写回 `package.spec.json` 并生成 `contract.preview.json`。
- Package Registry：发布、安装、版本观察。
- Run Console：启动、validate、advance、recover、recover execute。
- Evidence：提交 command evidence 和 file artifact evidence，展示 evidence refs。
- Recovery Center：展示 recovery plan、checkpoint replay、affected artifact、execution、replay/restore action 和 recovery approval。
- 审批决策：通过 Workbench `POST /api/approvals/decide` 记录 approval decision。
- Stage Graph：Workbench 从 PackageLock 展示 stage、transition、gate、checkpoint 和 recovery route。
- Evolution Inbox：提取 lesson candidate、审核 candidate、晋升到 `.harness/evo/patterns` 或 `.harness/evo/pitfalls`。
- Trace Center：从 ccrt SQLite / REST provider 拉取 trace，并展示 hash-only 摘要。
- Trace 图谱：展示 event、Evidence、Trace bundle、Trace record、recovery execution、recovery action 和 correlation；evidence 节点联动 Evidence Detail，trace / trace_record 节点联动 Trace Detail，event 节点联动 Event Detail；支持节点类型筛选、边关系折叠、节点摘要展开和缩放；`trace_record` 节点身份包含 `trace_id`，避免同名 record ref 合并。
- Context Lifecycle：Assembler 输出 `context_plan`；Run 启动写入 `context/plan.json`，记录 `context.loaded`、`context.injected`、`context.frozen`，并写入 `context/frozen/{context_id}.json`。
- Instance：Workbench snapshot 暴露 `repo_set`、`workspace`、`target_paths`、`permissions`、`adapter_bindings`、`secret_profile`、`policy_overrides` 和 `delivery_settings`；Instances 面板展示 Repo、Branch、Target、Permission、Adapter 和 Secret 摘要。

Design Studio 的首批默认生命周期是：

```text
design -> implementation -> validation
```

其中 `design` gate 使用 `file_artifact: design.md`，`implementation` gate 使用 `command_result: npm test`。

## 9. Evolution 当前边界

当前 Evolution 事实目录：

```text
.harness/evo/candidates/
.harness/evo/reviewed/
.harness/evo/promoted/
.harness/evo/patterns/
.harness/evo/pitfalls/
```

当前 Runtime 行为：

- completed 或 validated run 可以提取 `pattern` candidate。
- blocked run 可以提取 `pitfall` candidate。
- candidate 必须先 review 为 accepted，才能 promotion。
- promotion 会生成 markdown 沉淀文档。
- Workbench 通过 Evolution Inbox 操作 extract、review、promote。

当前验证样例：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-evolution-inbox-20260613-230644
run_id: run-browser-evolution
candidate_id: lc-9106cf01cc67594b
promotion_target: patterns
console_errors: []
```

## 10. Package Registry 当前边界

当前 Registry 已支持：

- publish / resolve / list
- deprecate / rollback
- promote
- pin / unpin
- multi-scope pin resolution
- compatibility check
- install
- registry-owned PackageLock
- package record local signature
- package dependencies direct resolution
- package dependency recursive graph
- package dependency cycle detection
- package dependency graph policy validation
- install event ledger：`.harness/registry/events.jsonl`
- audit anchor：`.harness/registry/audit-anchors/{anchor-id}.json`
- audit anchor latest pointer：`.harness/registry/audit-anchors/latest.json`

当前仍待深化：

- remote append-only audit provider
- Governance / Audit 视图

## 11. Adapter Registry 当前边界

当前 Adapter Registry 已支持：

- 从插件源码目录加载 `adapters/*.manifest.json`。
- Assembler 编译期校验 adapter manifest 是否存在。
- Assembler 编译期校验 capability binding operation 是否被 adapter 覆盖。
- binding 要求 `enforced` 时，adapter capability 必须声明 `enforced`。

CodeAgentCLI manifest 当前声明：

```text
execute: enforced
agent_delegate: observed
file_edit: enforced
mcp_call: observed
```

当前仍待深化：

- 远端 provider adapter。
- 长期 session lifecycle。
- provider policy。

## 12. Workbench Adapter Registry 当前边界

当前 Adapter Registry 已进入 Workbench 控制面：

- `src/workbench/model.mjs` 通过 `loadAdapterRegistry()` 读取插件源码目录下的 `adapters/*.manifest.json`。
- Workbench snapshot 暴露 `adapters[]`。
- Workbench 页面新增 `Adapter Registry` 面板。
- 面板展示每个 Adapter 的治理覆盖计数和 operation 列表。

当前 manifest 覆盖：

```text
codeagentcli:
  execute: enforced
  agent_delegate: observed
  file_edit: enforced
  mcp_call: observed

mcp:
  invoke: observed
  read_resource: observed

git:
  diff: observed
  branch: enforced
  commit: enforced

ci:
  run_check: observed
  fetch_logs: observed

human_approval:
  request_decision: enforced
  record_decision: enforced
```

当前仍待深化：

- 远端 provider adapter。
- 长期 session lifecycle。
- provider policy。

## 13. Runtime Adapter Invocation 当前边界

当前 Adapter 已进入 Runtime invocation 事实链：

- Runtime API：`recordAdapterInvocation()`。
- CLI：`adapter invoke`。
- Workbench API：`POST /api/adapters/invoke`。
- Workbench 表单：`Adapter Registry` -> `Invoke Adapter`。

调用前校验：

- package capability 必须存在。
- capability binding 必须匹配 adapter 和 operation。
- adapter manifest 必须存在。
- adapter manifest 必须覆盖 operation。
- binding 要求 `enforced` 时，adapter capability 必须声明 `enforced`。

事件链：

```text
policy.evaluated
approval.requested
run.blocked
action.blocked
adapter.invocation.requested
adapter.invocation.completed
evidence.created
```

证据：

- 新增 `adapter_result`。
- `payload.normalized_result.status == "success"` 时为 `valid`。
- 其他状态为 `invalid`。
- validation 会校验 `adapter.invocation.completed` 上的 `approval_id` 引用。

当前仍待深化：

- 远端 Git / CI provider。
- 长期 MCP session。
- Provider lifecycle 与 Governance / Audit 联动。

## 14. Adapter Result 归一化当前边界

当前 `adapter_result` 已进入统一结果契约：

- Runtime 通过 `normalizeAdapterResult()` 生成 `normalized_result`。
- Evidence payload 不保存原始 `output`。
- Evidence payload 保存 `output_hash`，用于追溯原始输出摘要。
- Evidence validation 读取 `payload.normalized_result.status`。
- Workbench adapter invoke API 返回归一化结果。
- Workbench Evidence Detail 展示 `normalized_result`、refs、metrics、diagnostics 和 correlation 摘要。

当前 `normalized_result` 字段：

```text
schema_version
adapter_id
operation
capability
status
kind
summary
refs[]
metrics{}
diagnostics[]
```

首批归一化类型：

```text
git_commit
ci_check
mcp_call
human_decision
```

下一步主线：

- 接入 MCP / Human Approval 真实执行器。
- 将 Adapter invocation 与 Trace Center 详情定位关联。
- 深化 recovery approval 与 adapter evidence 的页面内编排。

## 15. Git Adapter 真实执行器当前边界

当前 Runtime 已能真实执行首个 Adapter operation：

- CLI：`adapter invoke --execute-adapter --input-json <json>`。
- Runtime：`recordAdapterInvocation()` 在 policy / approval 通过后调用 `executeAdapterOperation()`。
- Executor：`src/runtime/adapter-executor.mjs`。
- 首批 operation：`git.commit`。

`git.commit` 当前行为：

```text
git add -A
git commit -m <message>
git rev-parse HEAD
git rev-parse --abbrev-ref HEAD
```

执行结果会进入 `adapter_result`：

- `normalized_result.kind = git_commit`
- `normalized_result.refs[]` 包含 `commit_sha` 和 `branch`
- `normalized_result.summary` 使用 commit message
- `output_hash` 保存原始执行输出摘要

当前仍待深化：

- `git.diff`
- `git.branch`
- `ci.fetch_logs`

## 16. Workbench Evidence / Trace 详情关联当前边界

当前 Workbench 已支持 evidence 和 trace 的只读详情关联：

- Evidence detail API：`GET /api/evidence/detail?run_id=<run-id>&evidence_id=<evidence-id>`。
- Trace detail API：`GET /api/traces/detail?run_id=<run-id>&trace_id=<trace-id>`。
- Evidence detail projection：`buildEvidenceDetail()`。
- Trace detail projection：`buildTraceDetail()`。
- 页面入口：`Evidence Detail`、`Trace Detail`。
- Evidence Browser 卡片支持点击和 Enter 键加载 Evidence Detail。
- Trace Center 卡片支持点击和 Enter 键加载 Trace Detail。

Evidence detail 当前返回：

```text
run_id
record
producer_event
created_event
related_traces[]
```

Trace detail 当前返回：

```text
run_id
trace
related_events[]
related_evidence[]
```

安全边界：

- trace records 仍为 hash-only 摘要。
- 不返回 raw prompt。
- 不返回 raw response。

当前仍待深化：

- evidence 与 trace record 的语义级匹配。
- adapter invocation 专用详情视图。

## 17. CI Adapter 真实执行器当前边界

当前 Runtime 已能真实执行 `ci.run_check`：

- CLI：`adapter invoke --execute-adapter --input-json <json>`。
- Runtime：`recordAdapterInvocation()` 在 policy / approval 通过后调用 `executeAdapterOperation()`。
- Executor：`src/runtime/adapter-executor.mjs`。
- Operation：`ci.run_check`。

`ci.run_check` 当前输入契约：

```text
check
command
args[]
```

当前行为：

- 使用 `execFile` 执行 `command + args`。
- 工作目录固定为 Harness root。
- 不经过 shell。
- 成功时输出 `conclusion = success`。
- 失败时输出 `conclusion = failed` 和 `exit_code`。
- `stdout` / `stderr` 进入摘要字段。

执行结果会进入 `adapter_result`：

- `normalized_result.kind = ci_check`
- `normalized_result.refs[]` 包含 `ci_conclusion`
- `normalized_result.metrics.duration_ms` 记录耗时
- `normalized_result.summary` 使用 check 名称
- `output_hash` 保存原始执行输出摘要

当前仍待深化：

- `ci.fetch_logs`
- 远端 CI provider 调用

## 18. MCP Adapter 真实执行器当前边界

当前 Runtime 已能真实执行 `mcp.invoke`：

- CLI：`adapter invoke --execute-adapter --input-json <json>`。
- Runtime：`recordAdapterInvocation()` 在 policy / approval 通过后调用 `executeAdapterOperation()`。
- Executor：`src/runtime/adapter-executor.mjs`。
- Operation：`mcp.invoke`。

`mcp.invoke` 当前输入契约：

```text
tool
command
args[]
```

当前行为：

- 使用 `execFile` 执行 `command + args`。
- 工作目录固定为 Harness root。
- 不经过 shell。
- 输出 `tool`、`exit_code`、`duration_ms`、`stdout`、`stderr`。
- `stdout` / `stderr` 进入摘要字段。

执行结果会进入 `adapter_result`：

- `normalized_result.kind = mcp_call`
- `normalized_result.refs[]` 包含 `mcp_tool`
- `normalized_result.metrics.duration_ms` 记录耗时
- `normalized_result.summary` 使用 tool 名称
- `output_hash` 保存原始执行输出摘要

当前仍待深化：

- MCP server session / transport 生命周期
- MCP 输出与 Trace Center 的 correlation key

## 19. MCP Resource 真实执行器当前边界

当前 Runtime 已能真实执行 `mcp.read_resource`：

- CLI：`adapter invoke --execute-adapter --input-json <json>`。
- Runtime：`recordAdapterInvocation()` 在 policy / approval 通过后调用 `executeAdapterOperation()`。
- Executor：`src/runtime/adapter-executor.mjs`。
- Operation：`mcp.read_resource`。

`mcp.read_resource` 当前输入契约：

```text
resource
path
```

当前行为：

- 读取 Harness root 内本地文件资源。
- `path` 必须解析在 Harness root 内。
- 越界路径会失败，不读取 root 外文件。
- 输出 `resource`、`path`、`bytes`、`duration_ms`、`content`。
- `content` 进入摘要字段，长内容会截断。

执行结果会进入 `adapter_result`：

- `normalized_result.kind = mcp_call`
- `normalized_result.refs[]` 包含 `mcp_resource`
- `normalized_result.metrics.duration_ms` 记录耗时
- `normalized_result.metrics.bytes` 记录资源字节数
- `normalized_result.summary` 使用 resource 名称
- `output_hash` 保存原始执行输出摘要

当前仍待深化：

- MCP server session / transport 生命周期
- 资源内容敏感信息策略
- MCP resource 与 Trace Center 的 correlation key

## 20. Human Approval Adapter 真实执行器当前边界

当前 Runtime 已能真实执行 `human_approval.record_decision`：

- CLI：`adapter invoke --execute-adapter --input-json <json>`。
- Runtime：`recordAdapterInvocation()` 在 policy / approval 通过后调用 `executeAdapterOperation()`。
- Executor：`src/runtime/adapter-executor.mjs`。
- Operation：`human_approval.record_decision`。

`human_approval.record_decision` 当前输入契约：

```text
decision
approver
reason
scope
```

当前行为：

- `decision` 只接受 `approved` 或 `rejected`。
- `approver` 必填。
- 输出 `decision`、`approver`、`reason`、`scope`、`decided_at`。
- 非法 decision 会失败并留下 failed adapter result evidence。

执行结果会进入 `adapter_result`：

- `normalized_result.kind = human_decision`
- `normalized_result.refs[]` 包含 `decision`
- `normalized_result.refs[]` 包含 `approver`
- `normalized_result.summary` 使用 decision
- `output_hash` 保存原始执行输出摘要

当前仍待深化：

- 与现有 approval broker 的 approval file 生命周期关联
- Human decision 与 Policy / Trace 的 record 级 correlation key

## 21. Human Approval Request 真实执行器当前边界

当前 Runtime 已能真实执行 `human_approval.request_decision`：

- CLI：`adapter invoke --execute-adapter --input-json <json>`。
- Runtime：`recordAdapterInvocation()` 在 policy / approval 通过后调用 `executeAdapterOperation()`。
- Executor：`src/runtime/adapter-executor.mjs`。
- Operation：`human_approval.request_decision`。

`human_approval.request_decision` 当前输入契约：

```text
request
approver_group
scope
```

当前行为：

- `request` 必填。
- `approver_group` 必填。
- 输出 `decision = pending`。
- 输出稳定 `approval_id`。
- 输出 `approver_group`、`request`、`scope`、`requested_at`。
- 缺少审批责任方会失败并留下 failed adapter result evidence。

执行结果会进入 `adapter_result`：

- `normalized_result.kind = human_decision`
- `normalized_result.refs[]` 包含 `decision = pending`
- `normalized_result.refs[]` 包含 `approver`
- `normalized_result.refs[]` 包含 `approval_id`
- `normalized_result.summary` 使用 pending
- `output_hash` 保存原始执行输出摘要

当前仍待深化：

- 与现有 approval broker 的 approval file 生命周期关联
- Human approval request 与 Policy / Trace 的 record 级 correlation key

## 22. Recovery Approval 当前边界

当前 Recovery artifact snapshot restore 已接入 Approval Broker：

- `recoverRun()` 在存在 `affected_artifacts[]` 时标记 `required_approval = true`。
- `executeRecovery()` 未拿到 approved decision 时返回 `approval_required`，不会恢复 artifact snapshot。
- Workbench Recovery Center 展示 approval 状态和 `approval_id`。
- Workbench `审批决策` 表单调用 `/api/approvals/decide` 记录 decision。
- 审批通过后再次执行 recovery，才能 restore artifact snapshot、重新 validation 并进入 `recovered`。

当前边界：

- 恢复范围仍是 run 内 evidence artifact snapshot，不直接改写用户工作区文件。
- 审批记录是本地结构化文件和 event ledger，不是外部组织审批系统。
- 仍待补齐 expiry、责任链、外部签名锚点和组织级 audit anchor。

## 23. Workbench Adapter 真实执行输入当前边界

当前 Workbench Adapter Registry 已支持真实执行输入：

- API：`POST /api/adapters/invoke`。
- 表单：`Adapter Registry` -> `Invoke Adapter`。
- 控件：`Execute Adapter`。
- 控件：`Input JSON`。
- 保留：`Output JSON` 手填结果模式。

API 当前输入契约：

```text
execute_adapter
input
output
status
```

当前行为：

- `execute_adapter = true` 时调用 Runtime executor。
- `input` 会进入 `recordAdapterInvocation({ executeAdapter, input })`。
- `execute_adapter = false` 时保留手填 `status` / `output`。
- 表单提交后刷新 snapshot。
- 当前测试覆盖 Workbench 触发 `ci.run_check` 真实执行并生成 `ci_check` evidence。

当前仍待深化：

- 页面根据 Adapter manifest 自动生成输入字段。
- recovery approval 与 adapter evidence 的页面内详情联动。

## 24. Adapter 与 Trace Record 级关联当前边界

当前 Adapter invocation 已具备 record 级 trace correlation：

- Runtime 为 Adapter invocation 生成稳定 `correlation_id`。
- `adapter.invocation.requested` 事件写入 `result.correlation`。
- `adapter.invocation.completed` 事件写入 `result.correlation`。
- `adapter_result` evidence 写入 `payload.correlation`。
- Trace import / pull 会从 trace row 顶层、`metadata`、request body 或 response body 提取 correlation 字段。
- Trace record 摘要保留 `correlation`，仍不保存 raw prompt 或 raw response。
- Evidence Detail 返回 `related_trace_records[]`。
- Trace Detail 返回 `related_evidence[]`。
- Trace Detail 的 `related_events[]` 会包含同一 `correlation_id` 的 Adapter invocation events。

当前匹配主键：

```text
correlation_id
```

当前仍待深化：

- evidence 与 trace record 的语义级匹配。
- adapter invocation 专用详情视图。

## 25. Workbench Trace 图谱当前边界

当前 Workbench 已具备 Trace 图谱节点联动：

- `buildWorkbenchSnapshot()` 暴露 `trace_graphs[]`。
- 图谱以 `run_id` 为边界。
- 节点类型包括 `run`、`event`、`evidence`、`trace`、`trace_record`、`recovery_execution` 和 `recovery_action`。
- 边类型包括 `run_event`、`run_evidence`、`run_trace`、`trace_record`、`event_evidence_ref`、`event_trace_ref`、`run_recovery_execution`、`recovery_action` 和 `correlates`。
- `correlates` 使用 `correlation_id` 连接 `adapter_result` evidence 与 trace record。
- Workbench 页面包含 `Trace 图谱`、`Trace 图谱节点` 和 `Event 详情` 面板。
- 图谱 evidence 节点联动 Evidence Detail。
- 图谱 trace / trace_record 节点联动 Trace Detail。
- 图谱 event 节点联动 Event Detail。
- 图谱 recovery action 节点展示 action、execution 和 recovery id。
- 图谱仍遵守 hash-only trace 边界，不展示 raw prompt 或 raw response。

当前仍待深化：

- 图谱缩放、筛选、展开折叠和跨 Run 对比。
- evidence 与 trace record 的语义级匹配。

## 26. Instance 冻结范围当前边界

当前 InstanceLock 已冻结运行边界：

- `repo_set[]`：repo id、root、branch、role。
- `branch`：实例级目标分支。
- `workspace`：root 和 mode；root 必须留在 Harness root 内。
- `target_paths[]`：本次运行允许触达的目标路径；路径必须留在 Harness root 内。
- `environment`、`actors[]`、`approvers[]`：运行环境、执行者和审批责任方。
- `permissions[]`：capability、resource scope、effect、enforceability。
- `adapter_bindings[]`：adapter id、kind、trust level、operations。
- `secret_profile`：profile id、required、refs。
- `policy_overrides`：实例级策略覆盖。
- `delivery_settings`：交付模式与自动推进开关。

当前入口：

```powershell
node scripts/harness-next.mjs instance create --root <repo> --package-lock <package.lock.json> --instance-config-file <instance.config.json>
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --instance-config-json "<json>"
```

当前仍待深化：

- Policy validation 读取 Instance 权限、target path、adapter binding 和 secret profile 后再判定受控 mutation。
- Governance / Audit 视图展示 Instance 冻结边界与运行事实之间的对应关系。
