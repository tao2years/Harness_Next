# Harness_Next 完整需求当前审计

更新时间：2026-06-15

## 最新审计增量：Workbench Task DAG Readiness

Task graph / DAG readiness 已进入 Workbench Lifecycle Detail：

```text
docs/trace/2026-06-15-workbench-task-dag-readiness.md
```

已关闭的缺口：

- Workbench snapshot 已暴露 `runs[].task_graph`。
- Lifecycle Detail 已暴露 `task_graph`。
- Task graph 已合并 PackageLock task DAG、最新 stage execution、task queue 与 task lease。
- Lifecycle Detail 已展示每个 task 的 ready、completed、queued、running、blocked、failed 状态。
- Lifecycle Detail 已展示 task 级 constraint / acceptance 失败原因。

仍未完成的执行引擎成品缺口：

- Task graph 与 trace graph / evidence / event detail 的节点联动尚未完成。
- constraint / acceptance 失败后的恢复或补证据操作入口尚未完成。
- per-stage / per-capability 细粒度并发预算尚未实现。

## 最新审计增量：Task Scheduler Parallel Ready Budget

Task Scheduler 已经支持同一 DAG 层多个 ready task 的预算化续队：

```text
docs/trace/2026-06-15-task-scheduler-parallel-ready-budget.md
```

已关闭的缺口：

- `next_action.task_ids` 已表达当前全部 ready task。
- 自动续队已支持批量读取 ready task 列表。
- 自动续队结果已记录 requested、enqueued、duplicate 与 budget skipped task。
- 分叉 DAG 已能在预算允许时于单 tick 内完成 `prepare -> lint/unit -> package`。

仍未完成的执行引擎成品缺口：

- Task graph / DAG readiness 已在后续增量落地。
- Task Runtime UI 已在后续增量展示 constraint / acceptance 失败细节。
- per-stage / per-capability 细粒度并发预算尚未实现。

## 最新审计增量：Workbench Task Runtime Detail

Task Runtime 已经从 Run 列表总览和 Governance Audit 面板继续下钻到 Lifecycle Detail：

```text
docs/trace/2026-06-15-workbench-task-runtime-detail.md
```

已关闭的缺口：

- Lifecycle Detail 已暴露 `task_runtime`。
- Lifecycle Detail 已展示 Task Queue 汇总。
- Lifecycle Detail 已展示 Task Lease 汇总。
- Lifecycle Detail 已逐条展示 queue job 的状态、worker、reason、conflicting lease。
- Lifecycle Detail 已逐条展示 lease 的状态、worker、expires、released 或 expired。

仍未完成的执行引擎成品缺口：

- 复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。
- Task graph / DAG readiness 已在后续增量落地。
- Task Runtime UI 已在后续增量展示 constraint / acceptance 失败细节。

## 最新审计增量：Workbench Task Scheduler Governance

Task Scheduler / Task Worker 的治理事实已经进入 Workbench：

```text
docs/trace/2026-06-15-workbench-task-scheduler-governance.md
```

已关闭的缺口：

- Workbench snapshot 已暴露 `runs[].task_runtime`。
- Workbench snapshot 已暴露 `governance.audit.latest_report.task_scheduler`。
- Workbench snapshot 已暴露 `governance.audit.latest_report.task_runtime_runs[]`。
- Run 列表已展示 Task Queue、Task Lease、conflicts、expired、skipped。
- Governance Audit 面板已展示 `Task Scheduler Governance` 卡片。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task Scheduler Governance Audit

Task Scheduler / Task Worker 的失败与冲突事实已经进入 Governance Audit：

```text
docs/trace/2026-06-15-task-scheduler-governance-audit.md
```

已关闭的缺口：

- Governance Audit 已覆盖 task scheduler daemon failed。
- Governance Audit 已覆盖 task scheduler stale worker job failed。
- Governance Audit 已覆盖 task worker lease conflict。
- Governance Audit 已覆盖 expired task lease。
- Governance Audit 已覆盖 completed task duplicate skip。
- Report body 新增 `task_scheduler` 与 `runs[].task_runtime`。
- Coverage 新增 task scheduler / task runtime 计数字段。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task Scheduler 同 Tick 连续消费

Task Scheduler 已经从跨 tick 推进自动续队 task，推进为同 tick 按预算连续消费：

```text
docs/trace/2026-06-15-task-scheduler-same-tick-drain.md
```

已关闭的缺口：

- 自动续队后的 task 不再必须等待下一次 scheduler tick。
- `maxJobsPerRun` 成为同一 run 内连续推进 task DAG 的预算上限。
- 只有 worker 真实产生 `task_completed` 后才触发自动续队，避免 blocked / skipped 场景重复入队。
- Scheduler result 保留旧字段 `auto_enqueue`，并新增 `auto_enqueues[]` 用于完整记录同 tick 多次续队。
- 测试已证明 `prepare -> verify` 可在单 tick 内完成并让 run 进入 `completed`。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task 并发 Lease 冲突控制

Task Worker 已从记录 lease 推进为使用 lease 保护同 task 并发执行：

```text
docs/trace/2026-06-15-task-concurrency-lease-guard.md
```

已关闭的缺口：

- 同一 run / stage / task 的未过期 active lease 会阻止第二个 worker 执行。
- 过期 active lease 会被标记为 expired，并允许后续 worker 继续。
- 重复入队的已完成 task 会被跳过，避免重复执行 adapter。
- lease conflict、expired lease、duplicate skip 都会写入事件链。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task Scheduler Daemon 与云端配置

Task Scheduler 已从手动 tick 推进为可托管 daemon：

```text
docs/trace/2026-06-15-task-scheduler-daemon-cloud-config.md
```

已关闭的缺口：

- Task Scheduler daemon 具备部署级 lock。
- Task Scheduler daemon 支持 bounded tick 和 disabled session。
- ProjectProfile 可配置 `default_task_scheduler_daemon`。
- RunRequest 可覆盖 `execution.task_scheduler_daemon`。
- Daemon session 记录最终参数与 `config_source`。
- Workbench snapshot 可读取 task scheduler latest / daemon / lock / event log。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task Scheduler Next-Action Auto Enqueue

Task Scheduler 已能根据 Runtime 输出的 next-action 自动续队：

```text
docs/trace/2026-06-15-task-scheduler-next-action-auto-enqueue.md
```

已关闭的缺口：

- Scheduler 不再只处理外部预先入队的 task。
- Scoped task 执行完成后，`next-action.json` 可以被 scheduler 消费。
- 后续可执行 task 会自动生成 queue job。
- Scheduler session 记录自动续队数量和明细。
- 自动续队复用 `task.scheduler.queued` 事件链，保持事实来源一致。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task Scoped Executor

Task Worker 已从 stage 包装层推进为指定 task 执行入口：

```text
docs/trace/2026-06-15-task-scoped-executor.md
```

已关闭的缺口：

- Task Worker 不再无条件推进整个 current stage。
- Queue job 的 `task_id` 已真实约束 Runtime 执行范围。
- 同一 stage 内的前置 task 完成事实可被后续 task scope 执行复用。
- Stage validation / advance 已延迟到全部 task 完成后触发。
- `next-action.json` 可以在 task scope 部分完成后指向下一个可执行 task。

仍未完成的执行引擎成品缺口：

- Workbench 尚未展示 task scope 执行记录与 DAG 进度。
- Run 详情页 task queue / lease 逐条明细已在后续增量落地。

## 最新审计增量：Task Scheduler Worker / Lease / Stale Retry

Task 级调度执行面已进入 Runtime 主链：

```text
docs/trace/2026-06-15-task-scheduler-worker-lease.md
```

已关闭的缺口：

- Task queue 不再只存在于设计文档，已落入 `.harness/runs/{run-id}/executions/tasks/queue/`。
- Task worker 可以消费 pending job，并通过现有 Runtime Kernel 推进 stage/task 执行。
- Task lease 已落入 `.harness/runs/{run-id}/executions/tasks/leases/`，支持 acquired / released / renewed。
- Task worker heartbeat 已落地，scheduler 可以识别 stale running job。
- Task scheduler 可以跨 run 扫描并处理 task queue。
- CLI 已有任务级调度入口：`run queue-task`、`run task-worker`、`run task-heartbeat`、`run task-scheduler`、`run renew-task-lease`。

仍未完成的执行引擎成品缺口：

- Run 详情页 task queue / lease 逐条明细已在后续增量落地。
- 更复杂 DAG 下的并行 ready task 预算分配策略已在后续增量落地。

## 最新审计增量：Task 后置验收 Evaluator

Task acceptance 已进入 Runtime 主链：

```text
docs/trace/2026-06-15-task-acceptance-evaluator.md
```

已关闭的缺口：

- `HarnessSpec.stages[].tasks[].acceptance[]` 可以被编译。
- `task-graph.json` 会输出 acceptance。
- Runtime 会在 capability execution 后写入 `acceptance.evaluated`。
- 验收失败会写入 `task.acceptance_failed`。
- 验收失败会创建 `on_error` checkpoint。
- `next-action.json` 会输出 `acceptance_failed`。
- `resume-stage` 可复用已有 capability evidence，在补齐验收条件后继续推进。

仍未完成的执行引擎成品缺口：

- 完整约束 / 验收 DSL 尚未实现。
- Task Scheduler worker / retry / lease 尚未下沉。
- Workbench Task Runtime UI 已在后续增量展示 constraint / acceptance 明细。

## 最新审计增量：Task 约束求值与确认暂停

Task Runtime 已经具备前置约束求值和确认暂停能力：

```text
docs/trace/2026-06-15-task-constraints-confirmation-runtime.md
```

已关闭的缺口：

- Task constraints 不再只是设计字段，已经进入 runtime plan 和 run task graph。
- Runtime 会在 `task.ready` 前写入 `constraint.evaluated`。
- 约束失败会写入 `task.blocked` 并刷新 `next-action.json`。
- `need_confirm` task 会暂停在 confirmation next-action。
- `resume-stage` 可以通过结构化 confirmation 输入继续推进。
- 确认恢复会复用已产生的 capability evidence，避免重复执行 adapter。

仍未完成的执行引擎成品缺口：

- 后置约束 / acceptance evaluator 尚未独立成层。
- 约束表达式语言仍是内置集合，不是完整 DSL。
- Task Scheduler worker / retry / lease 尚未下沉到 task 层。
- Workbench confirmation UI 尚未直接消费 `next-action.json`。

## 最新审计增量：Task DAG Runtime 投影与任务生命周期

Task DAG 已从设计概念进入 PackageLock 和 Run 事实链：

```text
docs/trace/2026-06-15-task-dag-runtime-projection.md
```

已关闭的缺口：

- `HarnessSpec.stages[].tasks[]` 可以被编译。
- 旧版 `stages[].capabilities[]` 会自动生成顺序 task。
- `PackageLock.runtime_plan.task_graph` 已生成。
- Run 目录已生成 `task-graph.json`、`next-action.json` 和 `logs/runtime.log`。
- Stage execution record 已记录 `tasks[]`。
- Runtime 已写入 `task.ready`、`task.started`、`task.completed` / `task.failed`。
- Task 生命周期已创建 `before_task_start`、`after_task_complete`、`on_error` checkpoint。

仍未完成的执行引擎成品缺口：

- Task constraint evaluator 已支持前置内置表达式，后置 acceptance evaluator 尚未独立成层。
- Task `need_confirm` 已进入 confirmation 暂停 / resume 链路，Workbench UI 仍需进一步消费该信号。
- Task Scheduler 还未下沉并发、retry、lease。
- `runtime.log` 还没有 offset 同步器和脱敏规则全集。

## 最新审计增量：CodeAgentCLI Execute 超时与失败恢复链路

`codeagentcli.execute` 的真实失败和超时路径已经进入 Runtime 事实链：

```text
docs/trace/2026-06-15-codeagentcli-timeout-failure-recovery.md
```

已关闭的缺口：

- 非零退出码会沉淀为 `conclusion: failed`、`exit_code`、`error_code` 和 diagnostics。
- 执行超时会沉淀为 `conclusion: timeout`、`timed_out`、`timeout_ms`、`signal` 和 diagnostics。
- `recordAdapterInvocation()` 会把失败 / 超时 invocation 记录为 failed。
- 失败 / 超时的 `adapter_result` Evidence 会被标记为 invalid。
- required evidence gate 不会被失败 Evidence 满足。
- `validateRunById()` 会阻断当前 run。
- `recoverRun()` 会生成 `missing_required_evidence` 恢复计划。

## 最新审计增量：Cloud Config 默认策略集来源审计联动

Cloud Config Center 默认策略集来源项已经接入 Governance Audit finding detail：

```text
docs/trace/2026-06-15-cloud-policy-source-finding-linkage.md
```

已关闭的缺口：

- ProjectProfile 默认策略集 resolved source 节点可以携带审计 detail-link。
- unresolved policy set 节点可以携带审计 detail-link。
- 节点包含 `data-policy-set-id` 和 `data-policy-source`，便于后续更细粒度定位。
- 复用现有 `/api/audit/report/detail`，不新增旁路详情机制。
- Workbench 测试确认 selected finding 的 `refs.resolution_sources[]` 保留。

剩余缺口：

- package policy snapshot 来源已补充 registry event hash 与 audit anchor 引用。
- `codeagentcli.execute` 与 ccrt trace provider 的真实 query 级关联已落地，见 `docs/trace/2026-06-15-codeagentcli-ccrt-query-correlation.md`。
- 长任务超时、真实模型调用失败和恢复链路已落地，见 `docs/trace/2026-06-15-codeagentcli-timeout-failure-recovery.md`。

## 最新审计增量：CodeAgentCLI Execute Dogfood Smoke

真实外部项目 dogfood 已经沉淀为可重复执行的 smoke 脚本：

```text
docs/trace/2026-06-15-codeagentcli-execute-dogfood-smoke.md
```

已关闭的缺口：

- 新增 `scripts/dogfood-codeagentcli-execute.mjs`。
- 新增 `npm run dogfood:codeagentcli -- --root <external-repo>`。
- 脚本可在任意外部项目根目录生成 dogfood Package / Instance / Run。
- 脚本会执行真实 `recordAdapterInvocation({ executeAdapter: true })`。
- 脚本会验证 `adapter_result` Evidence、`codeagentcli_execute` normalized result、validation pass 和 `hook.gateway.blocked = 0`。
- 自动化测试使用 fake runtime host 覆盖 dogfood 主链，不依赖真实模型调用。
- `--write-inputs` 支持把生成的 dogfood spec/input 持久化到 `.harness/dogfood/codeagentcli-execute/`。

剩余缺口：

- `codeagentcli.execute` 与 ccrt trace provider 的真实 query 级关联已落地，见 `docs/trace/2026-06-15-codeagentcli-ccrt-query-correlation.md`。
- 长任务超时、真实模型调用失败和恢复链路仍需专项验证。
- Workbench Adapter invoke 表单仍可进一步按 manifest 自动生成 `codeagentcli.execute` 输入字段。

## 最新审计增量：MOCO CodeAgentCLI Execute 外部项目验证

`codeagentcli.execute` 已完成真实外部项目 dogfood：

```text
docs/trace/2026-06-15-moco-codeagentcli-execute-dogfood.md
```

已关闭的缺口：

- 在隔离目录克隆 `git@github.com:tao2years/MOCO.git`。
- 使用真实 `codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next` 加载当前插件。
- 确认插件命令路由为 `/harness-next:harness`。
- 在 MOCO 中编译 `moco-codeagentcli-execute-dogfood` PackageLock。
- 创建 InstanceLock，冻结 `codeagentcli.execute` 权限和 runtime_host adapter binding。
- 执行真实 `recordAdapterInvocation({ executeAdapter: true })`，由 Runtime adapter executor 调用本机 `codeagentcli`。
- 生成 `adapter_result` Evidence，`normalized_result.kind = codeagentcli_execute`。
- 干净 Run `run-codeagentcli-isolated` 的 `validateRunById` 结果为 pass。
- 干净 Run 的 `hook.gateway.blocked` 计数为 `0`。

Dogfood 发现并修复：

- 内层 CodeAgentCLI hooks 会写回外层 latest run，导致嵌套 Runtime Host 调用产生 hook side-effect。
- `scripts/hook-bridge.mjs` 新增 `HARNESS_HOOK_BRIDGE_DISABLED`。
- `codeagentcli.execute` 默认注入 `HARNESS_HOOK_BRIDGE_DISABLED=1`。
- 需要采集内层 hooks 时可显式传入 `capture_hooks: true`。

剩余缺口：

- Cloud Config Center 默认策略集来源项到 Governance finding detail 的点击联动已在后续增量落地。
- package policy snapshot 来源已补充 registry event hash 与 audit anchor 引用。
- 外部 dogfood smoke 已在后续增量落地。

## 最新审计增量：ProjectProfile 默认策略集来源明细

ProjectProfile 默认策略集已经从“解析数量展示”推进为“来源可解释展示”：

```text
docs/trace/2026-06-15-project-profile-policy-source-detail.md
```

已关闭的缺口：

- Governance Audit Report 为已解析默认策略集输出 `resolution_sources[]`。
- 每个来源项包含 `policy_set_id`、`source`、`source_label`、`status`、`policy_rule_count` 和 `source_ref`。
- Formalized Evolution policy 来源会记录 `policy_id`、`target_hash`、`applied_by` 和 `review_ref`。
- Package policy snapshot 来源会记录 `package_id`、`version`、`package_hash` 和 `signature_status`。
- unresolved finding 的 refs 会带上已解析项来源摘要，支持部分成功、部分失败的审计解释。
- Workbench Cloud Config ProjectProfile 卡片展示来源标签、状态、规则数量和来源引用摘要。

剩余缺口：

- Cloud Config Center 默认策略集来源项到 Governance finding detail 的点击联动已在后续增量落地。
- package policy snapshot 来源已补充 registry event hash 与 audit anchor 引用。

## 最新审计增量：Auto Driver Daemon 云端配置来源

Auto Driver Scheduler Daemon 的部署参数已经进入云端配置契约：

```text
docs/trace/2026-06-15-auto-driver-daemon-cloud-config.md
```

已关闭的缺口：

- ProjectProfile schema 新增 `default_auto_driver_daemon`。
- RunRequest schema 新增 `execution.auto_driver_daemon`。
- Runtime daemon 会解析 ProjectProfile 默认值、RunRequest 草稿覆盖和显式参数覆盖。
- `enabled:false` 会写入 disabled session，不抢 daemon lock。
- daemon session 记录最终生效参数和 `config_source`。
- Workbench snapshot 暴露 daemon 参数与来源。

剩余缺口：

- `codeagentcli.execute` adapter 外部项目 dogfood 已完成，后续可沉淀为自动化 e2e smoke。
- 默认策略集解析来源展示、点击联动和 package policy snapshot audit anchor 引用已落地。

## 最新审计增量：Lifecycle Recovery Governance Audit

Lifecycle Recovery phase 已经进入 Governance Audit coverage：

```text
docs/trace/2026-06-15-lifecycle-recovery-governance-audit.md
```

已关闭的缺口：

- Governance Audit Report 新增 `lifecycle_recoveries`。
- Coverage 新增 lifecycle recovery phase、needs recovery、failed phase、waiting phase、recommended action 等统计。
- Finding 覆盖 lifecycle event log invalid、needs recovery、manual required、approval required、partial execution。
- Workbench Governance Audit 面板新增 `Lifecycle Recovery Governance`。
- Workbench snapshot 的 latest report 摘要带出 lifecycle recovery records。

剩余缺口：

- Auto Driver Daemon 云端配置来源已在后续增量落地。
- `codeagentcli.execute` adapter 外部项目 dogfood 已在后续增量落地。
- 默认策略集解析来源展示已在后续增量落地。

## 最新审计增量：Workbench Approval Signal Autofill

审批信号已经从运行事实自动进入 Workbench 决策入口：

```text
docs/trace/2026-06-15-workbench-approval-signal-autofill.md
```

已关闭的缺口：

- Workbench snapshot 新增顶层 `approvals`。
- 每个 run summary 新增 approval records 与 latest pending approval。
- approval 来源可区分 stage execution、Auto Driver 和 recovery。
- Approval Decision 表单自动填入最新 pending `run_id` 与 `approval_id`。
- Runtime run status 的 pending approval 统计已修正。

剩余缺口：

- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- `codeagentcli.execute` adapter 外部项目 dogfood 已在后续增量落地。

## 最新审计增量：Auto Driver Scheduler Daemon

Auto Driver scheduler 已经从手动单次 tick 推进为可托管守护循环：

```text
docs/trace/2026-06-15-auto-driver-scheduler-daemon.md
```

已关闭的缺口：

- Runtime 新增 `runAutoDriverSchedulerDaemon()`。
- CLI 新增 `run auto-driver-daemon`。
- daemon 具备部署级 lock，防止多实例重复消费 queue。
- daemon 支持 bounded tick，云端定时任务可用 `--max-ticks 1`。
- daemon session、lock 和 tick 事件都落入 `.harness/scheduler/auto-driver/`。
- Workbench snapshot 暴露 daemon session 与 lock 状态。
- Workbench Run 列表展示 daemon 状态与 tick 数。

剩余缺口：

- Workbench Approval Signal Autofill 已在后续增量落地。
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle Recovery Governance Audit 已在后续增量落地。

## 最新审计增量：Lifecycle Recover Runtime API

生命周期恢复已经从可观察视图推进为 Runtime 可执行入口：

```text
docs/trace/2026-06-15-lifecycle-recover-runtime-api.md
```

已关闭的缺口：

- `lifecycle_recovery.recommended_actions` 不再只用于展示，已由 `recoverLifecycleRun()` 消费。
- CLI 新增 `lifecycle recover`，支持规划模式和执行模式。
- Workbench 新增 `POST /api/lifecycle/recover` 与生命周期详情恢复操作。
- 恢复记录写入 `.harness/lifecycle/{lifecycle_id}/recovery/`。
- lifecycle record 写入 `latest_recovery`。
- lifecycle event ledger 记录恢复开始、动作完成和恢复完成。
- Auto Driver stale failure、pending queue、run recovery plan、pending approval 都有对应动作语义。

剩余缺口：

- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Workbench Approval Signal Autofill 已在后续增量落地。

## 最新审计增量：Workbench 云端配置治理面板

云端配置治理结果已经进入 Workbench Governance Audit 面板：

```text
docs/trace/2026-06-15-workbench-cloud-config-governance-panel.md
```

已关闭的缺口：

- Workbench snapshot 会从完整 Governance Audit Report 中补齐轻量 findings。
- Governance Audit 面板新增 `Cloud Config Governance` 卡片。
- 卡片展示 Cloud Config 总数、有效数、无效数、默认数、草稿数和事件数。
- 卡片展示 `cloud_config.*` finding。
- Workbench 测试覆盖渲染入口、coverage 和 finding subject。

剩余缺口：

- Cloud Config Center 到对应 Governance finding 的点击跳转已完成。
- ProjectProfile 默认策略集已接入正式策略审查，剩余是配置中心展示解析来源。

## 最新审计增量：云端配置校验进入治理审查

云端配置 schema validation 已进入 Governance Audit Report 和发布前治理审查：

```text
docs/trace/2026-06-15-cloud-config-governance-findings.md
```

已完成：

- Governance Audit Report 新增 `cloud_configs`。
- Governance coverage 新增 cloud config 总数、有效数、无效数、草稿数、默认数和事件数。
- cloud config event log 损坏会生成 `cloud_config_event_log_invalid` critical finding。
- cloud config schema invalid 会生成 `cloud_config_schema_invalid` error finding。
- Workbench 发布前审查会通过 latest Governance Audit Report 消费 cloud config finding。
- `/api/changes/publish` 会阻断 cloud config 导致的 failed audit。

因此，云端配置缺口已从“schema 能校验但治理审查不知道配置漂移”缩小为：

- Cloud Config Center 与 Governance Audit finding 已建立点击跳转关系。
- 配置中心 UI 已展示对应 Governance finding 的跳转。
- ProjectProfile 默认策略集已接入发布前治理审查，剩余是配置中心展示解析来源。

## 最新审计增量：云端 ProjectProfile 默认值推导

配置中心保存的 `ProjectProfile` 已经进入默认值推导链路：

```text
docs/trace/2026-06-15-cloud-project-profile-defaults.md
```

已完成：

- HarnessSpec 默认 runtime capability / trace 可从 ProjectProfile 推导。
- InstanceConfig 默认 repo、target paths、actors、permissions、adapter bindings 可从 ProjectProfile 推导。
- RunRequest 默认 trace 可从 ProjectProfile 推导。
- RunRequest 默认 spec_ref 可从已保存 HarnessSpec 草稿推导。
- 无效 ProjectProfile / HarnessSpec 草稿不会污染默认值推导。
- 测试覆盖 ProjectProfile 到 HarnessSpec / InstanceConfig / RunRequest 的映射。

因此，云端配置缺口已从“ProjectProfile 只能保存但不驱动后续配置”缩小为：

- ProjectProfile 默认策略集已接入发布前治理审查，剩余是配置中心展示解析来源。
- 将 schema validation finding 纳入 Governance Audit Report。
- 在 Workbench 配置中心展示默认值来源。

## 最新审计增量：云端 RunRequest 草稿启动 Run

配置中心保存的 `RunRequest` 草稿已经可以进入 Run 启动链路、写入 Runtime run facts，驱动 Stage Executor，并在 automatic 模式下触发 Runtime 自动执行：

```text
docs/trace/2026-06-15-cloud-run-request-to-run.md
```

已完成：

- `POST /api/runs/start` 支持 `run_request_source: "cloud_config"`。
- Run start 读取 `RunRequest.request`。
- Run start 读取 `RunRequest.instance_ref` 作为 Instance ID。
- Runtime 写入 `.harness/runs/{run_id}/run.request.json`。
- Runtime 追加 `run.request.captured` 事件。
- `RunRequest.spec_ref`、`inputs`、`execution`、`trace` 进入运行事实。
- Workbench snapshot 展示 `run_request` 摘要。
- `executeCurrentStage()` 默认读取 `RunRequest.inputs`。
- `executeCurrentStage()` 默认读取 `RunRequest.execution.auto_advance`。
- Stage execution record 写入 `input_source`。
- Runtime 新增 `executeRunAutoDriver()`。
- Workbench Run start 会为 automatic + auto_advance 的 RunRequest 触发 Auto Driver。
- Auto Driver 写入 `run.auto_driver.started` / `run.auto_driver.completed`。
- Workbench “启动 Run”表单可使用 RunRequest 草稿启动。
- 测试覆盖 cloud `RunRequest` 到 Runtime Run。

因此，云端配置缺口已从“RunRequest 已驱动 Stage Executor 但 automatic 模式还不能无人触发执行”缩小为：

- 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
- 将 schema validation finding 纳入发布前治理审查。
- Auto Driver Daemon 云端配置来源已在后续增量落地。

## 最新审计增量：云端 InstanceConfig 草稿进入 Instance Wizard

配置中心保存的 `InstanceConfig` 草稿已经可以进入实例化链路：

```text
docs/trace/2026-06-15-cloud-instance-config-to-instance.md
```

已完成：

- `POST /api/instances/wizard` 支持 `instance_config_source: "cloud_config"`。
- `POST /api/packages/install` 支持 `instance_config_source: "cloud_config"`。
- API 边界将 `repo_set[].path` 映射为 Runtime 内部 `repo_set[].root`。
- Workbench Instance Wizard 可使用 InstanceConfig 草稿生成 Instance。
- 测试覆盖 cloud `InstanceConfig` 到 InstanceLock。

因此，云端配置缺口已从“HarnessSpec 可进入主链路但 InstanceConfig 仍未实例化”缩小为：

- 配置中心 RunRequest 已在后续增量接入 Run 启动。
- 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
- 将 schema validation finding 纳入发布前治理审查。

## 最新审计增量：云端 HarnessSpec 草稿进入 Runtime 主链路

配置中心保存的 `HarnessSpec` 草稿已经可以进入 Package 发布与 Lifecycle 启动：

```text
docs/trace/2026-06-15-cloud-harness-spec-to-runtime.md
```

已完成：

- `POST /api/packages/publish` 支持 `spec_source: "cloud_config"`。
- `POST /api/lifecycle/start` 支持 `spec_source: "cloud_config"`。
- `POST /api/templates/create` 支持 `spec_source: "cloud_config"`。
- Workbench 发布表单可使用 HarnessSpec 草稿发布 Package。
- Workbench Lifecycle 表单可使用 HarnessSpec 草稿启动。
- 测试覆盖 cloud `HarnessSpec` 到 Package 和 Lifecycle / Run facts。

因此，云端配置缺口已从“配置可编辑但未进入 Runtime 主链路”缩小为：

- 配置中心 InstanceConfig 已在后续增量接入 Instance Wizard。
- 用配置中心 RunRequest 驱动 lifecycle / run 启动。
- 将 schema validation finding 纳入发布前治理审查。

## 最新审计增量：Workbench 云端配置契约中心

云端用户配置契约已经接入 Workbench：

```text
src/runtime/cloud-config.mjs
docs/trace/2026-06-15-workbench-cloud-config-center.md
```

已完成：

- Workbench snapshot 输出 `cloud_configs`。
- `GET /api/cloud-config` 返回四类配置对象、schema、校验状态和事件账本。
- `POST /api/cloud-config/save` 按 schema 校验并保存配置草稿。
- 配置草稿落在 `.harness/cloud-config/`。
- 配置保存写入 `.harness/cloud-config/events.jsonl`。
- Workbench 首页新增“云端配置契约”面板。

因此，云端配置缺口已从“字段边界和 schema 已有但 Workbench 不可编辑”缩小为：

- 配置中心 HarnessSpec 已在后续增量接入 compile / publish / lifecycle。
- 用配置中心 InstanceConfig 驱动 Instance Wizard。
- 用配置中心 RunRequest 驱动 lifecycle / run 启动。
- 将 schema validation finding 纳入发布前治理审查。

## 最新审计增量：云端配置 JSON Schema

云端用户配置契约已经推进为机器可校验 schema：

```text
schemas/cloud-config/project-profile.schema.json
schemas/cloud-config/harness-spec.schema.json
schemas/cloud-config/instance-config.schema.json
schemas/cloud-config/run-request.schema.json
```

已新增测试：

```text
test/cloud-config-schema.test.mjs
```

因此，云端配置缺口已从“字段边界有中文契约但不可机器校验”缩小为：

- Workbench 配置面已在后续增量接入 schema。
- 将云端 draft / compile / instance / run API 与 schema 错误返回格式对齐。
- 将 schema validation 接入发布前治理审查。

## 最新审计增量：云端用户配置契约

云端产品对接的用户配置边界已经形成正式契约：

```text
docs/design/cloud-config-contract.md
```

配置分为：

- ProjectProfile：项目、团队、仓库、默认 runtime / trace / policy。
- HarnessSpec：用户核心编排意图，包含 stage、transition、gate、capability binding、policy、context、trace、evolution。
- InstanceConfig：实例化边界，包含 repo、target paths、actors、permissions、adapter bindings、secret profile、delivery settings。
- RunRequest：单次运行输入，包含 request、spec ref、instance ref、inputs、execution 与 trace。
- PackageLock、InstanceLock 和 Run Facts：生成产物与运行事实，用户不直接编辑。

因此，云端配置缺口已从“字段边界未明确”缩小为：

- 配置契约 JSON Schema 已在后续增量落地。
- 将 Workbench 配置面与 HarnessSpec / InstanceConfig 字段对齐。
- 将云端 draft / compile / instance / run API 与本地 Runtime lock 文件对齐。

## 最新审计增量：Stage Executor 内部 Hook Gateway Slots

Runtime Stage Executor 的内部 Hook Gateway slots 已经落地：

- `before_stage`、`before_capability`、`after_capability`、`after_stage` 进入 `recordHookGatewayEvent()`。
- 内部 hook 使用 `provider: runtime`，与 CodeAgentCLI host hook 共享 policy、event、evidence、gateway record 和 correlation。
- `after_stage` 显式传入原始 stage id，避免 `advanceRun()` 后归属错误。
- stage execution record 写入 `hooks` 摘要。
- `before_capability` policy deny 会阻断真实 adapter 执行，并保持 run blocked。

因此，Hook Gateway 缺口已从“host hook 已进入 Gateway，内部 stage / capability slot 未接入”缩小为：

- blocked hook 对 CodeAgentCLI host 的同步阻断回传协议。
- Hook Gateway 与 trace provider 的跨系统 trace ref 关联。
- Governance Audit Report 正式报告体中的 Hook Gateway coverage / finding。

## 最新审计增量：Hook Gateway Runtime

Hook Gateway 首层 Runtime 入口已经落地：

- Runtime 入口为 `recordHookGatewayEvent()`。
- CodeAgentCLI hook bridge 已改为调用 Runtime Hook Gateway。
- Gateway 将 host hook 映射为 Harness internal slot。
- Gateway 复用 Runtime policy decision。
- Gateway 生成 `hook.gateway.received`、normalized host event、`hook_gateway` evidence 和 gateway record。
- policy deny 会生成 `hook.gateway.blocked` 与 `run.blocked`。
- Workbench run snapshot 和 governance coverage 已展示 Hook Gateway 摘要。

因此，Hook Gateway 缺口已从“没有 Kernel 级 Gateway 入口”缩小为：

- blocked hook 对 CodeAgentCLI host 的同步阻断回传协议。
- Hook Gateway 与 trace provider 的跨系统 trace ref 关联。
- Governance Audit Report 正式报告体中的 Hook Gateway coverage / finding。

## 最新审计增量：Runtime Stage Executor

Runtime 已具备按当前 stage capability plan 自动执行的同步执行器：

- Runtime 入口为 `executeCurrentStage()`。
- CLI 入口为 `run execute-stage`。
- Workbench API 为 `POST /api/runs/execute-stage`。
- 执行器从 `stage_contracts` / `runtime_plan` 读取当前 stage capability refs。
- 执行器从 `capability_plan` 解析 adapter operation。
- 执行链路复用 policy decision、Instance boundary、approval、adapter executor、adapter_result evidence、validation 和 advance。
- 执行事实写入 `.harness/runs/{run_id}/executions/stages/{execution_id}.json`。
- 事件链新增 `stage.execution.started` 和 `stage.execution.completed`。

因此，“Runtime 自动执行器”缺口已从“没有 stage/capability 调度入口”缩小为：

- Stage executor resume / recover。
- Adapter execution queue / 并发 / 重试 / 长任务租约。
- Human approval wait / resume 与 lifecycle recovery 联动。
- `codeagentcli.execute` adapter 的真实宿主执行。

## 原始目标

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

它不是普通 workflow builder，也不是普通 agent orchestrator。用户配置工程流程意图：模板、阶段、转移、输入输出、验收标准、能力绑定和少量策略选择。平台把这些意图编译成 Harness Package，并补齐治理能力：Context、Policy、Hook Gateway、Checkpoint、Evidence、Recovery、Trace、Evolution。

Runtime Kernel 加载 Package 和 Instance，驱动 Agent / Skill / Tool / MCP / Human，并以事件、证据、checkpoint、trace 的形式记录事实。

主链路固定为：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 当前已证明完成的系统能力

### Design / Spec

- `.harness/changes/{change_id}` 已支持需求变更工作区。
- Workbench Design Studio 可创建 change。
- Contract Editor 可编辑结构化 stage、transition、gate、capability binding、policy、trace、evolution 配置。
- 发布前审查可对 PackageLock diff、policy、context、governance audit finding 做阻断。

### Package / Registry

- `compilePackage()` 可把 spec 编译为 deterministic PackageLock。
- Package Registry 支持 publish、resolve、install、promote、rollback、deprecate、pin、unpin。
- Registry 有 append-only event ledger、signature、dependency graph、dependency policy、compatibility check。
- Registry audit 可锚定本地和远端 receipt，并支持 provider trust、JWKS、JWK、X.509、pin policy、online receipt verification。

### Instance / Runtime / Run

- InstanceLock 已冻结 repo、workspace、target paths、actors、approvers、permissions、adapter bindings、secret profile、delivery settings。
- Runtime 可启动 Run，写入 run.json、state.json、events.jsonl、checkpoint。
- Runtime 可按 evidence gate 校验当前 stage。
- Runtime 可根据 transition condition 推进 stage。
- Runtime 可记录 command evidence、file artifact evidence、adapter result evidence、approval decision。
- Policy decision 已覆盖 command、adapter、instance boundary、approval-gated command、formalized evolution policy rule。

### Context / Evidence / Trace / Recovery

- Context lifecycle 支持 load、inject、freeze、distill、unload、promote、govern。
- Evidence Browser 可展示 evidence，并支持 detail drilldown。
- Trace Center 支持 ccrt JSONL、SQLite、REST pull，且不保存 raw body。
- Trace Graph 已把 run event、evidence、trace、recovery、governance 节点串联。
- Recovery 支持 validation failure plan、checkpoint artifact rollback、approval-required execution。

### Governance / Evolution

- Governance Audit Report 汇总 registry、package policy、instance scope、run scope、policy violation、context drift、provider trust、receipt verification、formalized evolution governance。
- Evolution 支持 candidate extraction、review、promotion。
- Governance findings 可提取为 evolution candidate。
- Evolution promotion 可进入 rule / template / policy draft。
- Draft 支持 formalization review / apply。
- Formalized policy/rule 已进入 Runtime policy decision 和 Governance Audit coverage。

### Lifecycle

- Lifecycle Orchestrator 已把 Spec -> Package -> Registry -> Instance -> Run 串成统一入口。
- `.harness/lifecycle/` 已成为一等事实目录。
- Lifecycle Detail 已聚合 lifecycle event、run、run event、evidence、trace、context、recovery、evolution、audit finding。

## 当前仍未完成的核心缺口

### 1. Design -> Spec 的产品化建模仍偏弱

当前已有 change workspace 和 contract editor，但还不是完整的可视化流程建模器。缺口包括：

- Stage graph 的可视化编辑。
- 输入 / 输出 / artifact contract 的结构化编辑。
- acceptance criteria 与 evidence gate 的映射编辑。
- template 参数 schema 与 instance 参数之间的强绑定视图。

### 2. Hook Gateway 已有首层 Runtime 入口，内部 slot 已接入 stage executor

当前 CodeAgentCLI host hook 已进入 Kernel Hook Gateway，并形成 internal slot、policy、event、evidence 和 Workbench audit surface。Runtime 内部 `before_stage`、`before_capability`、`after_capability`、`after_stage` 也已接入 Gateway。剩余问题集中在 host 同步阻断回传、trace ref 关联和正式审计报告覆盖。

需要补齐：

- CodeAgentCLI host blocked 同步回传。
- Hook trace ref 关联增强。
- Governance Audit Report 正式 coverage / finding。

### 3. Runtime 自动驱动 Agent / Skill / Tool / MCP / Human 的闭环仍需深化

当前 Runtime 已有同步 stage executor，可以按当前 stage/capability plan 调度已绑定 adapter，记录 adapter_result evidence，并自动 validation / advance。剩余问题集中在长任务、恢复、队列、human wait/resume 和真实 `codeagentcli.execute` 宿主执行。

需要补齐：

- Stage executor resume / recover。
- Adapter execution queue / retry / lease。
- Human approval wait/resume。
- `codeagentcli.execute` adapter。
- codeagentcli host end-to-end dogfood。

### 4. Lifecycle recover / resume 仍未实现

Lifecycle 已能启动主链路并展示详情，但还不能从失败 phase 恢复。

需要补齐：

- Lifecycle phase state。
- Last completed phase detection。
- Resume from package / instance / run。
- Failed lifecycle recovery plan。
- Workbench resume / recover action。

### 5. Evolution 到模板版本链路仍未闭合

Formalized template improvement 目前能落到治理文件，但还没有自动进入 template registry 的版本化发布与 rollback。

需要补齐：

- Template improvement formalization diff。
- Template version bump。
- Template publish review。
- Template rollback provenance。

### 6. 外部项目真实 dogfood 仍需持续执行

需要用真实项目验证：

```text
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

验证对象优先：

- MOCO 测试项目。
- 一个干净临时 repo。
- 带 ccrt trace 的 codeagentcli 透传链路。

## 当前最高优先级

1. Auto Driver Daemon 云端配置来源已在后续增量落地。
2. Lifecycle resume / recover：让生命周期启动链路可按 phase 恢复。
3. Workbench approval signal 联动：把 stage execution / Auto Driver 中的 approval signal 自动带入审批操作。
4. Template evolution versioning：让 formalized template improvement 进入模板版本链。
5. 外部项目 dogfood：用真实 codeagentcli 验证端到端链路。
# 最新审计增量：ProjectProfile 默认策略集治理审查

`ProjectProfile.default_policy_set_ids` 已经从云端配置字段进入治理审查：

```text
docs/trace/2026-06-15-project-profile-default-policy-sets.md
```

已关闭的缺口：

- Governance Audit Report 输出 `cloud_configs.default_policy_sets`。
- 已保存 ProjectProfile 草稿会解析 `default_policy_set_ids[]`。
- 默认策略集可解析到 active Formalized Evolution policy。
- 默认策略集兼容解析到 registry package policy snapshot。
- 未解析默认策略集生成 `project_profile_default_policy_set_unresolved` error finding。
- Workbench `Cloud Config Governance` 卡片展示默认策略集解析覆盖度。

剩余缺口：

- Cloud Config Center 到 Governance finding 的点击跳转已完成。
- ProjectProfile 条目已展示默认策略集 resolved / unresolved，解析来源仍需更细标签。
# 最新审计增量：Cloud Config Center 与治理审计联动

Cloud Config Center 已经与 Governance Audit Report Detail 建立联动：

```text
docs/trace/2026-06-15-cloud-config-governance-linkage.md
```

已关闭的缺口：

- ProjectProfile 条目展示默认策略集解析结果。
- Cloud Config 条目展示关联 `cloud_config.*` finding。
- Cloud Config Center 点击 finding 节点打开 Governance Audit Report Detail。

剩余缺口：

- 默认策略集解析来源展示为更细的来源标签。
- 字段级 schema / governance 双重定位仍可继续增强。

# 最新审计增量：Stage Executor Resume

Stage Executor 已经从一次性执行推进到首段可恢复执行链路：

```text
docs/trace/2026-06-15-stage-executor-resume.md
```

已关闭的缺口：

- stage execution 写入 latest pointer。
- Runtime 新增 `resumeCurrentStageExecution()`。
- CLI 新增 `run resume-stage`。
- Workbench 新增 `POST /api/runs/resume-stage` 和 `Resume Stage` 操作。
- blocked validation 可以在补齐 evidence 后 resume，并继续 validation / advance。
- resume 记录 `stage.execution.resumed`，并保留 `resumed_from` 来源。

剩余缺口：

- `require_approval` 在内部 Hook Gateway `before_capability` slot 的 wait / resume 语义已在后续增量落地。
- Auto Driver 仍需后台队列、租约、暂停和自动 resume。
- Lifecycle 仍需 phase 级 resume / recover。

# 最新审计增量：Hook Gateway Approval Wait / Resume

Runtime 内部 Hook Gateway 的 `require_approval` 已从普通阻断中分离出来：

```text
docs/trace/2026-06-15-hook-gateway-approval-wait-resume.md
```

已关闭的缺口：

- Runtime 内部 `before_capability` 遇到 `require_approval` 时返回 `approval_required`。
- Runtime 内部 capability slot 不再把 `require_approval` 写成 `hook.gateway.blocked`。
- Adapter invocation 能继续生成结构化 `approval.requested`。
- 审批通过后，stage resume 能继续 adapter execution 并完成 validation / advance。
- CodeAgentCLI host hook deny 行为保持不变。

剩余缺口：

- Auto Driver approval wait 后的 lease 与自动 resume 已在后续增量落地。
- Lifecycle 需要 phase 级 approval wait / resume 汇总。
- Workbench 需要把 approval signal 与审批表单进一步联动。

# 最新审计增量：Auto Driver Lease / Resume

Auto Driver 已经从同步自动推进循环推进为具备 lease、pause 和 resume 事实的运行时对象：

```text
docs/trace/2026-06-15-auto-driver-lease-resume.md
```

已关闭的缺口：

- Auto Driver 启动时创建 lease 文件。
- Auto Driver 遇到 `approval_required` 或 blocked stage 时写入 paused lease。
- Runtime 新增 `resumeRunAutoDriver()`。
- CLI 新增 `run auto-driver` 和 `run resume-auto-driver`。
- Workbench 新增 `POST /api/runs/resume-auto-driver` 和 `Resume Auto Driver`。
- Workbench snapshot 暴露 `auto_driver.latest_lease` 和最近 driver records。
- 审批通过后，Auto Driver 能先 resume 当前 stage execution，再释放 lease 并完成 run。

剩余缺口：

- 队列 worker、lease 续约和 active lease 抢占保护已在后续增量落地。
- Lifecycle 仍需纳入 Auto Driver lease / pause / resume 状态。

# 最新审计增量：Auto Driver Queue / Worker / Lease Renewal

Auto Driver 已经具备队列任务、worker 执行、lease 续约和 active lease 抢占保护：

```text
docs/trace/2026-06-15-auto-driver-worker-lease-renewal.md
```

已关闭的缺口：

- Runtime 新增 `enqueueRunAutoDriver()`、`runAutoDriverWorker()`、`renewRunAutoDriverLease()`。
- CLI 新增 `run queue-auto-driver`、`run auto-driver-worker`、`run renew-auto-driver-lease`。
- Workbench 新增对应 API 和 `Queue Auto Driver`、`Run Auto Worker`、`Renew Auto Lease` 操作。
- Queue job 写入 `executions/auto/queue/{job_id}.json`。
- Worker job 状态写入 `pending`、`running`、`completed` 或 `failed`。
- Active lease 可以续约，并写入 `run.auto_driver.lease_renewed`。
- 未过期 active lease 会阻止新的 driver 抢占。
- 已过期 active lease 会被标记为 `expired`，并写入 `run.auto_driver.lease_expired`。

剩余缺口：

- scheduler tick、跨 run 调度、worker 心跳、stale retry 和 stale failure 已在后续增量落地。
- Lifecycle 仍需纳入 Auto Driver queue、worker、lease renewal、lease expired 状态。
- Workbench 需要把 approval signal 与审批表单进一步联动。

# 最新审计增量：Auto Driver Scheduler / Heartbeat / Stale Retry

Auto Driver 已经具备跨 run scheduler tick、worker heartbeat、stale retry 和 stale failure 事实：

```text
docs/trace/2026-06-15-auto-driver-scheduler-heartbeat.md
```

已关闭的缺口：

- Runtime 新增 `runAutoDriverScheduler()` 和 `recordAutoDriverWorkerHeartbeat()`。
- CLI 新增 `run auto-driver-scheduler` 和 `run auto-driver-heartbeat`。
- Scheduler tick 写入 `.harness/scheduler/auto-driver/` 全局事实。
- Scheduler tick 能扫描多个 run 的 pending queue job 并调用 worker。
- Worker 领取 job 时写入 attempt 和 heartbeat 字段。
- Running job 可以通过 heartbeat 更新活性。
- Stale running job 可以重新排队，并写入 `run.auto_driver.scheduler_requeued`。
- Retry 超限的 stale running job 会进入 failed，并写入 `run.auto_driver.scheduler_failed_stale_job`。
- Workbench snapshot 暴露 scheduler latest tick 与 queue heartbeat 字段。

剩余缺口：

- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle phase 级恢复视图已在后续增量落地，下一步是 Runtime API 执行动作。
- Workbench 可以继续扩展 Scheduler Console。

# 最新审计增量：Lifecycle Recovery Phase View

Lifecycle Detail 已经具备 phase 级恢复汇总：

```text
docs/trace/2026-06-15-lifecycle-recovery-view.md
```

已关闭的缺口：

- `buildLifecycleDetail()` 新增 `lifecycle_recovery`。
- `lifecycle_recovery.phases[]` 覆盖 run、Auto Driver queue、Auto Driver scheduler 和 Recovery plan。
- Auto Driver queue phase 汇总 pending / running / failed、heartbeat、requeue、stale failure 和 latest lease。
- Auto Driver scheduler phase 汇总 latest scheduler tick 和当前 run scheduler result。
- Recovery phase 汇总 plan、failure code、actions 和 executions。
- `lifecycle_recovery.status` 能识别 `completed`、`in_progress`、`needs_recovery` 和 `observed`。
- Workbench Lifecycle Detail 展示 `Lifecycle Recovery` 小节。

剩余缺口：

- Lifecycle recover Runtime API 已在后续增量落地，后续深化后台托管、审批联动和治理审计。
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Workbench 可以增加 phase drilldown。
