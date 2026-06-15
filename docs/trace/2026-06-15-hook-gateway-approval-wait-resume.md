# Hook Gateway Approval Wait / Resume

更新时间：2026-06-15

## 目标

Runtime 内部 Hook Gateway 已经接入 `before_capability` 和 `after_capability`，但此前 `require_approval` 会在 Gateway 层被归类为普通阻断，导致 adapter invocation 没有机会生成结构化 approval request。

本轮目标是把 `require_approval` 从“Hook Gateway policy deny”中分离出来，成为 Runtime capability slot 的等待审批信号，并交给既有 Approval Broker 完成 request / decision / resume 闭环。

## 本次落点

- 新增 Hook Gateway policy 状态判定：
  - 普通 allow 类策略仍为 `observed`。
  - deny / unsupported block 仍为 `blocked`。
  - Runtime 内部 `before_capability` 遇到 `require_approval` 时返回 `approval_required`。
  - Runtime 内部 `after_capability` 如果 adapter invocation 已经恢复并成功，则返回 `observed`。
- `require_approval` 不再在 Runtime 内部 capability slot 里写入 `hook.gateway.blocked`。
- `recordAdapterInvocation()` 继续负责结构化审批：
  - 首次调用生成 `approval.requested`。
  - Run 状态进入 `approval_required`。
  - 审批通过后，`resumeCurrentStageExecution()` 继续执行 adapter。

## 关系链路

```text
stage.execution.started
-> hook.before_capability(approval_required)
-> approval.requested
-> run.blocked(reason=approval_required)
-> stage.execution.completed(approval_required)
-> approval.decided(approved)
-> stage.execution.resumed
-> hook.before_capability(approval_required)
-> adapter invocation(valid)
-> hook.after_capability(observed)
-> validation.pass
-> run.completed
```

## 保持不变

- CodeAgentCLI host hook 的 deny 仍会产生 `hook.gateway.blocked`。
- Runtime 内部 `before_capability` 的 deny 仍会阻断 adapter 执行。
- `approval.requested`、`approval.decided` 和 approval 文件格式沿用既有 Approval Broker。
- Stage execution resume 仍以 execution record 和 latest pointer 为恢复来源。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --test test\kernel.test.mjs --test-name-pattern "approval-required adapter stage|Hook Gateway policy denies|adapter invocation approval|resumeCurrentStageExecution"
node --test test\codeagentcli.test.mjs --test-name-pattern "runHookBridge routes denied"
```

## 后续

- Auto Driver 遇到 `approval_required` 时记录可恢复 driver lease，并在审批通过后 resume 的链路已在 `docs/trace/2026-06-15-auto-driver-lease-resume.md` 落地。
- Lifecycle 需要在 phase 级别聚合 approval wait / resume 状态。
- Workbench 可以进一步把 stage execution 的 `approval_required` hook signal 与 Approval Decision 表单自动联动。
