# Context Lifecycle 运行事实

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 1. 背景

成品系统要求 Runtime Kernel 构建 scoped context，并把 Context 纳入 Policy、Evidence、Recovery、Trace 和 Evolution 的治理边界。此前 Context 主要停留在设计文档和 MCP resource 读取能力上，没有进入 PackageLock 和 Run 事件事实链。

本轮把 Context Lifecycle 的第一层产品化为确定性契约和运行事实：Assembler 输出 `context_plan`，Runtime 在 Run 启动时物化 context plan，并记录 loaded、injected、frozen 事件。

## 2. 本轮落地

涉及文件：

```text
src/runtime/assembler.mjs
src/runtime/kernel.mjs
test/assembler.test.mjs
```

新增 PackageLock 字段：

```text
context_plan.schema_version
context_plan.items[]
```

Context item 字段：

```text
context_id
source
path
required
lifecycle[]
stage_refs[]
```

支持的 lifecycle action：

```text
load
inject
distill
unload
freeze
promote
```

本轮 Runtime 已物化：

```text
context.loaded
context.injected
context.frozen
```

## 3. 运行产物

Run 启动后写入：

```text
.harness/runs/{run-id}/context/plan.json
.harness/runs/{run-id}/context/frozen/{context-id}.json
```

`context.frozen` 记录：

- context id
- source
- source path
- context hash
- frozen path
- status
- reason

如果 context item 指向 repo 内文件，冻结 hash 使用文件字节 hash。路径必须留在 Harness root 内。可选文件不存在时记录 `missing_optional_source`；必需文件不存在时阻断 Run 启动。

## 4. 验收

已通过：

```powershell
node --test test\assembler.test.mjs --test-name-pattern "context lifecycle|multi-stage|entry stage"
```

结果：

```text
tests 12
pass 12
fail 0
```

新增覆盖点：

- `compilePackage` 输出确定性 `context_plan`。
- `startRun` 写入 `context/plan.json`。
- `startRun` 生成 `context.loaded`、`context.injected`、`context.frozen` 事件。
- `context/frozen/{context-id}.json` 保存 source path 和 64 位十六进制 hash。

## 5. 后续衔接

下一层应继续把 `distill`、`unload` 和 `promote` 做成显式 Runtime API，并让 Workbench 展示 context plan、frozen context、context drift 和 promotion target。
