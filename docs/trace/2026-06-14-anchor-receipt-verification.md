# Anchor Receipt Verification

日期：2026-06-14

## 目标

把 remote anchor receipt 从“可展示的远端回执字段”推进为“可被 Governance Audit Report 验证的治理事实”。

这一步解决的问题是：远端 provider 返回 receipt 之后，Harness 不能只相信字段存在，而要能验证 receipt 与本地 anchor 是否一致、receipt 自身 hash 是否一致、签名摘要是否属于当前支持的可验证算法，并把失败转成审计 finding。

## Runtime 变化

`generateGovernanceAuditReport()` 现在会额外采集：

```text
registry.anchors[]
report_anchors.anchors[]
```

每个 anchor 都带：

```text
verification.status
verification.remote_receipt_status
verification.failures[]
remote_receipt.verification_status
remote_receipt.verification_failures[]
```

当前验证项：

1. 重算 anchor hash。
2. 校验 remote receipt 的 `anchor_hash` 与 anchor 一致。
3. 重算 remote receipt 的 `receipt_hash`。
4. 校验 receipt signature 的 `payload_hash`。
5. 校验当前支持的 `sha256-remote-receipt` 签名摘要。

未知签名算法不会被当作已验证，会进入 `unsupported` 状态。

## Governance Audit Finding

新增 finding：

```text
registry_anchor_receipt_invalid
registry_anchor_signature_unsupported
report_anchor_receipt_invalid
report_anchor_signature_unsupported
```

其中 invalid 是 error，unsupported 是 warning。

## Coverage

Governance Audit Report coverage 新增：

```text
registry_anchor_receipt_verified_count
registry_anchor_receipt_failed_count
registry_anchor_receipt_unsupported_count
report_anchor_count
report_anchor_receipt_verified_count
report_anchor_receipt_failed_count
report_anchor_receipt_unsupported_count
```

## Workbench

Workbench 的 Governance Audit Report 卡片和详情新增 receipt 验证计数：

```text
receipt verified registry/report <registry>/<report> · failed <n>
```

报告详情同时展示 unsupported 计数。

## 验证

新增和扩展测试：

```text
test/package-registry.test.mjs
- package registry audit anchors can publish remote append-only receipts
  - verified receipt coverage 为 1
  - receipt 被篡改后产生 registry_anchor_receipt_invalid finding

test/workbench.test.mjs
- workbench anchors governance audit report hashes with an append-only chain
  - report anchor receipt verified count 为 2
  - 发布前审查可看到 latest anchor 的 remote receipt
  - Workbench shell 包含 receipt verified registry/report 展示逻辑
```

已验证：

```text
node --test test\package-registry.test.mjs --test-name-pattern "remote append-only|registry event ledger"
node --test test\workbench.test.mjs --test-name-pattern "report hashes|app shell"
git diff --check
```

## 当前边界

- 当前支持确定性的 `sha256-remote-receipt` 验证。
- provider trust bundle 已在 `docs/trace/2026-06-14-provider-trust-bundle.md` 中落地首层可信根。
- 尚未接入真实公钥、证书链、透明日志查询和在线 receipt 重新验证。
- 后续应把 key rotation、透明日志 inclusion proof 和重新验证入口纳入 Governance Console。
