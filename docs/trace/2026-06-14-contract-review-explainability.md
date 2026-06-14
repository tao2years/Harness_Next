# Contract Review Explainability

## 目标

本轮把 Contract Publication Governance Review 从“能阻断”推进到“能解释、能定位、能复核”。

发布前治理审查门已经能生成 `publish.review.json` 并阻断失败发布，但控制面还需要回答三个问题：

- 哪些 PackageLock section 变了。
- section 内具体哪些字段或条目变了。
- 审查引用的 Governance Audit Report finding 如何跳到审计详情。

## 数据层

`contract.diff.json` 的每个 section 现在包含 `fields[]`：

```text
section
changed
previous_hash
next_hash
previous_count
next_count
fields[]
```

字段摘要包括：

```text
field
changed
previous_hash
next_hash
previous_count
next_count
```

对象型 section 按对象 key 做字段级比较。数组型 section 会优先使用稳定业务键：

- `stage_id`
- `gate_id`
- `capability_id`
- `context_id`
- `package_id`
- `name`
- `id`
- `from -> to`

如果找不到稳定键，才退回到数组下标。

## Review 层

`publish.review.json` 的 `checks.package_lock_diff` 现在保留 `sections`，所以发布前审查不仅知道 changed sections，也能展示 section 内字段变化。

Workbench snapshot 的 `changes[].publish_review` 新增：

- `diff_sections`
- `audit_findings`

其中 `audit_findings` 来自最新 Governance Audit Report，保留：

- `finding_id`
- `severity`
- `subject`
- `reason`
- `run_id`
- `refs`

## Workbench

Change 卡片现在展示：

- changed section。
- section 前后 count。
- section 前后 hash 摘要。
- section 内 changed fields。
- review findings。
- audit findings。

Audit finding 卡片可点击或按 Enter，直接调用已有：

```text
GET /api/audit/report/detail?report_id=...&finding_id=...
```

随后 `审计报告详情` 面板会加载对应 finding drilldown，继续展示关联 Run、Evidence、Context、Recovery、Policy Violation 或 Registry 事实。

## 验证

新增测试覆盖：

```text
node --test test\workbench.test.mjs --test-name-pattern "app shell|contract editor|contract publication governance"
```

实际结果：

```text
tests 31
pass 31
fail 0
```

覆盖点：

- 前端脚本包含 `renderChangeDiffDetails()`。
- 前端脚本包含 `loadAuditReportDetailFromElement()`。
- `policy_bundle` diff 暴露 `rules` 字段变化。
- `recovery_plan` diff 暴露 `stages` 字段变化。
- snapshot 暴露 `contract.diff_sections`。
- review 暴露 `checks.package_lock_diff.sections`。
- snapshot 暴露 `publish_review.diff_sections`。
- fail audit review 暴露可定位的 `audit_findings`。

## 后续

下一步可以继续推进：

- Context 与 Evidence / Trace / Recovery 的详情联动。
- Report hash 外部 append-only 锁定。
- Remote Git / CI / MCP provider 的治理输入。
- Contract Editor 图形化编排和策略模板。
