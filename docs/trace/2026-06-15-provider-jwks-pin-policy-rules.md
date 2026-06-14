# Provider JWKS Pin Policy Rules

更新时间：2026-06-15
分支：`wt/runtime-kernel-dev`

## 目标

本轮把 remote JWKS pin 从一次性 CLI 参数提升为团队安全规则。

核心变化：

- `public_key_source.pin_hash` 是 key source 事实。
- `provider-jwks-pin-policy.json` 是团队安全规则。
- Runtime 在 provider-add 和 stale refresh 时都会解析当前规则。
- Workbench 和 Governance Audit 能看到规则快照、变更账本和 key source 引用的 rule hash。

## 文件与事实链

规则文件：

```text
.harness/rules/security/provider-jwks-pin-policy.json
.harness/rules/security/provider-jwks-pin-policy.md
```

治理账本：

```text
.harness/governance/anchor-provider-jwks-pin-policies.jsonl
```

trust source 新增：

```text
public_key_source.pin_policy_ref
```

该字段只包含：

- `policy_id`
- `rule_id`
- `rule_hash`
- `enforcement`
- `status`

不包含 JWKS URL query。

## Runtime

新增入口：

```text
upsertProviderJwksPinPolicy({
  root,
  providerId,
  keyId,
  endpointOrigin,
  publicKeyPinHash,
  status,
  reason,
  actor
})
```

provider-add 行为：

1. 读取团队 pin policy。
2. 按 provider、key、endpoint 解析规则。
3. 如果调用者未传 `--public-key-pin-sha256`，使用规则中的 pin hash。
4. 如果调用者传入的 pin 与规则不一致，写入 `jwks_pin_policy_mismatch` 失败事实并拒绝。
5. 如果 JWKS key material 与 effective pin 不一致，写入 `jwks_pin_mismatch`。
6. 成功时 trust source 保存 `pin_hash` 和 `pin_policy_ref`。

stale refresh 行为：

1. 重新解析当前团队 pin policy。
2. 使用当前 effective pin 校验远程 JWKS。
3. 如果旧 source pin 与当前团队规则冲突，拒绝刷新并写入失败事实。

## CLI

新增命令：

```text
node scripts/harness-next.mjs trust pin-policy \
  --root <repo> \
  --provider-id <provider> \
  --key-id <key> \
  --endpoint-origin <origin> \
  --public-key-pin-sha256 <hash> \
  --reason <reason> \
  --actor <actor>
```

`trust provider-add --public-key-jwks-url` 可以不再传 `--public-key-pin-sha256`，由团队规则提供 effective pin。

## Governance Audit

Governance Audit Report 新增：

```text
anchor_provider_jwks_pin_policies
```

coverage 新增：

```text
anchor_provider_jwks_pin_policy_rule_count
anchor_provider_jwks_pin_policy_active_rule_count
anchor_provider_jwks_pin_policy_disabled_rule_count
anchor_provider_jwks_pin_policy_change_count
anchor_provider_jwks_pin_policy_protected_key_count
```

finding 更新：

- `jwks_pin_policy_mismatch` 按 critical 处理。
- pin policy ledger 损坏生成 `anchor_provider_jwks_pin_policy_log_invalid`。

## Workbench

Provider 管理区新增 `Provider Pin Policy` 卡片。

展示内容：

- policy path。
- rule 总数、active 数、disabled 数。
- policy change ledger 状态。
- 每条规则的 provider、key、endpoint、pin hash、rule hash。
- 最近规则变更。
- 保存 pin policy 的表单入口。

Provider key 和 refresh 行会同时展示：

- source pin hash。
- policy rule hash。

## 验证

已覆盖：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "pin policy|remote JWKS"
node --test test/workbench.test.mjs --test-name-pattern "provider trust|app shell"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider Pin Policy / Provider 管理 / 治理审计可见
```

端到端断言：

- `trust pin-policy` 写入团队安全规则和变更账本。
- provider-add 未显式传 pin 时使用团队规则。
- 显式 wrong pin 被 `jwks_pin_policy_mismatch` 拒绝。
- policy mismatch 在发起 JWKS 网络请求前阻断。
- trust source 保存 `pin_policy_ref.rule_hash`。
- Governance Audit 和 Workbench snapshot 暴露 pin policy 规则和变更计数。
- JWKS URL query token 不进入 trust bundle、policy、policy ledger、refresh ledger 或 snapshot。

## 后续

1. X.509 证书链验证。
2. Receipt 在线重新验证入口与透明日志 inclusion proof。
3. Trace 图谱接入 pin policy rule 与 provider refresh recovery 链路。
4. Evolution 从连续 pin mismatch 中生成安全规则候选。
