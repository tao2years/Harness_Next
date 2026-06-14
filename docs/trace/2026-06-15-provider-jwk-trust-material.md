# Provider JWK Trust Material

## 目标

把 Provider Trust Bundle 的公钥材料从 PEM 扩展到 JWK / JWKS 输入，使 remote anchor receipt 的 Ed25519 验签可以使用组织常见的 JSON key material。

这块能力继续服务于控制链路中的可信治理层：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 本轮完成

- `trust provider-add --public-key` 继续兼容 PEM。
- CLI 新增 `--public-key-jwk`。
- CLI 新增 `--public-key-jwks`。
- Runtime `normalizePublicKeyMaterial()` 支持 JWK JSON。
- Runtime `normalizePublicKeyMaterial()` 支持 JWKS JSON：
  - 如果传入 `key_id`，按 JWKS 内的 `kid` 选择对应 key。
  - 如果没有传入 `key_id`，选择 JWKS 中第一把 key。
  - 持久化时保存被选中的单把 canonical JWK，而不是保存完整 JWKS。
- Ed25519 receipt 验签时，Runtime 能从 canonical JWK 创建 public key。
- PEM 与 JWK 的 `public_key_hash` 都基于规范化后的 key material 计算。

## 边界

- 当前支持的真实验签算法仍是 `ed25519-remote-receipt`。
- JWKS 作为输入源使用，key ring 内仍以单 key record 管理。
- JWKS 远程 URL 拉取、缓存、刷新、kid 轮换发现和 pinning 策略尚未接入。
- X.509 证书链验证尚未接入。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "JWK|ed25519"
```

端到端断言覆盖：

- CLI 能解析 `--public-key-jwk`。
- Ed25519 public key JWK 可以写入 trust bundle。
- trust bundle 内保存 canonical JWK。
- remote receipt 使用对应 private key 签名后，Governance Audit 能通过 JWK public key 完成验签。
- Audit coverage 中 verified、cryptographic、trusted receipt count 均为 1。

## 后续缺口

1. 远程 JWKS URL 拉取、缓存和刷新。
2. JWKS kid 轮换发现与 missing key finding。
3. X.509 证书链验证。
4. Receipt 在线重新验证入口。
5. 透明日志 inclusion proof。
