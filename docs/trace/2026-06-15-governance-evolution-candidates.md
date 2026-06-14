# Governance Evolution Candidates

更新时间：2026-06-15 06:07:03 +08:00

## 目标

把 Governance Audit Report 中连续出现的治理失败事实推进到 Evolution Inbox，形成可审查、可晋升、可回溯的治理经验候选。

这次补齐的是完整链路中的尾段：

```text
Evidence -> Governance Audit -> Findings -> Lessons -> Evolution
```

## 已落地能力

- Runtime 新增 `extractGovernanceEvolutionCandidates()`。
- Workbench 新增 `POST /api/evolution/extract-governance`。
- Workbench Evolution 收件箱新增“提取治理候选”入口。
- Workbench snapshot 的 Evolution candidate 摘要新增：
  - `finding_refs`
  - `recommendation`
- 治理 candidate 类型为 `governance`，默认仍走现有 review / promote gate。
- 治理 candidate 默认晋升目标为 `pitfalls`，不会自动写入正式规则、模板或策略。
- 晋升 Markdown 会记录 Governance Report、finding reason、finding count 和 finding refs。
- 重复提取同一批治理事实不会生成重复 candidate，也不会重复写入 `.harness/evo/events.jsonl`。

## 候选生成规则

候选来源为 `.harness/reports/governance-audit/latest.json` 指向的完整 Governance Audit Report。

默认连续阈值为 `min_occurrences = 2`。

当前会进入 Evolution 候选池的治理失败包括：

- `anchor_receipt_online_verification_failed`
- `registry_anchor_provider_untrusted`
- `report_anchor_provider_untrusted`
- `registry_anchor_receipt_invalid`
- `report_anchor_receipt_invalid`
- `jwks_pin_mismatch`
- `jwks_pin_policy_mismatch`
- `x509_certificate_chain_invalid`

聚合维度按失败类型、subject 和治理 scope 组成。scope 优先使用：

- provider / key
- endpoint hash
- endpoint origin
- pin policy hash
- pin hash
- certificate chain hash
- receipt id
- anchor id

## 候选事实结构

候选写入：

```text
.harness/evo/candidates/{candidate_id}.json
```

核心字段：

```text
type: governance
status: proposed
source.kind: governance_audit
source.report_id
source.report_hash
source.finding_reason
source.finding_scope
source.finding_count
failure.reason
failure.occurrence_count
finding_refs[]
recommendation
```

稳定 ID 由 `report_hash`、`reason`、`subject`、`scope` 和 `finding_ids` 生成。

## 治理边界

- 只生成 `proposed` candidate。
- 必须通过 `reviewEvolutionCandidate()` 审查后才能晋升。
- 未接受的 candidate 不能 promotion。
- 不自动修改 policy、rules、template 或 package。
- 不读取 provider 原始响应、JWKS query token、receipt verification URL query 或 raw trace body。
- candidate 只保存 Governance Audit Report 已经脱敏的 finding refs 和摘要。

## 验证记录

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/server.mjs
node --check src/workbench/model.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, governance evolution form visible, report_id=latest, min_occurrences=2
```

## 后续重点

1. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
2. Evolution promotion 从 pitfalls/patterns 继续扩展到受审查的 rule、template、policy 草案。
3. Governance candidate 在 Workbench 中增加详情抽屉，展示 finding refs、recommendation 和晋升影响面。
