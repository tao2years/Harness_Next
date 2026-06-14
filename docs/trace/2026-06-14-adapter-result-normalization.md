# Adapter Result 归一化

本轮把 `adapter_result` 从按调用方原样记录推进到 Runtime 统一归一化记录。目标是让 Git、CI、MCP、Human Approval、CodeAgentCLI 等 Adapter 的执行结果进入同一类 Evidence 语义：上层校验、Workbench 展示、Trace 关联和后续恢复都读取稳定字段，不依赖各 Adapter 自己的输出形状。

## 1. 目标

Adapter invocation 已经具备 Runtime API、CLI、Workbench API 和事件账本。本轮补齐它进入 Evidence 后的结果契约：

- `adapter_result` evidence 不再保存原始 `output` 字段。
- Runtime 保存 `normalized_result`，用于机器校验和控制面展示。
- Runtime 保存 `output_hash`，用于保留原始输出的可追溯摘要。
- Evidence 校验以 `normalized_result.status` 为准。
- Workbench snapshot 直接暴露归一化结果，避免界面依赖 Adapter 私有字段。
- Workbench Evidence Detail 展示 `normalized_result`、refs、metrics、diagnostics 和 correlation 摘要，不展示原始 adapter output。

## 2. 结果契约

`normalized_result` 当前字段：

```text
schema_version
adapter_id
operation
capability
status
kind
summary
refs[]
metrics{}
diagnostics[]
```

字段含义：

- `schema_version`：结果契约版本。
- `adapter_id`：来源 Adapter。
- `operation`：Adapter operation。
- `capability`：Package capability binding。
- `status`：调用结果状态。
- `kind`：跨 Adapter 的结果类型。
- `summary`：控制面可展示摘要。
- `refs[]`：可审计引用，例如 commit sha、CI conclusion、MCP tool、审批决策。
- `metrics{}`：持续时间等结构化指标。
- `diagnostics[]`：错误或诊断信息。

Evidence payload 当前形态：

```text
adapter_id
operation
capability
status
normalized_result
output_hash
error
```

`error` 仅在失败路径存在。

## 3. 首批归一化类型

当前已内置以下类型：

- `git_commit`：从 `git.commit` 输出中提取 `commit_sha` 和 `branch`。
- `ci_check`：从 `ci.run_check` 输出中提取 `conclusion`、`url` 和 `duration_ms`。
- `mcp_call`：从 MCP 输出中提取 `tool` 或 `resource`。
- `human_decision`：从审批输出中提取 `decision` 和 `approver`。

其他 Adapter operation 会生成稳定的通用类型：

```text
{adapter_id}_{operation}
```

## 4. 代码变更

新增：

- `src/runtime/adapter-result.mjs`

修改：

- `src/runtime/kernel.mjs`
- `src/runtime/evidence.mjs`
- `test/kernel.test.mjs`
- `test/workbench.test.mjs`

关键行为：

- `recordAdapterInvocation()` 在创建 `adapter_result` evidence 前调用 `normalizeAdapterResult()`。
- Runtime 对原始 `output` 生成 `sha256` 摘要并写入 `output_hash`。
- `validateEvidencePayload("adapter_result")` 改为读取 `payload.normalized_result.status`。
- Workbench `renderEvidenceDetail()` 对 `adapter_result` 展开归一化摘要字段。

## 5. TDD 记录

红灯：

```text
node --test test\kernel.test.mjs test\workbench.test.mjs
fail: normalized_result 未生成
fail: Workbench adapter invoke 返回仍依赖 payload.output
```

绿灯：

```text
node --test test\kernel.test.mjs test\workbench.test.mjs
tests 42
pass 42
fail 0
```

Workbench detail 回归：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench evidence detail renders normalized adapter result fields"
tests 22
pass 22
fail 0
```

## 6. 当前边界

- 本轮只定义 Runtime 内部统一结果契约，不把 Git、CI、MCP 的真实外部执行器一并接入。
- 原始输出当前只以哈希进入 Evidence payload；后续若需要保存原始输出，应进入 artifact 区并带独立 hash、policy 和可见性标记。
- `kind`、`refs` 和 `metrics` 已进入 Workbench Evidence Detail；Trace Center、Recovery routing 后续可继续读取这些稳定字段。
