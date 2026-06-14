# Remote Anchor Provider

日期：2026-06-14

## 目标

把 registry audit anchor 和 Governance Audit Report anchor 从“只写本地 append-only 文件链”推进到“本地事实链 + 远端 append-only receipt”的双层治理结构。

本地 anchor 仍然是 Harness Runtime 的事实底座；远端 provider 负责接收 anchor payload，并返回 receipt。Runtime 不保存远端原始响应，也不保存可能带 token 的完整 endpoint，只保存可审计摘要。

## Runtime 契约

两个现有入口已支持远端 provider：

```text
anchorRegistryAuditLog({ root, provider, providerUrl, subject, actor })
anchorGovernanceAuditReport({ root, reportId, provider, providerUrl, subject, actor })
```

CLI：

```text
node scripts/harness-next.mjs package audit-anchor --root <repo> --provider remote_append_only_http --provider-url http://127.0.0.1:9000/anchors --subject organization.registry --actor release-bot
node scripts/harness-next.mjs audit anchor-report --root <repo> --report-id latest --provider remote_append_only_http --provider-url http://127.0.0.1:9000/anchors --actor release-bot
```

也可以通过环境变量提供 endpoint：

```text
HARNESS_ANCHOR_PROVIDER_URL=http://127.0.0.1:9000/anchors
```

显式 `--provider-url` 优先于环境变量。

## 远端请求

Runtime 向 provider 发送：

```json
{
  "schema_version": 1,
  "anchor_kind": "registry_audit_log | governance_audit_report",
  "actor": "<actor>",
  "anchor_id": "<anchor-id>",
  "anchor_hash": "<sha256>",
  "previous_anchor_hash": "<sha256|null>",
  "published_at": "<iso-time>",
  "anchor": {}
}
```

provider 应返回 JSON：

```json
{
  "receipt_id": "<provider-receipt-id>",
  "anchor_hash": "<same-anchor-hash>",
  "log_index": 0,
  "committed_at": "<iso-time>",
  "signature": {
    "status": "signed",
    "algorithm": "<provider-algorithm>",
    "signer": "<provider-signer>",
    "payload_hash": "<hash>",
    "signature_hash": "<hash>",
    "signed_at": "<iso-time>"
  }
}
```

如果 provider 返回的 `anchor_hash` 与本地 anchor 不一致，Runtime 会拒绝写入 receipt。

## 本地持久化

Registry audit anchor：

```text
.harness/registry/audit-anchors/{anchor-id}.json
.harness/registry/audit-anchors/latest.json
```

Governance Audit Report anchor：

```text
.harness/reports/governance-audit/anchors/{anchor-id}.json
.harness/reports/governance-audit/anchors/latest.json
.harness/reports/governance-audit/{report-id}.json
.harness/reports/governance-audit/latest.json
```

写回的 `remote_receipt` 摘要包含：

- `provider_kind`
- `endpoint_origin`
- `endpoint_hash`
- `receipt_id`
- `receipt_hash`
- `log_index`
- `committed_at`
- `signature`

不会保存完整 URL、query、token 或远端原始响应。

## Workbench

Workbench report anchor 表单新增 `Provider URL` 字段。

治理审计总览会展示：

- Registry anchor 的 remote receipt。
- Governance Audit Report anchor 的 remote receipt。

审计报告详情会展示：

- report anchor。
- remote receipt id、log index 和 receipt hash。

Workbench snapshot 会暴露：

- `governance.audit.latest_anchor.remote_receipt`
- `governance.audit.latest_report.latest_anchor.remote_receipt`
- `governance.audit.report_anchor_chain[].remote_receipt`

发布前治理审查沿用 latest report anchor；如果 latest anchor 带 remote receipt，`checks.audit_report.latest_anchor.remote_receipt` 会同步出现。

## 验证

新增测试：

```text
test/package-registry.test.mjs
- package registry audit anchors can publish remote append-only receipts

test/workbench.test.mjs
- workbench anchors governance audit report hashes with an append-only chain
```

已验证：

```text
node --test test\package-registry.test.mjs --test-name-pattern "remote append-only|registry event ledger"
node --test test\workbench.test.mjs --test-name-pattern "report hashes|app shell"
```

## 当前边界

- 当前远端 provider 契约为 HTTP append-only receipt，不绑定具体云厂商。
- 当前验证 provider receipt 的 `anchor_hash`，尚未验证 provider 的真实公钥签名。
- 远端透明日志查询、receipt 重新验证、组织级留存策略仍需继续产品化。
