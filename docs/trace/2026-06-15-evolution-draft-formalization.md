# Evolution Draft Formalization

更新时间：2026-06-15 06:29:07 +08:00

## 目标

把 Evolution promotion draft 从“受审查草案”推进到“经过 formalization review 后可应用的正式治理变更”。

这次补齐的是完整链路中的正式化段：

```text
Evolution Candidate -> Review -> Promotion Draft -> Formalization Review -> Apply -> Formal Governance Surface
```

## 已落地能力

- Runtime 新增 `reviewEvolutionDraft()`。
- Runtime 新增 `applyEvolutionDraft()`。
- Workbench 新增 `POST /api/evolution/draft-review`。
- Workbench 新增 `POST /api/evolution/draft-apply`。
- Workbench Evolution 收件箱新增草案评审表单。
- Workbench Evolution 收件箱新增草案应用表单。
- promotion record 会在 apply 后回写：
  - `formalization_status`
  - `formalization_ref`
  - `formalized_at`
  - `formalized_target_path`
- Workbench snapshot 和 Evolution 列表会展示 formalization 状态与目标路径。

## Formalization Review

`reviewEvolutionDraft()` 读取：

```text
.harness/evo/drafts/{rules|templates|policies}/{candidate_id}/draft.json
```

并写入：

```text
.harness/evo/drafts/{rules|templates|policies}/{candidate_id}/formalization.review.json
```

当 decision 为 `accept` 时，`draft.json` 中的 `formalization_gate.status` 变为 `accepted`。

当 decision 为 `reject` 时，`formalization_gate.status` 变为 `rejected`。

评审事件写入：

```text
.harness/evo/events.jsonl
```

事件类型为：

```text
evolution.draft.reviewed
```

## Apply

`applyEvolutionDraft()` 只允许应用 `formalization_gate.status = accepted` 的草案。

未接受的草案会被拒绝：

```text
Evolution {kind} draft must be accepted before apply
```

应用成功后：

- `draft.json.status` 变为 `applied`。
- `formalization_gate.status` 变为 `applied`。
- 写入 `formalization.applied.json`。
- 回写 `.harness/evo/promoted/{candidate_id}.json`。
- 写入 `evolution.draft.applied` 事件。

## 正式治理落点

不同草案类型的正式化落点：

```text
rules     -> .harness/rules/evolution/{rule_id}.json
policies  -> .harness/rules/policy/evolution/{policy_id}.json
templates -> .harness/templates/evolution-improvements/{template_id}.json
```

同时生成对应 Markdown 摘要，保留：

- source candidate
- applied actor
- applied time
- intent / suggested control / suggested change
- finding refs

## 治理边界

- 只有 accepted draft 可以 apply。
- apply 会产生正式治理文件，但不会自动发布 template 到 registry。
- apply 不会修改已发布 package lock。
- apply 不会绕过 candidate review 或 formalization review。
- 事件、draft、promotion record 和目标文件均可追溯。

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
Workbench browser smoke: title=Harness_Next Workbench, draft review/apply forms visible, draft_kind=policies, governance extract form visible
```

## 后续重点

1. Workbench 增加 draft detail / diff 预览。
2. Provider identity 扩展到远端 Git、CI 和长会话 MCP provider。
3. 把 formalized policy / rule 纳入 Governance Audit coverage。
