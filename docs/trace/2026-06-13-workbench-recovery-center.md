# Workbench Recovery Center 记录

日期：2026-06-13

## 1. 工作范围

本轮补齐 Workbench 对 Recovery Plane 的首批独立观察面板，让恢复不再只是 Run Actions 中的操作按钮，而是可以从控制面持续查看计划和执行事实。

核心链路：

```text
validation blocked
-> recover
-> recovery/plan.json
-> recover execute
-> recovery/executions/{execution-id}.json
-> Workbench snapshot
-> Recovery Center
```

## 2. 新增行为

Workbench snapshot 新增：

```text
recovery[]
```

每条记录包含：

```text
run_id
plan.recovery_id
plan.failure_code
plan.failed_stage
plan.safe_checkpoint_candidates
plan.next_actions
executions[].execution_id
executions[].status
executions[].validation_status
executions[].failure_count
```

页面新增：

```text
Recovery Center
```

## 3. 数据边界

- Workbench 只读取 `.harness/runs/{run-id}/recovery` 下的事实文件。
- Recovery plan 仍由 Runtime `recoverRun` 生成。
- Recovery execution 仍由 Runtime `executeRecovery` 生成。
- Workbench 不直接写 recovery 文件。
- Recovery Center 展示当前 run 的恢复事实，不替代 event ledger、validation report 或 checkpoint。

## 4. TDD 记录

新增测试：

```text
workbench snapshot exposes recovery plans and executions
```

测试覆盖：

- app shell 包含 `Recovery Center`。
- blocked run 调用 recover 后生成 plan。
- recover execute 后生成 execution。
- snapshot 暴露 `recovery[]`。
- `recovery[].plan.failure_code` 为 `missing_required_evidence`。
- `recovery[].executions[].status` 为 `blocked`。

## 5. 验证记录

定向验证：

```text
node --test test/workbench.test.mjs
tests 11
pass 11
fail 0
```

隔离工作区 API 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-recovery-center-20260613-222544
url: http://127.0.0.1:4792/
run_id: run-browser-recovery
validation: fail
recovery_id: recovery-run-browser-recovery
execution_id: rex-02cfcfaafaa6b1b3
execution_status: blocked
failure_code: missing_required_evidence
```

浏览器渲染验证：

```json
{
  "title": "Harness_Next Workbench",
  "hasRecoveryCenter": true,
  "latestRun": "run-browser-recovery",
  "runsText": "run-browser-recoveryblockedimplementationbrowser-recovery@1.0.0 · evidence 0",
  "recoveryText": "run-browser-recoverymissing_required_evidence · implementation · actions 2blockedrex-02cfcfaafaa6b1b3 · blocked · validation fail",
  "consoleErrors": []
}
```

完整验证在 `docs/PROGRESS.md` 中维护。

## 6. 后续缺口

- Recovery Center 的 checkpoint replay 操作。
- Recovery Center 的 artifact rollback 操作。
- Recovery Center 的 approval-protected recovery。
- Recovery Center 与 Evidence / Checkpoint / Trace 的详情联动。
