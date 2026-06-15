# Workbench Task DAG Readiness

更新时间：2026-06-15

## 目标

把 Task graph / DAG readiness 从 Runtime 文件事实推进到 Workbench Lifecycle Detail。

用户查看一次生命周期运行时，需要看到的不只是 queue / lease，还要能判断：

- 哪些 task 已完成。
- 哪些 task 已 ready。
- 哪些 task 已入队或正在运行。
- 哪些 task 被依赖阻塞。
- 哪些 task 因 constraint / acceptance 失败而阻断。

## 已完成

- Workbench model 新增 `runs[].task_graph`。
- `buildLifecycleDetail()` 新增 `task_graph`。
- `task_graph` 合并以下事实：
  - PackageLock runtime plan 中的 task DAG。
  - 最新 stage execution record 中的 task 执行状态。
  - Task queue 中的 pending / running / blocked / skipped job。
  - Task lease 中的 active / released / expired lease。
- task 节点新增：
  - `status`
  - `previous_tasks`
  - `unmet_previous_tasks`
  - `capability_refs`
  - `constraints`
  - `acceptance`
  - `reason`
  - `queue`
  - `leases`
- Lifecycle Detail 新增 `Task DAG Readiness` 小节。
- UI 展示每个 task 的依赖、未满足依赖、capability、queue 数、lease 数、constraint 失败、acceptance 失败和 reason。
- 新增回归测试，验证 acceptance 失败时：
  - stage execution 可以是 blocked。
  - 失败 task 显示 failed。
  - 失败 task 带出 `acceptance_not_satisfied` 与 `file_missing`。
  - 下游 task 显示未满足依赖。

## 对完整系统的意义

这一步把执行引擎的 DAG 事实从“可执行但难观察”推进为“可审视、可排障、可恢复”。

当前链路：

```text
HarnessSpec tasks
-> PackageLock runtime_plan
-> Stage Execution task records
-> Task queue / lease
-> Workbench task_graph
-> Lifecycle Detail Task DAG Readiness
```

后续可继续深化：

- Task graph 与 trace graph 的节点联动。
- constraint / acceptance 失败的操作入口。
- per-stage / per-capability 的并发预算展示与配置。

