# Task 约束求值与确认暂停

## 背景

Task DAG 已经进入 PackageLock 和 Run 目录后，执行引擎还需要在 Task 执行前后处理约束，并在 `need_confirm` 场景下暂停，让 Agent / Human / Workbench 能看到明确的下一步动作。

本轮把 Task 前置约束和确认暂停接入 Runtime 主链。它继续使用现有 Package / Instance / Evidence / Event Ledger 作为权威事实，不引入旁路状态。

## 已落地能力

### Task 约束

`HarnessSpec.stages[].tasks[].constraints[]` 会保留到：

```text
PackageLock.runtime_plan.stages[].tasks[].constraints
Run task-graph.json
Stage execution record tasks[].constraints
```

Runtime 在 `task.ready` 前执行前置约束求值，并写入：

```text
constraint.evaluated
task.blocked
next-action.json
```

当前内置表达式：

- `file_exists`
- `artifact_exists`
- `evidence_exists`
- `proposal_exists`
- `design_approved`
- `all_artifacts_exist`
- `always`

安全边界：

- `file_exists` 只能检查项目根目录内路径。
- `artifact_exists` 只能检查当前 run 目录内 artifacts。
- Evidence 约束只读取当前 run evidence records。

### need_confirm

Task 设置：

```json
{
  "task_id": "confirm-output",
  "need_confirm": true
}
```

执行行为：

1. Runtime 正常执行 task 内 capability。
2. capability evidence 被保留。
3. Task 进入 `needs_confirmation`。
4. Stage execution status 为 `approval_required`，复用既有暂停 / resume 链路。
5. `next-action.json` 输出 `confirmation`。
6. `resume-stage` 输入确认后，Runtime 复用已有 capability evidence，继续 validation / advance。

确认输入格式：

```json
{
  "confirmations": {
    "confirm-output": {
      "decision": "approved"
    }
  }
}
```

## 事实链

```text
Task constraints
-> constraint.evaluated
-> task.ready or task.blocked
-> task.started
-> adapter_result evidence
-> task.needs_confirmation
-> next-action confirmation
-> resume-stage confirmations
-> reused capability evidence
-> validation / advance
```

## 仍需深化

- 后置约束 / acceptance evaluator 还未独立成层。
- 约束表达式语言仍是内置表达式集合，不是完整 DSL。
- `need_confirm` 当前复用 `approval_required` 作为 stage execution 暂停状态，后续可以细分为 `needs_confirmation` run projection。
- Workbench confirmation 表单可进一步自动读取 `next-action.json`。
- Task Scheduler worker / retry / lease 尚未下沉。

## 验证

```text
node --check src\runtime\kernel.mjs
node --check test\kernel.test.mjs
node --test test\kernel.test.mjs --test-name-pattern "task pre-constraints|need_confirm|explicit task DAG|executeCurrentStage runs|resumeCurrentStageExecution"
```
