# 08. Hook / Event 实现矩阵

本文把 `harness-full-design.md` 中的 hook 映射点转换成开发可执行的实现矩阵。这里的“点位”不是都要注册成 CodeAgentCLI 原生 hook，而是表示 Runtime 在某个时机必须捕捉、处理、记录或阻断的工程事件。

## 1. 读表规则

| 列 | 含义 |
|---|---|
| Harness 点位 | 方案中的能力入口名 |
| 真实触发者 | 谁实际触发这件事 |
| Runtime handler | 代码中应实现的处理函数 |
| 主要写入 | handler 成功或失败时要写的事实文件 |
| 是否阻断 | 是否会阻断 Agent、工具、run 或状态推进 |
| 首批实现 | 建议落入的开发阶段 |

实现时遵循：

- 原生 hook 由 `harness-hook-gateway.js` 接收，再调用 `dispatchHook()`。
- Runtime lifecycle 由 `runner.js` / `lifecycle.js` 在状态迁移时主动调用。
- 派生事件由 Runtime 根据 state、artifact、evidence、policy、recovery 推导。
- 所有点位最终都应写入 `events.jsonl`，但不是所有点位都需要返回 hook decision。

## 2. Run 级点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_run` | `runWorkflow()` / `UserPromptSubmit` | `beforeRun()`、`dispatchUserPromptSubmit()` | `workflow.yaml`、`state.json`、`events.jsonl`、`checkpoints/*`、`runs/index.json` | 是 | Phase 1 / Phase 3 |
| `after_run` | `continueRun()` 判断所有 step 完成 | `afterRun()` | `state.json`、`next-action.json`、`reports/run-summary.json`、`events.jsonl` | 否 | Phase 1 / Phase 2 |
| `on_run_error` | command handler 捕获 fatal / recoverable error | `handleRunError()`、`planRecovery()` | `state.json`、`next-action.json`、`recovery/recovery-plan.json`、`events.jsonl` | 是 | Phase 5 |
| `on_pause` | 用户执行 `pause` | `pauseRun()` | `state.json`、`next-action.json`、`checkpoints/*`、`events.jsonl` | 是 | Phase 1 |
| `on_resume` | 用户执行 `resume` | `resumeRun()` | `state.json`、`events.jsonl`、`reports/*.json` | 视场景 | Phase 1 |
| `on_cancel` | 用户执行 `cancel` | `cancelRun()` | `state.json`、`next-action.json`、`events.jsonl`、`locks/resources/*` | 是 | Phase 1 / Phase 3 |
| `on_interrupt` | StopFailure、进程中断、用户中止 | `handleInterrupt()` | `events.jsonl`、`recovery/recovery-plan.json`、`next-action.json` | 是 | Phase 5 |
| `on_error` | 任意 handler 捕获异常 | `recordRuntimeError()` | `events.jsonl`、`state.json.errors`、`reports/run-summary.json` | 视场景 | Phase 1 |

开发说明：

- `before_run` 如果由 slash command 启动，真实创建 run 的动作仍在 `runWorkflow()` 内完成；`UserPromptSubmit` 只适合做参数校验、资源锁和短上下文注入。
- `after_run` 不执行归档，只把 `archive_status` 置为 `available`。
- `on_run_error` 不依赖 Stop hook 才能生效；Stop hook 只是把 recovery next-action 传给 Agent。

## 3. Stage 级点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_stage` | Runtime 准备执行 stage 第一个 step | `beforeStage()` | `state.json`、`context/current-stage.md`、`context/injection-package.md`、`checkpoints/*`、`events.jsonl` | 是 | Phase 2 / Phase 3 |
| `after_stage` | stage required steps 和 gates 全部通过 | `afterStage()` | `state.json`、`context/frozen/*`、`reports/stage-summary.json`、`events.jsonl` | 否 | Phase 2 / Phase 3 |
| `on_stage_blocked` | gate、artifact、approval、policy 未满足 | `blockStage()` | `state.json`、`next-action.json`、`reports/stage-summary.json`、`events.jsonl` | 是 | Phase 2 |
| `on_stage_failed` | step failure 或 Runtime failure 归属到 stage | `failStage()`、`planRecovery()` | `state.json`、`recovery/recovery-plan.json`、`events.jsonl` | 是 | Phase 5 |

开发说明：

- Stage 点位不需要原生 hook；它们是 Runtime 内部 lifecycle。
- `before_stage` 是生成 stage scoped context 的可靠位置。
- `after_stage` 是卸载 stage context、冻结 summary 的可靠位置。

## 4. Step 级点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_step` | Runtime 准备执行 step | `beforeStep()` | `state.json`、`next-action.json`、`checkpoints/*`、`events.jsonl` | 是 | Phase 1 / Phase 3 |
| `after_step` | step 执行完成并进入 gate 判断 | `afterStep()` | `artifact-index.json`、`evidence/evidence-index.json`、`reports/step-summary.json`、`events.jsonl` | 视 gate | Phase 2 |
| `on_step_completed` | gate 通过 | `completeStep()` | `state.json`、`events.jsonl`、`reports/*.json` | 否 | Phase 1 / Phase 2 |
| `on_step_failed` | shell/tool/subagent/dynamic workflow 失败 | `failStep()`、`planRecovery()` | `state.json`、`next-action.json`、`recovery/recovery-plan.json`、`events.jsonl` | 是 | Phase 1 / Phase 5 |
| `on_step_waiting_confirm` | manual step 或 approval_required | `waitForConfirmation()` | `state.json`、`next-action.json`、`events.jsonl` | 是 | Phase 1 |
| `on_step_waiting_artifact` | prompt/subagent/dynamic workflow 交给 Agent | `waitForArtifact()` | `state.json`、`next-action.json`、`context/*`、`events.jsonl` | 是 | Phase 1 / Phase 3 |

开发说明：

- `after_step` 不等于直接完成 step；它先注册 artifact、生成 evidence、评估 gate，再决定 completed 或 blocked。
- `on_step_waiting_artifact` 是 Stop hook block 的主要来源。
- `submitStep()` 的本质是把 `waiting_artifact` step 重新交给 Runtime 做 `after_step`。

## 5. Tool 级点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_tool` | `PreToolUse` | `dispatchPreToolUse()` | `events.jsonl`、policy events、必要时 `next-action.json` | 是 | Phase 3 |
| `after_tool` | `PostToolUse` | `dispatchPostToolUse()` | `events.jsonl`、`artifact-index.json`、`evidence/evidence-index.json`、`reports/*.json` | 通常否 | Phase 2 / Phase 3 |
| `on_tool_failed` | `PostToolUseFailure` 或等价失败 hook | `dispatchPostToolUseFailure()` | `events.jsonl`、`recovery/recovery-plan.json`、`next-action.json` | 是 | Phase 5 |

开发说明：

- `PreToolUse` 是阻断和安全改写 tool input 的主入口。
- `PostToolUse` 不应 retroactive 改写已经发生的工具结果；它负责记录、索引和生成 evidence。
- `PostToolUseFailure` 的结果应进入 recovery，不应只写日志。

## 6. File / Artifact 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_file_write` | `PreToolUse(Write/Edit)` 或 Runtime 写文件前 | `evaluateFileWritePolicy()` | `events.jsonl`、policy events | 是 | Phase 3 |
| `after_file_write` | `PostToolUse(Write/Edit)` 或 Runtime 写文件后 | `registerArtifact()` | `artifact-index.json`、`events.jsonl`、`reports/artifact-summary.json` | 否 | Phase 2 |
| `on_artifact_detected` | submit、PostToolUse、artifact scan | `deriveArtifactDetected()`、`registerArtifact()` | `artifact-index.json`、`events.jsonl` | 否 | Phase 2 |
| `on_artifact_missing` | gate 检查 required outputs | `recordArtifactMissing()` | `state.json`、`next-action.json`、`events.jsonl`、`reports/step-summary.json` | 是 | Phase 2 |

开发说明：

- Runtime 自己写 artifact 时不经过原生 `PreToolUse`，但仍应调用相同的 policy/artifact manager 内部函数。
- required artifact 缺失时，不能把 step 标记 completed。

## 7. Shell 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_shell` | `PreToolUse(Bash)` 或 Runtime shell step | `evaluateShellPolicy()` | `events.jsonl`、policy events | 是 | Phase 3 |
| `after_shell` | `PostToolUse(Bash)` 或 Runtime shell step result | `recordShellResult()` | `evidence/*`、`events.jsonl`、`reports/evidence-summary.json` | 否 | Phase 2 |
| `on_shell_failed` | shell exit code 非 0 | `failStep()`、`planRecovery()` | `state.json`、`next-action.json`、`recovery/recovery-plan.json`、`events.jsonl` | 是 | Phase 1 / Phase 5 |

开发说明：

- Agent 自己调用 Bash 时由原生 hook 捕捉。
- Runtime 执行 workflow shell step 时不会触发外部 `PreToolUse`，因此 `executeShell()` 内部也要调用 policy evaluator。

## 8. Context 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `on_context_load` | `before_stage` / `before_step` | `resolveContext()` | `context/current-context.json`、`events.jsonl` | 可阻断 | Phase 3 |
| `on_context_inject` | Stop、UserPromptSubmit、SubagentStart | `buildInjectionPackage()`、hook handler | `context/injection-package.md`、`events.jsonl` | 否 | Phase 3 |
| `on_context_freeze` | `after_stage` | `freezeStageContext()` | `context/frozen/*`、`events.jsonl` | 否 | Phase 3 |
| `on_context_unload` | `after_step` / `after_stage` | `unloadStepContext()`、`unloadStageContext()` | `context/*`、`events.jsonl` | 否 | Phase 3 |

开发说明：

- Agent 自动读取上下文的可靠路径是 hook decision / next-action 中的短指令和 refs。
- Runtime 不假设 Agent 会自己扫描 `.harness`。
- 注入内容应是短引导，不应把所有历史上下文塞入 hook 输出。

## 9. Evidence / Gate 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `on_evidence_recorded` | artifact、shell、manual、subagent、archive 完成 | `recordEvidence()` | `evidence/*`、`events.jsonl`、`reports/evidence-summary.json` | 否 | Phase 2 |
| `before_gate` | `after_step` / `after_stage` | `evaluateGate()` | `events.jsonl` | 是 | Phase 2 |
| `on_gate_failed` | required evidence 不满足 | `blockStep()`、`blockStage()` | `state.json`、`next-action.json`、`events.jsonl` | 是 | Phase 2 |
| `on_gate_passed` | required evidence 满足 | `completeStep()`、`completeStage()` | `state.json`、`events.jsonl`、`reports/*.json` | 否 | Phase 2 |

开发说明：

- Evidence 是 gate 的输入。
- Trace 只能作为 evidence ref，不能单独让 gate 通过。

## 10. Policy / Approval / Lock 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `on_policy_evaluate` | before_run/before_step/PreToolUse/before_archive | `evaluatePolicy()` | `events.jsonl`、report summary | 视结果 | Phase 3 |
| `on_policy_denied` | policy effect = deny | `denyByPolicy()` | `events.jsonl`、`next-action.json` | 是 | Phase 3 |
| `on_approval_requested` | policy effect = require_approval | `requestApproval()` | `next-action.json`、`events.jsonl` | 是 | Phase 3 |
| `on_approval_decided` | 用户 `resume --confirm` 或 API approve | `decideApproval()` | `evidence/manual_approval`、`events.jsonl` | 视结果 | Phase 3 |
| `on_lock_requested` | before_run/before_archive | `acquireResourceLock()` | `locks/resources/*`、`events.jsonl` | 是 | Phase 3 |
| `on_lock_released` | cancel/completed/archive/cancelled | `releaseResourceLocks()` | `locks/resources/*`、`events.jsonl` | 否 | Phase 3 |

开发说明：

- Policy 的结果要记录 `enforceability`：`enforced`、`observed` 或 `unsupported`。
- 对底层不支持强制执行的能力，只能写 observed event，不能假装已经阻断。

## 11. Archive 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `before_archive` | 用户执行 `archive --plan` 或 `archive --apply` | `planArchive()`、`beforeArchive()` | `archive/archive-plan.json`、`checkpoints/*`、`events.jsonl` | 是 | Phase 5 |
| `after_archive` | archive apply 成功 | `afterArchive()` | `archive/archive-report.json`、`evidence/*`、`reports/archive-summary.json`、`events.jsonl` | 否 | Phase 5 |
| `on_archive_failed` | archive apply 失败 | `failArchive()`、`planRecovery()` | `archive/archive-report.json`、`recovery/recovery-plan.json`、`events.jsonl` | 是 | Phase 5 |
| `on_archive_skipped` | 用户显式跳过 | `skipArchive()` | `state.json`、`events.jsonl`、`reports/archive-summary.json` | 否 | Phase 5 |

开发说明：

- Archive 不在 run completed 时自动执行。
- `before_archive` 必须创建 checkpoint，因为 archive 可能影响项目长期状态。

## 12. Subagent 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `on_subagent_start` | `SubagentStart` | `dispatchSubagentStart()` | `events.jsonl`、`traces/subagents/*`、context refs | 否 | Phase 6 |
| `on_subagent_stop` | `SubagentStop` | `dispatchSubagentStop()` | `events.jsonl`、`evidence/subagent-summary-*`、`reports/trace-summary.json` | 视结果 | Phase 6 |
| `on_subagent_failed` | SubagentStop 失败或无结果 | `recordSubagentFailure()`、`planRecovery()` | `events.jsonl`、`recovery/recovery-plan.json`、`next-action.json` | 是 | Phase 6 |

开发说明：

- Subagent hook 的主要用途是生命周期观测、scoped context 注入和 summary evidence。
- 如果底层无法提供结构化 summary，可以从产物或日志派生，但必须标记 `summary_source=derived`。

## 13. Dynamic Workflow 点位

| Harness 点位 | 真实触发者 | Runtime handler | 主要写入 | 是否阻断 | 首批实现 |
|---|---|---|---|---:|---|
| `on_dynamic_workflow_started` | Runtime 写 `dynamic_workflow_task` 后 Agent 开始执行 | `startDynamicWorkflowTask()` | `events.jsonl`、`traces/dynamic-workflow/*` | 否 | Phase 6 |
| `on_dynamic_workflow_script_generated` | Agent 生成动态脚本 | `recordDynamicWorkflowScript()` | `artifacts/dynamic-workflow/*`、`events.jsonl` | 否 | Phase 6 |
| `on_dynamic_workflow_subagents_dispatched` | 动态任务拆分给 subagents | `recordDynamicWorkflowDispatch()` | `traces/dynamic-workflow/*`、`events.jsonl` | 否 | Phase 6 |
| `on_dynamic_workflow_summary_created` | 动态 workflow 汇总完成 | `recordDynamicWorkflowSummary()` | `evidence/dynamic-workflow-summary-*`、`events.jsonl` | 否 | Phase 6 |
| `on_dynamic_workflow_completed` | required artifact/evidence 满足 | `completeDynamicWorkflowTask()` | `state.json`、`reports/*.json`、`events.jsonl` | 否 | Phase 6 |
| `on_dynamic_workflow_failed` | 动态任务失败或缺 summary | `failDynamicWorkflowTask()`、`planRecovery()` | `next-action.json`、`recovery/recovery-plan.json`、`events.jsonl` | 是 | Phase 6 |

开发说明：

- Dynamic workflow 的脚本路径可由配置或 Runtime context 提供，不应在设计中写死。
- Runtime 只定义任务边界、产物目录、证据要求和验收，不直接承担底层并发执行。

## 14. 最小实现顺序

Hook / Event 点位最小实现顺序：

```text
1. run.started / step.started / step.waiting_artifact / step.completed / run.completed
2. hook.invoked / hook.blocked / hook.completed
3. artifact.created / artifact.missing
4. evidence.recorded
5. policy.evaluated / policy.denied / tool.input_updated
6. context.loaded / context.injected / context.unloaded
7. recovery.planned
8. archive.planned / archive.applied
9. subagent.* / dynamic_workflow.*
```

这套顺序能保证每一步都有前置事实基础，不会先实现高级 hook 却无法判断状态、证据和恢复路径。

