# Contract Publication Governance Review

## 目标

本轮把 Contract Editor 的“发布”从直接调用 Package Registry 推进为受治理审查门保护的发布流程。

审查门位于：

```text
Design -> Spec -> Package
```

进入 Registry 前必须先生成一份可持久化、可复核、可回放的 `publish.review.json`。审查结果不是页面提示，而是发布事实的一部分；后续 Package、Run、Evidence、Trace、Evolution 都能回指这次发布前判断。

## 核心链路

```text
Change Workspace
-> package.spec.json
-> compilePackage()
-> contract.preview.json / contract.diff.json
-> latest Governance Audit Report
-> publish.review.json
-> publishPackage()
-> publish.json
-> Workbench Snapshot
```

如果审查状态为 `fail`，发布会被阻断，Registry 不会写入新版本。

## 持久化文件

每个 change workspace 增加：

```text
.harness/changes/{change_id}/publish.review.json
```

发布成功后 `publish.json` 记录：

- `review_id`
- `review_status`
- `review_path`

Workbench snapshot 通过 `changes[].publish_review` 暴露审查摘要。

## 审查对象

`publish.review.json` 目前覆盖：

- PackageLock diff：读取 `contract.diff.json` 或 `contract.preview.json.diff`，记录 changed sections、previous hash、next hash。
- Policy：读取编译后的 `policy_bundle.rules`，记录规则数量和 effect 分布。
- Context：读取编译后的 `context_plan.items`，记录 context 数量、promote 生命周期数量，以及最新审计报告里的 context governance 计数。
- Governance Audit Report：读取 `.harness/reports/governance-audit/latest.json` 和完整 report。
- Audit findings：截取最新 report 的前 20 条 finding，保留 `finding_id`、severity、subject、reason、run_id 和 refs。

## 阻断规则

当前规则保持保守、可解释：

- `contract_preview_drift`：`contract.preview.json` 的 package hash 与重新编译结果不一致，标记 `error`，阻断发布。
- `audit_report_failed`：最新 Governance Audit Report 状态为 `fail`，标记 `error`，阻断发布。

以下情况标记 `warning`，不阻断发布：

- 没有 Contract Editor preview。
- 没有显式 policy rule。
- package 声明 context items，但没有可用审计报告。
- 没有最新 Governance Audit Report。
- 最新审计报告状态为 `warn`。
- 最新审计报告里存在 unreviewed promoted context 或 rejected context governance。

审查状态计算：

```text
存在 critical/error -> fail
存在 warning        -> warn
否则               -> pass
```

`publish_allowed` 只在状态不是 `fail` 时为 `true`。

## Workbench API

新增：

```text
POST /api/changes/review
```

请求体：

```json
{
  "change_id": "us-xxx",
  "channel": "latest",
  "actor": "workbench"
}
```

返回完整 review，并写入 `publish.review.json`。

`POST /api/changes/publish` 现在会先调用同一套 review 逻辑：

- `warn/pass`：继续发布，并把 review 写入响应。
- `fail`：返回 400，响应体包含 `review`，Registry 不写入。

## Workbench UI

Design Studio 的发布表单新增“发布前审查”按钮。

Change 列表展示：

- 审查状态。
- 是否允许发布。
- finding 数量。
- blocking 数量。
- warning 数量。
- `review_id`。
- 关联的 Governance Audit Report id。

发布成功提示里显示 review status。

## 验证

本轮新增测试覆盖：

```text
node --test test\workbench.test.mjs --test-name-pattern "app shell|contract editor|contract publication governance|design studio publishes"
```

实际执行结果：

```text
tests 31
pass 31
fail 0
```

覆盖点：

- App shell 包含“发布前审查”入口。
- 前端脚本调用 `/api/changes/review`。
- Contract Editor 保存后可单独生成 `publish.review.json`。
- 无最新 Governance Audit Report 时，review 为 `warn`，但允许发布。
- 发布成功响应包含 `publish_review`。
- `publish.json` 记录 review id 和状态。
- snapshot 暴露 `changes[].publish_review`。
- 最新 Governance Audit Report 为 `fail` 时，review 为 `fail`。
- `audit_report_failed` finding 会阻断发布。
- 被阻断发布返回 400，并带回 review。
- 被阻断发布不会写入目标 Package。

## 后续

发布前治理审查门已经接通主链路，后续需要继续增强的是：

- 字段级 PackageLock diff 展开。
- 策略模板和策略推荐。
- 审查 finding 与 Audit Report Detail 面板之间的页面跳转。
- report hash 的外部 append-only 锁定。
- 远程 Git / CI / MCP provider 的治理审查输入。
