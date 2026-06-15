# Workbench Task Runtime Detail

更新时间：2026-06-15

## 目标

把 Task Runtime 从 Workbench 的 Run 列表总览和 Governance Audit 面板继续下钻到 Lifecycle Detail。

用户查看一次生命周期运行时，需要能够直接看到该 Run 下面的 task queue、task lease、冲突、过期、失败和跳过记录，而不是只能在审计报告或文件目录里追查。

## 已完成

- `buildLifecycleDetail()` 新增 `task_runtime` 字段。
- `task_runtime` 复用 `readRunTaskRuntime()`，读取 `.harness/runs/{run-id}/executions/tasks/queue` 与 `.harness/runs/{run-id}/executions/tasks/leases`。
- Lifecycle Detail 前端新增 `Task Runtime` 小节。
- `Task Runtime` 小节展示：
  - Task Queue：pending、running、failed、stale、blocked、skipped。
  - Task Lease：active、released、conflicts、expired、duplicate skips。
  - Queue 明细：job id、stage、task、status、worker、reason、conflicting lease。
  - Lease 明细：lease id、job、stage、task、status、worker、expires、released 或 expired。
- `test/workbench.test.mjs` 新增 Lifecycle Detail 回归测试，覆盖 queue / lease 下钻字段。
- Workbench app shell 测试新增 `Task Runtime` 入口断言。

## 对完整系统的意义

这一步关闭了 “Runtime 已写入 task queue / lease，但 Workbench Run 详情不能逐条审视” 的缺口。

当前链路已经形成：

```text
Task Worker / Scheduler -> queue + lease + event -> Governance Audit -> Workbench Run List -> Lifecycle Detail Drilldown
```

后续复杂 DAG、并行 ready task、预算分配和恢复动作可以继续复用这条事实链。

## 仍待深化

- 复杂 DAG 下多个 ready task 的预算分配策略。
- Task graph / DAG readiness 的可视化下钻。
- constraint / acceptance 失败细节在 Task Runtime UI 中的逐条展示。

