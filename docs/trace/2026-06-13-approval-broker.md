# 2026-06-13 Approval Broker 溯源记录

## 1. 目标

本轮目标是补齐 `require_approval` 策略的结构化审批链路。

此前 Runtime 已经能在 `deny` / `unsupported_block` 时阻断命令证据，但 `require_approval` 仍只能阻断，不能形成可审计的 approval request / decision / re-attempt 闭环。

## 2. TDD 行为

新增红测：

- `require_approval` 策略下首次记录 command evidence：
  - 返回 `approval_required`。
  - 写入 `approval.requested` event。
  - 写入 `run.blocked` event。
  - 创建 `approvals/{approval-id}.json`。
  - 不写入 `command.completed`。
  - 不写入 `evidence.created`。

- 结构化批准后再次记录 command evidence：
  - 写入 `approval.decided` event。
  - 后续 command evidence 可写入。
  - `command.completed` 绑定 `approval_id`。
  - validation pass。

- CLI 支持：
  - `approval decide --approval-id <id> --decision approve --approver <name> --reason <text>`

- Validation 支持：
  - `command.completed` 引用的 `approval_id` 必须存在。
  - 对应 approval 文件必须是 `approved` 状态。
  - approval 文件损坏会触发 `approval_record_invalid`。
  - approval 状态漂移会触发 `approval_not_approved`。

## 3. 实现

修改：

- `src/runtime/kernel.mjs`
- `src/runtime/validation.mjs`
- `scripts/harness-next.mjs`
- `test/kernel.test.mjs`

新增 Runtime API：

```text
recordApprovalDecision
```

新增 CLI：

```powershell
node scripts\harness-next.mjs approval decide --root <repo> --run-id latest --approval-id <approval-id> --decision approve --approver reviewer --reason "..."
```

审批文件：

```text
.harness/runs/{run-id}/approvals/{approval-id}.json
```

审批事件：

```text
approval.requested
approval.decided
```

## 4. CLI 验证

验证目录：

```text
D:\harness_repos\Harness_Next\.tmp\approval-cli-verify
```

验证链路：

```text
run start
-> evidence command-result
-> approval_required
-> approval decide approve
-> evidence command-result
-> validation pass
```

最终 command evidence：

```json
{
  "kind": "command_result",
  "subject": "npm test",
  "validation_status": "valid",
  "gate_refs": ["tests"]
}
```

最终 validation：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

## 5. 验证

自动化测试：

```text
npm test
tests 66
pass 66
fail 0
```

插件校验：

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

## 6. 新增验证防线

新增 validation failures：

```text
approval_record_missing
approval_record_invalid
approval_not_approved
```

这些 failure 用于防止 command event 引用已删除、损坏或不再 approved 的审批记录。

## 7. 后续缺口

- Approval scope 目前绑定 capability + subject，还需要扩展到 path、command pattern、expiry 和 role。
- Rejected approval 当前会阻断 action，后续需要结构化 recovery route。
- Workbench UI 还没有 Approval Inbox。
- Validation 已校验 approval 文件存在且 approved，但还没有校验 approver role、expiry、scope 和 signature。
