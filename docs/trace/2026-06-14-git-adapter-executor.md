# Git Adapter 真实执行器

本轮把 Adapter invocation 从“调用方提供结果”推进到“Runtime 执行本地 Adapter 并生成结果”。首批执行器选择 `git.commit`，因为它可以在本地仓库内完成、可验证、能产生稳定的 commit sha，并且与 Evidence、Policy、Approval、Event Ledger 的主链路直接相关。

## 1. 目标

已有能力：

- Runtime 能按 package capability binding 调用 Adapter。
- Runtime 能生成 `adapter.invocation.requested`、`adapter.invocation.completed` 和 `adapter_result` evidence。
- `adapter_result` 已有统一归一化契约。

本轮补齐：

- CLI 新增 `--execute-adapter`，让 Runtime 执行 Adapter。
- CLI 新增 `--input-json`，传递 Adapter 执行输入。
- Runtime 新增 Adapter executor 层。
- `git.commit` 通过本地 `git` 命令执行真实提交。
- Evidence 中的 `normalized_result.refs[]` 写入真实 `commit_sha`。

## 2. 执行链路

```text
adapter invoke
-> parse --execute-adapter / --input-json
-> recordAdapterInvocation()
-> Policy / Approval
-> executeAdapterOperation()
-> git add -A
-> git commit -m <message>
-> git rev-parse HEAD
-> adapter.invocation.completed
-> adapter_result evidence
-> validateRunById()
```

## 3. 代码变更

新增：

- `src/runtime/adapter-executor.mjs`

修改：

- `src/runtime/kernel.mjs`
- `scripts/harness-next.mjs`
- `test/kernel.test.mjs`

## 4. TDD 记录

红灯：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a real git commit adapter"
fail: Unknown argument: --execute-adapter
```

绿灯：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a real git commit adapter"
tests 25
pass 25
fail 0

node --test test\kernel.test.mjs
tests 25
pass 25
fail 0
```

## 5. 当前边界

- 本轮只实现 `git.commit` 的真实执行器。
- `ci.run_check`、`mcp.invoke`、`mcp.read_resource`、`human_approval.request_decision` 仍待接入真实执行器。
- 执行器当前运行在本地仓库工作区，安全边界依赖 Package policy、approval、Adapter manifest 和 Git 本身；后续需要补 Adapter 级超时、输出截断、工作区路径约束和更细粒度错误类型。
