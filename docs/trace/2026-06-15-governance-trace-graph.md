# Governance Trace Graph

更新时间：2026-06-15 05:50:45 +08:00

## 目标

把 Provider Trust、Receipt 在线重验、X.509、Pin Policy、Provider Refresh / Recovery 和 Audit Finding 从列表式治理视图推进到可导航图谱事实链。

这次能力对应完整系统中的控制平面关系：

```text
Governance Control Plane
-> Provider
-> Provider Key
-> Pin Policy / X.509 / Refresh / Recovery
-> Receipt Online Verification
-> Audit Finding
```

## 已落地能力

- Workbench snapshot 新增 `governance` 图谱。
- 原有 run 级 Trace 图谱保持不变，仍按 run 展示 event、evidence、trace、trace record、recovery execution 和 recovery action。
- 新增治理图谱节点类型：
  - `governance`
  - `provider`
  - `provider_key`
  - `receipt_verification`
  - `x509_verification`
  - `pin_policy`
  - `provider_refresh`
  - `provider_recovery`
  - `audit_finding`
- 新增治理图谱边关系：
  - `governs_provider`
  - `provider_key`
  - `online_receipt_verification`
  - `x509_verification`
  - `pin_policy`
  - `provider_key_refresh`
  - `provider_refresh_recovery`
  - `audit_finding`
- Workbench Trace 图谱过滤器新增治理节点类型开关。
- 治理图谱节点可进入右侧 Trace 图谱节点详情，展示 ref、type、status 和 summary。
- 治理图谱不会调用 run 级 evidence / trace / event detail API，避免把全局治理事实错误归属到单个 run。

## 数据来源

治理图谱从 Workbench 已有 governance snapshot 汇总生成：

- `anchor_providers`
- `anchor_receipt_verifications`
- `provider_x509_verifications`
- `provider_jwks_pin_policies`
- `provider_key_refreshes`
- `provider_key_refresh_recoveries`
- `latest_report.findings`

图谱只使用脱敏摘要字段，不读取 provider 原始响应、JWKS query token、receipt verification URL query 或 raw trace body。

## 测试覆盖

- `workbench snapshot surfaces provider trust and key refresh governance`
  - 验证 `governance` 图谱存在。
  - 验证 provider、provider_key、pin_policy、provider_refresh、provider_recovery 节点。
  - 验证 `governs_provider`、`pin_policy`、`provider_refresh_recovery` 边。
- `workbench governance trace graph includes receipt online verification facts`
  - 通过真实 Package Registry audit anchor 和 `audit verify-receipt` 生成 receipt online verification。
  - 验证 `receipt_verification` 节点。
  - 验证 `online_receipt_verification` 边。
  - 验证 publish / verify URL token 不进入 snapshot 或 verification ledger。
- `workbench server serves the app shell and snapshot api`
  - 验证前端脚本包含 `receipt_verification`、`provider_recovery`、`audit_finding` 等新增节点类型。

## 验证记录

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "receipt online verification|provider trust|app shell|trace graph"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, governance/provider/receipt_verification/provider_recovery/audit_finding Trace filters visible
```

## 后续重点

1. Evolution 从连续 receipt verification failure、provider trust failure、pin mismatch 和 inclusion proof failure 中生成治理候选。
2. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
3. Context 聚焦 Trace Graph 与历史 Governance Audit Report 对比继续深化。
