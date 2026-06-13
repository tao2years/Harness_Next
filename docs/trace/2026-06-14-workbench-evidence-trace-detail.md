# Workbench Evidence / Trace 详情关联

本轮把 Workbench 从“Evidence 与 Trace 摘要列表”推进到“单个 Run 内的证据、事件、Trace 详情可关联查询”。这让控制面能够解释一个 evidence 由哪个 event 产生、在哪个 event 中被登记，以及同一个 Run 下有哪些 trace bundle 可辅助排查。

## 1. 目标

已有能力：

- Workbench snapshot 展示 run、evidence、trace 摘要。
- Runtime evidence 保存 `producer_event_id`。
- Runtime trace pull / import 会写入 `trace_refs` 事件。

本轮补齐：

- Evidence detail API。
- Trace detail API。
- Workbench 页面新增 Evidence Detail 和 Trace Detail 入口。
- Evidence detail 返回 producer event、created event 和同 Run trace 摘要。
- Trace detail 返回 trace records 与引用该 trace 的事件。
- 详情 projection 仍不暴露 raw prompt / raw response。

## 2. API

Evidence detail：

```text
GET /api/evidence/detail?run_id=<run-id>&evidence_id=<evidence-id>
```

返回核心字段：

```text
run_id
record
producer_event
created_event
related_traces[]
```

Trace detail：

```text
GET /api/traces/detail?run_id=<run-id>&trace_id=<trace-id>
```

返回核心字段：

```text
run_id
trace
related_events[]
```

## 3. 代码变更

修改：

- `src/workbench/model.mjs`
- `src/workbench/server.mjs`
- `test/workbench.test.mjs`

新增 projection：

- `buildEvidenceDetail()`
- `buildTraceDetail()`

## 4. TDD 记录

红灯：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench exposes evidence and trace detail correlation for a run"
fail: app shell 缺少 Evidence Detail
```

绿灯：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench exposes evidence and trace detail correlation for a run"
tests 19
pass 19
fail 0

node --test test\workbench.test.mjs
tests 19
pass 19
fail 0
```

## 5. 当前边界

- 本轮只做只读详情关联，不改变 Runtime 写入格式。
- Evidence detail 只按同 Run 汇总 related traces；尚未做单条 evidence 与单条 trace record 的语义匹配。
- Trace detail 返回 hash-only records，不返回 raw prompt / raw response。
- 后续可在 Adapter invocation、command evidence、trace record 之间增加更细粒度 correlation key。
