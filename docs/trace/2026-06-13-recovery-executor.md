# Recovery Executor 记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

把 Recovery 从“只生成计划”推进到“可执行、可验证、可追溯”的首批运行时闭环。

本轮之前：

- `run recover` 只生成 `.harness/runs/{run-id}/recovery/plan.json`。
- Runtime 不会执行恢复计划。
- 补齐 evidence 后需要人工再次触发 validation。
- 恢复动作没有独立 execution record。

本轮之后：

- `run recover --execute` 会执行 recovery plan。
- Runtime 会记录恢复开始、恢复执行和恢复成功事件。
- Runtime 会在补齐 evidence 后重新运行 validation。
- Runtime 会写入 `.harness/runs/{run-id}/recovery/executions/{execution-id}.json`。

## 2. 新增 Runtime API

```text
executeRecovery({ root, runId })
```

执行流程：

```text
读取 recovery/plan.json
-> 如果 plan 不存在则先生成 plan
-> 写入 recovery.started
-> 执行 collect_required_evidence 观测
-> 执行 rerun_validation
-> 写入 recovery/executions/{execution-id}.json
-> 写入 recovery.executed
-> validation pass 时写入 run.recovered
-> 刷新 state.json 和 latest.json
```

## 3. CLI

新增命令：

```powershell
node scripts/harness-next.mjs run recover --root <repo> --run-id latest --execute
```

保留原命令语义：

```powershell
node scripts/harness-next.mjs run recover --root <repo> --run-id latest
```

原命令仍只生成或刷新 recovery plan。

## 4. 事件

新增或开始使用的事件：

```text
recovery.started
recovery.executed
run.recovered
```

`recovery.started` 记录 recovery execution 的开始。

`recovery.executed` 记录执行结果、execution id、recovery id 和 validation 状态。

`run.recovered` 只在恢复后的 validation 通过时写入。

## 5. Execution 文件

路径：

```text
.harness/runs/{run-id}/recovery/executions/{execution-id}.json
```

结构要点：

```json
{
  "execution_id": "rex-...",
  "recovery_id": "recovery-run-fixed",
  "run_id": "run-fixed",
  "status": "recovered",
  "actions": [
    {
      "action": "collect_required_evidence",
      "status": "observed",
      "evidence_count": 1
    },
    {
      "action": "rerun_validation",
      "status": "pass",
      "failure_count": 0
    }
  ],
  "validation": {
    "status": "pass"
  }
}
```

## 6. TDD 记录

新增测试：

```text
run recover --execute reruns validation after evidence is supplied and records recovery facts
```

RED 结果：

```text
Error: Unknown argument: --execute
```

GREEN 结果：

```text
node --test test/kernel.test.mjs
tests 20
pass 20
fail 0
```

## 7. 验收点

1. `run recover` 原有生成 plan 行为保持不变。
2. `run recover --execute` 会执行已有 plan。
3. 没有 plan 时，执行器会先生成 plan。
4. 补齐 evidence 后，执行器会重新 validation。
5. validation pass 后写入 `run.recovered`。
6. 执行过程写入 execution 文件。
7. state 与 latest 会在执行后刷新。

## 8. 后续缺口

- checkpoint replay 尚未实现。
- artifact rollback 尚未实现。
- recovery action 的权限审批尚未接入 Approval Broker。
- Workbench UI 尚未提供 Recovery Center。
