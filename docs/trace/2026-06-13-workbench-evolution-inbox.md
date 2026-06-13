# Workbench Evolution Inbox 记录

日期：2026-06-13  
分支：`wt/runtime-kernel-dev`  
主题：把 `Lessons -> Evolution` 尾链接入 Runtime 与 Workbench。

## 1. 目标

本轮补齐从 Run 事实到演进沉淀的首批闭环：

```text
Run / Evidence / Validation
-> Lesson Candidate
-> Review
-> Promotion
-> .harness/evo/patterns 或 .harness/evo/pitfalls
-> Workbench Evolution Inbox
```

这不是独立的笔记功能，而是 Runtime 根据真实 run 状态、validation 结果和 evidence 记录生成可审核的 lesson candidate，再经过 review 和 promotion 写入 `.harness/evo/`。

## 2. 代码范围

```text
src/runtime/kernel.mjs
src/workbench/model.mjs
src/workbench/server.mjs
test/evolution.test.mjs
test/workbench.test.mjs
```

Runtime 新增导出：

```text
extractEvolutionCandidates
reviewEvolutionCandidate
promoteEvolutionCandidate
```

Workbench 新增 API：

```text
POST /api/evolution/extract
POST /api/evolution/review
POST /api/evolution/promote
```

Workbench 新增面板：

```text
Evolution Inbox
```

## 3. Runtime 行为

`extractEvolutionCandidates` 会读取：

- run state。
- run package lock。
- run evidence records。
- run validation report。
- package lock 中的 `evolution_plan.candidate_types`。

生成规则：

- run 为 `completed` 或 `validated`，并且 package 允许 `pattern` 时，生成 `pattern` candidate。
- run 为 `blocked`，并且 package 允许 `pitfall` 时，生成 `pitfall` candidate。
- `pitfall` 会记录首个 validation failure，包含 `gate_id`、`reason`、`required`。
- candidate id 基于稳定事实生成，重复 extract 不会覆盖已有 candidate。

写入事实：

```text
.harness/evo/candidates/{candidate_id}.json
.harness/runs/{run_id}/events.jsonl
```

事件类型：

```text
lesson.candidate.created
```

## 4. Review 与 Promotion

`reviewEvolutionCandidate`：

- 读取 `.harness/evo/candidates/{candidate_id}.json`。
- 支持 `accept` 和 `reject`。
- 写入 `.harness/evo/reviewed/{candidate_id}.json`。
- 回写 candidate 的 `status`、`review_ref`、`reviewed_at`。

`promoteEvolutionCandidate`：

- 只允许晋升 `accepted` candidate。
- `pattern` 默认晋升到 `patterns`。
- `pitfall` 默认晋升到 `pitfalls`。
- 写入 `.harness/evo/promoted/{candidate_id}.json`。
- 写入 `.harness/evo/patterns/{candidate_id}.md` 或 `.harness/evo/pitfalls/{candidate_id}.md`。
- 回写 candidate 的 `status`、`promotion_ref`、`promoted_at`。

## 5. Workbench Snapshot

`buildWorkbenchSnapshot` 新增 `evolution` 聚合：

```text
evolution.candidates
evolution.reviewed
evolution.promoted
evolution.patterns
evolution.pitfalls
```

Workbench 页面会展示：

- candidate id。
- candidate type。
- candidate status。
- source run。
- evidence refs 数量。
- promoted target。
- promoted artifact path。

## 6. TDD 记录

新增测试：

```text
test/evolution.test.mjs
```

覆盖：

- completed run 提取 `pattern` candidate。
- candidate 审核前不能晋升。
- accepted candidate 可以晋升到 `patterns`。
- 晋升文档包含 review reason。
- event ledger 记录 `lesson.candidate.created`。
- blocked run 提取 `pitfall` candidate，并记录 `missing_required_evidence`。

Workbench 测试新增：

```text
workbench evolution inbox extracts reviews and promotes lessons
```

覆盖：

- Workbench app shell 包含 `Evolution Inbox`。
- `POST /api/evolution/extract` 生成 candidate。
- `POST /api/evolution/review` 生成 accepted review。
- `POST /api/evolution/promote` 生成 promoted record。
- snapshot 暴露 candidates、reviewed、promoted、patterns。

局部验证结果：

```text
node --test test\evolution.test.mjs
tests 2
pass 2
fail 0

node --test test\workbench.test.mjs
tests 16
pass 16
fail 0
```

## 7. 浏览器验证

独立验证根目录：

```text
D:\harness_repos\Harness_Next_E2E\workbench-evolution-inbox-20260613-230644
```

Workbench 地址：

```text
http://127.0.0.1:4794/
```

验证链路：

```text
publish package
-> install package
-> start run
-> submit command evidence: npm test
-> advance run to completed
-> extract evolution candidate
-> review candidate as accepted
-> promote candidate to patterns
-> browser renders Evolution Inbox
```

验证结果：

```text
package_id: browser-evolution-flow
instance_id: inst-fbfcf8588f5f
run_id: run-browser-evolution
run_status: completed
candidate_id: lc-9106cf01cc67594b
candidate_type: pattern
review_status: accepted
promotion_status: promoted
promotion_target: patterns
snapshot candidates: 1
snapshot reviewed: 1
snapshot promoted: 1
snapshot patterns: 1
snapshot pitfalls: 0
console_errors: []
```

浏览器可见内容确认：

```text
Evolution Inbox: visible
lc-9106cf01cc67594b: visible
promoted: visible
```

## 8. 当前边界

- 当前 candidate 类型只覆盖 `pattern` 与 `pitfall`。
- 当前 review 是结构化事实写入，还没有接组织级审批策略。
- 当前 promotion 写入 `.harness/evo`，还没有自动改写 rules、templates 或 package spec。
- 当前 Workbench 表单使用文本输入，后续需要做候选列表选择、批量审核、差异预览和晋升影响面展示。
- 当前 Evolution 与 Package Registry、Policy、Rule Library 的联动还需要继续深化。
