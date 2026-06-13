# Human Approval Adapter 真实执行器

日期：2026-06-14
分支：`wt/runtime-kernel-dev`

## 1. 目标

本轮目标是把人工决策接入统一 Adapter invocation 和 evidence 链路。

执行链路：

```text
adapter invoke
-> policy decision
-> human_approval.record_decision executor
-> adapter.invocation.completed
-> adapter_result evidence
-> human_decision normalized result
-> gate validation
```

## 2. 输入契约

`human_approval.record_decision` 当前输入：

```json
{
  "decision": "approved",
  "approver": "architect",
  "reason": "design accepted",
  "scope": "implementation"
}
```

字段含义：

- `decision`：人工决策，目前只接受 `approved` 或 `rejected`。
- `approver`：决策人标识。
- `reason`：决策原因。
- `scope`：决策适用范围。

## 3. 代码变更

涉及文件：

```text
src/runtime/adapter-executor.mjs
test/kernel.test.mjs
```

新增行为：

- `executeAdapterOperation()` 支持 `adapterId = human_approval` 且 `operation = record_decision`。
- 执行器校验 `decision` 和 `approver`。
- 执行输出包含 `decision`、`approver`、`reason`、`scope`、`decided_at`。
- `adapter_result` evidence 的 `normalized_result.kind = human_decision`。
- 非法 decision 会生成 failed adapter result evidence。

## 4. TDD 记录

红灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a human approval record_decision adapter"
```

失败信号：

```text
fail: expected valid, got invalid
```

原因：

```text
Runtime 尚未实现 human_approval.record_decision executor。
```

绿灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a human approval record_decision adapter"
```

结果：

```text
tests 30
pass 30
fail 0
```

边界验证：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI rejects invalid human approval decisions"
```

结果：

```text
tests 31
pass 31
fail 0
```

## 5. 当前边界

已经具备：

- 外部人工决策作为 Adapter evidence 进入 Runtime。
- `human_decision` 归一化结果包含 decision 和 approver 引用。
- 非法 decision 失败并留下可审计 evidence。

仍需继续：

- `human_approval.request_decision` 执行器。
- 与现有 approval broker 的 approval file 生命周期关联。
- Workbench Adapter invoke 表单接入真实执行开关和输入 JSON。
- Human decision 与 Policy / Trace 的 record 级 correlation key。
