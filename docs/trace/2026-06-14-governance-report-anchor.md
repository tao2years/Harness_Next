# Governance Audit Report Hash 锁定

日期：2026-06-14

## 目标

把 Governance Audit Report 从“带有 `report_hash` 的本地报告文件”推进为“可被 append-only anchor 链锁定的治理事实”。报告生成后，平台可以把 `report_id`、`report_hash`、状态、finding 数量和前序 anchor hash 写入独立 anchor 文件，并形成连续锚点链。

## 新增能力

- Runtime 新增 `anchorGovernanceAuditReport()`。
- CLI 新增：

```powershell
node scripts/harness-next.mjs audit anchor-report --root <repo> --report-id latest --provider local_append_only --actor <actor>
```

- Workbench API 新增：

```text
POST /api/audit/report/anchor
```

- Workbench 治理审计面板新增 `锁定报告 hash` 表单。
- Governance Audit Report 摘要卡片展示最新 report anchor。
- Governance Audit Report Detail 展示最新 report anchor。
- Workbench snapshot 新增：
  - `governance.audit.latest_report.latest_anchor`
  - `governance.audit.latest_report_anchor`
  - `governance.audit.report_anchor_chain`
  - `governance.audit.coverage.report_anchor_count`
- 发布前治理审查新增 report anchor 检查：
  - 最新报告存在但没有 anchor：`audit_report_anchor_missing` warning。
  - 最新报告 anchor 的 `report_hash` 与报告不一致：`audit_report_anchor_mismatch` error。
  - 最新报告已被匹配 anchor 覆盖：审查记录 `checks.audit_report.latest_anchor`，不产生 anchor missing finding。

## 文件结构

```text
.harness/reports/governance-audit/
  {report-id}.json
  latest.json
  anchors/
    {anchor-id}.json
    latest.json
```

## Anchor 结构

`anchors/{anchor-id}.json` 保存：

- `anchor_id`
- `anchor_hash`
- `provider`
- `subject`
- `actor`
- `report_id`
- `report_hash`
- `report_path`
- `report_status`
- `finding_count`
- `previous_anchor_hash`
- `anchored_at`
- `signature`

`previous_anchor_hash` 连接上一条 report anchor，形成本地 append-only anchor 链。`signature.algorithm` 当前为 `sha256-local`，为后续接入远端 append-only provider 和组织级签名保留稳定契约。

## Hash 校验

锁定前会校验报告 hash：

```text
report_hash == sha256(report without report_id/report_hash/anchors)
```

因此报告被锁定后追加 `anchors` 摘要不会改变原始 `report_hash`，但报告主体漂移会导致后续锁定失败。

## 验证

目标测试：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "report anchor|contract publication|app shell"
```

结果：

```text
tests 32
pass 32
fail 0
```

覆盖点：

- Workbench shell 暴露 `audit-report-anchor-form`。
- Workbench script 暴露 `/api/audit/report/anchor`。
- Workbench API 能锁定 latest Governance Audit Report。
- CLI `audit anchor-report` 能对同一报告追加第二个 anchor。
- 第二个 anchor 的 `previous_anchor_hash` 指向第一个 anchor。
- report 文件和 `latest.json` 均写入最新 anchor 摘要。
- Workbench snapshot 暴露 report anchor chain 和 anchor count。
- 发布前审查在报告已锁定时不再产生 `audit_report_anchor_missing`。
- 发布前审查在报告未锁定时产生 `audit_report_anchor_missing`。

## 当前边界

- 当前 provider 为本地 `local_append_only` 文件链，不等价于组织级不可篡改远端存储。
- 远端 append-only provider、外部签名、透明日志和多租户验证仍需继续实现。
- Workbench 当前展示最新 report anchor 和 anchor chain 计数，尚未提供完整 anchor chain drilldown。
