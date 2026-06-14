# Workbench Trace 图谱节点联动

日期：2026-06-14

## 目标

本轮把 Trace 图谱从只读摘要推进到首批节点联动。用户点击图谱中的 evidence、trace 或 trace_record 节点后，Workbench 会展示节点详情，并联动已有 Evidence Detail 或 Trace Detail。

## 新增能力

- Trace graph `trace_record` 节点新增 `trace_id`，可反向定位所属 trace bundle。
- Workbench 新增 `Trace 图谱节点` 面板。
- 图谱节点新增键盘焦点和点击事件。
- evidence 节点联动 `loadEvidenceDetail()`。
- trace 节点联动 `loadTraceDetail()`。
- trace_record 节点通过所属 `trace_id` 联动 `loadTraceDetail()`。

## 交互链路

```text
Trace 图谱节点
-> loadTraceGraphNodeDetail()
-> Trace 图谱节点面板
-> Evidence Detail / Trace Detail
```

## 验证

目标测试：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "correlates adapter evidence"
```

结果：

```text
tests 24
pass 24
fail 0
```

覆盖点：

- Workbench app shell 包含 `Trace 图谱节点`。
- 前端脚本包含 `loadTraceGraphNodeDetail()`。
- 图谱节点 DOM 暴露 `data-node-type` 与 `data-trace-id`。
- snapshot 的 trace_record 节点保存所属 `trace_id`。
- 原有 evidence / trace / trace record correlation 仍保持有效。

浏览器验证：

```text
url: http://127.0.0.1:4791
title: Harness_Next Workbench
has Trace 图谱: true
has Trace 图谱节点: true
trace node click fills Trace Detail: true
evidence node click fills Evidence Detail: true
console_errors: []
```

## 当前边界

- 当前节点联动是列表式详情，不是可缩放画布。
- 当前尚未支持节点筛选、展开折叠和布局拖拽。
- 当前 event 节点只展示节点摘要，后续可接入 Event Detail。
