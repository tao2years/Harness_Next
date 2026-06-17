# 03. Runtime 状态机与 Handler 规格

本文定义 Runtime 状态、handler、状态迁移和错误处理。开发时应先实现状态机和 handler，再接入 hook、policy、evidence 等能力。

## 1. Runtime 命令入口

Runtime 对外入口统一由 `harness-launcher.js` 转发到 `harness-runner.js`。

目标命令：

```text
run
submit
status
pause
resume
cancel
dispatch-hook
archive
report
checkpoint
```

命令与 handler：

| 命令 | Handler | 说明 |
|---|---|---|
| `run` | `runWorkflow()` | 创建 run 并推进到第一个阻塞点或完成 |
| `submit` | `submitStep()` | Agent 提交当前 step 结果 |
| `status` | `getStatus()` | 输出 run 状态 |
| `pause` | `pauseRun()` | 用户暂停 run |
| `resume` | `resumeRun()` | 从 pause/manual/failure 继续 |
| `cancel` | `cancelRun()` | 取消 run |
| `dispatch-hook` | `dispatchHook()` | 处理 Hook Gateway 事件 |
| `archive plan` | `planArchive()` | 生成归档计划 |
| `archive apply` | `applyArchive()` | 执行归档 |
| `report rebuild` | `rebuildReports()` | 重建 summary reports |
| `checkpoint list` | `listCheckpoints()` | 列出 checkpoint |
| `checkpoint restore` | `restoreCheckpoint()` | 逻辑恢复，默认需人工确认 |

## 2. Run 状态

```text
created
running
paused
completed
closed
cancelled
failed
```

状态含义：

| 状态 | 含义 | 可执行命令 |
|---|---|---|
| `created` | run 目录和 state 已创建，尚未推进 | internal continue |
| `running` | Runtime 正在推进 step | pause/cancel/status |
| `paused` | 等待 Agent、人工确认或恢复 | submit/resume/cancel/status |
| `completed` | workflow 执行完成 | archive/status/close |
| `closed` | 生命周期关闭，只读 | status |
| `cancelled` | 用户取消 | status |
| `failed` | Runtime 或 step 失败 | resume/cancel/status |

## 3. Stage 状态

```text
pending
running
completed
failed
blocked
skipped
waiting_approval
```

迁移规则：

| From | To | 条件 |
|---|---|---|
| `pending` | `running` | `before_stage` 成功 |
| `running` | `completed` | stage 所有 required step completed 且 gates 通过 |
| `running` | `blocked` | 缺 evidence、approval、artifact 或 policy 阻断 |
| `running` | `failed` | step 失败且不可自动恢复 |
| `pending` | `skipped` | transition 条件不满足或用户跳过 |
| `blocked` | `running` | 缺失条件补齐后 resume |

## 4. Step 状态

```text
pending
ready
running
completed
failed
blocked
waiting_confirm
waiting_artifact
skipped
```

迁移规则：

| From | To | 条件 |
|---|---|---|
| `pending` | `ready` | 所属 stage running，前置 step 完成 |
| `ready` | `running` | `before_step` 成功 |
| `running` | `waiting_artifact` | prompt step 交给 Agent，等待 outputs |
| `running` | `waiting_confirm` | manual step 或 `need_confirm=true` |
| `waiting_artifact` | `completed` | submit 后 outputs 存在且 gate 通过 |
| `waiting_confirm` | `running` | 用户确认 resume |
| `running` | `completed` | shell/manual 自动产物完成且 gate 通过 |
| `running` | `failed` | command 失败 |
| `running` | `blocked` | policy、artifact、evidence 或 approval 阻断 |
| `blocked` | `ready` | 阻断条件解除 |
| `pending` | `skipped` | 用户或 transition 跳过 |

## 5. Archive 状态

```text
unavailable
available
planned
archiving
archived
skipped
failed
```

| From | To | 条件 |
|---|---|---|
| `unavailable` | `available` | run completed |
| `available` | `planned` | 用户执行 archive plan |
| `planned` | `archiving` | 用户确认 apply |
| `archiving` | `archived` | 归档成功并写 evidence |
| `planned` | `skipped` | 用户跳过归档 |
| `archiving` | `failed` | 归档失败 |

## 6. Handler 分层

Runtime handler 分三层。

```text
Command Handler
  -> Lifecycle Handler
    -> Manager / Evaluator
```

示例：

```text
runWorkflow
  -> beforeRun
  -> continueRun
    -> beforeStage
    -> beforeStep
    -> executeStep
    -> afterStep
    -> afterStage
  -> afterRun
```

## 7. Command Handler 规格

### 7.1 `runWorkflow()`

输入：

```ts
type RunWorkflowInput = {
  workflowPath: string
  input: string
  projectRoot: string
  promptMode: 'auto' | 'agent'
}
```

行为：

1. 读取并校验 workflow。
2. 创建 run id 和 run 目录。
3. 复制 workflow snapshot。
4. 创建 initial state。
5. 写 `run.started` event。
6. 创建 run start checkpoint。
7. 调用 `continueRun()`。

输出：

```ts
type RunWorkflowResult = {
  run_id: string
  status: RunStatus
  current_stage?: string
  current_step?: string
  next_action?: NextAction
}
```

失败：

- workflow 校验失败：不创建 run，返回错误。
- run 目录创建失败：返回 fatal error。
- step 执行失败：创建 run，状态进入 `failed` 或 `paused`。

### 7.2 `continueRun()`

输入：

```ts
type ContinueRunInput = {
  workflow: Workflow
  projectRoot: string
  runDirPath: string
  state: HarnessState
  input: string
  startAt?: number
  promptMode: 'auto' | 'agent'
}
```

行为：

1. 找到下一个可执行 step。
2. 进入 stage 时执行 `beforeStage()`。
3. 执行 `beforeStep()`。
4. 按 command type 执行 step。
5. 如果 step 需要 Agent 或人工，写 next-action 并返回 `paused`。
6. step 完成后执行 `afterStep()`。
7. stage 完成后执行 `afterStage()`。
8. 所有 step 完成后执行 `afterRun()`。

### 7.3 `submitStep()`

用途：

Agent 完成 `agent_task` 后调用。

输入：

```ts
type SubmitStepInput = {
  projectRoot: string
  runId?: string
  summary?: string
}
```

行为：

1. 解析 run id。
2. 读取 state 和 workflow snapshot。
3. 校验当前 step 是否处于 `waiting_artifact` / `blocked`。
4. 检查 `step.outputs` 是否存在。
5. 更新 artifact index。
6. 生成 evidence。
7. 执行 gate 判断。
8. 标记 step completed 或保持 blocked。
9. 调用 `continueRun()` 推进后续 step。

失败：

- 无 active run：返回错误。
- 无 current step：返回错误。
- required output 缺失：写 `artifact.missing`，保持 paused/blocked。
- gate 未通过：写 blocked reason。

### 7.4 `pauseRun()`

行为：

1. 解析 run id。
2. 检查 run 可暂停。
3. 更新 `state.status=paused`。
4. 写 `run.paused` event。
5. 写 checkpoint。
6. 写 `next-action.type=pause`。

### 7.5 `resumeRun()`

行为：

1. 解析 run id。
2. 读取 failure/manual/pause next-action。
3. 如果需要确认，校验 confirm 参数。
4. 清理或更新 next-action。
5. 写 `run.resumed` event。
6. 调用 `continueRun()`。

### 7.6 `cancelRun()`

行为：

1. 更新 `state.status=cancelled`。
2. 标记 current step failed 或 cancelled。
3. 写 `run.cancelled` event。
4. 释放 resource locks。
5. 写 checkpoint。
6. 写 `next-action.type=cancelled`。

### 7.7 `dispatchHook()`

行为：

1. 标准化 hook payload。
2. 写 `hook.invoked` event。
3. 调用对应 `dispatch<HookName>()`。
4. 写 completed/blocked/failed event。
5. 返回 hook decision。

## 8. Step 执行规格

### 8.1 `prompt`

`promptMode=agent`：

1. 标记 step `waiting_artifact`。
2. 写 `next-action.type=agent_task`。
3. 写 expected outputs 和 context refs。
4. 返回 `paused`。

`promptMode=auto`：

仅用于本地开发自测，可以生成简单 artifact。该路径不代表真实插件执行。

### 8.2 `shell`

1. 执行 shell command。
2. stdout/stderr 写日志。
3. exit code = 0 时生成 command_result evidence。
4. exit code != 0 时 step failed，写 failure next-action。
5. `harness:auto-validate` 根据项目文件自动选择命令。

### 8.3 `manual`

1. 标记 step `waiting_confirm`。
2. 写 `next-action.type=manual_confirm`。
3. 用户确认后 resume。
4. 确认成功后写 manual_approval evidence。

### 8.4 `subagent`

1. 写 `next-action.type=subagent_task`。
2. Stop hook 提示主 Agent 调用指定 subagent。
3. `SubagentStart` 注入 context。
4. `SubagentStop` 收集 summary 和 artifacts。
5. 生成 subagent_summary evidence。

### 8.5 `dynamic_workflow`

1. 写 `next-action.type=dynamic_workflow_task`。
2. 提示 Agent 使用 dynamic workflow 能力。
3. 记录脚本 trace ref。
4. 汇总 artifacts 和 evidence。

## 9. 状态写入规则

每次状态变更必须：

```text
读取 state
校验 state.version
应用变更
updated_at = now
state.version += 1
写 state
写 event
刷新相关 report
```

如果并发写入冲突：

```text
返回 state_conflict
不覆盖最新 state
提示调用方重试
```

## 10. 错误处理

统一错误结构：

```ts
type HarnessError = {
  code: string
  message: string
  severity: 'warning' | 'recoverable' | 'fatal'
  scope?: {
    run_id?: string
    stage_id?: string
    step_id?: string
  }
  details?: Record<string, unknown>
}
```

常见错误码：

| code | 场景 | 处理 |
|---|---|---|
| `workflow_invalid` | workflow schema 错误 | 不创建 run |
| `run_not_found` | run id 不存在 | 返回错误 |
| `state_conflict` | state version 冲突 | 提示重试 |
| `artifact_missing` | required output 缺失 | step blocked |
| `policy_denied` | policy 阻断 | hook block / step blocked |
| `approval_required` | 缺审批 | waiting_confirm |
| `tool_failed` | tool 或 shell 失败 | recovery plan |
| `archive_failed` | 归档失败 | archive_status failed |

## 11. Handler 验收标准

| Handler | 验收 |
|---|---|
| `runWorkflow` | 能创建 run 目录、state、workflow snapshot、event、checkpoint |
| `continueRun` | 能顺序推进 step，遇到 agent/manual 停住 |
| `submitStep` | 缺 artifact 不完成，补齐 artifact 后推进 |
| `pauseRun` | 状态进入 paused，Stop hook 提示 pause |
| `resumeRun` | 能从 manual/failure/pause 恢复 |
| `cancelRun` | 状态进入 cancelled，lock 释放 |
| `dispatchHook` | 所有 hook 统一写 invoked/completed/blocked |
| `afterStep` | artifact/evidence/report 更新 |
| `afterRun` | run completed 且 archive available |

