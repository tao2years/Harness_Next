# CodeAgentCLI Execute 超时与失败恢复链路

## 背景

`codeagentcli.execute` 已经可以作为 Runtime Host Adapter 调用本机 `codeagentcli`，并通过 ccrt correlation 把模型 query 与 `adapter_result` Evidence 关联起来。本轮补齐的是失败路径：当真实 Agent Host 返回非零退出码，或长任务被 Runtime 超时杀掉时，失败不能被吞掉，也不能伪装成成功 Evidence。

这条链路属于成品执行引擎中的“Command Executor -> Evidence -> Validation -> Recovery”基础能力。它不等同于完整 Task DAG Scheduler，但为后续 Task 级调度、自动恢复和 runtime.log 导出提供了可靠失败事实。

## 已落地行为

- `executeAdapterOperation()` 会根据 `codeagentcli.execute` 的 `conclusion` 派生 adapter invocation 状态。
- `codeagentcli.execute` 子进程非零退出会返回结构化结果：`conclusion: "failed"`、`exit_code`、`stdout`、`stderr`、`message`、`error_code`。
- `codeagentcli.execute` 子进程超时会返回结构化结果：`conclusion: "timeout"`、`timed_out: true`、`timeout_ms`、`signal`、`message`。
- `codeagentcli_execute` 归一化结果新增 `host_conclusion`、`error_code`、`timeout`、`signal` refs 和 diagnostics。
- 失败或超时的 adapter result 不再满足 `adapter_result` gate。
- `validateRunById()` 会把该 run 判定为 `fail`。
- `recoverRun()` 会生成 `missing_required_evidence` 恢复计划，并给出 `collect_required_evidence` 后续动作。

## 事实链

```text
codeagentcli.execute
-> child process failed / timed out
-> adapter invocation status = failed
-> adapter_result evidence validation_status = invalid
-> normalized_result refs / diagnostics record failure facts
-> run validation fails required evidence gate
-> recovery plan recommends collecting valid evidence
```

## 与理想执行引擎的关系

本轮关闭的是执行引擎失败事实沉淀能力：

- Command Executor 能识别失败和超时。
- Evidence Store 不会把失败结果当成通过证据。
- Validation Gate 能阻断当前阶段。
- Recovery Handler 能基于失败事实生成保守恢复动作。

仍未关闭的是完整 Task DAG Runtime Engine：

- Task 级 `previous_tasks` 调度。
- `task-graph.json` 一等运行产物。
- `next-action.json` 兼容投影。
- `before_task_start` / `after_task_complete` / `on_error` checkpoint 触发点。
- `runtime.log` 数据湖导出格式。

这些应作为下一组执行引擎增量继续实现，且必须编译进 PackageLock / runtime plan，不能绕过当前 Package / Instance / Evidence 权威链路。

## 验证

```text
node --check src\runtime\adapter-executor.mjs
node --check src\runtime\adapter-result.mjs
node --check test\kernel.test.mjs
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host failures|codeagentcli runtime host timeouts|codeagentcli runtime host adapter"
```

目标测试结果：

```text
tests 65
pass 65
fail 0
```
