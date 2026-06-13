# MCP Adapter 真实执行器

日期：2026-06-14
分支：`wt/runtime-kernel-dev`

## 1. 目标

本轮目标是把 MCP 从 Adapter manifest 覆盖推进到 Runtime 真实执行链路。

落点：

```text
adapter invoke
-> policy decision
-> approval check
-> mcp.invoke executor
-> adapter.invocation.completed
-> adapter_result evidence
-> mcp_call normalized result
-> gate validation
```

## 2. 输入契约

`mcp.invoke` 当前本地执行输入：

```json
{
  "tool": "repo.inspect",
  "command": "node",
  "args": ["-e", "console.log(\"mcp-ok\")"]
}
```

字段含义：

- `tool`：MCP tool 名称，进入 `mcp_call` 的 `mcp_tool` 引用。
- `command`：本地工具运行命令。
- `args`：命令参数数组。

当前执行器使用 `execFile`，工作目录固定为 Harness root，不经过 shell。

## 3. 代码变更

涉及文件：

```text
src/runtime/adapter-executor.mjs
src/runtime/adapter-result.mjs
test/kernel.test.mjs
```

新增行为：

- `executeAdapterOperation()` 支持 `adapterId = mcp` 且 `operation = invoke`。
- `mcp.invoke` 执行结果包含 `tool`、`exit_code`、`duration_ms`、`stdout`、`stderr`。
- `mcp_call` 归一化结果保留 `duration_ms`。
- `adapter_result` evidence 的 `normalized_result.kind = mcp_call`。

## 4. TDD 记录

红灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local mcp invoke adapter"
```

失败信号：

```text
fail: expected valid, got invalid
```

原因：

```text
Runtime 尚未实现 mcp.invoke executor，adapter_result 无法成为 valid evidence。
```

绿灯：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local mcp invoke adapter"
```

结果：

```text
tests 27
pass 27
fail 0
```

## 5. 当前边界

已经具备：

- 本地 MCP tool runner 形式的 `mcp.invoke`。
- 统一 Adapter invocation / evidence / validation 链路。
- `mcp_call` 归一化结果和耗时指标。

仍需继续：

- `mcp.read_resource` 真实执行器。
- MCP server session / transport 生命周期。
- Workbench Adapter invoke 表单接入真实执行开关和输入 JSON。
- MCP 输出与 Trace Center 的 correlation key。
