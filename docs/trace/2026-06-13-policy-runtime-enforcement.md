# 2026-06-13 Runtime Policy Enforcement 溯源记录

## 1. 目标

本轮目标是把 PackageLock 中的 `policy_bundle` 接入 Runtime command evidence 链路。

此前 Assembler 已经能把 policy 编译进 PackageLock，但 Runtime 在记录 `command_result` evidence 时仍使用默认 allow。这个缺口会导致策略只是包内声明，不能成为运行时控制事实。

## 2. TDD 行为

新增红测：

- 当 package policy 对 `bash_command` 返回 `deny` 时：
  - Runtime 必须返回 `blocked`。
  - 必须写入 `policy.evaluated`。
  - 必须写入 `action.blocked`。
  - 必须写入 `run.blocked`。
  - 不能写入 `command.completed`。
  - 不能写入 `evidence.created`。

- 当 package policy 没有覆盖 `bash_command` 时：
  - Runtime 必须返回 `unsupported_block`。
  - 不能把命令结果记录成可满足 gate 的 evidence。

红测失败原因：

```text
recordCommandEvidence 仍然调用默认 allow policy。
Runtime 没有读取 packageLock.policy_bundle.rules。
非 allow policy 仍会继续写 command.completed 和 evidence.created。
```

## 3. 实现

修改：

- `src/runtime/kernel.mjs`

关键变化：

- `recordCommandEvidence` 读取当前 run 的 `package.lock.json`。
- `appendPolicyDecision` 接收 `packageLock.policy_bundle.rules`。
- 非执行型 policy effect 会写入：
  - `policy.evaluated`
  - `action.blocked`
  - `run.blocked`
- 阻断时不再写入：
  - `command.completed`
  - `evidence.created`

当前允许执行的 effect：

```text
allow
allow_observed
allow_with_evidence_requirement
unsupported_warn
```

当前阻断的 effect：

```text
deny
require_approval
unsupported_block
```

## 4. CLI 验证

验证目录：

```text
D:\harness_repos\Harness_Next\.tmp\policy-deny-cli-verify
```

验证命令形态：

```powershell
node scripts\harness-next.mjs evidence command-result --root <root> --run-id latest --subject "npm test" --exit-code 0 --stdout "pass"
```

验证结果：

```json
{
  "status": "blocked",
  "run_id": "run-policy-deny",
  "policy": {
    "policy_decision_id": "pd-b9cd38296a440e46",
    "actor": "codeagentcli",
    "capability": "bash_command",
    "resource_scope": "repo",
    "effect": "deny",
    "enforceability": "enforced",
    "reason": "cli_policy_deny_verification"
  }
}
```

## 5. 验证

自动化测试：

```text
npm test
tests 61
pass 61
fail 0
```

插件校验：

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

## 6. 后续缺口

- `require_approval` 目前先阻断，还没有 Approval Broker。
- `unsupported_warn` 当前允许执行，后续需要在 validation 中要求结构化接受或补偿证据。
- Runtime 还没有通用 action planner，当前只覆盖 `command_result` evidence 入口。
- Policy decision 尚未做 actor/path/command pattern 的细粒度匹配。
