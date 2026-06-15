# Stage Executor Resume

更新时间：2026-06-15

## 目标

Runtime Stage Executor 不能只支持一次性执行。完整控制平面需要在执行被阻断后，仍能从已经留下的执行事实继续推进，而不是重新装配一条不可追溯的新链路。

本轮落地的是第一段可验证恢复闭环：

```text
stage.execution.started
-> stage.execution.completed(blocked)
-> evidence.created
-> stage.execution.resumed
-> stage.execution.completed(completed)
```

## 本次落点

- `executeCurrentStage()` 写入 stage execution 最新指针：
  - `.harness/runs/{run_id}/executions/stages/latest.json`
  - `.harness/runs/{run_id}/executions/stages/{stage_id}.latest.json`
- 新增 Runtime API：
  - `resumeCurrentStageExecution()`
- 新增 CLI 子命令：
  - `run resume-stage`
  - 可选 `--execution-id`，默认读取 `latest`
- 新增 Workbench API：
  - `POST /api/runs/resume-stage`
- Workbench Run 操作区新增 `Resume Stage` 动作。

## 运行语义

Resume 会读取上一次 stage execution，并做约束校验：

- 必须属于同一个 run。
- 必须属于当前 stage。
- 只有 `blocked`、`approval_required`、`validated` 状态允许恢复。
- 上一次执行输入会作为 resumed input 参与合并，新的显式输入可以覆盖。
- 已成功产生 evidence / invocation 的 capability 会标记为 `reused`，不会重复执行。
- 被阻断、待审批、失败的 capability 会从当前位置重新进入正常执行链路。
- 如果上一次阻断发生在 validation 阶段，则 resume 会复用 stage 输入并重新 validation / advance。

## 用户可观察行为

在 Workbench 中：

1. 对当前 run 执行 `Execute Stage`。
2. 如果 stage 因缺少 evidence 被阻断，先提交对应 evidence。
3. 点击 `Resume Stage`。
4. Runtime 会写入 `stage.execution.resumed` 事件，并生成新的 stage execution record。
5. Snapshot 中 run 状态会随 validation / advance 结果更新。

在 CLI 中：

```powershell
node scripts\harness-next.mjs run resume-stage --root <repo> --run-id latest
```

如需指定恢复来源：

```powershell
node scripts\harness-next.mjs run resume-stage --root <repo> --run-id <run-id> --execution-id <stage-exec-id>
```

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "resumeCurrentStageExecution|executeCurrentStage uses|executeRunAutoDriver"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "app shell|stage executor|stage resume"
```

## 后续

- `require_approval` 在内部 `before_capability` Hook Gateway slot 仍会先被 Gateway 阻断，后续需要明确 Hook Gateway 对 approval wait 的语义：是直接阻断，还是生成等待审批状态后交给 adapter invocation resume。
- Auto Driver 仍需后台队列、租约、长任务暂停和自动 resume。
- Lifecycle Orchestrator 仍需 phase 级 resume / recover。
