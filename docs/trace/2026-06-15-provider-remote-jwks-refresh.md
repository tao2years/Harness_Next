# Provider Remote JWKS Refresh

## 目标

把 Provider Trust Bundle 从本地 JWK / JWKS 输入推进到远程 JWKS URL 拉取与刷新。安全管理员可以通过远程 JWKS 端点注册或刷新 provider key，Runtime 选择对应 `kid` 后把单把 canonical JWK 写入 key ring，用于 Ed25519 remote receipt 验签。

这块能力属于可信治理主线：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 本轮完成

- CLI 新增 `trust provider-add --public-key-jwks-url <url>`。
- Runtime 新增远程 JWKS 拉取：
  - 支持 `http` 与 `https`。
  - 请求 `Accept: application/json`。
  - 拉取超时为 10 秒。
  - 校验 HTTP status。
  - 校验响应体必须是包含 `keys[]` 的 JWKS JSON。
- Runtime 按 `key_id / kid` 从 JWKS 中选择单把 JWK。
- key ring 仍只保存选中的 canonical JWK，不保存完整 JWKS。
- key record 新增 `public_key_source`：
  - `kind: remote_jwks`
  - `endpoint_origin`
  - `endpoint_hash`
  - `key_count`
  - `selected_kid`
  - `fetched_at`
- `public_key_source` 摘要进入 provider trust bundle summary。
- 再次执行同一 provider/key 的 `trust provider-add --public-key-jwks-url` 会重新拉取 JWKS 并刷新 key material。
- 治理文件不保存完整 JWKS URL，避免 query token 落盘。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "remote JWKS|JWK|ed25519"
```

端到端断言覆盖：

- CLI 能解析 `--public-key-jwks-url`。
- Runtime 能从远程 JWKS 端点拉取 key。
- 同一 `kid` 的 key material 能通过再次 `provider-add` 刷新。
- 刷新后的 key 能验证新的 Ed25519 remote receipt。
- trust bundle 内存在 `remote_jwks` source metadata。
- 带 query token 的 JWKS URL 不会原样写入 `.harness/governance/anchor-providers.json`。
- Audit coverage 中 verified、cryptographic、trusted receipt count 均为 1。

## 后续缺口

1. JWKS pinning 策略。
2. JWKS missing kid finding。
3. JWKS stale cache / refresh failure finding。
4. X.509 证书链验证。
5. Receipt 在线重新验证入口。
6. 透明日志 inclusion proof。
