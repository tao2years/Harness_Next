# Runtime Adapter Invocation

## 本轮目标

把 Adapter 从 manifest 声明推进到 Runtime 可执行事实链：Runtime 可以按 Package capability binding 和 Adapter manifest 校验一次调用，经过 Policy 与 Approval，再写入 Adapter invocation 事件和 `adapter_result` evidence。

这一步让 MCP、Git、CI、Human Approval 后续都能接同一条治理入口，而不是各自绕过 Runtime。

## 代码范围

- `src/runtime/kernel.mjs`
- `src/runtime/evidence.mjs`
- `src/runtime/validation.mjs`
- `scripts/harness-next.mjs`
- `src/workbench/server.mjs`
- `test/kernel.test.mjs`
- `test/workbench.test.mjs`

## 新增行为

- Runtime 新增 `recordAdapterInvocation()`。
- CLI 新增：

```powershell
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id ci --operation run_check --capability ci.run_check --subject "ci check" --status success --output-json "{}"
```

- Workbench 新增 `POST /api/adapters/invoke`。
- Workbench `Adapter Registry` 面板新增 `Invoke Adapter` 表单。
- Runtime 调用前校验：
  - package capability 是否存在。
  - capability binding 是否匹配 adapter 和 operation。
  - adapter manifest 是否存在。
  - adapter manifest 是否覆盖 operation。
  - binding 要求 `enforced` 时，manifest capability 必须也是 `enforced`。
- Runtime 调用链路：
  - 写入 `policy.evaluated`。
  - policy 需要审批时写入 `approval.requested` 和 `run.blocked`。
  - policy 拒绝时写入 `action.blocked` 和 `run.blocked`。
  - policy 允许时写入 `adapter.invocation.requested`。
  - 调用结果写入 `adapter.invocation.completed`。
  - 结果生成 `adapter_result` evidence。
  - 写入 `evidence.created`。
- Validation 新增对 `adapter.invocation.completed` 中 `approval_id` 的审计。
- `adapter_result` 的 machine-verifiable 规则：
  - `payload.status === "success"` 时为 `valid`。
  - 其他状态为 `invalid`。

## TDD 记录

第一轮 RED：

```text
node --test test\kernel.test.mjs
fail: kernel.mjs 不导出 recordAdapterInvocation
```

第一轮 GREEN：

```text
node --test test\kernel.test.mjs
tests 22
pass 22
fail 0
```

第二轮 RED：

```text
node --test test\kernel.test.mjs
fail: Unknown argument: invoke
```

第二轮 GREEN：

```text
node --test test\kernel.test.mjs
tests 23
pass 23
fail 0
```

第三轮 RED：

```text
node --test test\kernel.test.mjs
fail: adapter invocation approval drift 未被 validation 发现
```

第三轮 GREEN：

```text
node --test test\kernel.test.mjs
tests 24
pass 24
fail 0
```

第四轮 RED：

```text
node --test test\workbench.test.mjs
fail: Workbench 缺少 adapter invoke 表单和 API
```

第四轮 GREEN：

```text
node --test test\workbench.test.mjs
tests 18
pass 18
fail 0
```

提交前验证：

```text
npm test
tests 108
pass 108
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed

docs keyword scan
matches 0

git diff --check
exit 0
```

浏览器验证：

```text
url: http://127.0.0.1:4788/
title: Harness_Next Workbench
has Adapter Registry: true
has Invoke Adapter: true
has adapter_id input: true
has operation input: true
has capability input: true
console_errors: []
```

## 当前边界

已完成：

- Runtime 统一 Adapter invocation API。
- CLI adapter invoke 入口。
- Workbench adapter invoke API 与表单。
- Adapter result evidence。
- Policy / Approval / Evidence / Validation 与 Adapter invocation 绑定。

仍需继续：

- Adapter result normalization schema 进一步细化。
- MCP / Git / CI 的真实外部调用执行器。
- Workbench Adapter invocation 历史详情页。
- Adapter invocation 与 Trace Center 的调用定位关联。
