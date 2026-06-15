# Workbench Task Scheduler Governance

日期：2026-06-15

## 定位

本轮把 Task Scheduler / Task Worker 的治理事实从 Governance Audit Report 推进到 Workbench 可见界面。用户不需要打开原始 JSON，也可以在工作台看到 task queue、task lease、daemon failure、stale worker、lease conflict、expired lease 和 duplicate skip。

## Snapshot

Workbench snapshot 新增或补齐：

- `runs[].task_runtime`
  - task queue 状态计数。
  - task lease 状态计数。
  - stale failed、lease conflict、expired lease、duplicate skip 计数。
  - 最近 task queue job 明细。
  - 最近 task lease 明细。
- `governance.audit.latest_report.task_scheduler`
  - scheduler latest tick。
  - daemon latest session。
  - daemon lock。
  - scheduler event log。
- `governance.audit.latest_report.task_runtime_runs[]`
  - Governance Audit Report 中每个 run 的 task runtime 摘要。
- `governance.audit.coverage`
  - 透出正式审计报告里的 task scheduler / task runtime coverage 字段。

## UI

Run 列表新增：

- `Task Queue pending/total`
- `Task Lease active/total`
- `conflicts`
- `expired`
- `skipped`
- Task Scheduler latest tick 摘要。
- Task Scheduler daemon 摘要。

Governance Audit 面板新增：

- `Task Scheduler Governance` 卡片。
- task scheduler tick / event / daemon 状态。
- task queue / stale failed / auto enqueue 计数。
- task lease / conflict / expired / duplicate skip 计数。
- task 相关 finding 列表，可跳转到审计 finding 详情。

## 验证

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "task scheduler runtime coverage|server serves the app shell|anchors governance audit report hashes|Auto Driver scheduler"
```

覆盖场景：

- Workbench snapshot 暴露 task runtime queue / lease 计数。
- Workbench snapshot 暴露 Governance Audit Report 中的 task scheduler 和 task runtime run 摘要。
- Workbench 顶层 audit coverage 透出 task scheduler / task runtime 字段。
- 前端脚本包含 `Task Scheduler Governance`、`Task Queue`、`Task Lease`。
- 保持既有 Governance Audit report anchor 计数不被 task coverage 合并覆盖。

## 后续缺口

- Run 详情页可以继续增加 task queue / lease 的逐条展开视图。
- 更复杂 DAG 下的并行 ready task 预算分配策略仍需实现。
