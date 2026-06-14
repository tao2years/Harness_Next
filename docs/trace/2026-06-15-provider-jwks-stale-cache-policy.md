# Provider JWKS Stale Cache Policy

## 目标

远程 JWKS key material 已经可以拉取、刷新、pinning，并且失败会进入治理事实链。本轮补齐 refresh freshness 的首层审计策略：每个 remote JWKS key source 持久化最大缓存时间和过期时间，Governance Audit Report 在 key 超过 `stale_after` 后生成 `jwks_cache_stale` finding。

这块能力属于可信治理主线：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 本轮完成

- CLI 新增 `--public-key-jwks-max-age-days <days>`。
- `trust provider-add --public-key-jwks-url` 会把 `max_age_days` 写入 `public_key_source`。
- Runtime 根据 `fetched_at + max_age_days` 计算 `stale_after`。
- `public_key_source` summary 新增：
  - `max_age_days`
  - `stale_after`
- Governance Audit Report 会扫描 remote JWKS key source。
- 当前时间超过 `stale_after` 时，生成 `jwks_cache_stale` finding。
- Governance Audit coverage 新增 `anchor_provider_remote_jwks_stale_key_count`。

## 边界

- 本轮实现的是审计级 stale cache policy。
- stale key 不会自动禁用，也不会自动触发网络刷新。
- 自动刷新、失败重试、恢复动作、审批策略和 Workbench 操作入口仍在后续能力内。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS|stale"
```

端到端断言覆盖：

- CLI 能解析 `--public-key-jwks-max-age-days`。
- remote JWKS source 写入 `max_age_days` 和 `stale_after`。
- 过期 remote JWKS key 会进入 `jwks_cache_stale` finding。
- Audit coverage 能统计 stale remote JWKS key 数。
- stale cache finding 使 audit status 进入 `warn`。

## 后续缺口

1. stale cache 自动刷新策略。
2. refresh failure recovery policy。
3. pin policy 与团队规则集联动。
4. Workbench Provider 管理视图。
5. X.509 证书链验证。
6. Receipt 在线重新验证入口。
7. 透明日志 inclusion proof。
