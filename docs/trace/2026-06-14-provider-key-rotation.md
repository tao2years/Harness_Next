# Provider Key Rotation

更新时间：2026-06-14 23:50:14 +08:00

本轮目标是让 Provider Trust Bundle 支持同一个 provider 的多把签名 key。这样 provider 轮换私钥后，新的 receipt 可以使用新 key 验签，历史 receipt 仍然可以用旧 key 验签，避免 key rotation 破坏审计可复核性。

## 已完成能力

- Provider trust record 新增 `keys[]`。
- `trust provider-add` 在同一个 `provider_id` 下再次传入新 `key_id` / `public_key` 时，不再覆盖旧 key，而是追加或更新 key ring。
- Provider 顶层 `key_id`、`public_key_hash`、`public_key` 表示当前 active key。
- Provider 摘要新增 `key_count` 和 key 列表摘要。
- Ed25519 receipt 验签优先使用 `signature.key_id` 查找对应 key。
- 没有 `signature.key_id` 时，仍兼容旧的单 key provider 记录。
- Provider trust 判定新增 key 级状态和有效期判断：
  - `key_status_*`
  - `key_not_yet_valid`
  - `key_expired`
- 历史 key 留存在 trust bundle 中，历史 anchor receipt 可以继续验签。
- 新增测试覆盖：
  - old key 签名的历史 receipt。
  - new key 签名的新 receipt。
  - rotation 后两个 receipt 均可通过 cryptographic verification。
  - Audit 中对应 receipt 的 `provider_trust.key_id` 分别指向 old/new key。

## 数据结构

Provider record 现在保留：

```json
{
  "provider_id": "rotation-provider",
  "key_id": "rotation-new-key",
  "public_key_hash": "sha256...",
  "keys": [
    {
      "key_id": "rotation-old-key",
      "algorithm": "ed25519-remote-receipt",
      "status": "trusted",
      "public_key_hash": "sha256...",
      "valid_from": "...",
      "valid_until": null
    },
    {
      "key_id": "rotation-new-key",
      "algorithm": "ed25519-remote-receipt",
      "status": "trusted",
      "public_key_hash": "sha256...",
      "valid_from": "...",
      "valid_until": null
    }
  ]
}
```

完整 public key 仍保存在本地 trust bundle 中用于验签；摘要视图只展示 hash 和 key metadata。

## 已通过验证

```text
node --check src/runtime/kernel.mjs
node --test test/package-registry.test.mjs --test-name-pattern "ed25519|rotation"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

覆盖点：

- 同一 provider 注册 old key。
- old key 签名 registry audit anchor receipt。
- 同一 provider 注册 new key。
- new key 签名第二个 registry audit anchor receipt。
- trust bundle 保留两把 key。
- Audit 同时验证 old/new 两个 receipt。
- Audit coverage 中 `registry_anchor_receipt_cryptographic_count = 2`。

## 后续优先级

后续增量已关闭 key revocation / suspended 状态治理入口，以及 JWK / JWKS trust material。

仍需继续推进：

1. X.509 证书链验证。
2. Receipt 在线重新验证入口。
3. 透明日志 inclusion proof。
