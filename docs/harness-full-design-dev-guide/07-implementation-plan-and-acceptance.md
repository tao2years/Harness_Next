# 07. 实施计划与验收标准

本文把 Full Design 拆成可以执行、测试和验收的开发阶段。每个阶段都应形成独立可合并的 PR，PR 内只包含该阶段必要的代码、测试和文档更新。

## 1. 实施总原则

- 先补事实层，再补治理层。
- 先让现有 Stop hook 链路不退化，再接入更多原生 hook。
- 每个新增 Runtime 能力必须能被 CLI、事件、report 或测试观察到。
- 每个阶段提交前必须运行 `npm test`；涉及前端页面时追加 `npm run build`。
- 文档中的 schema、事件名、状态名应与测试样例保持一致。

## 2. 阶段总览

| 阶段 | 目标 | 主要模块 | 交付结果 |
|---|---|---|---|
| Phase 0 | 建立当前行为基线 | tests、现有 runtime/plugin hook | 现有 MVP 行为被测试固定 |
| Phase 1 | Event Ledger 与 Hook Gateway | `event-log.js`、`hook-dispatcher.js`、`harness-hook-gateway.js` | Stop hook 走统一 Runtime dispatch |
| Phase 2 | Artifact / Evidence / Report | `artifact-manager.js`、`evidence-manager.js`、`report-writer.js` | 产物、证据、摘要可被 UI 读取 |
| Phase 3 | Context / Policy / Lock | `context-resolver.js`、`policy-evaluator.js`、`lock-manager.js` | 上下文注入、工具阻断、资源互斥可用 |
| Phase 4 | 多 Run 与 Dashboard Contract | `runs/index.json`、API、dashboard | 多 active run 可展示和控制 |
| Phase 5 | Archive / Recovery / Checkpoint Restore | `archive-manager.js`、`recovery-manager.js`、`checkpoint` | 完成后可归档，失败后有恢复路径 |
| Phase 6 | Subagent / Dynamic Workflow | subagent hooks、dynamic workflow handlers | 高级执行器可被 Runtime 观测和验收 |

## 3. Phase 0：当前行为基线

### 3.1 目标

固定当前 MVP 的真实行为，避免后续重构破坏可运行主链。

### 3.2 涉及文件

```text
tests/run-tests.js
src/runtime/runner.js
src/plugin-hooks/harness-stop-hook.js
src/builder/build-plugin.js
```

### 3.3 开发任务

1. 保留并扩展现有测试：
   - workflow 校验通过和失败。
   - plugin builder 生成 commands、hooks、runtime、workflow snapshot。
   - `promptMode=agent` 时 run 暂停并写 `next-action.type=agent_task`。
   - 缺 artifact 时 `submit` 失败，Stop hook 继续 block。
   - manual step 需要 `resume --confirm`。
   - shell step 成功写 artifact，失败进入 failure next-action。
2. 给当前 `.harness/runs` 文件输出补测试断言：
   - `state.json` 存在。
   - `next-action.json` 存在。
   - `checkpoints/*/state.json` 存在。
   - `logs/runtime.log` 在关键步骤后可读。

### 3.4 验收

```bash
npm test
```

验收标准：

- 所有当前测试通过。
- Stop hook 的 `agent_task`、`manual_confirm`、`failure` 三类 block 行为可被测试覆盖。
- 当前生成的 plugin zip 结构不退化。

## 4. Phase 1：Event Ledger 与 Hook Gateway

### 4.1 目标

把 hook 和 Runtime 状态迁移统一纳入 `events.jsonl`，并将 Stop hook 从直读状态升级为统一 Gateway 转发。

### 4.2 新增模块

```text
src/runtime/event-log.js
src/runtime/hook-dispatcher.js
src/runtime/next-action.js
src/plugin-hooks/harness-hook-gateway.js
```

### 4.3 修改模块

```text
src/runtime/runner.js
src/plugin-runtime/harness-launcher.js
src/plugin-runtime/harness-runner.js
src/builder/build-plugin.js
tests/run-tests.js
```

### 4.4 `event-log.js` 任务

实现能力：

```ts
appendEvent(runDirPath, event)
readEvents(runDirPath)
nextEventSeq(runDirPath)
```

写入格式：

```json
{
  "schema_version": 1,
  "event_id": "evt-000001",
  "seq": 1,
  "run_id": "R20260617-001",
  "type": "run.started",
  "actor": "runtime",
  "timestamp": "2026-06-17T10:00:00.000Z",
  "scope": {},
  "payload": {},
  "refs": {},
  "payload_hash": "sha256:...",
  "prev_event_hash": null,
  "event_hash": "sha256:..."
}
```

实现要求：

- JSONL 只追加，不重写历史行。
- `seq` 从 1 开始递增。
- 同一 run 内 `event_id` 与 `seq` 一一对应。
- payload 中不保存完整敏感正文；大字段写摘要和 hash。

测试：

- 创建 run 后存在 `events.jsonl`。
- 第一条事件是 `run.started`。
- prompt step 暂停后存在 `step.started`、`step.waiting_artifact`。
- submit 成功后存在 `step.completed`。
- shell 失败后存在 `step.failed` 或 `run.failed`。

### 4.5 `hook-dispatcher.js` 任务

实现能力：

```ts
dispatchHook({
  hookName,
  projectRoot,
  pluginRoot,
  rawEvent,
  receivedAt
})
```

内部 handler：

```text
dispatchStop
dispatchPreToolUse
dispatchPostToolUse
dispatchPostToolUseFailure
dispatchUserPromptSubmit
dispatchSubagentStart
dispatchSubagentStop
```

Phase 1 只要求 `dispatchStop` 完整可用，其他 handler 可以返回 `allow` 并写 `hook.completed`，但必须保留统一输入输出结构。

输出：

```json
{
  "decision": "block",
  "reason": "Harness next action required",
  "systemMessage": "Harness next action required | Run: R20260617-001 | Step: analyze",
  "events": ["evt-000004"]
}
```

测试：

- `dispatch-hook --hook Stop` 在无 active run 时放行。
- `dispatch-hook --hook Stop` 在 `agent_task` 时 block。
- block 结果包含 submit/status 相关命令。
- `hook.invoked` 和 `hook.blocked` 写入 `events.jsonl`。

### 4.6 Hook Gateway 任务

`harness-hook-gateway.js` 只做薄壳：

```text
读取 stdin
解析 raw_event
识别 hook name
补充 project_root/plugin_root/received_at
调用 runtime/harness-launcher.js dispatch-hook
输出 Runtime decision
```

Builder 生成策略：

- `hooks/hooks.json` 注册 `Stop` 到 `harness-hook-gateway.js`。
- 保留 `harness-stop-hook.js` 兼容层时，内部也应调用 gateway 或 dispatch-hook。
- 不在 hook 脚本中直接判断 workflow 逻辑。

测试：

- 构建出的 plugin 包含 `hooks/harness-hook-gateway.js`。
- `hooks.json` 中 Stop 指向 gateway。
- 执行 gateway 能得到与旧 Stop hook 等价的 block 输出。

### 4.7 Phase 1 验收

```bash
npm test
```

验收标准：

- 当前 Stop hook 行为不退化。
- 每次 hook dispatch 至少写 `hook.invoked` 与 `hook.completed` / `hook.blocked` / `hook.failed`。
- `events.jsonl` 可从 run start 追踪到 prompt step 暂停。
- 旧测试不因 Gateway 重构失败。

## 5. Phase 2：Artifact / Evidence / Report

### 5.1 目标

把“文件存在”升级为“产物有索引、完成有证据、看板读摘要”。

### 5.2 新增模块

```text
src/runtime/artifact-manager.js
src/runtime/evidence-manager.js
src/runtime/report-writer.js
```

### 5.3 Artifact Manager 任务

实现能力：

```ts
registerArtifact({ runDirPath, runId, stageId, stepId, path, required, producer })
scanExpectedArtifacts({ runDirPath, workflow, state, step })
readArtifactIndex(runDirPath)
```

测试：

- prompt step 写入 expected output 后，submit 生成 `artifact-index.json`。
- artifact 记录包含 path、stage_id、step_id、hash、size_bytes。
- 重复 submit 不生成重复 artifact id，而是更新 existing artifact。
- 缺 required output 时写 `artifact.missing` event。

### 5.4 Evidence Manager 任务

实现能力：

```ts
recordEvidence({ runDirPath, type, subject, status, artifactRefs, producer })
evaluateGate({ runDirPath, gateIds, stageId, stepId })
readEvidenceIndex(runDirPath)
```

测试：

- file artifact 生成 `file_artifact` evidence。
- shell 成功生成 `command_result` evidence。
- manual confirm 生成 `manual_approval` evidence。
- required evidence 缺失时 step 或 stage 保持 blocked。

### 5.5 Report Writer 任务

实现能力：

```ts
writeRunSummary({ runDirPath, state })
writeStageSummary({ runDirPath, workflow, state })
writeStepSummary({ runDirPath, workflow, state })
writeArtifactSummary({ runDirPath })
writeEvidenceSummary({ runDirPath })
rebuildReports({ runDirPath })
```

测试：

- run 后生成 `reports/run-summary.json`。
- prompt step 暂停后 `step-summary.json` 能展示 blocked step 和 expected outputs。
- submit 后 report 中 completed step 数量更新。
- 删除 `reports/*.json` 后执行 `report rebuild` 可重建。

### 5.6 Phase 2 验收

```bash
npm test
```

验收标准：

- 前端无需解析 `events.jsonl` 即可展示 run/stage/step 基础状态。
- artifact/evidence/report 三类文件都能被测试读取。
- events、index、summary 三者对同一 step 的状态不矛盾。

## 6. Phase 3：Context / Policy / Lock

### 6.1 目标

让 Agent 拿到当前阶段需要的短上下文引用，让工具执行前可被策略阻断或安全改写，让多 run 争用同一资源时可控。

### 6.2 新增模块

```text
src/runtime/context-resolver.js
src/runtime/policy-evaluator.js
src/runtime/lock-manager.js
```

### 6.3 Context Resolver 任务

实现能力：

```ts
resolveContext({ projectRoot, runDirPath, workflow, state, stageId, stepId })
freezeStageContext({ runDirPath, stageId })
unloadStepContext({ runDirPath, stepId })
```

输出：

```text
context/current-context.json
context/current-stage.md
context/current-step.md
context/injection-package.md
context/frozen/stage-{stage-id}-summary.md
```

测试：

- 进入 prompt step 前生成 `current-stage.md` 和 `current-step.md`。
- Stop hook block 文案包含 context refs。
- stage 切换后旧 step context 不继续出现在 injection package 中。
- `current-context.json` 中每个 source 有 hash、ttl、loaded_reason。

### 6.4 Policy Evaluator 任务

实现能力：

```ts
evaluatePolicy({ actor, action, toolName, toolInput, paths, command, policyRefs })
```

Phase 3 最小 policy 来源：

```text
workflow.policy
.harness/rules/policy.json
Runtime 默认保护规则
```

最小规则：

```json
{
  "protected_paths": ["docs/harness-full-design.md"],
  "deny_shell_patterns": ["rm -rf", "git reset --hard"],
  "approval_required_paths": [".harness/specs/**"]
}
```

测试：

- `PreToolUse(Bash)` 命中 deny shell pattern 返回 `block`。
- `PreToolUse(Write)` 写 protected path 返回 `block`。
- `PreToolUse(Bash)` 可以注入 `HARNESS_RUN_ID`，返回 `update_input`。
- 改写 input 时写 `tool.input_updated`，event 中只记录 hash 和摘要。

### 6.5 Lock Manager 任务

实现能力：

```ts
acquireResourceLock({ projectRoot, resourceId, resourceType, ownerRunId, mode })
releaseResourceLocks({ projectRoot, ownerRunId })
listResourceLocks({ projectRoot })
```

测试：

- 同一 `resource_id` 已有 exclusive lock 时，新 run 启动被阻断。
- run cancel 后释放 lock。
- lock 文件写入 `.harness/locks/resources/{resource-lock-id}.json`。

### 6.6 Phase 3 验收

```bash
npm test
```

验收标准：

- Agent 获取当前上下文的可靠路径是 hook/next-action 返回的 context refs。
- PreToolUse 可以阻断和改写 tool input。
- Policy decision 全部写事件，可被 report 汇总。
- resource lock 冲突不会创建或推进错误 run。

## 7. Phase 4：多 Run 与 Dashboard Contract

### 7.1 目标

支持多个 workflow run 同时存在，允许多个 active run 按资源隔离并行推进，看板读取统一摘要和索引。

### 7.2 新增或修改文件

```text
src/runtime/run-index.js
src/runtime/state.js
app/api/**
app/page.js
src/dashboard/**
```

### 7.3 Run Index 任务

`runs/index.json` schema：

```json
{
  "schema_version": 1,
  "latest_run_id": "R20260617-002",
  "active_run_ids": ["R20260617-001", "R20260617-002"],
  "runs": [
    {
      "run_id": "R20260617-001",
      "workflow_id": "simple-dev-flow",
      "status": "paused",
      "archive_status": "unavailable",
      "resource_refs": ["change:login-captcha"],
      "updated_at": "2026-06-17T10:10:00.000Z"
    }
  ]
}
```

兼容规则：

- `latest.json.active_run_id` 可继续保留给旧 Stop hook 和旧 CLI。
- 新逻辑优先读取 `runs/index.json.active_run_ids`。
- CLI 未指定 `--run-id` 时：
  - 若只有一个 active run，使用该 run。
  - 若有多个 active run，返回错误并提示指定 `--run-id`。

### 7.4 API 任务

实现或对齐：

```text
GET  /api/harness/runs
GET  /api/harness/runs/{run_id}
GET  /api/harness/runs/{run_id}/reports
POST /api/harness/runs/{run_id}/pause
POST /api/harness/runs/{run_id}/resume
POST /api/harness/runs/{run_id}/cancel
POST /api/harness/runs/{run_id}/archive/plan
POST /api/harness/runs/{run_id}/archive/apply
POST /api/harness/runs/{run_id}/report/rebuild
```

测试：

- API 不直接写 `state.json`，只调用 Runtime handler。
- run list 来自 `runs/index.json` 和 `reports/run-summary.json`。
- reports 缺失时能降级读取 `state.json` 和 `next-action.json`。

### 7.5 Dashboard 任务

看板应展示：

```text
Run 列表
Run 状态摘要
Stage timeline
Step 列表
Next Action
Artifact / Evidence
Hooks / Trace / Checkpoint / Recovery / Archive
```

控制动作：

```text
pause
resume
cancel
archive plan
archive apply
report rebuild
```

前端仍然不直接写：

```text
state.json
events.jsonl
artifact-index.json
evidence/evidence-index.json
locks/resources/**
```

### 7.6 Phase 4 验收

```bash
npm test
npm run build
```

验收标准：

- 多 active run 时 CLI 行为明确，不误操作 latest。
- Dashboard 可通过 API 读取 run list 和 run detail。
- 控制动作通过 Runtime handler 修改状态。

## 8. Phase 5：Archive / Recovery / Checkpoint Restore

### 8.1 目标

让 run 完成后能由用户显式归档；失败后能形成恢复计划；checkpoint restore 明确只恢复 Harness 逻辑状态。

### 8.2 新增模块

```text
src/runtime/archive-manager.js
src/runtime/recovery-manager.js
```

### 8.3 Archive 任务

实现能力：

```ts
planArchive({ projectRoot, runId })
applyArchive({ projectRoot, runId, confirm })
skipArchive({ projectRoot, runId })
```

归档流程：

```text
run completed
  -> archive_status=available
  -> 用户执行 archive plan
  -> Runtime 写 archive/archive-plan.json
  -> 用户确认 archive apply
  -> Runtime 复制或冻结目标文件
  -> 写 archive-report.json
  -> 写 archive_result evidence
  -> archive_status=archived
```

测试：

- completed run 的 `archive_status=available`。
- `archive --plan` 写 `archive-plan.json`。
- 未确认时 `archive --apply` 不执行。
- apply 成功写 archive evidence 和 report。

### 8.4 Recovery 任务

实现能力：

```ts
planRecovery({ projectRoot, runId, error })
applyRecoveryAction({ projectRoot, runId, actionId, confirm })
appendRecoveryHistory({ runDirPath, action, result })
```

恢复计划必须写清：

```text
可自动恢复的动作
需要用户确认的动作
不会被恢复的外部副作用
建议查看的日志和证据
```

测试：

- shell 失败生成 `recovery/recovery-plan.json`。
- Stop hook 在 failure next-action 中提示恢复路径。
- 用户 cancel 后 release lock。
- recovery action 执行结果写 `recovery-history.jsonl`。

### 8.5 Checkpoint Restore 任务

实现能力：

```ts
listCheckpoints({ projectRoot, runId })
restoreCheckpoint({ projectRoot, runId, checkpointId, confirm })
```

约束：

- 默认只恢复 `state.json`、`next-action.json`、`context/current-context.json`。
- 不回滚业务工作区文件。
- restore 前必须写新的 checkpoint，记录 restore 前状态。
- restore 后写 `checkpoint.restored` event。

测试：

- checkpoint list 返回 checkpoint id、trigger、event_seq、created_at。
- 无 `--confirm` 时 restore 返回 approval_required。
- restore 后 state version 递增。

### 8.6 Phase 5 验收

```bash
npm test
```

验收标准：

- Archive 是用户显式动作，不在 run completed 时自动执行。
- Recovery 能说明恢复范围和无法恢复的副作用。
- Checkpoint restore 不声称完美恢复工作区。

## 9. Phase 6：Subagent / Dynamic Workflow

### 9.1 目标

把 subagent 和 dynamic workflow 接入 Runtime 观测与证据体系，但不让 Runtime 依赖完整 LLM token trace 作为完成依据。

### 9.2 Subagent 任务

实现 handler：

```text
dispatchSubagentStart
dispatchSubagentStop
```

写入：

```text
events.jsonl: subagent.started/subagent.completed/subagent.failed
traces/subagents/{step-id}/{agent}/index.json
evidence/subagent-summary-*.json
```

测试：

- SubagentStart 事件包含 parent run/stage/step。
- SubagentStop 成功时生成 `subagent_summary` evidence。
- 无结构化 summary 时可从 artifact/log 派生，并标记 `summary_source=derived`。
- subagent failure 生成 recovery plan。

### 9.3 Dynamic Workflow 任务

实现 handler：

```text
startDynamicWorkflowTask
recordDynamicWorkflowScript
recordDynamicWorkflowSummary
completeDynamicWorkflowTask
```

写入：

```text
events.jsonl:
  dynamic_workflow.started
  dynamic_workflow.script_generated
  dynamic_workflow.subagents_dispatched
  dynamic_workflow.summary_created
  dynamic_workflow.completed

artifacts/dynamic-workflow/{step-id}/
evidence/dynamic-workflow-summary-*.json
traces/dynamic-workflow/{step-id}/index.json
```

测试：

- `next-action.type=dynamic_workflow_task` 可被 Stop hook 提示。
- summary evidence 可关联 parent step。
- 缺 summary 或 required artifact 时 step 不完成。

### 9.4 Phase 6 验收

```bash
npm test
```

验收标准：

- subagent/dynamic workflow 只提供观测、上下文和证据入口。
- step 完成仍由 required artifacts、evidence gate 和 policy 共同决定。
- trace 只作为定位引用，不单独作为 gate 通过依据。

## 10. 测试分层

### 10.1 Unit Test

覆盖纯函数和文件模块：

```text
workflow validate
event-log append/read/hash
next-action build/read
artifact path normalize
evidence gate evaluate
policy evaluate
lock acquire/release
report rebuild
```

### 10.2 Runtime Integration Test

覆盖真实 `.harness` 文件输出：

```text
run -> prompt pause -> Stop hook block
agent writes artifact -> submit -> next step
manual confirm -> resume
shell success -> evidence/report
shell failure -> recovery/Stop hook block
pause/resume/cancel
archive plan/apply
checkpoint list/restore
```

### 10.3 Plugin Packaging Test

覆盖生成 plugin：

```text
plugin.json
.claude-plugin/plugin.json
commands/*.md
hooks/hooks.json
hooks/harness-hook-gateway.js
runtime/*
workflows/*.yaml
```

### 10.4 Dashboard/API Test

覆盖：

```text
workflow validate API
plugin build API
run list API
run detail API
control action API
report fallback
```

## 11. 验收矩阵

| 能力 | 必须验证的行为 | 建议测试名 |
|---|---|---|
| Event Ledger | run/step/hook 都写事件，seq 递增 | `testEventLedgerRecordsRuntimeFacts` |
| Hook Gateway | Stop 通过 dispatch-hook block | `testHookGatewayDispatchesStop` |
| PreToolUse block | deny shell 阻断 | `testPreToolUseBlocksDeniedShell` |
| PreToolUse update | 注入 run env 并写 input hash | `testPreToolUseUpdatesToolInputSafely` |
| Artifact Index | submit 后 artifact metadata 可见 | `testSubmitRegistersExpectedArtifacts` |
| Evidence | shell/manual/file 都生成证据 | `testEvidenceRecordedForStepCompletion` |
| Report | report 缺失可 rebuild | `testReportRebuildFromFacts` |
| Context | next-action 返回 context refs | `testContextPackageGeneratedForAgentStep` |
| Policy | protected path 阻断 | `testPolicyBlocksProtectedPathWrite` |
| Lock | resource conflict 阻断 run | `testResourceLockBlocksConflictingRuns` |
| Multi Run | 多 active run 必须指定 run id | `testCliRequiresRunIdWhenMultipleActiveRuns` |
| Archive | completed 后可 plan/apply | `testArchivePlanAndApply` |
| Recovery | failure 生成 recovery plan | `testRecoveryPlanCreatedForFailure` |
| Checkpoint | restore 只恢复 Harness 状态 | `testCheckpointRestoreUpdatesHarnessStateOnly` |
| Subagent | summary evidence 关联 parent step | `testSubagentStopRecordsSummaryEvidence` |
| Dynamic Workflow | summary/artifact 缺失时不完成 | `testDynamicWorkflowRequiresSummaryEvidence` |

## 12. 每个 PR 的完成标准

每个开发 PR 至少满足：

```text
1. 有对应测试。
2. npm test 通过。
3. 新增 schema 或事件名已写入文档。
4. status 或 report 能观察到新增事实。
5. commit / PR 描述写清修改原因、修改点、解决的问题、影响范围和验证。
```

涉及前端或 API 的 PR 追加：

```text
npm run build
```

涉及文件存储格式的 PR 追加：

```text
创建兼容读取逻辑
保留未知字段
说明 schema_version 升级策略
```

## 13. 最小可交付路线

如果需要尽快形成可开发闭环，建议按以下最小路线推进：

```text
1. Phase 1: Event Ledger + Stop Hook Gateway
2. Phase 2: Artifact Index + Run/Step Summary Report
3. Phase 3: Context Package + PreToolUse deny policy
4. Phase 4: runs/index.json + Run Detail API
5. Phase 5: Recovery Plan + Archive Plan
```

这条路线完成后，Harness 可以做到：

```text
Agent 被 hook 驱动继续执行
Runtime 有权威事件账本
产物和证据可追踪
看板读取稳定摘要
上下文注入路径清晰
危险工具调用可阻断
失败有恢复计划
完成后可用户显式归档
```

