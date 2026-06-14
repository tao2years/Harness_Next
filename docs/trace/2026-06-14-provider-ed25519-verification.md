# Provider Ed25519 真实验签

更新时间：2026-06-14 22:38:36 +08:00

本轮目标是把 remote anchor receipt 的信任从“provider 登记与字段匹配”推进到“可以用 trust bundle 中的公钥材料复核真实签名”。这让 Governance Audit 不只知道 receipt 来自哪个登记 provider，也能判断 receipt 是否被对应 provider 的私钥签过。

## 已完成能力

- 新增 `ed25519-remote-receipt` 签名算法。
- `anchor-providers.json` 中的 provider trust record 保存规范化后的 public key。
- public key 对外展示仍以 `public_key_hash` 为主，避免在摘要视图里重复暴露完整 key。
- CLI `trust provider-add --public-key` 支持 PEM 公钥，修复 PEM 以 `-----BEGIN` 开头时被误判为缺失参数的问题。
- remote receipt signature 支持：
  - `algorithm`
  - `signer`
  - `key_id`
  - `payload_hash`
  - `signature_value`
  - `signature_hash`
  - `signed_at`
- `verifyAnchorAuditRecord()` 支持用 trust bundle 中的 public key 验证 Ed25519 签名。
- Governance Audit 的 anchor 摘要新增 `signature_verification_status`。
- Governance Audit coverage 新增：
  - `registry_anchor_receipt_cryptographic_count`
  - `report_anchor_receipt_cryptographic_count`
- Workbench remote receipt 摘要展示 `key_id` 与签名摘要。
- remote receipt 的 `response_hash` 计算排除 `receipt_hash` 和 `signature` 字段，避免循环哈希，使远端 provider 能够按同一规则预先计算 receipt hash 并签名。

## 验证语义

`sha256-remote-receipt` 仍保留为确定性摘要签名，用于本地模拟 provider 和既有测试链路。

`ed25519-remote-receipt` 是真实公钥验签链路：

1. 远端 provider 收到 anchor payload。
2. 远端 provider 生成 receipt body。
3. 远端 provider 计算 receipt hash。
4. 远端 provider 用私钥签名 receipt hash。
5. Harness 生成同一 receipt hash。
6. Harness 从 trust bundle 找到匹配 endpoint、signer、algorithm 的 provider。
7. Harness 用 provider public key 验证 signature value。
8. 验签通过时，Audit 输出 `signature_verification_status = verified`。
9. 验签失败时，Audit 输出 `registry_anchor_receipt_invalid` 或 `report_anchor_receipt_invalid` finding。

## 已通过验证

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check scripts/harness-next.mjs
node --test test/package-registry.test.mjs --test-name-pattern "remote|ed25519|provider"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

覆盖点：

- Ed25519 keypair 生成。
- provider public key 注册。
- 远端 provider 计算 receipt hash。
- 远端 provider 使用 private key 签名 receipt hash。
- Harness 使用 trust bundle public key 验签。
- Audit coverage 记录 cryptographic receipt count。
- 篡改 signature value 后 Audit 产生 receipt invalid finding。
- PEM public key 可通过 CLI 参数解析。

## 后续优先级

1. 支持 key rotation：同一 provider 多 key、key 生效窗口、旧 key 留存验证。
2. 支持证书链或 JWK trust material。
3. 增加 receipt 在线重新验证入口。
4. 增加透明日志 inclusion proof。
5. 将远端 Git / CI provider 和长会话 MCP provider 纳入同一 provider identity 模型。
