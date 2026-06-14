# Receipt 在线重验与透明日志 Inclusion Proof

更新时间：2026-06-15 05:32:38 +08:00

## 目标

把已经落盘的 registry / governance report 远端 anchor receipt，从“本地审计时重算 receipt hash 与签名”推进到“可向远端 append-only provider 在线重新取回 receipt，并校验透明日志 inclusion proof”的治理闭环。

该能力服务完整目标系统中的事实链：

```text
Package / Report Anchor -> Remote Receipt -> Online Verification -> Inclusion Proof -> Audit Finding -> Workbench Governance
```

## 已落地能力

- Runtime 新增 `verifyRemoteAnchorReceipt()`。
- CLI 新增 `audit verify-receipt`。
- Workbench 新增 `POST /api/audit/receipt/verify`。
- Workbench Governance Audit 视图新增 `Receipt Online Verification` 卡片和在线重验表单。
- 支持 anchor kind：`registry_audit_log`、`governance_audit_report`。
- 支持显式 anchor id 与 `latest`。
- Runtime 会从本地 anchor 读取已有 `remote_receipt`，再向 provider 查询当前 receipt。
- 查询 URL 自动携带 `receipt_id`、`anchor_id`、`anchor_hash`。
- Runtime 比对远端返回 receipt 与本地保存 receipt 的 id、anchor、hash 与 signature 摘要。
- Runtime 复用现有 provider trust 验签链路重新验证远端 receipt。
- Runtime 校验透明日志 inclusion proof。
- 新增事件账本 `.harness/governance/anchor-receipt-verifications.jsonl`。
- Governance Audit Report 新增 `anchor_receipt_verifications`。
- Governance Audit coverage 新增 online verification 与 inclusion proof 计数。
- 在线重验失败会生成 `anchor_receipt_online_verification_failed` finding。
- verification ledger hash chain 损坏会生成 `anchor_receipt_verification_log_invalid` critical finding。

## Inclusion Proof 契约

当前 Runtime 支持最小透明日志 proof 结构：

```json
{
  "tree_size": 1,
  "leaf_index": 0,
  "leaf_hash": "<sha256({ receipt_hash })>",
  "root_hash": "<merkle-root>",
  "audit_path": [
    { "position": "left", "hash": "<sibling-hash>" },
    { "position": "right", "hash": "<sibling-hash>" }
  ]
}
```

校验规则：

- leaf hash 必须等于 `sha256({ receipt_hash })`。
- audit path 只能包含 `left` 或 `right` sibling。
- Runtime 按 audit path 重算 root hash。
- 重算 root hash 必须等于 proof 中的 `root_hash`。
- `leaf_index` 必须小于 `tree_size`。
- proof 摘要写入 verification event，但不保存 provider 原始响应。

## 脱敏边界

Runtime 不持久化完整 verification URL，也不保存 query token。

verification event 只保存：

- `endpoint_origin`
- `endpoint_path`
- `endpoint_hash`

provider 返回的完整 response 不落盘。Audit / Workbench 只读取 receipt 摘要、proof 摘要、失败原因和 event hash。

## CLI

```text
node scripts/harness-next.mjs audit verify-receipt --root <repo-root> --anchor-kind registry_audit_log --anchor-id latest --provider-url https://provider.example/receipts --actor auditor
```

`codeagentcli` 插件入口仍通过当前仓库插件命令调度到同一个 Runtime CLI。

## Workbench

Workbench Governance Audit 面板新增在线重验入口：

- 输入 anchor kind。
- 输入 anchor id，默认 `latest`。
- 输入 provider verification URL。
- 提交后调用 `/api/audit/receipt/verify`。
- 成功后刷新 snapshot，展示最近 verification event、在线重验状态、inclusion proof 状态和 endpoint 脱敏摘要。

## 测试覆盖

新增与更新测试：

- `test/package-registry.test.mjs`
  - 在线重验成功并校验 inclusion proof。
  - inclusion proof root mismatch 生成失败状态与 audit finding。
  - verification ledger 不泄露 publish / verify URL token。
- `test/codeagentcli.test.mjs`
  - `audit verify-receipt` 参数解析。
- `test/workbench.test.mjs`
  - Workbench app shell 暴露 API 和表单入口。
  - snapshot 暴露 online verification coverage 默认值。

## 验证记录

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "online verify|inclusion proof"
node --test test/workbench.test.mjs --test-name-pattern "app shell|governance audit"
npm test
```

## 后续重点

1. Trace 图谱接入 receipt online verification、provider trust、X.509、pin policy 和 refresh recovery 事实节点。
2. Evolution 从连续 receipt verification failure、provider trust failure 和 inclusion proof failure 中生成治理候选。
3. Provider identity 继续扩展到远端 Git、CI 和长会话 MCP provider。
