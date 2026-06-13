# Adapter Manifest Registry 记录

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`  
主题：把 Adapter 从文档概念推进为 Assembler 可校验的 manifest registry。

## 1. 目标

成品系统要求每个 Adapter 声明能力契约：

```text
adapter_id
kind
capabilities
operation
enforceability
evidence_producer
trust_level
```

本轮新增：

```text
src/runtime/adapter-registry.mjs
```

并让 `compilePackage` 在编译 Package 时校验：

- capability binding 引用的 adapter manifest 必须存在。
- capability binding 的 operation 必须被 adapter manifest 覆盖。
- binding 要求 `enforced` 时，adapter capability 也必须是 `enforced`。

## 2. 代码范围

```text
adapters/codeagentcli.manifest.json
src/runtime/adapter-registry.mjs
src/runtime/assembler.mjs
src/runtime/kernel.mjs
test/assembler.test.mjs
test/codeagentcli.test.mjs
```

CodeAgentCLI manifest 更新为成品语义：

```text
execute: enforced
agent_delegate: observed
file_edit: enforced
mcp_call: observed
```

## 3. TDD 记录

新增测试：

```text
compilePackage rejects capability bindings that are not covered by adapter manifests
```

RED：

```text
node --test test\assembler.test.mjs
fail: Missing expected rejection
```

GREEN：

```text
node --test test\assembler.test.mjs
tests 11
pass 11
fail 0
```

修复过程中发现外部 cwd 集成问题：

```text
slash command 在用户项目目录运行时，process.cwd() 不是插件根目录
```

修复方式：

```text
adapter-registry 默认从模块位置解析 D:\harness_repos\Harness_Next\adapters
```

验证：

```text
node --test test\codeagentcli.test.mjs
tests 16
pass 16
fail 0
```

## 4. 当前边界

- 当前 registry 只加载本地 `adapters/*.manifest.json`。
- 当前只做编译期 coverage 校验，还没有 runtime capability invocation。
- 当前没有 MCP、Git、CI、Human Approval manifest。
- 当前没有 adapter version、signature、remote registry。

## 5. 下一步

Adapter Runtime 后续应补齐：

```text
MCP adapter manifest
Git adapter manifest
CI adapter manifest
Human Approval adapter manifest
capability invocation event
adapter result normalization
adapter trust level validation
```

这会把多 Adapter Runtime 从“manifest coverage”推进到“统一调用与事件回传”。
