# Harness_Next 成品系统缺口矩阵

## 最新更新：Auto Driver Daemon 云端配置来源

更新时间：2026-06-15

本轮关闭 daemon 托管参数只能来自 CLI / Runtime 参数的问题：ProjectProfile 和 RunRequest 现在都可以声明 Auto Driver Scheduler Daemon 参数，Runtime 会记录最终生效参数和来源。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-daemon-cloud-config.md
```

已关闭：
- ProjectProfile schema 新增 `default_auto_driver_daemon`。
- RunRequest schema 新增 `execution.auto_driver_daemon`。
- Runtime daemon 解析云端配置并支持显式参数覆盖。
- disabled 配置写入 session 且不抢 lock。
- Workbench snapshot 暴露 daemon 参数与 `config_source`。

仍需深化：
- `codeagentcli.execute` adapter 与外部项目真实 dogfood 仍需执行。
- 默认策略集解析来源展示需要继续细化。

## 最新更新：Lifecycle Recovery Governance Audit

更新时间：2026-06-15

本轮关闭 Lifecycle Recovery phase 未进入 Governance Audit coverage 的缺口：审计报告现在会采集 lifecycle recovery phase、recommended actions、latest recovery execution 和 lifecycle event log，并在 Workbench Governance Audit 面板展示。

追踪文档：
```text
docs/trace/2026-06-15-lifecycle-recovery-governance-audit.md
```

已关闭：
- Governance Audit Report 新增 `lifecycle_recoveries`。
- Coverage 新增 lifecycle recovery phase、needs recovery、failed phase、waiting phase、recommended action 等统计。
- Finding 覆盖 lifecycle event log invalid、needs recovery、manual required、approval required、partial execution。
- Workbench Governance Audit 面板新增 `Lifecycle Recovery Governance`。

仍需深化：
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- `codeagentcli.execute` adapter 与外部项目真实 dogfood 仍需执行。
- 默认策略集解析来源展示需要继续细化。

## 最新更新：Workbench Approval Signal Autofill

更新时间：2026-06-15

本轮关闭审批信号需要手工复制到审批表单的问题：Workbench snapshot 已新增结构化 `approvals` 队列，Approval Decision 表单会自动加载最新 pending approval。

追踪文档：
```text
docs/trace/2026-06-15-workbench-approval-signal-autofill.md
```

已关闭：
- Workbench snapshot 顶层新增 `approvals`。
- 每个 run summary 新增 approval 统计、records 和 latest pending。
- approval 来源可区分 stage execution、Auto Driver 和 recovery。
- Approval Decision 表单自动填入最新 pending `run_id` 与 `approval_id`。
- Runtime pending approval 统计修正为读取 `pending` 状态。

仍需深化：
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- `codeagentcli.execute` adapter 与外部项目真实 dogfood 仍需执行。

## 最新更新：Auto Driver Scheduler Daemon

更新时间：2026-06-15

本轮关闭 scheduler tick 只能手动触发的问题：Runtime 已新增 `runAutoDriverSchedulerDaemon()`，可以通过部署级 lock 托管 scheduler tick 循环，并将 daemon session、lock 状态和 tick 事件写入 Harness 事实。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-scheduler-daemon.md
```

已关闭：
- Runtime API 新增 `runAutoDriverSchedulerDaemon()`。
- CLI 新增 `run auto-driver-daemon`。
- daemon lock 防止多个调度循环同时消费 queue。
- daemon session 写入 `.harness/scheduler/auto-driver/daemon/`。
- Scheduler event ledger 记录 daemon 生命周期。
- Workbench snapshot 展示 daemon 与 lock。
- Workbench Run 列表展示 daemon 状态。

仍需深化：
- Workbench Approval Signal Autofill 已在后续增量落地。
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle Recovery Governance Audit 已在后续增量落地。

## 最新更新：Lifecycle Recover Runtime API

更新时间：2026-06-15

本轮关闭 Lifecycle Recovery 只能观察、不能执行的问题：`recoverLifecycleRun()` 已经可以把生命周期详情中的建议动作转为恢复计划或恢复执行，并把恢复结果写回 lifecycle recovery 目录与 event ledger。

追踪文档：
```text
docs/trace/2026-06-15-lifecycle-recover-runtime-api.md
```

已关闭：
- Runtime API 新增 `recoverLifecycleRun()`。
- CLI 新增 `lifecycle recover`。
- Workbench 新增 `POST /api/lifecycle/recover`。
- Workbench Lifecycle Detail 新增 `规划恢复` 和 `执行恢复`。
- 恢复记录写入 `.harness/lifecycle/{lifecycle_id}/recovery/`。
- `lifecycle.json` 写入 `latest_recovery`。
- Lifecycle event ledger 记录恢复事实。

仍需深化：
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Workbench Approval Signal Autofill 已在后续增量落地。

## 最新更新：Workbench 云端配置治理面板

本轮关闭 Cloud Config 治理结果只存在于报告、缺少工作台可见面的缺口：Workbench Governance Audit 面板现在可以展示 Cloud Config coverage 和 `cloud_config.*` finding。

追踪文档：
```text
docs/trace/2026-06-15-workbench-cloud-config-governance-panel.md
```

已关闭：
- Workbench snapshot 从完整 Governance Audit Report 补齐轻量 findings。
- Governance Audit 面板新增 `Cloud Config Governance` 卡片。
- 卡片展示配置总数、有效数、无效数、默认数、草稿数和事件数。
- 卡片展示 Cloud Config finding。

仍需深化：
- Cloud Config Center 到 Governance finding 的点击跳转已完成。
- ProjectProfile 默认策略集已接入正式策略审查，剩余是配置中心展示解析来源。

## 最新更新：云端 ProjectProfile 默认值推导

更新时间：2026-06-15

本轮关闭 ProjectProfile 只能保存、不能影响后续配置草稿的问题：保存的 ProjectProfile 现在会作为默认值来源，推导 HarnessSpec、InstanceConfig 和 RunRequest 的默认字段。

已完成：

- HarnessSpec 默认 runtime capability / trace 从 ProjectProfile 推导。
- InstanceConfig 默认 repo、target paths、actors、permissions、adapter bindings 从 ProjectProfile 推导。
- RunRequest 默认 trace 从 ProjectProfile 推导。
- RunRequest 默认 spec_ref 从已保存 HarnessSpec 草稿推导。
- 无效草稿不会污染默认值推导。
- 测试覆盖 ProjectProfile 默认值映射。

剩余缺口更新：

- ProjectProfile 默认策略集已接入发布前治理审查，剩余是配置中心展示解析来源。
- schema validation finding 已进入 Governance Audit Report，配置中心到 finding 的点击跳转已完成。
- Workbench 配置中心需要展示默认值来源。

## 最新更新：云端配置校验进入治理审查

更新时间：2026-06-15

本轮关闭 cloud config schema validation 只停留在配置保存 API、不进入治理审查的问题：Governance Audit Report 现在会收集 cloud config validation 结果，并把非法草稿转成 finding；发布前审查会消费该 failed audit 并阻断 Package 发布。

已完成：

- Governance Audit Report 新增 `cloud_configs`。
- Coverage 新增 cloud config 总数、有效数、无效数、草稿数、默认数和事件数。
- 非法 cloud config 草稿生成 `cloud_config_schema_invalid`。
- cloud config event log 损坏生成 `cloud_config_event_log_invalid`。
- 发布前审查可看到 `cloud_config.project_profile` 等 audit finding。
- Workbench 发布接口继续按 failed review 阻断发布。

剩余缺口更新：

- Workbench Governance Audit 面板已经展示 Cloud Config coverage，配置中心到 finding 的点击跳转已完成。
- 配置中心 UI 已关联对应 Governance finding。
- ProjectProfile 默认策略集已接入发布前治理审查，剩余是配置中心展示解析来源。

## 最新更新：云端 RunRequest 草稿启动 Run

更新时间：2026-06-15

本轮关闭配置中心 `RunRequest` 不能启动 Runtime Run、运行输入没有事实化、不能驱动 Stage Executor 默认输入、automatic 模式不能无人触发执行的问题：保存的 cloud `RunRequest` 草稿现在可以进入 `/api/runs/start`，并通过 `instance_ref` 加载 InstanceLock，同时把 `spec_ref`、`inputs`、`execution`、`trace` 写入 Runtime run facts，为 Stage Executor 提供默认输入与自动推进策略，并在 automatic 模式下触发 Auto Driver。

已完成：

- `POST /api/runs/start` 支持 `run_request_source: "cloud_config"`。
- Run start 使用 `RunRequest.request`。
- Run start 使用 `RunRequest.instance_ref`。
- Runtime 写入 `.harness/runs/{run_id}/run.request.json`。
- Runtime 追加 `run.request.captured` 事件。
- Workbench snapshot 展示 `run_request` 摘要。
- `executeCurrentStage()` 默认读取 `RunRequest.inputs`。
- `executeCurrentStage()` 默认读取 `RunRequest.execution.auto_advance`。
- Stage execution record 写入 `input_source`。
- Runtime 新增 `executeRunAutoDriver()`。
- Workbench Run start 会为 automatic + auto_advance 的 RunRequest 触发 Auto Driver。
- Auto Driver 写入 `run.auto_driver.started` / `run.auto_driver.completed`。
- Workbench “启动 Run”表单可使用 RunRequest 草稿。
- Workbench 测试覆盖 cloud `RunRequest` 启动 Run。

剩余缺口更新：

- 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
- 发布前治理审查仍需纳入 schema validation finding。
- Auto Driver Daemon 云端配置来源已在后续增量落地。

## 最新更新：云端 InstanceConfig 草稿进入 Instance Wizard

更新时间：2026-06-15

本轮关闭配置中心 `InstanceConfig` 不能生成 InstanceLock 的问题：保存的 cloud `InstanceConfig` 草稿现在可以进入 Instance Wizard，也可以作为 Package install 的实例化边界。

已完成：

- `POST /api/instances/wizard` 支持 `instance_config_source: "cloud_config"`。
- `POST /api/packages/install` 支持 `instance_config_source: "cloud_config"`。
- API 边界将 `repo_set[].path` 映射为 Runtime 内部 `repo_set[].root`。
- Workbench Instance Wizard 表单可使用 InstanceConfig 草稿。
- Workbench 测试覆盖 cloud `InstanceConfig` 生成 InstanceLock。

剩余缺口更新：

- 配置中心 RunRequest 已在后续增量接入 Run 启动。
- 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
- 发布前治理审查仍需纳入 schema validation finding。

## 最新更新：云端 HarnessSpec 草稿进入 Runtime 主链路

更新时间：2026-06-15

本轮关闭配置中心 `HarnessSpec` 只能保存、不能进入 Runtime 主链路的问题：保存的 cloud `HarnessSpec` 草稿现在可以直接发布 Package，也可以直接启动 Lifecycle 并生成 Instance / Run facts。

已完成：

- `src/runtime/cloud-config.mjs` 新增 `loadCloudConfig()`。
- `POST /api/packages/publish` 支持 `spec_source: "cloud_config"`。
- `POST /api/lifecycle/start` 支持 `spec_source: "cloud_config"`。
- `POST /api/templates/create` 支持 `spec_source: "cloud_config"`。
- Workbench “发布 Package”表单可使用 HarnessSpec 草稿。
- Workbench “Lifecycle Orchestrator”表单可使用 HarnessSpec 草稿。
- Workbench 测试覆盖 cloud `HarnessSpec` 发布 Package。
- Workbench 测试覆盖 cloud `HarnessSpec` 启动 Lifecycle 并生成 Run facts。

剩余缺口更新：

- 配置中心 InstanceConfig 已在后续增量接入 Instance Wizard。
- 用配置中心 RunRequest 驱动 lifecycle / run 启动。
- 发布前治理审查仍需纳入 schema validation finding。

## 最新更新：Workbench 云端配置契约中心

更新时间：2026-06-15

本轮关闭云端配置契约没有 Workbench 操作面的缺口：ProjectProfile、HarnessSpec、InstanceConfig 和 RunRequest 已可在 Workbench 中展示、编辑、按 schema 校验并保存为可追溯草稿。

已完成：

- 新增 `src/runtime/cloud-config.mjs`。
- Workbench snapshot 新增 `cloud_configs`。
- Workbench API 新增 `GET /api/cloud-config`。
- Workbench API 新增 `POST /api/cloud-config/save`。
- Workbench 首页新增“云端配置契约”面板。
- 配置草稿保存到 `.harness/cloud-config/`。
- 配置保存写入 `.harness/cloud-config/events.jsonl`。
- 新增 `test/cloud-config.test.mjs`。

剩余缺口更新：

- 配置中心 HarnessSpec 已在后续增量接入 compile / publish / lifecycle。
- 用配置中心 InstanceConfig 驱动 Instance Wizard。
- 用配置中心 RunRequest 驱动 lifecycle / run 启动。
- 发布前治理审查仍需纳入 schema validation finding。

## 最新更新：云端配置 JSON Schema

更新时间：2026-06-15

本轮关闭云端配置契约不可机器校验的问题：ProjectProfile、HarnessSpec、InstanceConfig 和 RunRequest 已有 JSON Schema，并有测试覆盖代表性配置与关键错误场景。

已完成：

- 新增 `schemas/cloud-config/project-profile.schema.json`。
- 新增 `schemas/cloud-config/harness-spec.schema.json`。
- 新增 `schemas/cloud-config/instance-config.schema.json`。
- 新增 `schemas/cloud-config/run-request.schema.json`。
- 新增 `test/cloud-config-schema.test.mjs`。
- `ProjectProfile.default_runtime.command` 不接受旧短命令别名，命令入口保持 `codeagentcli`。

剩余缺口更新：

- Workbench 配置面已在后续增量接入 schema。
- 云端 draft / compile / instance / run API 仍需标准化 schema 错误返回。
- 发布前治理审查仍需纳入 schema validation finding。

## 最新更新：云端用户配置契约

更新时间：2026-06-15

本轮关闭云端产品对接字段边界不清的问题：用户配置被拆分为 ProjectProfile、HarnessSpec、InstanceConfig 和 RunRequest；PackageLock、InstanceLock 和 Run Facts 保持为生成产物与运行事实，不由用户直接编辑。

已完成：

- 新增 `docs/design/cloud-config-contract.md`。
- 明确 ProjectProfile 的项目、仓库、团队、默认 runtime、trace 与 policy 字段。
- 明确 HarnessSpec 的 stage、transition、gate、capability binding、policy、context、trace、evolution 与 dependencies 字段。
- 明确 InstanceConfig 的 repo、target paths、actors、permissions、adapter bindings、secret profile、policy overrides 与 delivery settings 字段。
- 明确 RunRequest 的 request、spec ref、instance ref、inputs、execution 与 trace 字段。
- 明确云端 API 边界和锁定产物生成关系。

剩余缺口更新：

- 云端配置契约 JSON Schema 已在后续增量落地。
- Workbench 配置面仍需与 HarnessSpec / InstanceConfig 字段对齐。
- 云端 draft / compile / instance / run API 仍需与本地 Runtime lock 文件对齐。

## 最新更新：Stage Executor 内部 Hook Gateway Slots

更新时间：2026-06-15

本轮关闭 Runtime stage executor 内部控制点未进入 Hook Gateway 的缺口：stage / capability 调度现在与 CodeAgentCLI host hook 共享 Gateway、policy、event、evidence、gateway record 和 correlation。

已完成：

- `before_stage` 接入 Hook Gateway。
- `before_capability` 接入 Hook Gateway。
- `after_capability` 接入 Hook Gateway。
- `after_stage` 接入 Hook Gateway。
- stage execution record 新增 `hooks` 摘要。
- `before_capability` policy deny 会阻断真实 adapter 执行，不产生 `adapter_result` evidence。
- `after_stage` 使用原始 stage id，避免 advance 后归属错误。

剩余缺口更新：

- Stage executor resume / recover 仍未实现。
- Hook Gateway blocked 对 CodeAgentCLI host 的同步阻断回传仍需深化。
- Hook Gateway 与 trace provider / Governance Audit Report 的正式关联仍需深化。
- `codeagentcli.execute` adapter 与外部项目真实 dogfood 仍需执行。

## 最新更新：Hook Gateway Runtime

更新时间：2026-06-15 09:45:00 +08:00

本轮关闭 CodeAgentCLI hook bridge 只是脚本直写 run event 的缺口：host hook 现在进入 Runtime Kernel 的一等 Hook Gateway，统一生成 internal slot、policy decision、gateway record、normalized event、hook_gateway evidence 和 Workbench audit surface。

已完成：

- Runtime Kernel 新增 `recordHookGatewayEvent()`。
- `scripts/hook-bridge.mjs` 改为调用 Runtime Hook Gateway。
- Gateway record 写入 `.harness/runs/{run_id}/hooks/gateway/{hook_event_id}.json`。
- Gateway 生成 `hook.gateway.received`。
- policy deny 时生成 `hook.gateway.blocked` 与 `run.blocked`。
- Gateway 生成 `hook_gateway` evidence。
- Workbench run snapshot 暴露 `hook_gateway` 摘要。
- Workbench governance coverage 暴露 Hook Gateway 计数。
- Workbench Run 列表和 Governance Audit 区展示 Hook Gateway。

剩余缺口更新：

- CodeAgentCLI host hook 到 Kernel Gateway 的首层闭环已落地。
- Runtime stage executor 的 before_stage / after_stage / before_capability / after_capability 已在后续增量接入 Gateway。
- Hook Gateway blocked 对 CodeAgentCLI host 的同步阻断回传仍需深化。
- Governance Audit Report 正式报告体仍需纳入 Hook Gateway coverage / finding。

## 最新更新：Runtime Stage Executor

更新时间：2026-06-15 09:05:00 +08:00

本轮关闭 Runtime 只能手动串联 adapter invoke、validation 和 advance 的缺口：Runtime 现在可以读取当前 stage 的 capability plan，自动执行绑定 adapter，产出 adapter_result evidence，随后校验 gate 并推进 Run。

已完成：

- Runtime Kernel 新增 `executeCurrentStage()`。
- CLI 新增 `run execute-stage`。
- CLI 支持 `--input-json` 和 `--no-advance`。
- Workbench API 新增 `POST /api/runs/execute-stage`。
- Workbench Run 操作区新增 Execute Stage。
- 执行事实写入 `.harness/runs/{run_id}/executions/stages/{execution_id}.json`。
- 事件链新增 `stage.execution.started` 与 `stage.execution.completed`。
- 执行链路复用 policy、Instance boundary、approval、adapter executor、adapter_result evidence、validation 和 advance。

剩余缺口更新：

- Runtime 已具备当前 stage 的同步自动执行能力。
- Stage executor resume / recover 仍未实现。
- Hook Gateway 首层 Runtime 入口和 stage executor 内部 slots 已在后续增量落地，剩余阻断回传深化。
- Lifecycle resume / recover 仍未实现。
- `codeagentcli.execute` adapter 与外部项目真实 `codeagentcli --plugin-dir` dogfood 仍需执行。

## 最新更新：Lifecycle Detail 聚合视图

更新时间：2026-06-15 08:10:00 +08:00

本轮关闭 Lifecycle 只能看到启动链路、不能观察 Run 后续事实的问题：Lifecycle Detail 现在可以从 lifecycle_id 聚合 lifecycle event、run event、evidence、trace、context、recovery、evolution 和 audit finding。

已完成：

- Workbench model 新增 `buildLifecycleDetail()`。
- Workbench API 新增 `GET /api/lifecycle/detail`。
- Workbench Lifecycle 卡片可点击。
- Workbench 新增 `#lifecycle-detail` 容器。
- Lifecycle Detail 可继续跳转 Evidence / Trace / Run Event / Audit finding 详情。
- 聚焦测试覆盖 lifecycle 启动、evidence 提交、run 完成、evolution candidate 提取和 detail 聚合。

剩余缺口更新：

- Lifecycle 已能覆盖 `Spec -> Package -> Registry -> Instance -> Run -> Evidence -> Lessons -> Evolution` 的观察链路。
- Lifecycle resume / recover 仍未实现。
- Runtime stage executor 已在后续增量落地，剩余 resume / recover 和宿主 adapter 深化。
- Hook Gateway 首层 Runtime 入口和 stage executor 内部 slots 已在后续增量落地，剩余阻断回传深化。
- 外部项目真实 `codeagentcli --plugin-dir` dogfood 仍需执行。

## 最新更新：Lifecycle Orchestrator 成品链路入口

更新时间：2026-06-15 07:35:00 +08:00

本轮关闭完整产品主链路只能由人工串联的问题：Spec -> Package -> Registry -> Instance -> Run 已经有统一 Runtime 入口、CLI 入口、Workbench API、Workbench 页面和 `.harness/lifecycle/` 事实目录。Lifecycle record 与 event chain 可以反查 package、registry record、instance、run，并可从 run 目录反查 lifecycle。

已完成：

- Runtime 新增 `startLifecycleRun()`。
- `.harness/lifecycle/` 成为一等运行目录。
- Lifecycle event chain 覆盖 started、package compiled、package published、instance created、run started。
- Lifecycle record 记录 package lock、registry record、instance lock、run dir。
- Run 目录写入 `lifecycle_ref.json`。
- CLI 新增 `lifecycle start`。
- Workbench 新增 `POST /api/lifecycle/start`。
- Workbench 页面新增 `Lifecycle Orchestrator` 面板。
- Workbench snapshot 新增 `lifecycles`。

剩余缺口更新：

- Lifecycle Orchestrator 已经能启动完整主链路。
- Lifecycle detail drilldown 仍需把 Evidence、Trace、Recovery、Evolution 后续状态统一汇总。
- Lifecycle resume / recover 仍需支持从 last completed phase 恢复。
- 外部项目 dogfood 仍需用真实 `codeagentcli --plugin-dir` 执行端到端链路。
- formalized template improvement 仍需进入模板版本与发布链路。
- formalized governance provenance 仍需增强，对 candidate / review / draft / apply record / target hash drift 做强审计。

## 最新更新：正式化 Evolution 治理运行时接入

更新时间：2026-06-15 06:50:09 +08:00

本轮关闭 formalized Evolution 只能落盘、不能进入 Governance Audit coverage 和 Runtime policy decision 的缺口：正式化 rule / policy / template 现在会进入审计覆盖、Workbench 图谱与运行时策略合并；active formalized policy/rule 中声明的 `policy_rules` 会参与 command / adapter policy decision。

已完成：

- Governance Audit Report 新增 `formalized_evolution_governance`。
- Governance Audit coverage 暴露 formalized rule / policy / template / policy rule 计数。
- Workbench snapshot 暴露 formalized Evolution governance。
- Workbench Governance Audit 面板新增 `Formalized Evolution Governance` 卡片。
- Workbench Trace Graph 新增 `formalized_evolution` 节点。
- Runtime policy decision 加载 active formalized Evolution `policy_rules`。
- formalized policy rule 可触发 `require_approval`，并覆盖 package 默认 allow。

剩余缺口更新：

- formalized policy / rule 已进入 Governance Audit coverage 和 Runtime policy decision。
- formalized template improvement 仍需进入模板版本与发布链路。
- formalized governance provenance 仍需增强，对 candidate / review / draft / apply record / target hash drift 做强审计。
- Lifecycle Orchestrator 仍需把完整产品链路串成统一可恢复执行链。

## 最新更新：Evolution Draft Formalization

更新时间：2026-06-15 06:29:07 +08:00

本轮关闭 rule / template / policy draft 只能停留在草案目录、不能经过正式化评审并应用到治理面的缺口：Runtime 现在支持 formalization review / apply，已接受草案可以写成正式治理文件，并保留事件、review、apply record 和 promotion 回写。

已完成：

- Runtime 新增 `reviewEvolutionDraft()`。
- Runtime 新增 `applyEvolutionDraft()`。
- Workbench 新增 `POST /api/evolution/draft-review`。
- Workbench 新增 `POST /api/evolution/draft-apply`。
- 未 accepted 的 draft 不能 apply。
- apply 后写入 `formalization.applied.json`。
- apply 后回写 promotion record formalization 状态。
- rules / policies / templates 均有正式治理落点。
- Workbench snapshot 可展示 formalization 状态和目标路径。

剩余缺口更新：

- Evolution draft 已能 formalize 并 apply。
- Workbench 仍需增加 draft detail / diff 预览。
- formalized policy / rule 仍需纳入 Governance Audit coverage。
- Provider identity 仍需扩展到远端 Git、CI 和长会话 MCP provider。

## 最新更新：Evolution Promotion Drafts

更新时间：2026-06-15 06:17:20 +08:00

本轮关闭 Evolution candidate 只能晋升到 patterns / pitfalls、不能进入 rule / template / policy 变更草案的缺口：Runtime 现在可以把已接受 candidate 晋升为受审查草案，并保留 formalization gate，避免自动污染正式治理面。

已完成：

- `promoteEvolutionCandidate()` 支持 `rule_drafts`、`template_drafts`、`policy_drafts`。
- 草案写入 `.harness/evo/drafts/{rules|templates|policies}/{candidate_id}/`。
- 草案包含 `proposal.md` 与 `draft.json`。
- promotion record 暴露 `draft_path` 和 `draft_kind`。
- Workbench snapshot 暴露 rule / template / policy draft 分类。
- Workbench Evolution 列表显示 draft kind 和 draft path。
- `draft.json` 保留 source、finding refs、evidence refs、review reason 和 `formalization_gate`。
- 草案不会自动写入正式 rule、template 或 policy。

剩余缺口更新：

- Evolution 已能进入受审查的 rule / template / policy 草案层。
- 仍需补 draft formalization review / apply，把已批准草案变成正式治理变更。
- Provider identity 仍需扩展到远端 Git、CI 和长会话 MCP provider。

## 最新更新：Governance Evolution Candidates

更新时间：2026-06-15 06:07:03 +08:00

本轮关闭 Governance Audit Report 中连续治理失败只能停留在 audit finding、不能进入 Lessons / Evolution 候选池的缺口：Runtime 现在可以从连续 receipt verification failure、provider trust failure、pin mismatch、inclusion proof failure 等治理事实中提取 `governance` candidate，并进入现有 review / promotion 闭环。

已完成：

- Runtime 新增 `extractGovernanceEvolutionCandidates()`。
- Workbench 新增 `POST /api/evolution/extract-governance`。
- Evolution 收件箱新增治理候选提取入口。
- 默认以 `min_occurrences = 2` 判断连续治理失败。
- candidate source 记录 Governance Audit Report id/hash、finding reason、finding scope 和 finding count。
- candidate 保留 `finding_refs` 与 `recommendation`。
- 重复提取同一 finding group 不重复生成 candidate。
- promotion Markdown 已兼容 Governance Audit 来源。
- 治理边界保持不变：candidate 不会自动修改正式规则、模板、包或策略。

剩余缺口更新：

- Evolution 已能从连续治理失败生成候选。
- Evolution promotion 仍需从 pitfalls/patterns 扩展到受审查的 rule、template、policy 草案。
- Provider identity 仍需扩展到远端 Git、CI 和长会话 MCP provider。

## 最新更新：Governance Trace Graph

更新时间：2026-06-15 05:50:45 +08:00

本轮关闭 provider / receipt / audit 治理事实只能在列表卡片中查看、不能进入 Trace 图谱关系视图的缺口：Workbench snapshot 现在会生成 `governance` 图谱，把 Provider、Provider Key、Receipt Online Verification、X.509、Pin Policy、Provider Refresh、Provider Recovery 和 Audit Finding 组织成节点与边。

已完成：

- Workbench snapshot 新增 `graph_kind: governance` 图谱。
- 原有 run 级 Trace 图谱保持不变。
- 新增治理节点类型与过滤器开关。
- 新增 provider、receipt verification、pin policy、refresh recovery 和 audit finding 边关系。
- Provider governance 测试覆盖 governance graph 节点与边。
- Receipt online verification 测试覆盖 `receipt_verification` 节点和 `online_receipt_verification` 边。
- 图谱继续遵守脱敏边界，不保存 URL token 或 provider 原始响应。

剩余缺口更新：

- Trace 图谱已接入 provider trust、receipt online verification、pin policy、refresh recovery 等治理事实。
- Evolution 仍需把连续 provider / receipt / inclusion failure 转化为治理候选。
- Provider identity 仍需扩展到远端 Git、CI 和长会话 MCP provider。

## 最新更新：Receipt 在线重验与透明日志 Inclusion Proof

更新时间：2026-06-15 05:32:38 +08:00

本轮关闭远端 anchor receipt 只能本地复核、不能在线重新取回与校验透明日志 proof 的缺口：Runtime 现在可以基于本地 anchor 的 `remote_receipt` 查询 provider，重新比对 receipt、重新走 provider trust 验签链路，并校验 inclusion proof。结果进入独立 hash-chained verification ledger、Governance Audit Report、coverage 和 Workbench 控制面。

已完成：

- Runtime 新增 `verifyRemoteAnchorReceipt()`。
- CLI 新增 `audit verify-receipt`。
- Workbench 新增 `POST /api/audit/receipt/verify`。
- Workbench Governance Audit 视图新增 `Receipt Online Verification`。
- 新增 `.harness/governance/anchor-receipt-verifications.jsonl`。
- Governance Audit Report 新增 `anchor_receipt_verifications`。
- Governance Audit coverage 新增在线重验与 inclusion proof 计数。
- 在线 receipt 与本地 receipt 的核心字段和 signature 摘要会被比对。
- 在线 receipt 会复用 provider trust 验签链路。
- inclusion proof root mismatch 会进入失败状态和 audit finding。
- verification event 不持久化完整 URL、query token 或 provider 原始响应。

剩余缺口更新：

- Receipt 在线重新验证与透明日志 inclusion proof 已落地。
- Provider trust、X.509、JWK/JWKS、pin policy、refresh recovery 与在线 receipt verification 已形成可信性主线。
- Trace 图谱仍需把上述治理事实组织成可导航因果图。
- Evolution 仍需把连续 provider / receipt / inclusion failure 转化为治理候选。

## 最新更新：Provider X.509 Certificate Chain

更新时间：2026-06-15 02:43:00 +08:00

本轮关闭 Provider Trust 不能基于 X.509 证书链建立真实 trust material 的缺口：Runtime 现在可以校验证书链并从 leaf certificate 导出 SPKI public key，CLI、Governance Audit、Workbench 和端到端 receipt 验签均已接入。

已完成：

- `trust provider-add` 支持 X.509 chain / root CA / root fingerprint / certificate host。
- Runtime 校验证书 issuer、签名、有效期、root fingerprint 和 leaf host。
- leaf certificate SPKI public key 进入 provider key ring。
- remote receipt Ed25519 验签可使用 X.509 导出的 public key。
- 新增 X.509 verification ledger。
- `public_key_source.kind` 新增 `x509_certificate_chain`。
- Governance Audit Report 新增 `anchor_provider_x509_verifications`。
- Governance Audit coverage 新增 X.509 key / verification 计数。
- Workbench Provider 管理视图新增 Provider X.509 Verification 卡片。
- trust bundle、verification ledger 和 Workbench snapshot 不持久化 PEM、证书文件路径、Subject / SAN 原文。

剩余缺口更新：

- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。
- Trace 图谱和 Evolution 对 provider trust / X.509 / pin policy / recovery 的联动仍需深化。

## 最新更新：Provider JWKS Pin Policy Rules

更新时间：2026-06-15 02:45:00 +08:00

本轮关闭 remote JWKS pin 只存在于一次性命令参数、未进入团队规则集的缺口：Runtime 现在可维护 provider JWKS pin policy，provider-add 和 stale refresh 会解析当前团队规则，Governance Audit 与 Workbench 能看到规则快照和变更账本。

已完成：

- Runtime 新增 `upsertProviderJwksPinPolicy()`。
- CLI 新增 `trust pin-policy`。
- 新增 `.harness/rules/security/provider-jwks-pin-policy.json`。
- 新增 `.harness/governance/anchor-provider-jwks-pin-policies.jsonl`。
- provider-add 未显式传 pin 时可由团队规则提供 pin。
- 显式 pin 与团队规则冲突时写入 `jwks_pin_policy_mismatch` 并拒绝。
- stale JWKS refresh 会重新解析当前团队 pin policy。
- remote JWKS source 新增 `pin_policy_ref`。
- Governance Audit Report 新增 `anchor_provider_jwks_pin_policies`。
- Workbench Provider 管理视图新增 Provider Pin Policy 卡片和 API 入口。
- JWKS URL query token 不进入 trust bundle、policy、policy ledger、refresh ledger 或 snapshot。

剩余缺口更新：

- pin policy 与团队规则集联动已落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。
- Trace 图谱和 Evolution 对 provider pin policy 的进一步联动仍需深化。

## 最新更新：Provider JWKS Refresh Failure Recovery Policy

更新时间：2026-06-15 02:10:00 +08:00

本轮关闭 remote JWKS refresh failure 只能形成 finding、不能形成恢复策略的缺口：Runtime 现在可以从失败 ledger 生成恢复计划，按失败类型区分自动动作与人工治理动作，并把 plan、execution、audit coverage 和 Workbench 入口纳入控制平面。

已完成：

- Runtime 新增 `planAnchorProviderKeyRefreshRecovery()`。
- CLI 新增 `trust recover-jwks-refresh`。
- 新增 recovery ledger 与 recovery plan 目录。
- `jwks_http_error`、`jwks_fetch_failed`、`jwks_invalid_response`、`jwks_refresh_failed` 支持自动 retry。
- `jwks_refresh_url_unavailable` 支持显式 JWKS URL 的一次性恢复执行。
- `jwks_missing_kid` 与 `jwks_pin_mismatch` 进入人工治理动作。
- `jwks_pin_mismatch` 在审计中按 critical 处理。
- Governance Audit Report 新增 `anchor_provider_key_refresh_recoveries`。
- Workbench Provider 管理视图新增 Provider Refresh Recovery 卡片和 API 入口。
- 恢复计划与恢复账本不持久化 JWKS query token。

剩余缺口更新：

- refresh failure recovery policy 已落地。
- pin policy 与团队规则集联动已落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。
- Trace 图谱和 Evolution 对 provider refresh recovery 的进一步联动仍需深化。

## 最新更新：Provider JWKS Stale Auto Refresh

更新时间：2026-06-15 01:24:21 +08:00

本轮关闭 remote JWKS stale cache 只能审计发现、不能受控刷新的缺口：Runtime 现在可以扫描 stale key，使用脱敏 source 重建刷新 URL，刷新 key material，并把结果写入 refresh ledger。

已完成：

- Runtime 新增 stale JWKS refresh 入口。
- CLI 新增 `trust refresh-stale-jwks`。
- remote JWKS source 新增 `endpoint_path`，不保存 query token。
- stale key 刷新成功后更新 public key、hash、fetched_at 和 stale_after。
- 缺少可刷新 endpoint path 时写入 `jwks_refresh_url_unavailable`。
- Governance Audit stale finding 可在刷新后消失。
- Workbench Provider 管理视图展示 endpoint path。

剩余缺口更新：

- stale cache 自动刷新策略已落地。
- refresh failure recovery policy 已落地。
- pin policy 与团队规则集联动已在后续增量落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider Key Status Ledger

更新时间：2026-06-15 01:08:32 +08:00

本轮关闭 Provider key 状态变更缺少独立治理账本的缺口：key lifecycle 操作现在有 hash-chained ledger、审计报告摘要、coverage 和 Workbench 展示。

已完成：

- 新增 provider key status ledger。
- `trust key-status` 写入 `anchor_provider_key.status_changed` 事件。
- 事件记录 previous status、previous active key、active key 和 reason。
- CLI 返回 `status_event_hash`。
- Governance Audit Report 新增 `anchor_provider_key_statuses`。
- Governance Audit coverage 新增 status change 与各状态计数。
- status ledger 链损坏会生成 critical finding。
- Workbench Provider 管理视图新增 Provider Key Status 卡片。

剩余缺口更新：

- Provider key 状态变更独立账本已落地。
- stale cache 自动刷新策略已落地。
- refresh failure recovery policy 已落地。
- pin policy 与团队规则集联动已在后续增量落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Workbench Provider 管理视图

更新时间：2026-06-15 00:55:41 +08:00

本轮关闭 Provider 治理对象可见性的首批缺口：Provider Trust Bundle、remote JWKS key source 和 provider key refresh ledger 已进入 Workbench 控制平面。

已完成：

- Workbench snapshot 暴露 provider trust summary。
- Workbench snapshot 暴露 provider key refresh ledger summary。
- Workbench coverage 暴露 provider、key、remote JWKS、stale key 和 refresh failure 计数。
- Workbench 页面新增 Provider 管理视图。
- 页面展示 provider 级 endpoint、signer、algorithm、status 和 active key。
- 页面展示 key 级 status、hash、source、pin hash 和 stale_after。
- 页面展示 refresh ledger 状态、成功/失败计数、最近 refresh 和失败 reason。
- 真实链路测试覆盖远程 JWKS 成功注册、错误 pin 失败、snapshot 脱敏和 coverage 计数。

剩余缺口更新：

- Provider 管理视图首批能力已落地。
- Provider key 状态变更独立账本已落地。
- stale cache 自动刷新策略已落地。
- refresh failure recovery policy 已落地。
- pin policy 与团队规则集联动已在后续增量落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider JWKS Stale Cache Policy

更新时间：2026-06-15 00:44:13 +08:00

本轮关闭远程 JWKS stale cache 的首批审计缺口：remote JWKS key source 现在带有 max-age 和 stale_after，Governance Audit 可以发现过期 key cache。

已完成：

- CLI 支持 `--public-key-jwks-max-age-days`。
- Runtime 持久化 `max_age_days`。
- Runtime 计算 `stale_after`。
- provider trust bundle summary 暴露 stale metadata。
- Governance Audit finding 新增 `jwks_cache_stale`。
- Governance Audit coverage 新增 stale remote JWKS key 计数。

剩余缺口更新：

- stale cache 审计级 finding 已落地。
- stale cache 自动刷新策略已在后续增量落地。
- refresh failure recovery policy 已在后续增量落地。
- pin policy 与团队规则集联动已在后续增量落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider JWKS Refresh Findings

更新时间：2026-06-15 00:34:41 +08:00

本轮关闭 JWKS refresh failure 可审计性的首批缺口：远程 JWKS 的成功与失败刷新尝试都会写入 hash-chained ledger，并进入 Governance Audit Report。

已完成：

- 新增 provider key refresh ledger。
- 成功刷新记录 selected key hash 和 source metadata。
- 失败刷新记录 reason、detail 和脱敏 source metadata。
- missing kid 进入 `jwks_missing_kid` finding。
- pin mismatch 进入 `jwks_pin_mismatch` finding。
- HTTP / JSON / fetch failure 进入对应 finding。
- Governance Audit coverage 统计 refresh 总数、成功数和失败数。
- refresh ledger hash chain 失效可被审计发现。

剩余缺口更新：

- JWKS missing kid 和 pin mismatch 的 finding 首批能力已落地。
- stale cache 自动刷新与 refresh failure recovery policy 已在后续增量落地。
- pin policy 与团队规则集联动已在后续增量落地。
- Workbench Provider 管理视图首批能力已落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider JWKS Pinning

更新时间：2026-06-15 00:26:02 +08:00

本轮关闭远程 JWKS 的 pinning 首批缺口：管理员可以传入期望 public key hash，Runtime 在写入 trust bundle 前校验 selected JWK 是否匹配。

已完成：

- CLI 支持 `--public-key-pin-sha256`。
- Runtime 基于 canonical JWK 计算 selected key hash。
- pin hash 不一致会阻断 provider-add。
- pin hash 校验通过后进入 `public_key_source.pin_hash`。
- 端到端测试覆盖错误 pin、正确 pin 和 receipt 验签。

剩余缺口更新：

- 远程 JWKS 拉取、刷新和 pinning 首批能力已落地。
- JWKS missing kid finding 与 stale cache finding 已在后续增量落地。
- pin policy 与团队规则集联动已在后续增量落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider Remote JWKS Refresh

更新时间：2026-06-15 00:16:48 +08:00

本轮关闭 provider trust material 的远程 JWKS 首批缺口：provider key material 可以从远程 JWKS URL 拉取，并通过再次 provider-add 刷新。

已完成：

- CLI 支持 `--public-key-jwks-url`。
- Runtime 支持远程 JWKS 拉取和 `keys[]` 校验。
- Runtime 支持按 `kid` 选择 key。
- key ring 保存选中 canonical JWK。
- key record 保存 `public_key_source`。
- 再次 provider-add 可以刷新同一 key 的 key material。
- 完整 JWKS URL 不落盘，query token 不进入治理文件。
- Governance Audit 能使用刷新后的 remote JWKS key 完成 Ed25519 receipt 验签。

剩余缺口更新：

- 远程 JWKS 拉取与刷新首批能力已落地。
- JWKS pinning、missing kid finding、stale cache finding 已在后续增量落地。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider JWK Trust Material

更新时间：2026-06-15 00:01:11 +08:00

本轮关闭 provider trust material 的首批 JWK 缺口：remote anchor receipt 的 Ed25519 验签不再只依赖 PEM public key，也可以使用 JWK / JWKS 输入。

已完成：

- CLI 支持 `--public-key-jwk`。
- CLI 支持 `--public-key-jwks`。
- Runtime 支持 JWK canonical 持久化。
- Runtime 支持从 JWKS 中按 `kid` 选择 key。
- Governance Audit 能使用 JWK public key 完成 Ed25519 receipt 验签。

剩余缺口更新：

- JWK / JWKS 本地输入首批能力已经落地。
- 远程 JWKS URL 拉取、缓存、刷新和 pinning 已在后续增量落地。
- JWKS kid 轮换发现与 missing key finding 仍未完成。
- X.509 证书链验证已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线重点。

## 最新更新：Provider Key Status Governance

更新时间：2026-06-15 00:01:11 +08:00

本轮关闭 provider key lifecycle 的首批治理缺口：同一 provider 在完成 key rotation 后，可以对单把 key 执行 revoked / suspended / untrusted / disabled / trusted 状态变更，并保留状态原因。

已完成：

- Runtime 支持按 `provider_id + key_id` 更新 key 状态。
- CLI 支持 `trust key-status`。
- trust bundle key record 持久化状态原因、状态更新人和状态更新时间。
- active key 自动切换规则落地。
- revoked 历史 key 的 receipt 仍保留密码学验签结果。
- revoked 历史 key 的 receipt 会在 provider trust 层降级为 untrusted，并进入 audit finding。

剩余缺口更新：

- Provider key rotation 与 key lifecycle 首批能力已经落地。
- Provider trust material 已补 JWK / JWKS 与 X.509 证书链。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是可信性主线的下一阶段重点。
- Provider key 状态变更还需要进入独立治理 ledger，并接入 Workbench Provider 管理视图。

## 最新更新：Provider Key Rotation

更新时间：2026-06-14 23:50:14 +08:00

本轮关闭 provider trust 的 key rotation 首批缺口：同一个 provider 可以保留多把 Ed25519 key，历史 receipt 与新 receipt 都能通过对应 key 验签。

已完成：

- Provider trust record 支持 `keys[]`。
- `trust provider-add` 可追加或更新 key ring。
- 验签按 receipt `signature.key_id` 选择 key。
- key 级状态和有效期进入 trust 判定。
- Audit 可同时验证 old/new key 签名的 receipt。

剩余缺口更新：

- key rotation 首批能力已落地。
- 后续需要补 key revocation / suspended 治理入口。
- JWK / JWKS 与 X.509 证书链已落地。
- Receipt 在线重新验证与透明日志 inclusion proof 仍是下一阶段可信性重点。

## 最新更新：Provider Ed25519 真实验签

更新时间：2026-06-14 22:38:36 +08:00

本轮关闭控制面可信性的一个关键缺口：remote anchor receipt 不再只依赖 provider 登记与确定性摘要签名，已经可以用 trust bundle 中的 public key 验证真实 Ed25519 签名。

已完成：

- Runtime 支持 `ed25519-remote-receipt`。
- Provider trust record 保存 public key，并输出 public key hash。
- CLI 支持 PEM public key。
- Remote receipt signature 支持 key id 与 signature value。
- Governance Audit 输出 `signature_verification_status`。
- Governance Audit coverage 输出 cryptographic receipt count。
- 篡改 Ed25519 signature 会产生 receipt invalid finding。
- Workbench 摘要显示 key id 与签名摘要。

剩余缺口更新：

- Provider 真实验签首批能力已落地。
- 仍需补 key rotation、证书链 / JWK trust material、receipt 在线重新验证和透明日志 inclusion proof。
- 远端 Git / CI provider 与长会话 MCP provider 后续应复用同一 provider identity 与 trust bundle 模型。

## 最新更新：Template Registry 治理操作

更新时间：2026-06-14 22:17:38 +08:00

本轮关闭模板中心第三个关键产品缺口：模板版本不再只是可发布记录，而是具备 promote、rollback、deprecate、channel history 和 registry ledger 的受治理对象。

已完成：

- Runtime 支持 `promoteTemplate()`、`rollbackTemplate()`、`deprecateTemplate()`。
- Runtime 默认拒绝解析已废弃模板版本。
- Template channel 文件维护 `previous_version` 与 `history[]`。
- 模板治理动作进入 `registry/events.jsonl`。
- CLI 支持 `template promote`、`template rollback`、`template deprecate`。
- Workbench 支持模板治理 API、治理表单和 channel 摘要展示。
- 测试覆盖多版本发布、channel 提升、channel 回滚、废弃解析门禁、ledger 事件和 Workbench snapshot。

剩余缺口更新：

- 模板治理主链已经从发布通道推进到版本生命周期治理；后续重点转为发布前治理审查、版本详情视图、质量评分、复用统计和 Evolution 回流。
- 全局控制面可信性下一步优先推进 Provider 真实身份验签：真实公钥 / 证书验签、key rotation、provider identity 和验证失败 finding。
- 透明日志 inclusion proof 与 receipt 在线重新验证应在 Provider 真实验签之后推进。
- 远端 Git / CI provider 与长会话 MCP provider 仍需要接入统一 provider identity、policy、evidence 和 trace correlation 模型。

## 最新更新：Template Registry 与发布通道

更新时间：2026-06-14 21:57:33 +08:00

本轮已经关闭模板中心的第二个关键产品缺口：模板不再只存在于工作区草稿中，已经可以发布到 registry，通过 channel 被 Runtime 解析和实例化。

已完成：

- Runtime 已支持 `publishTemplate()`。
- Runtime 已支持 `resolveTemplate()`。
- Runtime `instantiateTemplate()` 已支持 `templateVersion`，可以使用 channel 或具体版本。
- 模板版本记录已写入 `.harness/registry/templates/{template_id}/versions/{template_version}.json`。
- 模板 channel 已写入 `.harness/registry/templates/{template_id}/channels/{channel}.json`。
- 模板版本记录已使用本地 registry 签名。
- 同一模板版本 hash 不一致时会被拒绝发布。
- 模板发布事件已进入 `registry/events.jsonl`。
- CLI 已支持 `template publish` 与 `template resolve`。
- Workbench 已支持模板发布表单、发布 API 和从 channel 实例化。
- Change workspace 已保留模板 requested/resolved/channel/registry_record_path。

剩余缺口更新：

- 模板治理仍缺 `promote`、`rollback`、`deprecate` 和 channel 历史。
- 模板发布仍缺发布前审查门，包括参数 schema、证据契约、policy coverage、实例化预检和治理报告联动。
- 模板 registry 缺专门的版本历史视图、签名视图、复用统计和失败模式统计。
- Evolution 仍缺把 `template_improvement` 候选变成模板变更草案或新模板版本。
- 参数 UI 仍需要 schema 驱动的自动表单。

## 最新更新：Template Parameters 与模板版本化

更新时间：2026-06-14 21:35:56 +08:00

本轮已经关闭模板中心的首个关键产品缺口：模板不再只是固定 Package Spec，而是可以携带版本、参数 schema、默认值和实例化参数。

已完成：

- Runtime 已支持模板版本。
- Runtime 已支持参数 schema/defaults。
- Runtime 已支持实例化参数校验和占位符替换。
- Runtime 已把参数 hash 写入 Package Spec metadata、change template_ref 和 template.instantiation 记录。
- CLI 已支持模板参数文件、参数 JSON、参数 schema 文件和模板版本。
- Workbench 已支持参数化模板创建和参数化实例化。
- Workbench snapshot 已暴露模板参数摘要、change 参数 hash 和实例化参数值。

剩余缺口更新：

- 模板中心仍缺模板发布通道、模板 channel、模板回滚和组织级治理。
- 参数 UI 仍缺 schema 驱动的自动控件与强校验提示。
- 模板质量评分、复用统计和 Evolution 回灌仍未完成。
- Template -> Change -> Package -> Instance 之间仍需更高层的统一编排，避免用户理解底层文件边界。
- Secret 类型参数需要脱敏和 Secret Provider 引用式传参，不能沿用普通参数持久化方式。

## 最新更新：Instance Wizard

更新时间：2026-06-14 21:18:42 +08:00

本轮已把模板实例化后的变更工作区推进到可运行实例边界：

- Runtime 已支持 `createInstanceWizard()`。
- InstanceLock 已支持 `source_ref`，可追踪来源 change、template、package 和 PackageLock。
- Instance Wizard 可从 change workspace 的 `template.instantiation.json` 解析 PackageLock。
- Instance Wizard 可从 change workspace 的 `package.spec.json` 重新编译 PackageLock。
- CLI 已支持 `instance wizard`。
- Workbench 已支持 `/api/instances/wizard` 和 Instance Wizard 面板。
- Workbench snapshot 已暴露 `instances[].source_ref` 和 `instances[].wizard`。
- Instance Wizard 记录持久化到 instance 目录和 change workspace。

剩余缺口更新：

- “Package -> Instance” 的首批产品链路已落地。
- Instance Wizard 仍需要步骤化 UI、强校验提示、推荐配置和团队策略约束。
- Package publish / install / wizard 仍需要统一编排，避免用户在 draft package、registry package、change workspace 之间手动判断。
- Template Center 仍需要参数 schema、变量替换、版本化和模板发布通道。
- Secret provider、delivery 自动推进策略、远程 Git / CI / MCP provider 仍需补齐。

## 最新更新：Template Center 与模板实例化

更新时间：2026-06-14 21:03:22 +08:00

本轮已把模板中心从目录占位推进到首批可用能力：

- Runtime 已支持内置模板、工作区模板、模板列表、模板创建和模板实例化。
- CLI 已支持 `template list`、`template create`、`template instantiate`。
- Workbench 已支持模板列表、模板创建和模板实例化。
- 模板实例化会生成 change workspace、契约预览、实例化记录和编译后的 PackageLock。
- Workbench snapshot 已暴露 `templates[]`、`changes[].template_ref` 和 `changes[].template_instantiation`。

剩余缺口更新：

- “Template Center / 模板中心”首批链路已落地，但模板参数 schema、变量替换、模板版本化、模板发布通道和模板质量评分仍未完成。
- “Instance Wizard”仍是下一块关键缺口，需要从已实例化 Package 继续生成 InstanceLock。
- “Contract Editor”仍需图形化编排、策略模板和更强的模板联动。
- “Evolution”仍需把模板复用、失败经验和模板改进建议回灌到模板中心。

## 最新更新：Provider Trust Bundle

更新时间：2026-06-14 22:45:00 +08:00

本轮已把 remote anchor receipt 的来源身份纳入 Governance Audit Report：

- 用户项目新增 `.harness/governance/anchor-providers.json` 作为 provider 可信根。
- CLI 新增 `trust provider-add`。
- Runtime 审计 report 会判断 receipt 的 endpoint origin、signer、algorithm、status 和可信窗口。
- Registry/report anchor receipt 新增 `provider_trust` 摘要。
- 新增 warning finding：`registry_anchor_provider_untrusted`、`report_anchor_provider_untrusted`。
- Coverage 新增 registry/report anchor receipt trusted / untrusted 计数。
- Workbench 展示 receipt verified 与 provider trusted 的差异。

剩余缺口更新：

- “provider trust bundle”首层能力已落地。
- 后续重点转为真实公钥 / 证书链验签、key rotation、透明日志 inclusion proof、receipt 在线重新验证入口和 Governance Console provider 管理视图。
- 远端 Git / CI provider 和长会话 MCP provider 仍需补齐。
- Contract Editor 仍需图形化编排和策略模板。

## 最新更新：Anchor Receipt Verification

更新时间：2026-06-14 22:05:00 +08:00

本轮已把 remote anchor receipt 从展示字段推进为可审计验证事实：

- Governance Audit Report 采集 registry/report anchor chain。
- Runtime 重算 anchor hash 和 receipt hash。
- Runtime 校验 remote receipt 的 `anchor_hash` 与本地 anchor 一致。
- Runtime 校验 receipt signature 的 `payload_hash`。
- Runtime 支持确定性 `sha256-remote-receipt` 验证。
- 未知签名算法进入 `unsupported` 状态。
- invalid / unsupported 均会进入 Governance Audit finding。
- Workbench Governance Audit Report 卡片和详情展示 receipt 验证计数。

剩余缺口更新：

- “receipt 字段存在但不可验证”的缺口已关闭首批能力。
- 后续重点转为真实公钥/证书验证、key rotation、透明日志 inclusion proof、receipt 重新验证入口。
- 远端 Git / CI provider 和长会话 MCP provider 仍需补齐。
- Contract Editor 仍需图形化编排和策略模板。

## 最新更新：Remote Anchor Provider

更新时间：2026-06-14 21:30:00 +08:00

本轮已把 registry audit anchor 和 Governance Audit Report anchor 接入远端 append-only provider receipt：

- Runtime 两条 anchor API 均支持 `providerUrl`。
- CLI 新增 `--provider-url`。
- 支持 `HARNESS_ANCHOR_PROVIDER_URL` 默认 endpoint。
- Runtime 向远端 provider POST anchor payload，并校验 receipt 中的 `anchor_hash`。
- remote receipt 写回 anchor 文件、latest pointer、report 文件、Workbench snapshot 和发布前审查检查项。
- Workbench report anchor 表单新增 `Provider URL`。
- receipt 摘要不保存完整 URL、query token 或远端原始响应。

剩余缺口更新：

- 远端 append-only receipt、确定性签名摘要验证和 provider trust bundle 已完成首批能力；后续重点转为真实公钥/证书验证、receipt 重新验证、透明日志查询和组织级留存策略。
- 远端 Git / CI provider 和长会话 MCP provider 仍需补齐。
- Contract Editor 仍需图形化编排和策略模板。
- Context 仍需专用 Trace Graph 聚焦视图和历史审计报告对比。

## 最新更新：Governance Audit Report Hash 锁定

更新时间：2026-06-14 20:45:00 +08:00

本轮已把 Governance Audit Report 从“带 report hash 的报告文件”推进到“可被 report anchor 链锁定的治理事实”：
- Runtime 新增 `anchorGovernanceAuditReport()`。
- CLI 新增 `audit anchor-report`。
- Workbench API 新增 `/api/audit/report/anchor`。
- Workbench 新增 `锁定报告 hash` 表单。
- Report anchor 写入 `.harness/reports/governance-audit/anchors/`。
- Workbench snapshot 暴露 latest report anchor、anchor chain 和 anchor count。
- 发布前治理审查已检查 report anchor：缺失为 warning，hash 不匹配为 error。

剩余缺口更新：
- Report hash 本地 append-only 锁定和远端 receipt 已完成首批能力；后续重点转为外部签名验证和完整 anchor chain drilldown。
- Remote Git / CI / MCP provider 仍需补齐。
- Contract Editor 仍需图形化编排和策略模板。
- Context 仍需专用 Trace Graph 聚焦视图和历史审计报告对比。

## 最新更新：Workbench Context 详情联动

更新时间：2026-06-14 20:10:00 +08:00

本轮已把 Context Lifecycle 从状态看板推进到事实追溯入口：
- Workbench API 新增 `/api/contexts/detail`。
- Workbench 新增 `Context 详情` 面板。
- Context item 可点击或按 Enter 加载详情。
- Context 详情关联 lifecycle events、Evidence、Trace、Recovery 和 Governance Audit finding。
- Context 详情内可继续跳转 Event Detail、Evidence Detail、Trace Detail 和 Governance Audit Report Detail。

剩余缺口更新：
- Context 与 Evidence / Trace / Recovery / Audit 的首批详情联动已完成；后续重点转为 Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联。
- 远端 append-only provider 和外部签名验证仍需补齐。
- Remote provider 仍需补齐。
- Contract Editor 仍需图形化编排和策略模板。

## 最新更新：Contract Review Explainability

更新时间：2026-06-14 19:25:00 +08:00

本轮已把发布前治理审查门推进到解释层：

- `contract.diff.json` 已包含 section 内 `fields[]` 字段级变化摘要。
- `publish.review.json` 已保留 `checks.package_lock_diff.sections`。
- Workbench snapshot 已暴露 `changes[].contract.diff_sections`。
- Workbench snapshot 已暴露 `changes[].publish_review.diff_sections` 和 `audit_findings`。
- Workbench change 卡片已展示字段级 diff、review findings 和 audit findings。
- audit finding 已可从 change 卡片跳到 Governance Audit Report Detail。

剩余缺口更新：

- Contract Editor 的字段级 diff 展开和 finding 跳转已落地，后续重点转为流程图编排、策略模板和更高层的审查解释文案。
- Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联仍需深化。
- 远端 append-only provider 和外部签名验证仍需补齐。
- Remote provider 仍需补齐。

## 最新更新：Contract Publication Governance Review

更新时间：2026-06-14 18:53:13 +08:00

本轮已把 Contract Editor 发布链路接入发布前治理审查门：

- Workbench 已支持 `POST /api/changes/review`。
- Change Workspace 发布前会生成 `.harness/changes/{change_id}/publish.review.json`。
- 发布成功记录 `review_id`、`review_status` 和 `review_path`。
- 审查覆盖 PackageLock diff、Policy bundle、Context plan、最新 Governance Audit Report 和 report findings。
- `audit_report_failed` 与 `contract_preview_drift` 会阻断发布。
- `warn` 状态允许发布，但保留可复核 finding。
- Workbench snapshot 和 change 列表已展示发布前审查摘要。

剩余缺口更新：

- Contract Editor 的“发布前审查门”已落地；字段级 diff 展开和审查 finding 与 Audit Report Detail 的页面跳转也已在后续落地，剩余重点转为流程图编排、策略模板和审查解释文案。
- Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联仍需深化。
- 远端 append-only provider 和外部签名验证仍需补齐。
- Remote provider 仍需补齐。

## 最新更新：Governance Audit Report Detail 与 Finding Drilldown

更新时间：2026-06-14 18:20:00 +08:00

本轮已把 Governance Audit Report 从摘要卡片推进到可复核详情层：

- Runtime findings 已包含 `finding_id`。
- Runtime findings 已包含 typed `refs`，可指向 evidence、context、recovery、event log、anchor、target path、adapter 和 operation。
- Workbench 已支持 `/api/audit/report/detail`。
- Workbench 已新增 `审计报告详情` 面板。
- Governance Audit Report 卡片可点击进入详情。
- Finding 可点击进入 drilldown。
- Drilldown 已展示 selected finding、refs、关联 Run、Evidence、Context、Recovery、Policy Violation 或 Registry 事实。

剩余缺口更新：

- Contract Editor 发布前治理审查门已在后续接入 PackageLock diff、Policy、Context plan、Governance Audit Report 和 report findings；字段级 diff 和 finding 页面跳转已完成，剩余是策略模板、图形化编排和解释层文案深化。
- Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联仍需深化。
- 远端 append-only provider 和外部签名验证仍需补齐。
- Remote provider 仍需补齐。

## 最新更新：Promoted Context Governance

更新时间：2026-06-14 17:45:00 +08:00

本轮已把 promoted context 接入结构化治理评审和规则库晋升：

- Runtime 已支持 `governPromotedContext()`。
- CLI 已支持 `context govern`。
- Workbench API 已支持 `/api/contexts/govern`。
- Workbench Context 面板已支持 govern 动作。
- approved 会写入 `.harness/rules/preference|design|code/` 或 `.harness/specs/references/`。
- rejected 只写入治理评审记录。
- drift fail 会阻断 approve。
- Governance Audit Report 已覆盖 approved、rejected、unreviewed promoted context。

剩余缺口更新：

- Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联仍需深化。
- Governance Audit Report detail、finding drilldown、发布前治理审查门和本地 report anchor 已完成；后续需接入远端 append-only provider 和外部签名。
- Contract Editor 发布前审查已接入 Context plan 和 audit report；剩余是 context finding 与页面详情跳转深化。
- Remote provider 仍需补齐。

## 最新更新：Governance Audit Report

更新时间：2026-06-14 17:20:00 +08:00

本轮已把治理审计报告接入 Runtime、CLI、Workbench API 和 Workbench 控制面：

- Runtime 已支持 `generateGovernanceAuditReport()`。
- CLI 已支持 `audit report`。
- Workbench API 已支持 `/api/audit/report`。
- Workbench 治理审计面板已支持生成报告并展示最新报告摘要。
- 报告已写入 `.harness/reports/governance-audit`。
- 报告已覆盖 Registry、Instance、Run、Evidence、Trace、Recovery、Approval、Context Drift 和 Policy Violation。
- 报告已输出 `findings[]`、`coverage`、`report_hash` 和状态。

剩余缺口更新：

- Governance / Audit 已具备 report detail、finding drilldown、发布前治理审查门和本地 report anchor；后续需接入远端 append-only provider 和外部签名。
- Audit report 仍需 remote append-only provider、外部签名和组织级验证能力。
- Contract Editor 发布前审查已接入 Governance Audit Report 与本地 report anchor；剩余是远程 provider 输入和外部签名验证。
- Promoted context 已接入规则库和团队偏好库的结构化审批晋升流程，后续需要与发布前审查和详情跳转联动。

## 最新更新：Context Drift Validation

更新时间：2026-06-14 16:40:00 +08:00

本轮已把 Context drift validation 接入 Runtime、CLI、Workbench API 和 Workbench 控制面：

- Runtime 已支持 `validateContextDrift()`。
- CLI 已支持 `context validate-drift`。
- Workbench API 已支持 `/api/contexts/validate-drift`。
- Workbench Context 面板已展示 drift status 和 failure count。
- Drift report 已写入 `context/drift`。
- Drift validation 已覆盖 source、frozen、distilled、promoted source 和 promoted target。

剩余缺口更新：

- Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联仍需深化。

## 最新更新：Context 生命周期动作产品化

更新时间：2026-06-14 16:26:00 +08:00

本轮已把 Context Lifecycle 从可观察事实推进到可操作控制能力：

- Runtime 已支持 `distillContext()`、`unloadContext()`、`promoteContext()`。
- CLI 已支持 `context distill`、`context unload`、`context promote`。
- Workbench API 已支持 `/api/contexts/distill`、`/api/contexts/unload`、`/api/contexts/promote`。
- Workbench Context 面板已提供动作表单。
- distill / unload / promote 均写入 `events.jsonl`。
- promote 会写入 `.harness/specs/references/{context_id}.md`。

剩余缺口更新：

- Context 聚焦 Trace Graph、历史审计报告对比和跨 run 关联仍需深化。

## 最新更新：Contract Editor 契约治理与 PackageLock 差异预览

更新时间：2026-06-14 17:00:00 +08:00

本轮已把 Contract Editor 推进到显式策略编辑与编译后锁定契约差异预览：

- `Policy JSON` 可在 Workbench 中编辑，并编译进 `policy_bundle`。
- 显式策略会校验对象结构和 `rules[]`。
- `contract.preview.json` 保存 `spec_snapshot`、Policy、Checkpoint、Recovery、Context、Dependencies 和 Gates 等编译后契约字段。
- `contract.diff.json` 保存相对上一版预览的 section-level PackageLock diff preview。
- Workbench preview 和 changes 列表展示 diff 状态和 changed sections。

剩余缺口更新：

- Contract Editor 仍需流程图编辑。
- Policy 仍需策略模板、规则推荐和更细粒度校验提示。
- PackageLock diff 仍需字段级展开和发布前审查工作流。
- Contract Editor 仍需与 Governance / Audit report、Evidence / Trace / Recovery 详情联动。

## 最新更新：Instance-aware Policy Violation Evidence

更新时间：2026-06-14 16:35:00 +08:00

本轮已把 InstanceLock 冻结边界纳入 Runtime policy validation：

- permission、adapter binding、target path、secret profile 可参与运行时阻断。
- 阻断时写入 `policy_violation` evidence。
- 阻断时写入 `action.blocked`、`evidence.created` 和 `run.blocked`。
- CLI / Workbench API 已支持 target path 和 secret profile 透传。
- Workbench Governance / Audit 已汇总 Instance policy violations。

剩余缺口更新：

- Contract Editor 仍需流程图编辑、策略模板、字段级 diff 展开和发布前审查。
- Violation evidence 与 Evidence Detail、Trace Graph、Audit Report 的跳转联动仍需深化。
- Secret profile 仍需外部签名、租户级验证和更细粒度 scope。
- Remote provider 仍需补齐。

## 最新更新：Context Lifecycle 控制面

更新时间：2026-06-14 16:05:00 +08:00

本轮已把 Context Lifecycle 从 Runtime 事件事实推进到 Workbench 可审视控制面：

- `context/plan.json` 可在 snapshot 中读取。
- `context.loaded`、`context.injected`、`context.frozen` 可在 snapshot 中读取。
- frozen context hash、source path、frozen time 和 reason 可在 snapshot 中读取。
- Workbench 页面可按 Run 查看 Context 生命周期状态。

剩余缺口更新：

- Context 面板与 Governance / Audit、Evidence、Trace、Recovery 的联动仍需深化。

## 最新更新：Governance / Audit 控制面

更新时间：2026-06-14 15:45:00 +08:00

本轮已把 Governance / Audit 从 registry 后端事实推进到 Workbench 可审视控制面：

- Registry event ledger 状态、事件数、head seq、head event hash 可在 snapshot 中读取。
- Audit anchor latest pointer 和完整 anchor chain 可在 snapshot 中读取。
- Package policy snapshot、dependency graph policy 和签名状态可在 snapshot 中读取。
- Instance 冻结范围和 Run 运行范围可在 Workbench 治理审计面板查看。

剩余缺口更新：

- remote append-only audit provider 仍未接入。
- audit report export API 仍未接入。
- Context Lifecycle 尚未进入独立 Workbench 面板，也尚未与治理审计联动。
- Instance-aware policy validation 与 violation evidence 仍需深化。

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`  
依据：原始需求、成品系统架构、工程实施计划、当前代码、当前测试、两个只读审视代理结论。

## 1. 成品目标

Harness_Next 的目标是一套面向软件工程生命周期的 Agentic Runtime 控制平面。

主链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

产品边界：

```text
Workbench 是入口
Assembler 是编译器
Package / Instance 是冻结契约
Runtime Kernel 是事实生产者
Event Ledger 是运行事实权威
Evidence 是 gate 判定依据
Trace 是观测材料
Recovery 是失败恢复控制面
Evolution 是经审查的经验提升机制
```

## 2. 当前真实能力

| 能力域 | 当前状态 | 当前证据 |
|---|---|---|
| 产品定位与对象模型 | 已满足 | `docs/design/harness-next-product-architecture.md` |
| 中文文档入口 | 已满足 | `docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/PROGRESS.md` |
| Spec / Package / Instance 文件协议 | 已满足首批 | package compile、publish、install、Instance 结构化配置、run start 测试 |
| Assembler | 已满足首批 | 多阶段 spec 编译、transition 校验、adapter binding 校验 |
| Runtime Kernel 主链 | 已满足首批 | run、validate、advance、recover、evidence、trace、evolution 测试 |
| Event Ledger | 已满足首批 | hash chain、tamper detection、concurrent append 测试 |
| Evidence Gate | 已满足首批 | command、file artifact、artifact snapshot、drift validation 测试 |
| Policy / Approval | 已满足首批 | deny、unsupported、require_approval、decision validation 测试 |
| Stage Transition | 已满足首批 | gate、condition、all/any/not/always 测试 |
| Checkpoint | 已满足首批 | event、package、instance、state hash 锚定测试 |
| Recovery | 已满足首批 | plan、execute、checkpoint replay、artifact snapshot restore、rerun validation、恢复事件和 artifact restore approval 保护已有；工作区级恢复策略仍需扩展 |
| Trace | 已满足首批 | ccrt import/pull、Workbench Trace Center、Evidence Detail、Trace Detail、Event Detail、record 级 correlation、Trace 图谱、节点联动、recovery execution、recovery action 节点、节点筛选、边关系折叠、节点摘要展开、缩放和同名 trace record 身份保护已有 |
| Workbench | 已满足首批 | 中文主文案、Design Studio、Contract Editor、Run、Stage Graph、Evidence、Evidence / Trace 点击详情、Event Detail、Recovery、Recovery action detail、Recovery approval decision、Evolution、Trace Center、Trace 图谱节点联动和 Trace 图谱视图控制已有；跨 run 对比、审计查询和更多治理视图仍需增强 |
| Package Registry | 已满足首批 | publish/install/rollback/promote/pin/multi-scope/compatibility/signature/dependency graph/policy validation/audit anchor 已有 |
| Instance 冻结范围 | 已满足首批 | repo set、branch、workspace、target path、permission、adapter binding、secret profile、policy override 和 delivery setting 已进入 `instance_hash` |
| CodeAgentCLI Adapter | 已满足首批 | plugin validate、hook bridge、真实宿主验证 |
| 多 Adapter Runtime | 已满足首批 | CodeAgentCLI、Git、CI、MCP、Human Approval manifest 和 Runtime executor 已接入 |
| Context Lifecycle | 已满足首批 | `context_plan`、context.loaded、context.injected、context.frozen、context.distilled、context.unloaded、context.promoted、context.drift_validated、context.governed、Context Detail、Evidence / Trace / Recovery / Audit finding 联动已进入运行事实与 Workbench 详情链路；Context 聚焦 Trace Graph 与历史审计对比仍需深化 |
| Governance / Audit | 已满足首批 | registry audit anchor、Governance Audit Report、finding drilldown、report hash 本地 append-only anchor、远端 append-only receipt、receipt 确定性签名验证、provider trust bundle、Workbench 展示和发布前审查门已接入；真实公钥验签、透明日志查询、receipt 重新验证和完整 anchor chain drilldown 仍需深化 |

## 3. 成品系统缺口

| 缺口 | 影响 | 下一步可验证动作 |
|---|---|---|
| Adapter Runtime 仍需外部 provider 深化 | GitHub、远端 CI、长期 MCP session 尚未形成 provider 生命周期治理 | 增加远端 provider adapter、session lifecycle 和 provider policy |
| Anchor receipt 仍需真实公钥验签 | 当前 registry/report anchor 已有本地链、远端 receipt、确定性签名摘要验证和 provider trust bundle，但尚未校验真实 provider 公钥/证书 | 增加真实公钥验签、key rotation、透明日志查询和验证失败 finding |
| Workbench Contract Editor 需深化 | 结构化 stage、transition、gate、capability binding、显式 Policy JSON、编译预览、section-level PackageLock diff preview、发布前治理审查门、字段级 diff 和审查 finding 跳转已完成；图形化编排、策略模板和更高层审查解释文案仍需增强 | 增加流程图编辑、策略模板和审查解释文案 |
| Trace Explorer 仍需跨 run 与审计联动 | API 关联详情、evidence / trace 页面内点击加载、Trace 图谱、evidence / trace / trace_record / event 节点联动、recovery action 节点、筛选、边关系折叠、节点摘要展开和缩放已完成；跨 run 对比、按 correlation 聚焦和审计查询联动仍需增强 | 增加跨 run trace 对比、correlation 聚焦视图和 audit report 联动 |
| Workbench 详情交互仍需增强 | Runtime 与 Workbench 已有 stage graph、replay / rollback 事实、动作详情、evidence / trace 点击详情、adapter result 归一化详情、recovery approval 联动和首批 Trace 图谱；recovery graph 与图谱节点详情编排仍需补齐 | 增加 recovery graph view 和图谱节点详情联动 |
| Context Lifecycle 仍需图谱聚焦与历史审计联动 | context plan、load、inject、freeze、distill、unload、promote、drift validation、governance review、Workbench 操作面、Context Detail、Evidence / Trace / Recovery / Audit finding 详情跳转已完成；Context 专用 Trace Graph 聚焦和历史报告对比仍需补齐 | 增加 Context 聚焦 Trace Graph、历史 Governance Audit Report 对比和跨 run context 关联 |
| Human Approval Adapter 仍需审批生命周期深化 | request / decision 已有，expiry 和责任链还需加强 | 增加 decision source、expiry、scope validation |
| Git / CI Adapter 仍需 provider 扩展 | 本地 git commit 和本地 ci check 已有，远端 review / CI provider 还需补齐 | 增加 Git diff evidence、远端 CI check evidence 和 policy coverage |
| Governance Console 缺失 | 组织策略、审计和留存无法产品化查看 | 增加 governance policy snapshot、audit report API |
| Policy 与 Instance 边界联动仍需深化 | Instance 已冻结 permission、target path、adapter binding 和 secret profile，但运行时 mutation 判定还需读取这些实例边界 | 增加 Instance-aware policy validation 和 violation evidence |
| Tamper-proof 远端存储仍需深化 | 当前本地 hash chain、registry audit anchor、report anchor、远端 receipt、确定性签名摘要和 provider trust bundle 可验关联，但还缺透明日志查询与真实公钥验证 | 增加透明日志查询、receipt 重新验证和真实公钥验签 |

## 4. 下一步优先级

优先级按“推动完整控制平面”排序：

1. Provider trust bundle：真实公钥/证书、key rotation、provider identity 和验证失败 finding。
2. 透明日志查询：receipt inclusion proof、在线重新验证和组织级留存策略。
3. Governance / Audit：补齐 report anchor chain drilldown、receipt 重新验证入口。
4. Workbench Contract Editor 后续产品化：流程图编辑、策略模板和更高层审查解释文案。
5. Context Lifecycle：补齐 Context 聚焦 Trace Graph、历史 Governance Audit Report 对比和跨 run context 关联。

## 5. 当前选择

当前已推进完成：

```text
Instance 冻结范围深化
```

原因：

- Instance 是 Package 进入 Runtime 之前的运行边界锁，必须明确“在哪些 repo、workspace、target、权限、adapter、secret 和交付策略下运行”。
- 冻结边界进入 `instance_hash` 后，Run、Evidence、Recovery、Trace 和 Audit 都能回指同一份实例契约。
- CLI 支持结构化 Instance 配置，便于 Workbench、自动化脚本和后续 package install 共用同一入口。
- Workbench 展示 Instance 摘要，让控制面可直接审视实例范围。

已落地点：

```text
repo_set / branch / workspace / target_paths
permissions / adapter_bindings / secret_profile
policy_overrides / delivery_settings
instance-config-json / instance-config-file CLI
workspace and target path boundary validation
workbench instance scope summary
```

验收命令：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "Instance|instance|startRun writes"
node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes"
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
```
# 最新更新：ProjectProfile 默认策略集治理审查

本轮关闭 `ProjectProfile.default_policy_set_ids` 只能作为字段保存、不能进入治理审查的问题：已保存 ProjectProfile 草稿现在会在 Governance Audit Report 中解析默认策略集，缺失绑定会生成 error finding，并通过 failed audit 进入发布前治理门禁。

追踪文档：
```text
docs/trace/2026-06-15-project-profile-default-policy-sets.md
```

已关闭：
- Governance Audit Report 新增 `cloud_configs.default_policy_sets`。
- 默认策略集可解析到 active Formalized Evolution policy。
- 默认策略集兼容解析到 registry package policy snapshot。
- 未解析策略集生成 `project_profile_default_policy_set_unresolved`。
- Workbench Cloud Config Governance 卡片展示默认策略集解析覆盖度。

仍需深化：
- Cloud Config Center 到 Governance finding 的点击跳转已完成。
- ProjectProfile 条目已展示默认策略集 resolved / unresolved，解析来源仍需更细标签。
# 最新更新：Cloud Config Center 与治理审计联动

本轮关闭 Cloud Config Center 只能查看配置、不能跳转治理 finding 的缺口：ProjectProfile 条目现在展示默认策略集解析结果，并能从关联 `cloud_config.*` finding 跳到 Governance Audit Report Detail。

追踪文档：
```text
docs/trace/2026-06-15-cloud-config-governance-linkage.md
```

已关闭：
- Workbench latest report 摘要带出 `cloud_configs.default_policy_sets`。
- ProjectProfile 条目展示 resolved / unresolved policy set ids。
- Cloud Config 条目展示关联 `cloud_config.*` finding。
- Cloud Config Center 点击 finding 节点打开 Governance Audit Report Detail。

仍需深化：
- 默认策略集解析来源展示为更细的来源标签。
- 配置中心可继续增强字段级 schema / governance 双重定位。
# 最新更新：Stage Executor Resume

本轮关闭 Stage Executor 只能一次性执行、缺少恢复入口的首个关键缺口：Runtime 现在会为 stage execution 写入 latest pointer，并可从 blocked validation 恢复。

追踪文档：
```text
docs/trace/2026-06-15-stage-executor-resume.md
```

已关闭：
- stage execution latest pointer。
- Runtime `resumeCurrentStageExecution()`。
- CLI `run resume-stage`。
- Workbench `POST /api/runs/resume-stage`。
- Workbench Run 操作区 `Resume Stage`。
- blocked validation -> 补 evidence -> resume -> completed 验证链路。

剩余缺口更新：
- Stage executor resume / recover 已完成 blocked validation 首段闭环。
- `require_approval` wait / resume 已在后续增量完成内部 Hook Gateway 语义调整。
- Auto Driver 长任务队列、租约、暂停和自动 resume 仍需深化。
- Lifecycle phase 级 resume / recover 仍需深化。

# 最新更新：Hook Gateway Approval Wait / Resume

本轮关闭 Runtime 内部 Hook Gateway 把 `require_approval` 误归类为普通阻断的缺口：`before_capability` 现在可以把审批需求传给 adapter invocation，由 Approval Broker 生成结构化审批请求，并在审批后通过 stage resume 继续执行。

追踪文档：
```text
docs/trace/2026-06-15-hook-gateway-approval-wait-resume.md
```

已关闭：
- Runtime 内部 `before_capability` 的 `approval_required` 信号。
- Runtime 内部 capability slot 不再为 `require_approval` 写 `hook.gateway.blocked`。
- Adapter invocation approval request 与 stage resume 串联。
- 审批通过后恢复 adapter execution、validation 和 advance。
- Host hook deny 行为保持原状。

剩余缺口更新：
- Auto Driver approval wait 后的 lease 与自动 resume 已在后续增量落地。
- Lifecycle phase 级 approval wait / resume 汇总仍需深化。
- Workbench Approval Signal Autofill 已在后续增量落地。

# 最新更新：Auto Driver Lease / Resume

本轮关闭 Auto Driver 只能同步推进、缺少暂停恢复事实的缺口：自动驱动现在具备 lease、pause 和 resume 记录，遇到审批等待时可以暂停，审批后可以恢复并释放 lease。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-lease-resume.md
```

已关闭：
- Auto Driver lease 文件与 latest pointer。
- `run.auto_driver.lease_acquired` / `paused` / `resumed` / `lease_released` 事件。
- Runtime `resumeRunAutoDriver()`。
- CLI `run auto-driver` / `run resume-auto-driver`。
- Workbench `POST /api/runs/resume-auto-driver` 和 `Resume Auto Driver`。
- Workbench snapshot 中的 `auto_driver.latest_lease`。

剩余缺口更新：
- 队列 worker、外部进程级 lease 续约和 active lease 抢占保护已在后续增量落地。
- Lifecycle phase 级 Auto Driver pause / resume 汇总仍需深化。
- Workbench Approval Signal Autofill 已在后续增量落地。

# 最新更新：Auto Driver Queue / Worker / Lease Renewal

本轮关闭 Auto Driver 缺少后台队列入口、worker 领取记录、lease 续约和 active lease 抢占保护的缺口。自动驱动现在可以先进入 queue，再由 worker 执行；运行中的 active lease 可以续约，未过期 lease 会阻止其他 driver 抢占。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-worker-lease-renewal.md
```

已关闭：
- Auto Driver queue job 文件与 worker job 状态。
- Runtime `enqueueRunAutoDriver()`、`runAutoDriverWorker()`、`renewRunAutoDriverLease()`。
- CLI `run queue-auto-driver` / `run auto-driver-worker` / `run renew-auto-driver-lease`。
- Workbench 对应 API 与 Run 操作按钮。
- `run.auto_driver.queued` / `worker_started` / `worker_completed` / `worker_failed` / `lease_renewed` / `lease_expired` 事件。
- 未过期 active lease 抢占保护。

剩余缺口更新：
- scheduler tick、跨 run 调度、worker 心跳、stale retry 和 stale failure 已在后续增量落地。
- Lifecycle phase 级 Auto Driver queue / worker / lease 状态汇总仍需深化。
- Workbench Approval Signal Autofill 已在后续增量落地。

# 最新更新：Auto Driver Scheduler / Heartbeat / Stale Retry

本轮关闭 Auto Driver 缺少跨 run 调度 tick、worker 心跳、stale running job retry 和超限失败事实的缺口。自动驱动现在可以由 scheduler 扫描多个 run 的 queue，worker 可以记录 heartbeat，失联 job 可以重新排队或进入 failed。

追踪文档：
```text
docs/trace/2026-06-15-auto-driver-scheduler-heartbeat.md
```

已关闭：
- Runtime `runAutoDriverScheduler()` 和 `recordAutoDriverWorkerHeartbeat()`。
- CLI `run auto-driver-scheduler` / `run auto-driver-heartbeat`。
- `.harness/scheduler/auto-driver/` 全局 scheduler ledger。
- `auto_driver.scheduler.tick_started` / `auto_driver.scheduler.tick_completed` 事件。
- `run.auto_driver.worker_heartbeat`、`run.auto_driver.scheduler_requeued`、`run.auto_driver.scheduler_failed_stale_job` 事件。
- Workbench snapshot 中的 scheduler latest tick 和 queue heartbeat 字段。

剩余缺口更新：
- Auto Driver Daemon 云端配置来源已在后续增量落地。
- Lifecycle phase 级 scheduler / heartbeat / stale retry 汇总已在后续增量落地。
- Workbench Scheduler Console 仍可继续增强。

# 最新更新：Lifecycle Recovery Phase View

本轮关闭 Lifecycle Detail 缺少 phase 级恢复视图的缺口。生命周期详情现在能按 run、Auto Driver queue、Auto Driver scheduler 和 Recovery plan 汇总状态，并输出建议动作。

追踪文档：
```text
docs/trace/2026-06-15-lifecycle-recovery-view.md
```

已关闭：
- `lifecycle_recovery` 结构。
- `run` / `auto_driver_queue` / `auto_driver_scheduler` / `recovery` 四个 phase。
- heartbeat、requeue、stale failure、scheduler result 与 recovery plan 的汇总。
- `needs_recovery` 状态和建议动作。
- Workbench `Lifecycle Recovery` 渲染入口。

剩余缺口更新：
- Lifecycle recover Runtime API 已落地，仍需深化后台托管、审批联动和治理审计。
- Lifecycle Recovery Governance Audit 已在后续增量落地。
- Workbench phase drilldown 仍可继续增强。
