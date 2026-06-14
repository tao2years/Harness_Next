# Context Drift Validation

日期：2026-06-14

## 目标

本轮把 Context Lifecycle 的 drift validation 接入 Runtime、CLI、Workbench API 和 Workbench 控制面。Context 不再只是被 loaded、frozen、distilled、promoted，还可以被校验：当前 source、frozen hash、distilled source hash 和 promoted target 是否仍与运行事实一致。

该能力服务完整目标系统中的上下文治理和审计：

```text
Context -> Freeze -> Distill -> Promote -> Validate Drift -> Audit
```

## 新增能力

- Runtime 新增 `validateContextDrift()`。
- CLI 新增：

```powershell
node scripts\harness-next.mjs context validate-drift --root <repo> --run-id <run> --context-id <id>
```

- Workbench 新增：

```text
POST /api/contexts/validate-drift
```

- Workbench Context 动作表单支持 `validate-drift`。
- Workbench Context 面板展示 drift status 与 failure count。
- Workbench snapshot 的 `contexts[]` 新增：
  - `drift_validation_count`
  - `drift_status`
  - `drift_failure_count`
  - item drift surfaces
  - item drift failures

## 校验面

每个 context item 会校验：

```text
source
frozen
distilled
promoted_source
promoted_target
```

失败示例：

```text
source_not_found
frozen_hash_drift
distilled_hash_drift
promoted_source_hash_drift
promoted_target_hash_drift
target_not_found
```

## 持久化文件

Runtime 会写入：

```text
.harness/runs/{run_id}/context/drift/{context_id}.json
.harness/runs/{run_id}/context/drift/latest.json
.harness/runs/{run_id}/events.jsonl
```

事件类型：

```text
context.drift_validated
```

## 验证

目标测试：

```powershell
node --test test\assembler.test.mjs --test-name-pattern "context lifecycle"
node --test test\workbench.test.mjs --test-name-pattern "context lifecycle|serves the app shell"
```

结果：

```text
assembler context slice: tests 13, pass 13, fail 0
workbench context slice: tests 30, pass 30, fail 0
```

覆盖点：

- 无漂移时 `validate-drift` 返回 `pass`。
- 修改 source 后可检测 frozen、distilled、promoted source drift。
- 修改 promoted target 后可检测 promoted target drift。
- Drift report 写入 `context/drift`。
- `context.drift_validated` 写入事件账本。
- Workbench API 可执行 drift validation。
- Workbench snapshot 和页面展示 drift 状态与失败数。

## 当前边界

- Drift validation 目前校验本地文件型 context source 和 promoted target。
- 后续需要把 drift report 纳入 Governance / Audit report。
- 后续需要把 promoted context 接入规则库和团队偏好库的审批晋升流程。
