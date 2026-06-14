# Workbench Context 生命周期控制面

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 目标

把 Runtime 已经持久化的 Context Lifecycle 事实接入 Workbench，使控制面能够直接审视 `context_plan`、`context.loaded`、`context.injected`、`context.frozen` 和 frozen context hash。

这块能力属于目标系统中的 Context 治理平面，服务于完整主链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 已落地能力

- Workbench snapshot 新增 `contexts[]`。
- 每个 `contexts[]` 分组按 Run 汇总 context lifecycle 事实。
- 读取 `.harness/runs/{run-id}/context/plan.json`，暴露 context item、source、path、required、lifecycle、stage refs。
- 读取 `.harness/runs/{run-id}/events.jsonl` 中的 `context.loaded`、`context.injected`、`context.frozen` 事件。
- 读取 `.harness/runs/{run-id}/context/frozen/*.json`，暴露 frozen status、source path、context hash、frozen time 和 reason。
- Workbench 页面新增“Context 生命周期”面板。
- 面板按 Run 展示 item count、loaded count、injected count、frozen count。
- 面板按 context item 展示生命周期事件序号、状态、来源路径、stage refs 和 hash 摘要。
- 后续追踪 `docs/trace/2026-06-14-context-lifecycle-actions.md` 已补充 distill / unload / promote Runtime API、CLI、Workbench API 和操作面。

## 数据边界

当前 Context 控制面只读取 Runtime 已落盘事实：

- 计划事实来自 `context/plan.json`。
- 生命周期事件来自 Run event ledger。
- 冻结内容摘要来自 `context/frozen/{context-id}.json`。
- Workbench 不复制原始 context 内容，只展示路径、状态和 hash。

## 验证

本轮新增断言覆盖：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes|serves the app shell"
```

验证点：

- `snapshot.contexts[0].run_id` 指向当前 Run。
- `loaded_count`、`injected_count`、`frozen_count` 均进入快照。
- context item 保留 `context_id`、`status` 和 64 位 hex `context_hash`。
- loaded / injected / frozen 三类事件摘要进入 item events。
- Workbench HTML 暴露 `context-lifecycle` 容器。
- Workbench `/app.js` 暴露 `renderContextLifecycle` 渲染逻辑。

## 后续延伸

- 后续追踪 `docs/trace/2026-06-14-context-drift-validation.md` 已补充 context drift validation。
- 将 Context 控制面与 Governance / Audit 面板联动。
- 将 context hash 与 Evidence / Trace / Recovery 详情建立跳转关系。
- 将 promoted context 进入规则库和团队偏好库的治理流程。
