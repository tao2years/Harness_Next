# Task 后置验收 Evaluator

## 背景

执行引擎需要在 Task capability 执行后，独立判断 Task 输出是否满足验收条件。此前 Stage validation 可以阻断缺失 Evidence，但 Task 层没有单独的后置验收事件、checkpoint 和 next-action。

本轮把 Task acceptance 接入 Runtime 主链，作为 `constraints` 的后置对应物。

## 已落地能力

### 编译期

`HarnessSpec.stages[].tasks[].acceptance[]` 会进入：

```text
PackageLock.runtime_plan.stages[].tasks[].acceptance
PackageLock.runtime_plan.stages[].tasks[].acceptance_refs
Run task-graph.json
```

旧 task 默认 `acceptance: []`，保持兼容。

### 运行期

Task capability 执行完成后，Runtime 会执行 acceptance evaluator：

```text
task.started
-> adapter_result evidence
-> acceptance.evaluated
-> task.completed | task.acceptance_failed
-> after_task_complete | on_error checkpoint
-> next-action.json
```

验收失败行为：

- 写入 `acceptance.evaluated`。
- 写入 `task.acceptance_failed`。
- task record 进入 `status: failed`。
- stage execution 进入 `blocked`。
- 创建 `on_error` checkpoint。
- `next-action.json` 输出 `acceptance_failed`。
- `resume-stage` 可在补齐验收条件后复用已有 capability evidence，继续 validation / advance。

### 当前表达式

Acceptance 复用内置约束表达式：

- `file_exists`
- `artifact_exists`
- `evidence_exists`
- `proposal_exists`
- `design_approved`
- `all_artifacts_exist`
- `always`

## 事实链

```text
Task acceptance
-> capability evidence
-> acceptance.evaluated
-> task.acceptance_failed
-> on_error checkpoint
-> next-action acceptance_failed
-> resume-stage
-> reused capability evidence
-> acceptance.evaluated(pass)
-> task.completed
-> validation / advance
```

## 仍需深化

- Acceptance 表达式仍是内置集合，尚未实现完整 DSL。
- Acceptance 与 Evidence Gate 的映射还可以进一步自动推导。
- Workbench 还未单独展示 task acceptance failed 卡片。
- 数据湖 runtime.log offset 同步器尚未实现。

## 验证

```text
node --check src\runtime\assembler.mjs
node --check src\runtime\kernel.mjs
node --check test\kernel.test.mjs
node --test test\assembler.test.mjs --test-name-pattern "compilePackage"
node --test test\kernel.test.mjs --test-name-pattern "task acceptance|task pre-constraints|need_confirm|explicit task DAG"
```
