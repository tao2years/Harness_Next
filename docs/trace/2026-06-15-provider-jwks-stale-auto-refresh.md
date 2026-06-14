# Provider JWKS Stale Auto Refresh

## 本轮目标

把 remote JWKS stale cache 从“审计发现”推进到“受控刷新”。当 Governance Audit 发现 remote JWKS key source 超过 `stale_after` 后，安全管理员可以运行 `trust refresh-stale-jwks`，由 Runtime 自动扫描 stale key、刷新 key material、更新 trust bundle，并把每次刷新尝试写入 hash-chained refresh ledger。

## 入口

```text
trust refresh-stale-jwks
  --provider-id <provider_id>
  --key-id <key_id>
  --public-key-jwks-url <optional override url>
  --actor <actor>
```

`provider-id` 和 `key-id` 是可选过滤条件。未传入时会扫描当前 trust bundle 中全部 stale remote JWKS key。

`public-key-jwks-url` 是可选覆盖项。没有覆盖项时，Runtime 使用 `public_key_source.endpoint_origin + endpoint_path` 重建不带 query 的刷新 URL。

## 脱敏边界

新增 source 字段：

```text
public_key_source.endpoint_path
```

它只保存 JWKS path，不保存 query，不保存 token。

治理文件仍不保存完整 JWKS URL：

```text
不保存: http://host/jwks?token=secret-token
保存: endpoint_origin = http://host
保存: endpoint_path = /jwks
保存: endpoint_hash = sha256(protocol, host, pathname)
```

如果历史 source 没有 `endpoint_path`，且命令没有显式传入 `--public-key-jwks-url`，Runtime 不会猜测 URL，而是写入失败 refresh 事实：

```text
jwks_refresh_url_unavailable
```

## Runtime 行为

`refreshStaleAnchorProviderJwks()` 会：

1. 读取 `.harness/governance/anchor-providers.json`。
2. 找出 `public_key_source.kind = remote_jwks` 且 `stale_after < now` 的 key。
3. 使用 source 中的 pin hash 和 max-age 重新拉取 JWKS。
4. 校验 selected JWK hash pin。
5. 更新 key 的 `public_key`、`public_key_hash`、`public_key_source.fetched_at`、`stale_after`。
6. 追加 `.harness/governance/anchor-provider-key-refreshes.jsonl`。
7. 返回 refreshed / failed 摘要。

成功 refresh 事件继续使用：

```text
anchor_provider_key.refresh
status = refreshed
```

失败 refresh 事件继续使用：

```text
anchor_provider_key.refresh
status = failed
```

## Governance Audit

刷新后再次生成 Governance Audit：

- 已刷新的 key 不再产生 `jwks_cache_stale` finding。
- `anchor_provider_remote_jwks_stale_key_count` 回到 0。
- refresh ledger coverage 继续累计成功和失败次数。
- 缺少可刷新 URL 的历史 source 会进入 `jwks_refresh_url_unavailable` finding。

## Workbench

Workbench Provider 管理视图现在能展示：

- remote JWKS `endpoint_path`。
- 自动刷新后的 `fetched_at` 与 `stale_after`。
- 自动刷新写入的 refresh ledger 记录。
- `jwks_refresh_url_unavailable` 失败 reason。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "stale remote JWKS"
node --test test/workbench.test.mjs --test-name-pattern "provider trust|app shell"
```

端到端断言覆盖：

- `trust refresh-stale-jwks` CLI 参数解析。
- stale remote JWKS key 自动刷新成功。
- 刷新后 trust bundle 中 public key material 更新。
- 刷新后 `stale_after` 重新计算。
- 刷新后 Governance Audit 不再产生 stale finding。
- refresh ledger 成功计数增加。
- 历史 source 缺少 endpoint path 时写入 `jwks_refresh_url_unavailable`。
- JWKS URL query token 不进入 trust bundle 或 snapshot。

## 后续主线

1. pin policy 与团队规则集联动。
2. X.509 证书链验证。
3. Receipt 在线重新验证入口与透明日志 inclusion proof。
4. Trace 图谱中的 provider refresh recovery 链路。
