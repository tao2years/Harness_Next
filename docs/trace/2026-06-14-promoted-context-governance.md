# Promoted Context Governance

## 目标

本轮把 promoted context 从“写入参考文档”推进为“经过结构化评审后进入长期治理资产”的闭环。

此前 Context Lifecycle 已具备：

- distill
- unload
- promote
- drift validation
- Governance Audit Report 汇总

但 promoted context 仍缺少审批晋升动作。它可以被写入 `.harness/specs/references/`，却还不能被明确评审、拒绝、批准并进入 `.harness/rules/` 或长期规格库。

本轮补齐这条链路：

```text
promote -> validate drift -> govern review -> approved asset -> audit report
```

## Runtime

新增：

```text
governPromotedContext({ root, runId, contextId, decision, reviewer, reason, targetKind, target, actor })
```

行为：

- 读取 `context/promoted/{context_id}.json`。
- 读取最新 `context/drift/latest.json`。
- 当 `decision = approve` 且 drift 状态为 `fail` 时拒绝晋升。
- 写入 `context/governance/{context_id}.json`。
- approved 时将治理后的 Markdown 写入长期资产目标。
- 写入 `context.governed` 运行事件。

默认目标类型：

```text
preference      -> .harness/rules/preference/{context_id}.md
design          -> .harness/rules/design/{context_id}.md
code            -> .harness/rules/code/{context_id}.md
spec_reference  -> .harness/specs/references/{context_id}.approved.md
```

## CLI

新增：

```powershell
node scripts/harness-next.mjs context govern --root <repo> --run-id latest --context-id <id> --decision approve --reviewer architect --target-kind preference
```

支持：

- `--decision approve`
- `--decision reject`
- `--reviewer`
- `--reason`
- `--target-kind`
- `--target`

## Workbench

新增 API：

```text
POST /api/contexts/govern
```

Context 生命周期面板新增字段：

- 决策
- Reviewer
- 目标类型
- 目标路径

Context item 展示：

- governance decision
- target kind
- reviewer
- governed target
- governed event

Context group 展示：

- governed count
- approved count
- rejected count

## Governance Audit Report

报告新增 context governance 覆盖：

- `context_governance_review_count`
- `context_governance_approved_count`
- `context_governance_rejected_count`
- `unreviewed_promoted_context_count`

新增 findings：

- `promoted_context_unreviewed`
- `promoted_context_rejected`

Workbench Governance Audit Report 卡片展示 approved、rejected 和 unreviewed 数量。

## 验证

已补充测试覆盖：

- CLI `context govern` approve。
- approved 后写入 `.harness/rules/preference/{context_id}.md`。
- approved 后写入 `context.governed` 事件。
- drift fail 后禁止 approve。
- Workbench `/api/contexts/govern`。
- Workbench snapshot 显示 governed、approved、governance item 信息。
- Governance Audit Report coverage 显示 context governance approved 数。

局部验证：

```powershell
node --test test\assembler.test.mjs --test-name-pattern "context lifecycle"
node --test test\workbench.test.mjs --test-name-pattern "context lifecycle|serves the app shell"
```

结果：

```text
assembler context tests pass
workbench context tests pass
```

## 后续

- Governance Audit Report finding 已接入 Contract Editor 发布前治理审查门；后续补齐页面跳转。
- 将 governed context 与 Evidence Detail / Trace Graph 建立跳转关系。
- Contract Editor 发布前审查已接入 Context plan 和最新审计报告中的 context governance 摘要；后续补齐 governed context 资产的详情跳转。
