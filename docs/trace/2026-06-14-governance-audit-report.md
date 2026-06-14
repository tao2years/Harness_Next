# Governance Audit Report

## 目标

本轮把治理审计从 Workbench 快照摘要推进为可持久化、可导出、可回放校验的 Runtime 报告事实。

报告用于回答一次 Harness 执行或一个工作区当前是否具备完整治理证据：

- Registry event ledger 是否有效，是否已被 audit anchor 覆盖。
- Package policy、dependency graph policy 和 signature 状态是否可审计。
- InstanceLock 冻结边界是否可回指。
- Run event ledger 是否有效。
- Evidence、Trace、Recovery、Approval、Context drift 和 policy violation 是否进入同一审计视图。
- 报告是否给出明确 findings 和整体状态。

## 主链路位置

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

Governance Audit Report 位于 `Run -> Evidence -> Lessons` 之间的治理汇总层。它不替代 Evidence Gate，也不替代 Trace Explorer，而是把已有事实链汇总成一份可交付、可归档、可外部锚定的审计报告。

## 新增 Runtime 能力

Runtime Kernel 新增：

```text
generateGovernanceAuditReport({ root, runId, actor })
```

生成内容包括：

- `registry.event_log`
- `registry.latest_anchor`
- `registry.package_events`
- `registry.package_policy_snapshots`
- `instances[]`
- `runs[]`
- `runs[].event_log`
- `runs[].evidence`
- `runs[].traces`
- `runs[].recovery`
- `runs[].approvals`
- `runs[].context`
- `runs[].policy_violations`
- `findings[]`
- `coverage`

报告写入：

```text
.harness/reports/governance-audit/{report_id}.json
.harness/reports/governance-audit/latest.json
```

生成报告后，Runtime 会向被审计 Run 的 `events.jsonl` 写入：

```text
governance.audit_report_generated
```

事件记录报告 ID、报告 hash、报告路径、finding 数和报告状态。

## CLI

新增命令：

```powershell
node scripts/harness-next.mjs audit report --root <repo> --run-id latest
```

也可以不传 `--run-id`，生成工作区内所有 Run 的治理审计报告。

## Workbench

新增 API：

```text
POST /api/audit/report
```

请求体：

```json
{
  "run_id": "latest"
}
```

Workbench “治理审计”面板新增：

- 生成审计报告表单。
- 最新 Governance Audit Report 卡片。
- 审计报告详情入口。
- 报告状态。
- report id。
- report hash 摘要。
- finding 数。
- run、evidence、trace、context drift failure 等覆盖摘要。
- report path。

报告详情、`finding_id`、typed `refs` 和 finding drilldown 已在后续追踪文档中接入：

```text
docs/trace/2026-06-14-governance-audit-drilldown.md
```

## Findings 规则

当前 findings 覆盖：

- registry event ledger 无效。
- registry audit anchor 未覆盖最新 registry event。
- run event ledger 无效。
- run 处于 blocked 状态。
- policy violation evidence。
- context drift validation 失败。
- recovery 需要审批但尚未完成审批。

报告状态：

```text
critical / error -> fail
warning -> warn
无 finding -> pass
```

## 验证

已补充测试：

```text
workbench server serves the app shell and snapshot api
workbench context lifecycle actions distill unload and promote run context
workbench governance audit surfaces instance policy violation evidence
```

覆盖点：

- App shell 包含审计报告表单。
- 前端脚本包含 `/api/audit/report`。
- Workbench API 可生成报告。
- Context drift failure 会进入报告 coverage。
- policy violation 会进入报告 findings。
- 最新报告摘要进入 `snapshot.governance.audit.latest_report`。

局部验证：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "context lifecycle|policy violation|serves the app shell"
```

结果：

```text
tests 30
pass 30
fail 0
```

## 后续

- 把报告文件接入 remote append-only audit provider。
- 将 report hash 与 registry audit anchor 建立外部锚定关系。
- Contract Editor 发布前审查已接入 Governance Audit Report；后续补齐 report hash 外部锁定和远程 provider 输入。
