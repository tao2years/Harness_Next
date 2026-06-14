# Provider JWKS Refresh Findings

## 目标

远程 JWKS 拉取、刷新和 pinning 已经可用后，失败本身也必须进入治理事实链。本轮把 JWKS refresh attempt 写入 hash-chained ledger，并让 Governance Audit Report 对 missing kid、pin mismatch、HTTP / JSON / fetch failure 生成 finding。

这块能力属于可信治理主线：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 本轮完成

- 新增 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
- `trust provider-add --public-key-jwks-url` 每次远程 JWKS 尝试都会写入 refresh ledger。
- 成功刷新记录：
  - `provider_id`
  - `key_id`
  - `public_key_hash`
  - `public_key_source`
- 失败刷新记录：
  - `provider_id`
  - `key_id`
  - `reason`
  - `detail`
  - 脱敏后的 `public_key_source`
- 完整 JWKS URL 不进入 ledger，query token 不落盘。
- Governance Audit Report 新增 `anchor_provider_key_refreshes`。
- Governance Audit coverage 新增：
  - `anchor_provider_key_refresh_count`
  - `anchor_provider_key_refresh_success_count`
  - `anchor_provider_key_refresh_failed_count`
- Governance Audit finding 新增：
  - `jwks_missing_kid`
  - `jwks_pin_mismatch`
  - `jwks_http_error`
  - `jwks_invalid_response`
  - `jwks_fetch_failed`
  - `jwks_refresh_failed`
- refresh ledger 自身 hash chain 失效时生成 `anchor_provider_key_refresh_log_invalid`。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS|missing kid"
```

端到端断言覆盖：

- remote JWKS 成功刷新写入 success event。
- pin mismatch 写入 failed event，并进入 Governance Audit finding。
- missing kid 写入 failed event，并进入 Governance Audit finding。
- refresh ledger 的 event log status 为 `valid`。
- 带 query token 的 JWKS URL 不会进入 refresh ledger。
- Audit coverage 能统计 refresh 总数、成功数和失败数。

## 后续缺口

1. JWKS stale cache / refresh failure recovery policy。
2. pin policy 与团队规则集联动。
3. Workbench Provider 管理视图。
4. X.509 证书链验证。
5. Receipt 在线重新验证入口。
6. 透明日志 inclusion proof。
