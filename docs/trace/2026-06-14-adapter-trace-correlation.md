# Adapter 与 Trace Record 级关联

## 目标

把 Adapter invocation、`adapter_result` evidence 和 ccrt trace record 从 bundle 级关联推进到 record 级定位。

## 新增事实

- Runtime 为每次 Adapter invocation 生成稳定 `correlation_id`。
- `adapter.invocation.requested` 事件写入 `result.correlation`。
- `adapter.invocation.completed` 事件写入 `result.correlation`。
- `adapter_result` evidence 写入 `payload.correlation`。
- Trace import / pull 会从 trace row、metadata、request body 或 response body 中提取 correlation 字段。
- Trace record 摘要保留 `record.correlation`，不保存 raw prompt 或 raw response。
- Evidence Detail 返回 `related_trace_records[]`。
- Trace Detail 返回 `related_evidence[]`，并把同一 `correlation_id` 的 Adapter invocation events 纳入 `related_events[]`。

## Correlation 契约

Adapter evidence 使用以下字段：

```text
payload.correlation.correlation_id
payload.correlation.adapter_id
payload.correlation.operation
payload.correlation.capability
payload.correlation.subject
```

Trace record 可携带以下字段：

```text
correlation_id
invocation_id
evidence_id
adapter_id
operation
capability
subject
```

这些字段可以直接出现在 trace row 顶层，也可以出现在 `metadata`、request body 或 response body 中。

## Workbench Detail 行为

Evidence Detail：

```text
record
producer_event
created_event
related_traces[]
related_trace_records[]
```

Trace Detail：

```text
trace
related_events[]
related_evidence[]
```

`related_trace_records[]` 按 `correlation_id` 匹配具体 trace record；`related_evidence[]` 按同一字段反查 evidence。

## TDD 记录

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench correlates adapter evidence with trace records by correlation id"
红灯:
TypeError: Cannot read properties of undefined (reading 'correlation_id')

绿灯:
tests 21
pass 21
fail 0
```

## 涉及文件

```text
src/runtime/kernel.mjs
src/workbench/model.mjs
test/workbench.test.mjs
docs/trace/2026-06-14-adapter-trace-correlation.md
```

## 当前边界

- 当前使用显式 `correlation_id` 做 record 级匹配。
- Trace record 仍保持 hash-only raw body 策略。
- 页面内点击 evidence / trace 后自动加载详情已完成，后续 Workbench 交互链路转向 adapter invocation 详情联动。
