# Workbench Context 详情联动

日期：2026-06-14

## 目标

把 Context Lifecycle 从“能看生命周期状态”推进到“能追溯相关事实”。任一 context item 都可以进入 Context 详情，并在同一详情面板内看到生命周期事件、相关 Evidence、相关 Trace、相关 Recovery 和相关 Governance Audit finding。

## 新增能力

- Workbench model 新增 `buildContextDetail()`。
- Workbench API 新增 `GET /api/contexts/detail?run_id=<run-id>&context_id=<context-id>`。
- Workbench 页面新增 `Context 详情` 面板。
- Context Lifecycle 中的 context item 支持点击和 Enter 加载详情。
- Context 详情展示：
  - context 基本信息、hash、stage refs、summary、drift 和 governance 状态；
  - `context.loaded`、`context.injected`、`context.frozen`、`context.distilled`、`context.unloaded`、`context.promoted`、`context.drift_validated`、`context.governed` 等生命周期事件；
  - 与 context id、路径、hash、事件引用或 artifact 引用匹配的 Evidence；
  - 与 context id、event trace refs、Evidence correlation 匹配的 Trace bundle；
  - 与 context drift failure 或 context id 匹配的 Recovery plan / execution；
  - 最新 Governance Audit Report 中引用该 context 的 finding。
- Context 详情内的事件、Evidence、Trace 和审计 finding 可以继续跳转到已有 Event Detail、Evidence Detail、Trace Detail 和 Governance Audit Report Detail。

## 事实链路

```text
Context Lifecycle item
-> loadContextDetail()
-> /api/contexts/detail
-> Context 详情
-> Event / Evidence / Trace / Audit Detail
```

```text
context drift fail
-> recovery plan
-> Governance Audit Report finding
-> Context 详情关联 Recovery 与 finding
```

## 数据关联规则

- Event：`event.type` 以 `context.` 开头，且 `event.result.context_id` 等于目标 context id。
- Evidence：匹配 context id、context 路径、context hash、artifact refs 或 context event 的 `evidence_refs`。
- Trace：匹配 context event 的 `trace_refs`、trace record 中出现的 context id，或与相关 Evidence 共享 correlation。
- Recovery：Recovery plan / execution 显式包含 context id，或该 context 当前 drift 状态为 `fail`。
- Audit：finding 的 typed `refs.context_id`、`refs.context_ids` 或 finding 内容包含 context id。

## 验证

目标测试：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "context lifecycle|app shell"
```

结果：

```text
tests 31
pass 31
fail 0
```

覆盖点：

- app shell 暴露 `id="context-detail"`。
- app script 暴露 `/api/contexts/detail`、`loadContextDetail()`、`renderContextDetail()` 和 `data-context-id`。
- context lifecycle 测试生成 recovery plan、file artifact evidence、ccrt trace import、context drift failure 和 audit report。
- `/api/contexts/detail` 返回目标 context 的 lifecycle events、related evidence、related traces、related recovery 和 audit findings。

## 当前边界

- Recovery 目前在 Context 详情中以内联摘要展示，尚未拆出专用 Recovery Detail API。
- Trace 关联支持 context id 和 correlation，但尚未提供“按 context 聚焦 trace graph”的专用过滤视图。
- Context 详情使用最新 Governance Audit Report 做 finding 关联；历史报告对比尚未接入。
