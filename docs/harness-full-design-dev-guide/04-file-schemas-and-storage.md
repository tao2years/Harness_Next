# 04. 文件 Schema 与存储规范

本文定义 `.harness` 目录下各类文件的 schema、写入者、读取者和更新时机。

## 1. 目录结构

```text
.harness/
  index.md
  rules/
  changes/
  specs/
  evo/
  locks/
    resources/
      {resource-lock-id}.json
  sessions/
    {session-id}.json
  runs/
    latest.json
    index.json
    {run-id}/
      workflow.yaml
      state.json
      next-action.json
      events.jsonl
      artifact-index.json
      evidence/
        evidence-index.json
        ev-*.json
      context/
        current-context.json
        current-stage.md
        current-step.md
        injection-package.md
        frozen/
      checkpoints/
      recovery/
        recovery-plan.json
        recovery-history.jsonl
      traces/
        trace-index.json
      reports/
        run-summary.json
        stage-summary.json
        step-summary.json
        artifact-summary.json
        evidence-summary.json
        hook-summary.json
        trace-summary.json
        checkpoint-summary.json
        recovery-summary.json
        archive-summary.json
      archive/
        archive-plan.json
        archive-report.json
```

## 2. 写入者和读取者

| 文件 | 写入者 | 读取者 | 说明 |
|---|---|---|---|
| `workflow.yaml` | Runtime run | Runtime、UI | run 使用的 workflow snapshot |
| `state.json` | Runtime | Runtime、UI | 当前逻辑状态 |
| `next-action.json` | Runtime | Stop hook、UI、Agent | 下一步动作 |
| `events.jsonl` | Runtime | Runtime、report writer、UI | 权威事实账本 |
| `artifact-index.json` | Runtime | Runtime、UI | artifact 索引 |
| `evidence/evidence-index.json` | Runtime | Runtime、UI | evidence 索引 |
| `context/*` | Runtime | Agent、Subagent、UI | 上下文注入包 |
| `checkpoints/*` | Runtime | Runtime、UI | 逻辑状态快照 |
| `recovery/*` | Runtime | Runtime、UI、Agent | 恢复计划 |
| `traces/*` | Runtime | Runtime、UI | trace 引用 |
| `reports/*.json` | Runtime | UI、cloud sync | 看板摘要 |
| `locks/resources/*` | Runtime | Runtime、UI | 资源锁 |

## 3. `state.json`

```json
{
  "schema_version": 1,
  "version": 12,
  "run_id": "R20260617-001",
  "workflow_id": "simple-dev-flow",
  "workflow_version": "1.0.0",
  "status": "paused",
  "archive_status": "unavailable",
  "current_stage": "implementation",
  "current_step": "implement-code",
  "user_input": "实现登录验证码",
  "started_at": "2026-06-17T10:00:00.000Z",
  "updated_at": "2026-06-17T10:10:00.000Z",
  "stages": {
    "implementation": {
      "status": "running",
      "started_at": "2026-06-17T10:05:00.000Z",
      "completed_at": null
    }
  },
  "steps": {
    "implement-code": {
      "status": "waiting_artifact",
      "outputs": [],
      "attempt": 1,
      "started_at": "2026-06-17T10:06:00.000Z",
      "completed_at": null
    }
  },
  "errors": [],
  "checkpoints": ["ckp-0001"],
  "locks": []
}
```

字段说明：

| 字段 | 必填 | 说明 |
|---|---:|---|
| `schema_version` | 是 | state schema 版本 |
| `version` | 是 | 乐观锁版本，每次写入递增 |
| `run_id` | 是 | run id |
| `workflow_id` | 是 | workflow id |
| `workflow_version` | 是 | workflow version |
| `status` | 是 | RunStatus |
| `archive_status` | 是 | ArchiveStatus |
| `current_stage` | 否 | 当前 stage id |
| `current_step` | 否 | 当前 step id |
| `stages` | 是 | stage 状态 map |
| `steps` | 是 | step 状态 map |
| `errors` | 是 | HarnessError[] |
| `checkpoints` | 是 | checkpoint id 列表 |

写入规则：

- Runtime 每次写 state 必须更新 `updated_at`。
- Runtime 每次写 state 必须递增 `version`。
- Hook 不能直接写 state，只能请求 Runtime handler 写。

## 4. `next-action.json`

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "type": "agent_task",
  "stage": "implementation",
  "step": "implement-code",
  "message": "根据 design.md 完成代码实现。",
  "expected_outputs": [
    "artifacts/implementation-summary.md"
  ],
  "context_refs": [
    "context/current-stage.md",
    "context/current-step.md",
    "context/injection-package.md"
  ],
  "commands": {
    "submit": "node runtime/harness-launcher.js submit --project-root . --summary \"completed implement-code\"",
    "status": "node runtime/harness-launcher.js status --project-root ."
  },
  "created_at": "2026-06-17T10:06:00.000Z"
}
```

`type` 取值：

```text
continue
running_step
agent_task
subagent_task
dynamic_workflow_task
manual_confirm
failure
pause
cancelled
```

Stop hook 主要阻断：

```text
agent_task
subagent_task
dynamic_workflow_task
manual_confirm
failure
pause
```

## 5. `events.jsonl`

每行一个事件：

```json
{
  "schema_version": 1,
  "event_id": "evt-000042",
  "seq": 42,
  "run_id": "R20260617-001",
  "type": "step.completed",
  "actor": "runtime",
  "timestamp": "2026-06-17T10:20:00.000Z",
  "scope": {
    "stage_id": "implementation",
    "step_id": "implement-code"
  },
  "correlation_id": "step-implement-code-attempt-1",
  "payload": {},
  "refs": {
    "artifacts": ["artifacts/implementation-summary.md"],
    "evidence": ["evidence/ev-0003.json"],
    "trace": []
  },
  "payload_hash": "sha256:...",
  "prev_event_hash": "sha256:...",
  "event_hash": "sha256:..."
}
```

事件类型至少包含：

```text
run.started
run.completed
run.failed
run.closed
run.cancelled
run.paused
run.resumed
stage.started
stage.completed
stage.failed
stage.blocked
step.started
step.completed
step.failed
step.blocked
step.waiting_confirm
step.waiting_artifact
hook.invoked
hook.completed
hook.failed
hook.blocked
tool.input_updated
context.loaded
context.injected
context.frozen
context.unloaded
artifact.created
artifact.updated
artifact.missing
evidence.recorded
checkpoint.created
checkpoint.restored
policy.evaluated
policy.denied
policy.warned
approval.requested
approval.decided
recovery.planned
recovery.applied
archive.requested
archive.available
archive.planned
archive.approved
archive.applied
archive.failed
archive.skipped
resource_lock.requested
resource_lock.acquired
resource_lock.released
resource_lock.denied
subagent.started
subagent.completed
subagent.failed
dynamic_workflow.started
dynamic_workflow.script_generated
dynamic_workflow.subagents_dispatched
dynamic_workflow.summary_created
dynamic_workflow.completed
```

写入规则：

- 只能追加，不修改历史行。
- event `seq` 必须递增。
- `event_hash` 由当前事件内容和 `prev_event_hash` 生成。
- payload 不保存敏感全文，保存 hash 和摘要。

## 6. `artifact-index.json`

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "artifacts": [
    {
      "artifact_id": "art-0001",
      "path": "artifacts/implementation-summary.md",
      "stage_id": "implementation",
      "step_id": "implement-code",
      "kind": "markdown",
      "required": true,
      "producer": "agent",
      "hash": "sha256:...",
      "size_bytes": 2048,
      "created_at": "2026-06-17T10:20:00.000Z",
      "updated_at": "2026-06-17T10:20:00.000Z"
    }
  ]
}
```

更新时机：

- `submitStep()` 检查 outputs 时。
- `PostToolUse` 检测 Write/Edit 后。
- shell step 成功写输出文件后。
- archive apply 复制关键产物后。

## 7. Evidence 文件

`evidence/evidence-index.json`：

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "evidence": [
    {
      "id": "ev-0003",
      "type": "file_artifact",
      "subject": "implementation-summary",
      "stage_id": "implementation",
      "step_id": "implement-code",
      "path": "evidence/ev-0003.json",
      "status": "success",
      "created_at": "2026-06-17T10:20:00.000Z"
    }
  ]
}
```

单个 evidence：

```json
{
  "schema_version": 1,
  "id": "ev-0003",
  "type": "file_artifact",
  "run_id": "R20260617-001",
  "stage_id": "implementation",
  "step_id": "implement-code",
  "subject": "implementation-summary",
  "status": "success",
  "artifact_refs": ["artifacts/implementation-summary.md"],
  "gate_refs": ["implementation.required_outputs"],
  "producer": "agent",
  "producer_event_id": "evt-000041",
  "hash": "sha256:...",
  "created_at": "2026-06-17T10:20:00.000Z"
}
```

Evidence 类型：

```text
file_artifact
command_result
test_result
review_result
manual_approval
subagent_summary
dynamic_workflow_summary
policy_violation
archive_result
```

## 8. Context 文件

### 8.1 `current-context.json`

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "stage_id": "implementation",
  "step_id": "implement-code",
  "sources": [
    {
      "source_id": "ctx-src-001",
      "type": "project_rule",
      "path": ".harness/rules/code/index.md",
      "scope": "stage",
      "loaded_reason": "implementation stage requires code rules",
      "hash": "sha256:...",
      "ttl": "stage",
      "loaded_at": "2026-06-17T10:10:00.000Z"
    }
  ],
  "refs": [
    "context/current-stage.md",
    "context/current-step.md",
    "context/injection-package.md"
  ]
}
```

### 8.2 `current-stage.md`

内容要求：

```text
# 当前 Stage

Stage:
目标:
必须读取:
必须产出:
Gate:
注意事项:
```

### 8.3 `current-step.md`

内容要求：

```text
# 当前 Step

Step:
任务:
Expected outputs:
Submit command:
禁止事项:
```

### 8.4 `injection-package.md`

面向 Agent 的短指令：

```text
请读取以下 Harness 上下文引用：
- context/current-stage.md
- context/current-step.md

完成后写入 expected outputs，并执行 submit command。
```

## 9. Checkpoint

```json
{
  "schema_version": 1,
  "checkpoint_id": "ckp-0001",
  "run_id": "R20260617-001",
  "trigger": "before_step",
  "state_path": "checkpoints/ckp-0001/state.json",
  "context_path": "checkpoints/ckp-0001/current-context.json",
  "event_seq": 42,
  "last_event_id": "evt-000042",
  "state_hash": "sha256:...",
  "created_at": "2026-06-17T10:20:00.000Z",
  "restorable": true
}
```

Checkpoint 只保证 Harness 逻辑状态恢复，不保证工作区文件回滚。工作区回滚必须组合 git/worktree/snapshot ref。

## 10. Recovery

`recovery/recovery-plan.json`：

```json
{
  "schema_version": 1,
  "recovery_id": "rec-0001",
  "run_id": "R20260617-001",
  "failure": {
    "code": "artifact_missing",
    "message": "required artifact missing",
    "stage_id": "implementation",
    "step_id": "implement-code"
  },
  "actions": [
    {
      "type": "request_manual_input",
      "title": "补齐缺失产物",
      "description": "请生成 artifacts/implementation-summary.md",
      "requires_approval": false
    }
  ],
  "created_at": "2026-06-17T10:20:00.000Z"
}
```

`recovery/recovery-history.jsonl` 每行记录一次恢复动作执行结果。

## 11. Reports

Report 是 UI 摘要，不是事实源。

### 11.1 `run-summary.json`

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "workflow_id": "simple-dev-flow",
  "workflow_version": "1.0.0",
  "status": "paused",
  "archive_status": "unavailable",
  "current_stage": "implementation",
  "current_step": "implement-code",
  "event_count": 42,
  "artifact_count": 3,
  "evidence_count": 2,
  "error_count": 0,
  "updated_at": "2026-06-17T10:20:00.000Z"
}
```

### 11.2 `stage-summary.json`

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "stages": [
    {
      "stage_id": "implementation",
      "title": "设计实现",
      "status": "running",
      "completed_steps": 1,
      "blocked_steps": 1,
      "required_evidence_missing": []
    }
  ]
}
```

### 11.3 `step-summary.json`

```json
{
  "schema_version": 1,
  "run_id": "R20260617-001",
  "steps": [
    {
      "step_id": "implement-code",
      "stage_id": "implementation",
      "status": "waiting_artifact",
      "expected_outputs": ["artifacts/implementation-summary.md"],
      "artifacts": [],
      "evidence": [],
      "blocked_reason": "waiting for agent artifact"
    }
  ]
}
```

## 12. Locks

`locks/resources/{resource-lock-id}.json`：

```json
{
  "schema_version": 1,
  "resource_id": "change:US-123-login-captcha",
  "resource_type": "change",
  "owner_run_id": "R20260617-001",
  "session_id": "S20260617-abc",
  "mode": "exclusive",
  "acquired_at": "2026-06-17T10:00:00.000Z",
  "expires_at": null
}
```

资源类型：

```text
change
archive_target
protected_path
workflow_output
specs
```

## 13. 写入原子性

JSON 写入必须：

```text
写临时文件
flush
rename 覆盖目标
```

JSONL 追加必须：

```text
构造完整 event
计算 hash
一次 append 一行
```

并发敏感文件：

```text
state.json
runs/index.json
locks/resources/**
events.jsonl
```

这些文件写入前必须考虑 version、lock 或 append-only 策略。

