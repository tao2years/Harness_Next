# Human Approval Request 真实执行器

日期：2026-06-14
分支：`wt/runtime-kernel-dev`

## 1. 目标

本轮目标是把人工审批请求接入统一 Adapter invocation 和 evidence 链路。

执行链路：

```text
adapter invoke
-> policy decision
-> human_approval.request_decision executor
-> adapter.invocation.completed
-> adapter_result evidence
-> human_decision normalized result
-> gate validation
```

## 2. 输入契约

`human_approval.request_decision` 当前输入：

```json
{
  "request": "Review implementation plan",
  "approver_group": "architecture",
  "scope": "implementation"
}
```

字段含义：

- `request`：审批请求正文。
- `approver_group`：负责审批的群组或角色。
- `scope`：请求适用范围。

## 3. 代码变更

涉及文件：

```text
src/runtime/adapter-executor.mjs
src/runtime/adapter-result.mjs
test/kernel.test.mjs
```

新增行为：

- `executeAdapterOperation()` 支持 `adapterId = human_approval` 且 `operation = request_decision`。
- 执行器校验 `request` 和 `approver_group`。
- 执行输出包含 `decision = pending`、`approval_id`、`approver_group`、`request`、`scope`、`requested_at`。
- `human_decision` 归一化结果会把 `approver_group` 作为 `approver` 引用。
- 缺少 `approver_group` 会生成 failed adapter result evidence。

## 4. TDD 记录

红灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a human approval request_decision adapter"
```

失败信号：

```text
fail: expected valid, got invalid
```

原因：

```text
Runtime 尚未实现 human_approval.request_decision executor。
```

绿灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a human approval request_decision adapter"
```

结果：

```text
tests 32
pass 32
fail 0
```

边界验证：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI rejects human approval requests without an approver group"
```

结果：

```text
tests 33
pass 33
fail 0
```

## 5. 当前边界

已经具备：

- 外部人工审批请求作为 Adapter evidence 进入 Runtime。
- pending 请求会生成稳定 `approval_id`。
- `human_decision` 归一化结果包含 decision、approver 和 approval_id 引用。
- 缺少审批责任方的请求失败并留下可审计 evidence。

仍需继续：

- 与现有 approval broker 的 approval file 生命周期关联。
- Workbench Adapter invoke 表单接入真实执行开关和输入 JSON。
- Human approval request 与 Policy / Trace 的 record 级 correlation key。
