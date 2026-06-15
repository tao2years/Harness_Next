# Workbench Trace Graph Routing

日期：2026-06-15

## 目标

Trace Graph 已经能展示 run、event、evidence、trace、recovery 等节点，但演示时点击节点后需要明确跳到对应事实详情，而不是只更新一个摘要卡片。

本轮补齐 Trace Graph 节点到 Evidence / Trace / Event 详情面板的自动滚动和提示。

## 实现范围

文件：

```text
src/workbench/server.mjs
progress_table.md
```

新增能力：

- 点击 evidence 节点后加载 Evidence 详情，并滚动到 `#evidence-detail`。
- 点击 trace / trace_record 节点后加载 Trace 详情，并滚动到 `#trace-detail`。
- 点击 event 节点后加载 Event 详情，并滚动到 `#event-detail`。
- Trace Graph 节点摘要显示“已跳转到 ... 详情面板”。

## 当前边界

- recovery execution / action 节点仍只展示摘要。
- 详情面板之间尚未做统一 breadcrumb。
- 本轮不跑测试或 dogfood，留到大阶段统一验证。
