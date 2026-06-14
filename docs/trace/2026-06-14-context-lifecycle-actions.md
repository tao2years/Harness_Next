# Context 生命周期动作产品化

日期：2026-06-14

## 目标

本轮把 Context Lifecycle 从 `loaded / injected / frozen` 事实推进到可操作的运行控制能力。Runtime 提供 distill、unload、promote 三类动作，Workbench 提供对应 API 和操作入口，并把动作结果纳入 snapshot 与页面展示。

该能力对应完整目标系统中的上下文治理：

```text
按 Stage / Task 装载、注入、裁剪、压缩、卸载、冻结和提升上下文
```

## 产品链路

```text
Package context_plan
-> Run materialize context plan
-> context.loaded / context.injected / context.frozen
-> context.distilled / context.unloaded / context.promoted
-> Workbench Context 生命周期
-> .harness/specs/references/
```

## 新增能力

- Runtime 新增 `distillContext()`。
- Runtime 新增 `unloadContext()`。
- Runtime 新增 `promoteContext()`。
- CLI 新增：

```powershell
node scripts\harness-next.mjs context distill --root <repo> --run-id <run> --context-id <id> --summary <text>
node scripts\harness-next.mjs context unload --root <repo> --run-id <run> --context-id <id> --reason <reason>
node scripts\harness-next.mjs context promote --root <repo> --run-id <run> --context-id <id> --target .harness\specs\references\<id>.md
```

- Workbench 新增：
  - `POST /api/contexts/distill`
  - `POST /api/contexts/unload`
  - `POST /api/contexts/promote`
- Workbench Context 面板新增动作表单。
- Workbench snapshot 的 `contexts[]` 新增：
  - `distilled_count`
  - `unloaded_count`
  - `promoted_count`
  - item summary
  - target path
  - distilled / unloaded / promoted event refs

## 持久化文件

Runtime 会写入：

```text
.harness/runs/{run_id}/context/distilled/{context_id}.json
.harness/runs/{run_id}/context/unloaded/{context_id}.json
.harness/runs/{run_id}/context/promoted/{context_id}.json
.harness/specs/references/{context_id}.md
.harness/runs/{run_id}/events.jsonl
```

事件类型：

```text
context.distilled
context.unloaded
context.promoted
```

## 验证

目标测试：

```powershell
node --test test\assembler.test.mjs --test-name-pattern "context lifecycle"
node --test test\workbench.test.mjs --test-name-pattern "context lifecycle|serves the app shell"
```

结果：

```text
assembler context slice: tests 13, pass 13, fail 0
workbench context slice: tests 30, pass 30, fail 0
```

覆盖点：

- `distillContext()` 写入 distilled JSON 和 `context.distilled` 事件。
- `unloadContext()` 写入 unloaded JSON 和 `context.unloaded` 事件。
- `promoteContext()` 写入 promoted JSON、promoted Markdown 和 `context.promoted` 事件。
- Workbench API 可执行 distill / unload / promote。
- Workbench snapshot 暴露 distilled / unloaded / promoted 计数和事件引用。
- Workbench app shell 暴露 Context 动作表单和三类 API 调用。

## 当前边界

- distill 当前支持显式 summary；未提供 summary 时使用确定性文本摘要。
- promote 当前写入 `.harness/specs/references/`；后续需要接入规则库、团队偏好和 Governance / Audit report。
- 后续追踪 `docs/trace/2026-06-14-context-drift-validation.md` 已补充 Context drift validation。
