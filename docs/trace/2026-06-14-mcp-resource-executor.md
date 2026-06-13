# MCP Resource 真实执行器

日期：2026-06-14
分支：`wt/runtime-kernel-dev`

## 1. 目标

本轮目标是把 MCP resource 读取纳入 Runtime 事实链。

执行链路：

```text
adapter invoke
-> policy decision
-> approval check
-> mcp.read_resource executor
-> adapter.invocation.completed
-> adapter_result evidence
-> mcp_call normalized result
-> gate validation
```

## 2. 输入契约

`mcp.read_resource` 当前输入：

```json
{
  "resource": "context/design.md",
  "path": "context/design.md"
}
```

字段含义：

- `resource`：MCP resource 标识，进入 `mcp_call` 的 `mcp_resource` 引用。
- `path`：相对 Harness root 的本地文件路径。

路径边界：

- 执行器会把 `path` 解析到 Harness root 内。
- 路径不得逃逸到 root 外。
- 越界读取会生成 failed adapter result evidence。

## 3. 代码变更

涉及文件：

```text
src/runtime/adapter-executor.mjs
src/runtime/adapter-result.mjs
test/kernel.test.mjs
```

新增行为：

- `executeAdapterOperation()` 支持 `adapterId = mcp` 且 `operation = read_resource`。
- `mcp.read_resource` 读取 root 内本地文件资源。
- 输出包含 `resource`、`path`、`bytes`、`duration_ms`、`content`。
- `mcp_call` 归一化结果保留 `bytes` 和 `duration_ms`。
- 越界路径会失败，不会读取 root 外文件。

## 4. TDD 记录

红灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local mcp read_resource adapter"
```

失败信号：

```text
fail: expected valid, got invalid
```

原因：

```text
Runtime 尚未实现 mcp.read_resource executor。
```

绿灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local mcp read_resource adapter"
```

结果：

```text
tests 28
pass 28
fail 0
```

边界验证：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI blocks mcp read_resource paths outside the harness root"
```

结果：

```text
tests 29
pass 29
fail 0
```

## 5. 当前边界

已经具备：

- root 内本地文件资源读取。
- 资源读取结果进入统一 Adapter invocation / evidence / validation 链路。
- `mcp_call` 归一化结果包含资源引用和字节指标。
- 越界路径失败并留下可审计 evidence。

仍需继续：

- MCP server transport 生命周期。
- 资源内容的分级摘要与敏感内容策略。
- Workbench Adapter invoke 表单接入真实执行开关和输入 JSON。
- MCP resource 与 Trace Center 的 correlation key。
