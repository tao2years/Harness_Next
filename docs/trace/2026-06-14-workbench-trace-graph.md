# Workbench Trace 图谱

本轮目标是把 Workbench 从 trace 摘要和详情列表推进到首批图谱视图，让用户能在一个 Run 内看到 event、Evidence、Trace bundle、Trace record 和 Adapter correlation 的连接关系。

## 背景

此前 Workbench 已支持：

- Trace Center 拉取或导入 trace。
- Trace Detail 展示相关事件和相关 evidence。
- Evidence Detail 按 `correlation_id` 展示相关 trace records。

但这些能力仍是分散详情页。用户无法在一个视图里理解：

```text
adapter invocation event
-> adapter_result evidence
-> trace bundle
-> trace record
-> correlation_id
```

## Snapshot 模型

`buildWorkbenchSnapshot()` 新增：

```text
trace_graphs[]
```

每个 graph 以 `run_id` 为边界，包含：

```text
nodes[]
edges[]
```

首批节点类型：

```text
run
event
evidence
trace
trace_record
```

首批边类型：

```text
run_event
run_evidence
run_trace
trace_record
event_evidence_ref
event_trace_ref
correlates
```

其中 `correlates` 使用 `correlation_id` 把 `adapter_result` evidence 与 trace record 连接起来。

## Workbench 页面

页面新增中文面板：

```text
Trace 图谱
```

面板展示：

- Run 级图谱卡片。
- 节点数量和边数量。
- event / evidence / trace / trace_record 节点。
- correlation id。
- event trace ref 和 correlation 边。

页面仍只展示摘要信息，不展示 raw prompt 或 raw response。

## 测试覆盖

扩展 `workbench correlates adapter evidence with trace records by correlation id`：

- Workbench app shell 包含 `Trace 图谱` 和 `#trace-graphs`。
- `/app.js` 包含 `renderTraceGraphs()`。
- snapshot `trace_graphs[]` 包含 trace record 节点。
- snapshot `trace_graphs[]` 包含 evidence 节点。
- snapshot `trace_graphs[]` 包含 `correlates` 边。
- snapshot `trace_graphs[]` 包含 `event_trace_ref` 边。

TDD 红灯：

```text
TypeError: Cannot read properties of undefined (reading 'find')
```

原因：`snapshot.trace_graphs` 尚不存在。

绿灯验证：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "workbench correlates adapter evidence with trace records by correlation id"
node --test test\workbench.test.mjs
```

结果：

```text
targeted: tests 23, pass 23, fail 0
workbench: tests 23, pass 23, fail 0
```

## 浏览器验证

验证工作区：

```text
D:\harness_repos\Harness_Next\.tmp\workbench-trace-graph-browser
```

构造事实：

```text
run_id: run-browser-trace-graph
trace_record: browser-trace-record-1
evidence_id: ev-e6e2f69c324633f0
trace_id: trace-7de3a7fe954444cc
correlation_id: corr-5a9dc91b4d045374
```

Workbench 页面验证：

```text
title: Harness_Next Workbench
has Trace 图谱: true
has browser-trace-record-1: true
has correlation: true
has correlates edge: true
has event_trace_ref edge: true
node_count: 12
edge_count: 14
console_errors: []
```

## 当前边界

- Trace Graph 目前是只读摘要图谱。
- 图谱不保存、不展示 raw prompt 或 raw response。
- 图谱尚未提供缩放、筛选、展开折叠和点击联动。
- 后续可把 Evidence Detail、Trace Detail、Recovery action detail 与图谱节点点击联动。
