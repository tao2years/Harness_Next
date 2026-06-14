# Evolution Promotion Drafts

更新时间：2026-06-15 06:17:20 +08:00

## 目标

把 Evolution candidate 的晋升出口从 `patterns` / `pitfalls` 扩展到受审查的 rule、template、policy 草案。

这次补齐的是完整链路中的正式化前置层：

```text
Lessons -> Evolution Candidate -> Review -> Promotion Draft -> Formalization Review -> Rule / Template / Policy
```

## 已落地能力

- `promoteEvolutionCandidate()` 新增 promotion target：
  - `rule_drafts`
  - `template_drafts`
  - `policy_drafts`
- 旧 target `patterns` / `pitfalls` 保持兼容。
- 草案写入 `.harness/evo/drafts/{rules|templates|policies}/{candidate_id}/`。
- 每个草案目录包含：
  - `proposal.md`
  - `draft.json`
- promotion record 新增：
  - `draft_path`
  - `draft_kind`
- Workbench snapshot 新增：
  - `evolution.rule_drafts`
  - `evolution.template_drafts`
  - `evolution.policy_drafts`
- Workbench Evolution 列表会显示 draft kind 和 draft path。

## 草案结构

`draft.json` 的公共字段：

```text
schema_version
draft_type
status: draft
candidate_id
candidate_type
summary
source
failure
recommendation
finding_refs
evidence_refs
review_ref
review_reason
formalization_gate
promoted_at
```

其中 `formalization_gate.status = pending`，表示草案不能自动成为正式规则、模板或策略。

不同草案类型会额外生成：

- `proposed_rule`
- `proposed_template_update`
- `proposed_policy`

## 治理边界

- candidate 仍必须先 review 为 `accepted` 才能 promotion。
- `policy_drafts`、`rule_drafts`、`template_drafts` 只生成草案。
- 不自动写入 `.harness/rules` 的正式规则。
- 不自动发布 template。
- 不自动修改 package policy 或 organization policy。
- 草案保留 source、finding refs、evidence refs 和 review reason，便于后续人工或治理流程复核。

## 验证记录

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, Evolution section visible, promote target input visible, governance extract form visible
```

## 后续重点

1. 给 rule / template / policy draft 增加独立详情视图和 diff 预览。
2. 增加 draft formalization review / apply 命令，把已批准草案转成正式治理变更。
3. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
