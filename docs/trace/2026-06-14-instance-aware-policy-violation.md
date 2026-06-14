# Instance-aware Policy Violation Evidence

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 目标

把 InstanceLock 中冻结的运行边界纳入 Runtime policy validation，使权限、Adapter、Target Path、Secret Profile 不只在控制面展示，也能在运行时产生可审计的 violation evidence。

该能力服务于目标系统中的 Policy、Evidence、Governance / Audit 链路：

```text
Package -> Instance -> Runtime -> Run -> Evidence -> Governance / Audit
```

## 已落地能力

- `recordCommandEvidence()` 支持 `targetPath` 和 `secretProfileId`。
- `recordAdapterInvocation()` 支持 `targetPath` 和 `secretProfileId`。
- CLI 新增 `--target-path` 和 `--secret-profile-id`，用于 command evidence 和 adapter invocation。
- Workbench API 支持 `target_path` 和 `secret_profile_id`。
- Runtime 在 Package policy 通过后继续校验 InstanceLock 边界。
- Instance permission 不匹配时阻断 action。
- Adapter binding 不匹配时阻断 action。
- Target path 不在 Instance target paths 内时阻断 action。
- Target path 越出 workspace 时阻断 action，并写入结构化 violation。
- Secret profile required 且 action 未声明匹配 profile 时阻断 action。
- Violation 会写入 `policy_violation` evidence。
- Violation 会写入 `action.blocked`、`evidence.created` 和 `run.blocked` 事件。
- Workbench Governance / Audit 面板新增 `Instance Policy Violations` 汇总卡片。

## 运行时语义

Package policy 仍然是能力策略入口。Instance-aware boundary 是第二层运行边界：

```text
Package policy allow
-> Instance permission / adapter / target / secret validation
-> command.completed 或 adapter.invocation.completed
```

如果 Instance 边界失败：

```text
policy.evaluated
-> action.blocked
-> policy_violation evidence
-> evidence.created
-> run.blocked
```

不会生成 `command.completed` 或 `adapter.invocation.completed`。

## Evidence 结构

`policy_violation` evidence 的 payload 包含：

- `reason`
- `policy_decision_id`
- `boundary.instance_id`
- `boundary.instance_hash`
- `boundary.capability`
- `boundary.adapter_id`
- `boundary.operation`
- `boundary.target_path`
- `boundary.secret_profile_id`
- `boundary.violations[]`

常见 violation reason：

- `instance_permission_missing`
- `instance_permission_denied`
- `instance_adapter_not_bound`
- `instance_adapter_operation_not_allowed`
- `instance_target_path_out_of_scope`
- `instance_target_path_outside_workspace`
- `instance_secret_profile_required`

## 验证

本轮新增和更新的测试覆盖：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "instance.*policy|mcp read_resource paths outside|recordAdapterInvocation records governed|adapter invoke CLI records|recordCommandEvidence records a policy"
node --test test\workbench.test.mjs --test-name-pattern "governance audit surfaces|serves the app shell|snapshot summarizes"
```

验证点：

- command target path 超出 Instance target scope 时写入 `policy_violation` evidence。
- adapter 不在 Instance adapter bindings 中时写入 `policy_violation` evidence。
- mcp read_resource 的越界 path 由 Instance boundary 提前阻断。
- CLI `--target-path` 能触发 Instance-aware validation。
- Workbench Governance / Audit 汇总 `policy_violations[]`。
- Workbench 前端包含 `Instance Policy Violations` 卡片。

## 后续延伸

- 在 Contract Editor 中补齐 policy editor。
- 将 violation evidence 与 Evidence Detail、Trace Graph、Audit Report 建立跳转。
- 为 secret profile 增加外部签名与租户级校验。
- 增加按 Instance / capability / adapter 的治理筛选视图。
