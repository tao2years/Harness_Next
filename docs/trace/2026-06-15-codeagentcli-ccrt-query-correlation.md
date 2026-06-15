# CodeAgentCLI 与 CCRT Query 级关联

更新时间：2026-06-15

## 背景

`codeagentcli.execute` 已经可以作为 Runtime Host Adapter 执行真实 `codeagentcli`，并生成 `adapter_result` Evidence。此前 Evidence 与 Trace 的关联主要依赖调用方手工在 ccrt trace row 中写入同一个 `correlation_id`，但 `codeagentcli.execute` 子进程本身没有稳定拿到 Harness correlation，因此真实 ccrt query 级关联缺少受控入口。

本轮目标是让 Runtime 在启动 `codeagentcli.execute` 前先生成 Harness correlation，并把它注入到子进程环境和 adapter result 中。这样当 `codeagentcli` 通过 `ccrt` 透传模型请求时，ccrt 可以读取同一个 correlation metadata；后续 `trace import` 或 `trace pull` 读回 ccrt 记录时，就能自动关联到对应 Evidence。

## 本次实现

`recordAdapterInvocation()` 现在会在执行真实 adapter 前创建 correlation，并传给 adapter executor：

```text
run_id / stage_id / adapter_id / operation / capability / subject
-> correlation_id
-> executeAdapterOperation(context)
-> codeagentcli child process env
-> ccrt query metadata
-> trace import / pull
-> Evidence Detail / Trace Graph correlation
```

`codeagentcli.execute` 子进程新增环境变量：

```text
HARNESS_TRACE_PROVIDER
HARNESS_TRACE_CORRELATION_ID
HARNESS_TRACE_RUN_ID
HARNESS_TRACE_STAGE_ID
HARNESS_TRACE_ADAPTER_ID
HARNESS_TRACE_OPERATION
HARNESS_TRACE_CAPABILITY
HARNESS_TRACE_SUBJECT
HARNESS_TRACE_PROMPT_HASH
HARNESS_TRACE_METADATA_JSON
CCRT_CORRELATION_ID
CCRT_SESSION_ID
CCRT_TRACE_ID
CCRT_TARGET
```

其中 `CCRT_SESSION_ID`、`CCRT_TRACE_ID`、`CCRT_TARGET` 由 adapter input 显式提供时注入；未提供时不会伪造。`HARNESS_TRACE_PROMPT_HASH` 只保存 prompt hash，不保存 raw prompt。

`adapter_result.normalized_result.refs[]` 新增：

```text
trace_correlation_id
ccrt_session_id
ccrt_trace_id
```

## 验证链路

新增测试覆盖真实子进程环境注入：

1. fake `codeagentcli` host 读取 `CCRT_CORRELATION_ID`、`HARNESS_TRACE_CORRELATION_ID`、`HARNESS_TRACE_METADATA_JSON`。
2. Runtime 生成 `adapter_result` Evidence。
3. 测试构造 ccrt JSONL，其中 trace row 使用同一个 `correlation_id`。
4. 通过 `trace import` 导入。
5. 断言 trace record 的 `correlation_id` 与 Evidence correlation 一致。

已通过：

```text
node --check src\runtime\kernel.mjs
node --check src\runtime\adapter-executor.mjs
node --check src\runtime\adapter-result.mjs
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"
node --test test\trace-import.test.mjs test\workbench.test.mjs --test-name-pattern "trace import|adapter evidence with trace records"
node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood|codeagentcli"
```

## 后续

这一轮关闭了 `codeagentcli.execute 与 ccrt trace provider 的真实 query 级关联` 的主要缺口。下一步继续验证：

- `codeagentcli.execute` 长任务超时。
- 真实模型失败后的 adapter result、Run validation 和 Recovery 链路。
