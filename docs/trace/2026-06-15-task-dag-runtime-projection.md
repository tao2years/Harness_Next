# Task DAG Runtime 投影与任务生命周期

## 背景

执行引擎目标要求 Runtime 不只是按 Stage 顺序执行 capability，而是加载 Workflow / Harness Package 后，基于 Task DAG、约束、checkpoint、next-action 和运行目录状态驱动 Agent / Skill / Tool / MCP / Human。

本轮把 Task 从文档概念推进为 PackageLock 和 Run 目录中的一等运行对象。当前调度策略采用确定性拓扑顺序，先保证事实链、投影文件和 checkpoint 语义稳定，再继续扩展并发、retry、lease 和更复杂的约束求值。

## 已落地能力

### 编译期

- `HarnessSpec.stages[].tasks[]` 进入 `compileHarnessPackage()`。
- 每个 task 支持：
  - `task_id`
  - `title`
  - `previous_tasks`
  - `capabilities`
  - `constraints`
  - `need_confirm`
  - `required`
- 旧版 `stages[].capabilities[]` 自动编译为顺序 task，保持向后兼容。
- `PackageLock.runtime_plan.stages[].tasks[]` 输出 task 计划。
- `PackageLock.runtime_plan.task_graph` 输出 stage -> task DAG。
- `stage_contracts[stage].tasks[]` 输出 task refs。

### Run 启动

`startRun()` 会在运行目录生成：

```text
.harness/runs/{run-id}/task-graph.json
.harness/runs/{run-id}/next-action.json
.harness/runs/{run-id}/logs/runtime.log
```

初始 `next-action.json` 指向当前 stage 的第一个 task。

### Stage 执行

`executeCurrentStage()` 现在按 task plan 执行：

1. 读取当前 stage 的 task DAG。
2. 校验 `previous_tasks` 是否完成。
3. 写入 `task.ready`。
4. 写入 `task.started`。
5. 创建 `before_task_start` checkpoint。
6. 执行 task 内 capability。
7. 写入 `task.completed` 或 `task.failed`。
8. 创建 `after_task_complete` 或 `on_error` checkpoint。
9. 继续 validation / advance。
10. 刷新 `next-action.json`。

### runtime.log

当前 `runtime.log` 是从权威 `events.jsonl` 派生的 JSONL 导出格式，不替代 event ledger。它用于后续数据湖同步和人类可读/机器采集兼容。

## 当前事实链

```text
Spec.tasks
-> PackageLock.runtime_plan.task_graph
-> Run task-graph.json
-> next-action.json
-> task.ready / task.started
-> before_task_start checkpoint
-> adapter_result evidence
-> task.completed / task.failed
-> after_task_complete / on_error checkpoint
-> validation / advance / recovery
```

## 仍需深化

- Task 级 constraint evaluator 目前只保留结构化引用，尚未完整求值。
- Task scheduler 当前是确定性顺序拓扑，不含并发 worker。
- Adapter execution queue / retry / lease 仍复用 Auto Driver 层能力，尚未下沉到 Task Scheduler。
- `need_confirm` 尚未成为 Task 状态机的一等分支。
- `runtime.log` 已有导出，但还没有 offset 同步器和脱敏策略全集。

## 验证

```text
node --check src\runtime\assembler.mjs
node --check src\runtime\kernel.mjs
node --check test\kernel.test.mjs
node --test test\assembler.test.mjs --test-name-pattern "compilePackage|startRun"
node --test test\kernel.test.mjs --test-name-pattern "startRun writes|explicit task DAG|executeCurrentStage runs|executeCurrentStage uses|codeagentcli runtime host failures|codeagentcli runtime host timeouts"
```
