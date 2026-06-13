# ccrt Trace Provider Pull 记录

日期：2026-06-13  
分支：`wt/runtime-kernel-dev`  
主题：把 Trace Plane 从“文件导入”推进到“从 ccrt SQLite / REST provider 拉取”。

## 1. 目标

已有能力：

```text
trace attach
trace import --path <json-or-jsonl>
```

本轮新增能力：

```text
trace pull --from sqlite
trace pull --from rest
```

这让 Harness Run 可以直接从 ccrt / LLM Router 的真实 provider 读取 trace，而不是先要求人工导出文件。拉取后的 trace 仍遵守 Harness 的隐私边界：不保存 raw request body 或 raw response body，只保存 hash、元数据、token 统计和 source 引用。

## 2. 本地参考依据

参考仓库：

```text
D:\harness_repos\Harness_Next\ref_material\llm_router
```

关键文件：

```text
ref_material\llm_router\proxy\src\db.ts
ref_material\llm_router\proxy\src\apiServer.ts
```

ccrt SQLite 默认位置：

```text
proxy\data\traces.db
```

ccrt REST API：

```text
GET /api/sessions
GET /api/sessions/:id/traces
GET /api/traces/:id
```

## 3. 代码范围

```text
src/runtime/trace-provider.mjs
src/runtime/kernel.mjs
scripts/harness-next.mjs
test/trace-provider.test.mjs
```

新增 Runtime 入口：

```text
pullTraceProvider
```

新增 provider reader：

```text
pullCcrtTraceRows
```

新增 CLI：

```powershell
node scripts/harness-next.mjs trace pull --root <repo> --run-id latest --provider ccrt --from sqlite --db-path <traces.db> --session-id <session-id> --label <label>
node scripts/harness-next.mjs trace pull --root <repo> --run-id latest --provider ccrt --from rest --base-url http://127.0.0.1:3001 --session-id <session-id> --label <label>
```

可选过滤：

```text
--trace-id <trace-id>
--limit <count>
```

## 4. SQLite 行为

SQLite reader 使用当前 Node 可执行文件启动子进程，并在子进程中通过 `node:sqlite` 读取数据库。

这样做的原因：

- 不引入 `better-sqlite3` 等 native 依赖。
- 不依赖 Python 或系统 sqlite CLI。
- 子进程带 `--no-warnings`，避免 Node experimental SQLite warning 污染测试输出。
- 主进程只接收 JSON rows。

读取字段贴近 ccrt `traces` 表：

```text
id
session_id
agent
port
protocol
timestamp
request_method
request_path
request_headers
request_body
response_status
response_headers
response_body
duration_ms
model
tokens_input
tokens_output
note
tags
starred
```

写入 Harness bundle 前会移除 raw body，只留下 body hash。

## 5. REST 行为

REST reader 读取：

```text
/api/sessions/{session_id}/traces
```

随后逐条读取：

```text
/api/traces/{trace_id}
```

这样可以拿到完整 trace detail，用于计算 request / response body hash。Harness bundle 中仍不保存 raw body。

## 6. Harness 写入事实

拉取后写入：

```text
.harness/runs/{run-id}/traces/{trace-id}.json
.harness/runs/{run-id}/events.jsonl
```

事件类型：

```text
trace.pulled
```

bundle source：

```text
ccrt_sqlite
ccrt_rest
```

隐私策略：

```json
{
  "raw_payload_stored": false,
  "raw_payload_policy": "hash_only"
}
```

## 7. TDD 记录

新增测试：

```text
test/trace-provider.test.mjs
```

RED：

```text
node --test test\trace-provider.test.mjs
fail: Unknown argument: --from
```

GREEN：

```text
node --test test\trace-provider.test.mjs
tests 2
pass 2
fail 0
```

全量验证：

```text
npm test
tests 100
pass 100
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

测试覆盖：

- 从 ccrt SQLite schema 拉取 `session-sqlite`。
- 从 ccrt REST API 拉取 `session-rest`。
- 生成标准 trace bundle。
- 写入 `trace.pulled` event。
- token 统计正确。
- session id 统计正确。
- request / response body hash 存在。
- raw prompt / raw answer 不进入 bundle。
- SQLite provider 不引入 native npm dependency。

## 8. 当前边界

- 当前 provider 支持 `ccrt`，不支持其他 trace provider。
- SQLite reader 依赖当前 Node 24 的 `node:sqlite` 能力。
- REST reader 当前读取 session trace list 后逐条读取 detail。
- 当前 Workbench 还没有 Trace Provider 面板，仍通过 CLI 拉取。
- 当前 trace pull 不是 gate evidence，只是 Trace Plane 事实；验收仍需要 command evidence、file artifact、human decision 等证据。
