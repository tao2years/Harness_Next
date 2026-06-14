# Provider JWKS Refresh Failure Recovery Policy

更新时间：2026-06-15
分支：`wt/runtime-kernel-dev`

## 目标

本轮把 remote JWKS refresh failure 从“审计 finding”推进为一等治理能力。

能力边界：

- 失败事实继续来自 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
- 恢复策略事实写入 `.harness/governance/anchor-provider-key-refresh-recoveries.jsonl`。
- 恢复计划写入 `.harness/governance/recovery/provider-key-refresh/`。
- Workbench 通过 Runtime API 生成计划或执行允许的自动动作。
- 完整 JWKS URL 的 query 不进入 trust bundle、refresh ledger、recovery ledger、recovery plan 或 Workbench snapshot。

## 策略分类

Runtime 根据最近一次 provider/key refresh 事件判断 unresolved failure。

同一个 provider/key 后续出现 `refreshed` 事件时，旧失败不再进入新的恢复计划。

| failure reason | recovery action | 自动执行 | 审查要求 |
| --- | --- | --- | --- |
| `jwks_http_error` | `retry_refresh` | 是 | 否 |
| `jwks_fetch_failed` | `retry_refresh` | 是 | 否 |
| `jwks_invalid_response` | `retry_refresh` | 是 | 否 |
| `jwks_refresh_failed` | `retry_refresh` | 是 | 否 |
| `jwks_refresh_url_unavailable` | `repair_refresh_endpoint` | 否 | 是 |
| `jwks_refresh_url_unavailable` + 显式 JWKS URL | `retry_with_explicit_endpoint` | 是 | 否 |
| `jwks_missing_kid` | `rotate_or_rebind_key_id` | 否 | 是 |
| `jwks_pin_mismatch` | `security_review_pin_policy` | 否 | 是 |

`jwks_pin_mismatch` 在 Governance Audit 中按 critical 处理，不允许自动更新 pin。

## Runtime

新增 Runtime 入口：

```text
planAnchorProviderKeyRefreshRecovery({
  root,
  providerId,
  keyId,
  publicKeyJwksUrl,
  execute,
  actor
})
```

行为：

1. 读取 refresh ledger。
2. 按 provider/key 找出最新未解决失败。
3. 生成 recovery actions。
4. 写入 recovery plan。
5. 写入 recovery ledger 的 `planned` 事件。
6. 如果 `execute=true`，只执行 policy 允许的自动动作。
7. 执行后写入 `recovery_execution_complete`、`recovery_execution_partial` 或 `recovery_waiting_for_human`。

不会执行的动作：

- pin mismatch 自动改 pin。
- missing kid 自动换 key id。
- 没有显式 JWKS URL 的 endpoint 修复。

## CLI

新增命令：

```text
node scripts/harness-next.mjs trust recover-jwks-refresh --root <repo>
node scripts/harness-next.mjs trust recover-jwks-refresh --root <repo> --provider-id <provider> --key-id <key>
node scripts/harness-next.mjs trust recover-jwks-refresh --root <repo> --provider-id <provider> --key-id <key> --execute
node scripts/harness-next.mjs trust recover-jwks-refresh --root <repo> --provider-id <provider> --key-id <key> --public-key-jwks-url <url> --execute
```

`--public-key-jwks-url` 可携带一次性 query token 用于拉取，但持久化事实只保留脱敏 endpoint metadata。

## Governance Audit

Governance Audit Report 新增：

```text
anchor_provider_key_refresh_recoveries
```

coverage 新增：

```text
anchor_provider_key_refresh_recovery_count
anchor_provider_key_refresh_recovery_planned_count
anchor_provider_key_refresh_recovery_executed_count
anchor_provider_key_refresh_recovery_waiting_count
anchor_provider_key_refresh_recovery_partial_count
```

新增 finding：

- `anchor_provider_key_refresh_recovery_log_invalid`
- `jwks_refresh_recovery_waiting_for_human`
- `jwks_refresh_recovery_execution_partial`

## Workbench

Provider 管理区新增 `Provider Refresh Recovery` 卡片。

展示内容：

- recovery ledger path 与 hash-chain 状态。
- plan 数、executed 数、waiting 数、partial 数。
- latest plan id、状态、action 数、自动 action 数、人工 action 数。
- 最近 recovery event。
- 表单入口：provider id、key id、JWKS URL、是否执行自动恢复动作。

Workbench 入口：

```text
POST /api/trust/jwks-refresh-recovery
```

该入口调用 Runtime，不直接写事实文件。

## 验证

已覆盖：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "missing kid|stale remote JWKS|remote JWKS"
node --test test/workbench.test.mjs --test-name-pattern "provider trust|app shell"
npm test
codeagentcli plugin validate .
Workbench browser smoke: title=Harness_Next Workbench, Provider Refresh Recovery / Provider 管理 / 治理审计可见
```

## 后续

1. pin policy 与团队规则集联动。
2. X.509 证书链验证。
3. Receipt 在线重新验证入口与透明日志 inclusion proof。
4. Trace 图谱加入 `refresh_failure -> recovery_plan -> recovery_action -> refresh_attempt -> audit_report` 链路。
5. Evolution 从连续 refresh failure 中提取 endpoint reliability 与 pin review 候选。
