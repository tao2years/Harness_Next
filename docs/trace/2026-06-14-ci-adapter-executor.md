# CI Adapter 真实执行器

本轮把 `ci.run_check` 从“调用方手填结果”推进到“Runtime 执行本地检查命令并生成 `ci_check` evidence”。CI Adapter 仍保持 observed 语义，但结果由 Runtime executor 产生，进入统一 Adapter invocation、Policy、Evidence 和 Validation 链路。

## 1. 目标

已有能力：

- Runtime 已能执行 `git.commit`。
- `adapter_result` 已有 `ci_check` 归一化契约。
- CLI 已支持 `adapter invoke --execute-adapter --input-json`。

本轮补齐：

- `ci.run_check` 真实执行器。
- 通过 `execFile` 执行本地命令，不经过 shell。
- 结果产出 `check`、`conclusion`、`exit_code`、`duration_ms`、`stdout`、`stderr`。
- 成功命令生成 valid `adapter_result`，并满足 `adapter_result: ci check` gate。

## 2. 执行链路

```text
adapter invoke
-> --execute-adapter
-> input.command / input.args
-> recordAdapterInvocation()
-> Policy / Approval
-> executeAdapterOperation()
-> ci.run_check executor
-> adapter.invocation.completed
-> adapter_result evidence
-> validateRunById()
```

## 3. 输入契约

```json
{
  "check": "unit",
  "command": "node",
  "args": ["-e", "console.log(\"ci-ok\")"]
}
```

`check` 可省略，省略时使用 `command` 作为摘要。

## 4. 代码变更

修改：

- `src/runtime/adapter-executor.mjs`
- `test/kernel.test.mjs`

## 5. TDD 记录

红灯：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local ci run_check adapter"
fail: expected valid, got invalid
```

绿灯：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local ci run_check adapter"
tests 26
pass 26
fail 0

node --test test\kernel.test.mjs
tests 26
pass 26
fail 0
```

## 6. 当前边界

- 本轮实现的是本地命令型 CI executor。
- 远程 CI provider、CI 日志拉取、矩阵任务和外部检查状态同步仍待接入。
- `ci.fetch_logs` 尚未实现。
- `stdout` / `stderr` 当前写入执行输出摘要，后续可改为 artifact snapshot 加 hash 引用。
