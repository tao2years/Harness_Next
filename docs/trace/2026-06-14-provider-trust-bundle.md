# Provider Trust Bundle

日期：2026-06-14

## 目标

把 remote anchor receipt 从“内容完整性可验证”推进到“来源身份可治理”。

上一层能力已经能证明：

1. anchor 文件没有漂移。
2. remote receipt 的 `anchor_hash` 指向本地 anchor。
3. remote receipt 的 `receipt_hash` 没有漂移。
4. receipt signature 的 payload 摘要可复算。

本轮补齐的是可信根：Runtime 不再只判断 receipt 是否自洽，还会判断 receipt 的 provider origin、signer 和 algorithm 是否登记在项目治理可信清单里。

## 持久化位置

用户项目内新增治理可信配置：

```text
.harness/governance/anchor-providers.json
```

文件结构：

```json
{
  "schema_version": 1,
  "updated_at": "2026-06-14T00:00:00.000Z",
  "updated_by": "security-admin",
  "providers": [
    {
      "schema_version": 1,
      "provider_id": "local-remote-anchor",
      "endpoint_origin": "http://127.0.0.1:9000",
      "endpoint_hash": "<sha256>",
      "signer": "remote-anchor-provider",
      "algorithms": ["sha256-remote-receipt"],
      "status": "trusted",
      "key_id": "local-test-key",
      "public_key_hash": "<sha256>",
      "valid_from": "2026-06-14T00:00:00.000Z",
      "valid_until": null,
      "updated_by": "security-admin",
      "updated_at": "2026-06-14T00:00:00.000Z"
    }
  ]
}
```

当前实现保留 `key_id` 和 `public_key_hash`，为后续真实公钥签名、证书链和 key rotation 留出稳定字段。

## CLI

新增命令：

```text
node scripts/harness-next.mjs trust provider-add \
  --root <repo> \
  --provider-id <provider-id> \
  --endpoint-origin <origin-or-url> \
  --signer remote-anchor-provider \
  --algorithm sha256-remote-receipt \
  --key-id <key-id> \
  --public-key <public-key-material> \
  --actor security-admin
```

说明：

1. `--endpoint-origin` 可传完整 URL，Runtime 会规范化为 origin。
2. `--algorithm` 默认是 `sha256-remote-receipt`。
3. `--status` 默认是 `trusted`，也支持 `untrusted` 和 `disabled`。
4. `--valid-from`、`--valid-until` 可用于可信窗口。

## Runtime 评估

`generateGovernanceAuditReport()` 会读取 trust bundle，并在采集 registry anchor 与 report anchor 时为每条 remote receipt 计算：

```text
remote_receipt.provider_trust.status
remote_receipt.provider_trust.reason
remote_receipt.provider_trust.provider_id
remote_receipt.provider_trust.endpoint_origin
remote_receipt.provider_trust.signer
remote_receipt.provider_trust.algorithm
remote_receipt.provider_trust.key_id
remote_receipt.provider_trust.public_key_hash
```

匹配条件：

1. `endpoint_origin` 与 receipt 的 `endpoint_origin` 一致。
2. `signer` 与 receipt signature 的 `signer` 一致。
3. `algorithms[]` 包含 receipt signature 的 `algorithm`。
4. provider 状态是 `trusted`。
5. 当前时间位于 `valid_from` / `valid_until` 可信窗口内。

未匹配或过期时，receipt 的哈希验证仍可独立通过，但 provider trust 会进入 `untrusted`。

## Governance Audit Finding

新增 finding：

```text
registry_anchor_provider_untrusted
report_anchor_provider_untrusted
```

这两个 finding 是 warning。

语义分层：

1. `registry_anchor_receipt_invalid` / `report_anchor_receipt_invalid` 表示 receipt 内容或签名摘要失败。
2. `registry_anchor_provider_untrusted` / `report_anchor_provider_untrusted` 表示 receipt 内容自洽，但 provider 身份没有进入项目可信根。

## Coverage

Governance Audit Report coverage 新增：

```text
registry_anchor_receipt_trusted_count
registry_anchor_receipt_untrusted_count
report_anchor_receipt_trusted_count
report_anchor_receipt_untrusted_count
```

原有 verified / failed / unsupported 计数继续保留。verified 表示 receipt 内容完整性通过；trusted 表示 provider 身份进入可信根。

## Workbench

Workbench Governance Audit Report 卡片和详情页新增：

```text
receipt verified registry/report <registry>/<report> · trusted <registry>/<report> · untrusted <n> · failed <n>
```

remote receipt 行会展示：

```text
trust trusted (provider_trusted)
trust untrusted (provider_not_registered)
```

## 验证

扩展测试：

```text
test/package-registry.test.mjs
- package registry audit anchors can publish remote append-only receipts
  - 未登记 provider 时生成 registry_anchor_provider_untrusted
  - 登记 provider 后 trusted count 为 1
  - trust bundle 写入 .harness/governance/anchor-providers.json
  - receipt 篡改仍会生成 registry_anchor_receipt_invalid

test/codeagentcli.test.mjs
- parseCliArgs dispatches supported harness commands
  - trust provider-add 参数解析

test/workbench.test.mjs
- Workbench 回归 Governance Audit Report 入口、report anchor、snapshot 和详情页
```

已验证：

```text
node --test test/package-registry.test.mjs
node --test test/codeagentcli.test.mjs
node --test test/workbench.test.mjs
```

## 当前边界

1. 当前 provider signature 仍是确定性 `sha256-remote-receipt` 摘要验证。
2. trust bundle 已形成项目可信根，但还不是完整的公钥签名验签器。
3. 下一层应补真实公钥 / 证书链验签、key rotation、透明日志 inclusion proof、receipt 在线重新验证入口和 Governance Console 的 provider 管理视图。
