# Workbench Trace 图谱视图控制

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 1. 背景

Trace 图谱已经把 Event、Evidence、Trace bundle、Trace record、recovery execution、recovery action 和 correlation 关系纳入同一运行视图。为了让 Workbench 继续靠近完整控制平面，图谱需要从“展示事实”推进到“操作事实视图”：用户可以按节点类型筛选、展开或收起节点摘要、折叠边关系，并按阅读密度调整缩放。

这次变更不改变 Runtime Kernel 的事实模型。`trace_graphs[]` 仍由 snapshot 提供，浏览器端只维护视图状态，避免把观察偏好写入 Event Ledger、Evidence 或 Trace 事实。

## 2. 本轮落地

涉及文件：

```text
src/workbench/server.mjs
test/workbench.test.mjs
```

新增能力：

- `Trace 图谱` 面板新增 `Trace 图谱视图` 控制区。
- 节点类型筛选覆盖 `run`、`event`、`evidence`、`trace`、`trace_record`、`recovery_execution`、`recovery_action`。
- `显示边关系` 控制边列表展开或折叠。
- `展开节点摘要` 控制节点摘要与关联信息展示密度。
- `缩放` 使用范围输入调整图谱节点阅读尺寸。
- 每个图谱 article 输出 `data-visible-node-count` 和 `data-visible-edge-count`，用于测试和后续浏览器验证。
- `trace_record` 节点 ID 改为包含 `trace_id`，避免同一 run 内多个 trace bundle 使用相同 record ref 时发生节点合并。

## 3. 设计约束

- 源数据仍来自 Workbench snapshot 的 `trace_graphs[]`。
- 筛选只影响浏览器端投影，不删除节点、边、Evidence、Trace 或 Event。
- 边关系只展示两端节点都处于可见状态的关系。
- “展开节点摘要”只控制摘要密度，不表示拓扑层级展开。
- recovery action 节点仍可进入图谱节点详情，event 节点仍联动 Event 详情，evidence / trace / trace_record 节点仍联动对应详情。

## 4. 验收

已通过的针对性验证：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "trace graph"
```

结果：

```text
tests 26
pass 26
fail 0
```

补充回归后当前针对性验证：

```text
tests 27
pass 27
fail 0
```

新增覆盖点：

- App shell 包含 Trace 图谱视图控制区。
- 脚本包含 `TRACE_GRAPH_NODE_TYPES` 和 `applyTraceGraphControls`。
- 图谱输出可见节点数、可见边数、边列表折叠状态和节点摘要类名。
- 两个 trace bundle 使用相同 `source_id` 时，图谱保留两个 `trace_record` 节点，并分别挂到各自 `trace` 节点。
- 浏览器验证：初始 19 个节点和 19 条边；关闭 Event 节点后视图节点为 7；关闭边关系后视图边为 0；收起摘要后 `data-expanded=false`；缩放为 `130%`；console error 为 0。

## 5. 后续衔接

Trace Explorer 的下一层深化应进入跨 run 对比、按 correlation 聚焦、按失败恢复路径聚焦，以及与 Governance / Audit 查询联动。当前视图控制已经为这些能力保留了浏览器端投影边界。
