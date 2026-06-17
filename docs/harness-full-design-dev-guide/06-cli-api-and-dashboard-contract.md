# 06. CLI / API / Dashboard 契约

本文定义 Runtime CLI、Plugin command、本地 API 和 Dashboard 读取契约。

## 1. CLI 总览

Runtime CLI 由插件内 `runtime/harness-launcher.js` 暴露。

```text
harness run
harness submit
harness status
harness pause
harness resume
harness cancel
harness dispatch-hook
harness archive
harness report
harness checkpoint
```

实际插件命令会包装成：

```text
/harness-status
/harness-pause
/harness-resume
/harness-cancel
/harness-submit
/harness-archive
```

## 2. `run`

命令：

```bash
node runtime/harness-launcher.js run \
  --workflow-name <workflow.yaml> \
  --project-root . \
  --prompt-mode agent \
  --input "$ARGUMENTS"
```

输入：

| 参数 | 必填 | 说明 |
|---|---:|---|
| `--workflow-name` / `--workflow` | 是 | workflow 文件 |
| `--project-root` | 是 | 目标项目根目录 |
| `--prompt-mode` | 否 | `agent` 或 `auto` |
| `--input` | 否 | 用户需求文本 |

输出：

```json
{
  "ok": true,
  "run_id": "R20260617-001",
  "status": "paused",
  "next_action": {
    "type": "agent_task"
  }
}
```

## 3. `submit`

命令：

```bash
node runtime/harness-launcher.js submit \
  --project-root . \
  --run-id R20260617-001 \
  --summary "completed implement-code"
```

参数：

| 参数 | 必填 | 说明 |
|---|---:|---|
| `--project-root` | 是 | 项目根目录 |
| `--run-id` | 否 | 缺省使用 active/latest run |
| `--summary` | 否 | Agent 对本次提交的摘要 |

成功：

```json
{
  "ok": true,
  "run_id": "R20260617-001",
  "completed_step": "implement-code",
  "status": "running",
  "next_action": null
}
```

缺 artifact：

```json
{
  "ok": false,
  "code": "artifact_missing",
  "message": "required artifact missing",
  "missing_outputs": ["artifacts/implementation-summary.md"]
}
```

## 4. `status`

命令：

```bash
node runtime/harness-launcher.js status --project-root . --run-id latest --json
```

输出：

```json
{
  "has_harness": true,
  "run_id": "R20260617-001",
  "latest_run_id": "R20260617-001",
  "active_run_id": "R20260617-001",
  "workflow_id": "simple-dev-flow",
  "workflow_version": "1.0.0",
  "status": "paused",
  "archive_status": "unavailable",
  "current_stage": "implementation",
  "current_step": "implement-code",
  "completed_stages": ["requirement"],
  "completed_steps": ["analyze-requirement", "design-solution"],
  "running_steps": [],
  "blocked_steps": ["implement-code"],
  "pending_steps": ["run-validation"],
  "failed_steps": [],
  "errors": [],
  "next_action": {
    "type": "agent_task"
  }
}
```

## 5. `pause` / `resume` / `cancel`

### `pause`

```bash
node runtime/harness-launcher.js pause --project-root . --run-id R20260617-001
```

效果：

```text
state.status = paused
event = run.paused
next-action.type = pause
checkpoint created
```

### `resume`

```bash
node runtime/harness-launcher.js resume --project-root . --run-id R20260617-001 --confirm
```

用途：

```text
从 pause 继续
从 manual_confirm 继续
从 failure recovery 继续
```

### `cancel`

```bash
node runtime/harness-launcher.js cancel --project-root . --run-id R20260617-001
```

效果：

```text
state.status = cancelled
event = run.cancelled
next-action.type = cancelled
resource locks released
checkpoint created
```

## 6. `dispatch-hook`

命令：

```bash
node runtime/harness-launcher.js dispatch-hook \
  --project-root . \
  --hook PreToolUse \
  --event-json <stdin>
```

输入来自 Hook Gateway，输出为 hook decision：

```json
{
  "decision": "block",
  "reason": "policy denied shell command",
  "systemMessage": "Harness policy blocked this command.",
  "events": ["evt-000010", "evt-000011"]
}
```

`PreToolUse` 改写 input：

```json
{
  "decision": "update_input",
  "reason": "inject harness run environment",
  "updatedInput": {
    "command": "HARNESS_RUN_ID=R20260617-001 npm test"
  },
  "events": ["evt-000012"]
}
```

## 7. `archive`

### 7.1 生成归档计划

```bash
node runtime/harness-launcher.js archive \
  --project-root . \
  --run-id R20260617-001 \
  --plan
```

输出：

```json
{
  "ok": true,
  "run_id": "R20260617-001",
  "archive_status": "planned",
  "archive_plan": "archive/archive-plan.json"
}
```

### 7.2 执行归档

```bash
node runtime/harness-launcher.js archive \
  --project-root . \
  --run-id R20260617-001 \
  --apply
```

输出：

```json
{
  "ok": true,
  "run_id": "R20260617-001",
  "archive_status": "archived",
  "archive_report": "archive/archive-report.json",
  "evidence": ["evidence/ev-archive-001.json"]
}
```

## 8. `report`

```bash
node runtime/harness-launcher.js report rebuild --project-root . --run-id R20260617-001
```

用途：

```text
从 state/events/artifact/evidence/trace/checkpoint/recovery/archive 重建 reports/*.json
```

## 9. `checkpoint`

```bash
node runtime/harness-launcher.js checkpoint list --project-root . --run-id R20260617-001
node runtime/harness-launcher.js checkpoint restore --project-root . --run-id R20260617-001 --checkpoint-id ckp-0001 --confirm
```

restore 默认只恢复 Harness 逻辑状态，不恢复工作区文件。

## 10. 本地 API 契约

本地 API 供前端看板使用。API 内部调用 Runtime，不直接写事实文件。

### 10.1 Workflow

```text
POST /api/workflow/validate
POST /api/plugin/build
GET  /api/plugin/download?file=<zip-name>
```

### 10.2 Cloud Config

```text
GET  /api/cloud-config
POST /api/cloud-config/save
POST /api/cloud-config/release
POST /api/cloud-config/pull
```

### 10.3 Runs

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

## 11. Dashboard 读取策略

前端读取顺序：

```text
1. .harness/runs/index.json
2. .harness/runs/{run-id}/reports/*.json
3. 缺 report 时降级读取 state.json 和 next-action.json
4. 不直接扫描 events.jsonl，除非调试页明确需要
```

Dashboard 不直接写：

```text
state.json
events.jsonl
artifact-index.json
evidence-index.json
locks/resources/**
```

控制动作通过 API：

```text
pause
resume
cancel
archive plan
archive apply
report rebuild
```

## 12. UI 展示字段

### 12.1 Run List

| 字段 | 来源 |
|---|---|
| Run ID | `runs/index.json` |
| Workflow | `run-summary.json` |
| Status | `run-summary.json` |
| Archive Status | `run-summary.json` |
| Current Stage | `run-summary.json` |
| Current Step | `run-summary.json` |
| Updated At | `run-summary.json` |
| Errors | `run-summary.json` |

### 12.2 Run Detail

| 区域 | 来源 |
|---|---|
| Stage timeline | `stage-summary.json` |
| Step list | `step-summary.json` |
| Next action | `next-action.json` / `run-summary.json` |
| Artifacts | `artifact-summary.json` |
| Evidence | `evidence-summary.json` |
| Hooks | `hook-summary.json` |
| Trace | `trace-summary.json` |
| Checkpoint | `checkpoint-summary.json` |
| Recovery | `recovery-summary.json` |
| Archive | `archive-summary.json` |

## 13. API 错误格式

```json
{
  "ok": false,
  "code": "artifact_missing",
  "message": "required artifact missing",
  "details": {
    "missing_outputs": ["artifacts/implementation-summary.md"]
  }
}
```

常见错误码：

```text
workflow_invalid
run_not_found
state_conflict
artifact_missing
policy_denied
approval_required
tool_failed
archive_failed
config_hash_conflict
```

## 14. 验收

- CLI `run/submit/status/pause/resume/cancel` 现有行为不退化。
- `dispatch-hook` 可被 Hook Gateway 调用。
- 本地 API 不直接修改事实文件。
- Dashboard 可在 reports 缺失时用 state/next-action 显示基础状态。
- `archive plan/apply` 只通过 Runtime 执行。

