# Governance Audit Report Detail 与 Finding Drilldown

## 目标

本轮把 Governance Audit Report 从摘要卡片推进为可复核的审计详情层。

这不是单独的展示页，而是 Contract Editor 发布前治理审查门的证据展开能力：发布前审查需要引用具体 finding、定位关联 Run、Evidence、Context、Recovery、Policy Violation 或 Registry 事实，而不是只读取一个 `pass / warn / fail` 状态。

## 位置

主链路保持不变：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

本轮能力位于 `Run -> Evidence -> Lessons` 之间的治理汇总层，并向前服务 `Design -> Spec -> Package` 的发布前审查。

## Runtime

`generateGovernanceAuditReport()` 生成的 `findings[]` 现在包含：

- `finding_id`
- `severity`
- `run_id`
- `subject`
- `reason`
- `detail`
- `refs`

`refs` 是机器可读引用，用于后续审查门和 Workbench drilldown 精确定位事实。例如：

- `evidence_id`
- `context_id`
- `context_ids`
- `recovery_id`
- `event_log_path`
- `head_event_hash`
- `anchor_id`
- `target_path`
- `capability`
- `adapter_id`
- `operation`

## Workbench Model

新增：

```text
buildGovernanceAuditReportDetail({ root, reportId, findingIndex, findingId })
```

返回内容包括：

- report 摘要
- findings 列表
- selected finding
- related run
- related registry
- related evidence
- related context
- related recovery
- related policy violations

读取方式仍然通过 report id，而不是让前端按本地路径读取文件。

## Workbench API

新增：

```text
GET /api/audit/report/detail?report_id=<report-id>
GET /api/audit/report/detail?report_id=<report-id>&finding_id=<finding-id>
GET /api/audit/report/detail?report_id=<report-id>&finding_index=<index>
```

`finding_id` 优先于 `finding_index`。

非法 `finding_index` 会返回 400。

## Workbench UI

新增 `审计报告详情` 面板。

交互链路：

1. 生成 Governance Audit Report。
2. Workbench 自动加载 report detail。
3. 点击 Governance Audit Report 卡片可重新加载详情。
4. 点击 finding 可进入 drilldown。
5. Drilldown 展示 selected finding、typed refs、关联 Run 摘要和定向关联事实。

页面仍保持 hash-only trace 边界，不暴露 raw prompt 或 raw response。

## 验证

已覆盖：

```text
node --test test\workbench.test.mjs --test-name-pattern "app shell|context lifecycle|policy violation"
```

当前结果：

```text
tests 30
pass 30
fail 0
```

测试覆盖点：

- App shell 包含 `audit-report-detail`。
- 前端脚本包含 `/api/audit/report/detail`。
- 前端脚本包含 `loadAuditReportDetail`。
- 前端 finding 元素带 `data-audit-finding-id`。
- HTTP detail API 可读取 report。
- HTTP detail API 可按 `finding_id` 选择 context drift finding。
- 非法 finding index 返回 400。
- policy violation finding 带 `finding_id` 和 `refs.evidence_id`。
- model detail 可按 `finding_id` 返回 related evidence 和 related policy violation。

## 后续

这层 detail 能力已经接入 Contract Editor 发布前治理审查门：

- PackageLock diff
- Policy JSON / policy bundle
- Context plan
- Governance Audit Report
- report findings

发布前审查门现在可以阻断风险发布，并保留 `publish.review.json` 审查记录。后续仍需补齐字段级 diff 展开、finding 页面跳转和 report hash 外部锁定。
