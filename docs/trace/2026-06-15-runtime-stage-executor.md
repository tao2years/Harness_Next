# Runtime Stage Executor

更新时间：2026-06-15 09:05:00 +08:00

后续更新：Stage Executor 内部 Hook Gateway slots 已接入，执行记录现在包含 `hooks` 摘要，详见：

```text
docs/trace/2026-06-15-stage-executor-hook-gateway-slots.md
```

## 本轮目标

本轮把 Runtime 从“能够记录单个 adapter invocation”和“能够手动 advance run”，推进到“能够按当前 stage 的 capability plan 自动执行能力、产出 evidence、校验 gate，并按 Package transition 推进 Run”。

该能力是目标链路中的 Runtime 驱动层：

```text
Package -> Instance -> Runtime -> Run -> Evidence -> Advance
```

## 已完成实现

- Runtime Kernel 新增 `executeCurrentStage()`。
- CLI 新增 `run execute-stage`。
- CLI 支持 `--input-json` 为 stage capabilities 提供 adapter 输入。
- CLI 支持 `--no-advance`，用于只执行并校验、不自动推进。
- Workbench API 新增 `POST /api/runs/execute-stage`。
- Workbench Run 操作区新增 Execute Stage 入口。
- stage executor 会读取当前 `state.json` 的 `current_stage`。
- stage executor 会从 `package.lock.json` 的 `stage_contracts` / `runtime_plan` 读取当前 stage 的 capability refs。
- stage executor 会从 `capability_plan` 解析 capability 到 adapter operation 的绑定。
- stage executor 复用 `recordAdapterInvocation()`，因此继续经过 policy decision、Instance boundary、approval gate、adapter executor、adapter_result evidence 和 event chain。
- stage executor 会自动推断 adapter_result subject，优先匹配当前 stage gate 中的 required evidence subject。
- stage executor 会写入 `stage.execution.started` 和 `stage.execution.completed` 事件。
- stage executor 会写入 `.harness/runs/{run_id}/executions/stages/{execution_id}.json`。
- stage executor 默认在能力执行后运行 `validateRunById()`。
- stage executor 默认在 validation pass 后调用 `advanceRun()`。

## 输入映射规则

`executeCurrentStage()` 的 `inputs` 使用稳定优先级：

1. `inputs[capability_id]`
2. `inputs["{adapter_id}.{operation}"]`
3. `inputs[operation]`
4. `inputs.default`

示例：

```json
{
  "ci.run_check": {
    "check": "unit",
    "command": "node",
    "args": ["-e", "console.log(\"ok\")"]
  }
}
```

## 运行时事实

新增运行事实：

```text
.harness/runs/{run_id}/executions/stages/{execution_id}.json
```

记录内容包括：

- `execution_id`
- `run_id`
- `stage_id`
- `status`
- `actor`
- `started_at`
- `completed_at`
- `auto_advance`
- `inputs`
- `hooks`
- `capabilities`
- `validation`
- `advance`

事件链新增：

- `stage.execution.started`
- `stage.execution.completed`

## 验证结果

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --check test/codeagentcli.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "executeCurrentStage|adapter invoke CLI can execute a local ci run_check adapter"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs dispatches supported harness commands"
node --test test/workbench.test.mjs --test-name-pattern "workbench server executes the current stage through runtime stage executor"
```

## 当前边界

- 目前 stage executor 采用同步顺序执行能力，尚未实现队列、并发、重试和长任务租约。
- 遇到 `approval_required` 或 policy / instance boundary 阻断时会停止当前 stage 后续能力。
- Human approval wait / resume 仍需和 Lifecycle resume / recover 联动。
- `codeagentcli.execute` adapter 的真实执行器尚未接入，本轮主要验证了 `ci.run_check` 等已有 adapter executor。

## 后续优先级

1. Stage executor resume：对 approval_required、failed adapter、blocked validation 支持从 execution record 恢复。
2. Lifecycle resume / recover：让 lifecycle phase 能利用 stage executor 的执行事实恢复。
3. Hook Gateway blocked 同步回传和 trace / report 深化。
4. `codeagentcli.execute` adapter：接入真实 runtime host 执行，用 `codeagentcli --plugin-dir` 做外部项目 dogfood。
