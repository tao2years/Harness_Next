# 02. Hook Gateway 开发规格

本文定义 Hook Gateway 的用途、输入输出、handler、事件写入和验收标准。Hook 点位不再作为名称清单存在，而是作为 Runtime 能力入口。

## 1. Hook 分类

Harness 中的“hook 点位”分三类。

| 类型 | 触发者 | 示例 | 用途 |
|---|---|---|---|
| 原生 Hook | CodeAgentCLI / Claude Code | `Stop`、`PreToolUse`、`PostToolUse`、`UserPromptSubmit`、`SubagentStart`、`SubagentStop` | 捕捉 Agent、工具和会话事件 |
| Runtime Lifecycle Event | Runtime 自己 | `before_stage`、`after_step`、`before_archive` | Runtime 在状态迁移前后主动触发 |
| 派生事件 | Runtime 推导 | `artifact.detected`、`stage.blocked`、`step.waiting_artifact` | 根据状态、文件、policy、evidence 推导事实 |

开发时不能把 Runtime lifecycle event 硬映射成原生 Hook。原生 Hook 只负责外部事件入口，Runtime lifecycle event 由 Runtime 调度器内部触发。

## 2. Hook Gateway 流程

```text
CodeAgentCLI hook
  -> hooks/harness-hook-gateway.js
  -> node runtime/harness-launcher.js dispatch-hook --hook <hook-name>
  -> runtime/hook-dispatcher.js
  -> 对应 handler
  -> 写 events/state/next-action/artifact/evidence/report
  -> 返回 hook decision
```

`harness-hook-gateway.js` 只做：

```text
读取 stdin
解析 JSON
补充 hook_name / plugin_root / project_root / received_at
调用 runtime dispatch-hook
输出 Runtime 返回的 JSON
```

不做：

```text
复杂 policy 判断
直接修改 state
直接写 evidence
直接扫描 artifacts
```

## 3. Runtime Dispatch 输入

统一输入：

```json
{
  "schema_version": 1,
  "hook_name": "PreToolUse",
  "project_root": "D:/repo",
  "plugin_root": "D:/plugin",
  "received_at": "2026-06-17T10:00:00.000Z",
  "raw_event": {},
  "runtime": {
    "run_id": "R20260617-001",
    "stage_id": "coding",
    "step_id": "implement-code"
  }
}
```

字段说明：

| 字段 | 必填 | 说明 |
|---|---:|---|
| `schema_version` | 是 | Hook Gateway payload 版本 |
| `hook_name` | 是 | 原生 hook 名称 |
| `project_root` | 是 | 目标项目根目录 |
| `plugin_root` | 是 | 当前 plugin 根目录 |
| `received_at` | 是 | gateway 收到事件时间 |
| `raw_event` | 是 | CodeAgentCLI 原始 hook payload |
| `runtime.run_id` | 否 | 可从 raw event、latest 或 active run 推导 |
| `runtime.stage_id` | 否 | 当前 stage |
| `runtime.step_id` | 否 | 当前 step |

## 4. Runtime Dispatch 输出

统一输出：

```json
{
  "decision": "allow",
  "reason": "policy passed",
  "systemMessage": "optional message",
  "updatedInput": null,
  "events": ["evt-000042"],
  "next_action": null
}
```

允许的 decision：

| decision | 用途 | 原生 hook 支持 |
|---|---|---|
| `allow` | 放行 | 所有 hook |
| `block` | 阻断 Agent 停止或工具执行 | `Stop`、`PreToolUse`、部分 failure hook |
| `warn` | 不阻断，只记录提示 | Runtime 内部使用 |
| `update_input` | 改写 tool input | `PreToolUse` |

`updatedInput` 只能在 `PreToolUse` 使用，并且必须写 `tool.input_updated` event。

## 5. 原生 Hook 规格

### 5.1 `UserPromptSubmit`

用途：

- 捕捉用户输入或 slash command 启动前事件。
- 校验 workflow command 参数。
- 申请必要 resource lock。
- 注入 run/context 引用。

Handler：

```ts
dispatchUserPromptSubmit(event): HookDecision
```

读取：

```text
raw_event.prompt
.harness/runs/latest.json
.harness/locks/resources/**
workflow config
```

写入：

```text
events.jsonl: hook.invoked, policy.evaluated, resource_lock.acquired/denied, hook.completed/block
state.json: 通常不直接变更，run command 自己创建 run
```

阻断场景：

```text
workflow 参数不合法
resource lock 冲突
项目未初始化且命令要求初始化后运行
```

验收标准：

- 参数非法时返回 `block` 和明确原因。
- lock 冲突时不创建 run。
- 放行时写 `hook.completed` event。

### 5.2 `Stop`

用途：

- Agent 尝试停止时检查 Runtime 是否还有 `next-action`。
- 当前 step 缺产物、缺确认、失败恢复时阻断停止。
- 给 Agent 注入下一步任务和 `submit/resume/cancel` 命令。

Handler：

```ts
dispatchStop(event): HookDecision
```

读取：

```text
.harness/runs/latest.json
.harness/runs/{run-id}/state.json
.harness/runs/{run-id}/next-action.json
.harness/runs/{run-id}/context/injection-package.md
```

写入：

```text
events.jsonl: hook.invoked, hook.blocked 或 hook.completed
reports/hook-summary.json
```

阻断场景：

| next_action.type | 行为 |
|---|---|
| `agent_task` | block，要求 Agent 完成 step、写 artifacts、调用 submit |
| `manual_confirm` | block，要求向用户确认后 resume |
| `failure` | block，提示查看日志并恢复或 cancel |
| `pause` | block，提示用户 resume/cancel |

放行场景：

```text
无 active run
无 next-action
next-action.type = continue 且 workflow completed
```

验收标准：

- 现有 Stop hook 行为不退化。
- `agent_task` 下 systemMessage 包含 stage、step、expected outputs、submit command。
- 缺 artifact 时继续 block。
- workflow completed 时放行。

### 5.3 `PreToolUse`

用途：

- 工具执行前做 policy 检查。
- 对 Bash/Write/Edit 等工具注入 run/stage/step 元信息。
- 阻断危险命令、受保护路径、未审批动作。
- 在安全范围内改写 tool input。

Handler：

```ts
dispatchPreToolUse(event): HookDecision
```

读取：

```text
raw_event.tool_name
raw_event.tool_input
state.json
policy snapshot
context/current-context.json
```

写入：

```text
events.jsonl:
  hook.invoked
  policy.evaluated
  tool.input_updated    # 仅 input 改写时
  hook.blocked / hook.completed
```

允许改写：

```text
Bash 注入 HARNESS_RUN_ID / HARNESS_STAGE_ID / HARNESS_STEP_ID
Bash 将验证命令规范化为 workflow 配置命令
Write/Edit 将 artifact 输出路径规范化到当前 run 目录
工具 input 注入 run/stage/step/policy_context 元信息
```

禁止静默改写：

```text
把业务文件路径改到另一个业务文件
把危险命令改成语义不同的命令
自动改写 specs 主文档
绕过 approval_required
```

阻断场景：

```text
命中 deny policy
写 protected file
shell deny pattern
需要 approval 但未审批
resource lock 冲突
```

验收标准：

- `deny` 返回 `block` 和明确 reason。
- `updatedInput` 写入 hash，不记录敏感全文。
- 未命中策略时放行。

### 5.4 `PostToolUse`

用途：

- 工具成功后记录结果摘要。
- 扫描 artifact。
- 将 shell/test 结果转 evidence。
- 刷新 reports。

Handler：

```ts
dispatchPostToolUse(event): HookDecision
```

读取：

```text
raw_event.tool_name
raw_event.tool_response
state.json
step.outputs
```

写入：

```text
events.jsonl: hook.invoked, tool.completed, artifact.created/updated, evidence.recorded, hook.completed
artifact-index.json
evidence/evidence-index.json
reports/*.json
```

通常不阻断。只有当工具成功但破坏了硬性 policy 时，写 failure/recovery，不建议在成功后 retroactive block。

验收标准：

- Write/Edit 产物进入 artifact index。
- Bash 验证命令成功可生成 `test_result` 或 `command_result` evidence。
- 不保存完整敏感 payload。

### 5.5 `PostToolUseFailure`

用途：

- 捕捉工具失败。
- 记录 failure evidence。
- 生成 recovery plan。
- 必要时让 Stop hook 继续阻断 Agent 停止。

Handler：

```ts
dispatchPostToolUseFailure(event): HookDecision
```

写入：

```text
events.jsonl: hook.invoked, tool.failed, recovery.planned, hook.completed
evidence: policy_violation 或 command_result failed
recovery/recovery-plan.json
next-action.json: failure
```

验收标准：

- shell 失败后 run/step 状态与现有失败逻辑一致。
- `next-action.type=failure` 可被 Stop hook 读取并提示。
- recovery plan 写明可执行动作。

### 5.6 `SubagentStart`

用途：

- 记录 subagent 生命周期开始。
- 注入 scoped context refs。
- 建立 parent run / stage / step / agent 关联。

Handler：

```ts
dispatchSubagentStart(event): HookDecision
```

写入：

```text
events.jsonl: subagent.started, context.injected, hook.completed
traces/subagents/{step-id}/{agent}/index.json
```

输出：

```text
allow + additional context refs
```

验收标准：

- context refs 指向 `current-stage.md`、`current-step.md`、`injection-package.md`。
- 不塞入长上下文全文。
- subagent id / parent step id 可追踪。

### 5.7 `SubagentStop`

用途：

- 记录 subagent 完成、失败或中断。
- 收集 summary、artifact refs、trace refs。
- 生成 `subagent_summary` evidence。

Handler：

```ts
dispatchSubagentStop(event): HookDecision
```

写入：

```text
events.jsonl: subagent.completed / subagent.failed, evidence.recorded, hook.completed
artifacts/subagents/{step-id}/{agent}/
evidence/subagent-summary-*.json
traces/subagents/**
```

注意：

- 如果底层不能提供结构化 summary，可以从产物或日志派生。
- 派生 summary 必须标记 `summary_source=derived`。

验收标准：

- subagent 成功时 evidence 可关联 parent step。
- subagent 失败时生成 recovery plan 或 blocked reason。

## 6. Runtime Lifecycle Event 规格

### 6.1 `before_run`

用途：

- 初始化 run 目录。
- 写 workflow snapshot。
- 创建 state。
- 写 run.start checkpoint。
- 写 `run.started` event。

Handler：

```ts
beforeRun({ workflow, input, projectRoot }): RunContext
```

写入：

```text
.harness/runs/{run-id}/workflow.yaml
.harness/runs/{run-id}/state.json
.harness/runs/{run-id}/events.jsonl
.harness/runs/latest.json
.harness/runs/index.json
checkpoints/**
```

### 6.2 `after_run`

用途：

- 所有 step 完成后标记 run completed。
- 写 `run.completed` event。
- 标记 `archive_status=available`。
- 刷新 run summary。

写入：

```text
state.json
events.jsonl: run.completed, archive.available
reports/run-summary.json
runs/index.json
next-action.json: continue
```

### 6.3 `before_stage`

用途：

- 准备 stage context。
- 写 stage checkpoint。
- 执行 stage policy。
- 更新 current_stage。

写入：

```text
state.json: current_stage, stage.status=running
context/current-context.json
context/current-stage.md
context/injection-package.md
events.jsonl: stage.started, context.loaded, context.injected
checkpoints/**
```

### 6.4 `after_stage`

用途：

- 判断 stage required steps 和 gates。
- 冻结 stage summary。
- 卸载 stage-scoped context。
- 刷新 reports。

写入：

```text
state.json: stage.status=completed
context/frozen/stage-{stage-id}-summary.md
events.jsonl: stage.completed, context.frozen, context.unloaded
reports/stage-summary.json
```

### 6.5 `before_step`

用途：

- 更新 current_step。
- 写 before_step checkpoint。
- 执行 step policy。
- 写 running_step next-action。

写入：

```text
state.json: current_step, step.status=running
next-action.json: running_step
events.jsonl: step.started, policy.evaluated
checkpoints/**
```

### 6.6 `after_step`

用途：

- 检查 outputs。
- 扫描 artifact。
- 生成 evidence。
- 判断 step gates。
- 标记 completed 或 blocked。

写入：

```text
state.json: step.status=completed / blocked
artifact-index.json
evidence/evidence-index.json
events.jsonl: step.completed / step.blocked, artifact.*, evidence.recorded
reports/step-summary.json
```

### 6.7 `before_archive`

用途：

- 生成 archive plan。
- 检查 approval。
- 申请 archive target resource lock。
- 写 checkpoint。

写入：

```text
archive/archive-plan.json
events.jsonl: archive.requested, archive.planned, policy.evaluated
checkpoints/**
locks/resources/**
```

### 6.8 `after_archive`

用途：

- 写 archive report。
- 写 archive evidence。
- 更新 archive_status。
- 释放 archive lock。

写入：

```text
archive/archive-report.json
evidence/archive-result-*.json
events.jsonl: archive.applied, evidence.recorded, resource_lock.released
reports/archive-summary.json
runs/index.json
```

## 7. 派生事件规格

派生事件不由外部直接触发，由 Runtime 根据事实推导。

| 派生事件 | 推导条件 | 写入目的 |
|---|---|---|
| `artifact.detected` | 文件出现在 expected outputs 或 artifact scan 中 | 更新 artifact index |
| `artifact.missing` | required output 缺失 | 阻断 step |
| `stage.blocked` | stage gate 未通过 | 提示缺失 evidence |
| `step.waiting_artifact` | prompt step 等待 artifact | Stop hook 继续 block |
| `policy.denied` | policy effect = deny | 阻断工具或状态迁移 |
| `recovery.planned` | step/tool/run 失败 | 提供恢复动作 |

## 8. Handler 命名规范

```text
dispatch<NativeHookName>
before<RuntimeLifecycle>
after<RuntimeLifecycle>
derive<DerivedEvent>
```

示例：

```ts
dispatchStop(event)
dispatchPreToolUse(event)
beforeStage(context)
afterStep(context)
deriveArtifactDetected(context)
```

## 9. Hook 开发验收总表

| 能力 | 验收标准 |
|---|---|
| Hook Gateway | 所有 hook 通过统一入口进入 Runtime，Stop hook 兼容现有行为 |
| Event 写入 | 每次 hook 调用至少写 `hook.invoked` 和完成/失败事件 |
| PreToolUse 阻断 | deny shell / protected file 能返回 block |
| PreToolUse 改写 | 改写 input 时写 `tool.input_updated`，保存 hash |
| Stop block | `agent_task`、`manual_confirm`、`failure` 能阻断并给出下一步 |
| PostToolUse artifact | Write/Edit 后 artifact index 可见 |
| Subagent hooks | start/stop 可关联 parent step 和 evidence |
| Runtime lifecycle | before/after stage/step 有状态迁移和 report 更新 |

