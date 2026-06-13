# Workbench Trace Center 记录

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`  
主题：把 ccrt Trace Provider Pull 接入 Workbench，形成 Trace Center 的首批可操作面板。

## 1. 目标

已有能力：

```text
trace import
trace pull --from sqlite
trace pull --from rest
```

本轮把 provider 拉取能力接入 Workbench：

```text
Workbench Trace Center
-> POST /api/traces/pull
-> Runtime pullTraceProvider
-> .harness/runs/{run-id}/traces/{trace-id}.json
-> snapshot.traces[]
-> Trace Center 摘要展示
```

Trace Center 的目标是让 Run Console 具备首批 Trace Explorer 能力。它展示 trace 来源、记录数、token、session、model 和 run 关联，不展示 raw prompt 或 raw response。

## 2. 代码范围

```text
src/workbench/model.mjs
src/workbench/server.mjs
test/workbench.test.mjs
```

新增 snapshot 字段：

```text
traces[]
runs[].trace_count
```

新增 Workbench API：

```http
POST /api/traces/pull
```

请求字段：

```json
{
  "run_id": "latest",
  "provider": "ccrt",
  "from": "rest",
  "base_url": "http://127.0.0.1:3001",
  "db_path": null,
  "session_id": "session-id",
  "trace_id": null,
  "limit": 200,
  "label": "Workbench trace pull"
}
```

Workbench 页面新增面板：

```text
Trace Center
```

面板支持：

- 从 REST provider 拉取。
- 从 SQLite provider 拉取。
- 按 session id 或 trace id 限定范围。
- 设置记录上限。
- 设置 label。
- 展示 trace bundle 摘要。

## 3. 隐私边界

Workbench snapshot 只暴露摘要：

```text
trace_id
provider
label
source
privacy
stats
records[].hashes
records[].call
records[].tokens
```

其中 `source` 在 Workbench snapshot 中只暴露：

```json
{
  "kind": "ccrt_rest"
}
```

不暴露：

```text
request_body
response_body
raw prompt
raw response
headers
base_url
db_path
完整上下文
```

Trace 仍然只是观测材料，不能替代 gate evidence。验收仍依赖 command evidence、file artifact、human decision、review decision 等可验证证据。

## 4. TDD 记录

新增测试：

```text
workbench trace center pulls ccrt REST traces and exposes trace summaries
```

RED：

```text
node --test test\workbench.test.mjs
fail: app shell missing Trace Center
fail: POST /api/traces/pull returned 404
```

GREEN：

```text
node --test test\workbench.test.mjs
tests 17
pass 17
fail 0
```

测试覆盖：

- Workbench app shell 包含 Trace Center。
- snapshot 默认包含空 `traces[]`。
- `POST /api/traces/pull` 调用 Runtime trace provider。
- REST provider session list 和 trace detail 被拉取。
- snapshot 中包含 `ccrt_rest` source。
- token 统计为 `15/6`。
- record count 为 `2`。
- raw prompt 与 raw answer 不进入 snapshot。
- provider base URL 不进入 snapshot。

## 5. 浏览器验证

验证目录：

```text
D:\harness_repos\Harness_Next_E2E\workbench-trace-center-20260613-233215
```

Workbench URL：

```text
http://127.0.0.1:4862/
```

验证结果：

```text
title: Harness_Next Workbench
trace_id: trace-60b2a0632cd3cb6c
run_id: run-browser-trace-center
source: ccrt_rest
records: 2
tokens: 15/6
session: session-browser-trace
model: claude-sonnet-4
console_errors: []
raw prompt in UI: false
raw response in UI: false
```

Trace Center 页面展示文本：

```text
trace-60b2a0632cd3cb6c
run-browser-trace-center · Browser trace center pull
ccrt
ccrt_rest · records 2 · tokens 15/6
session-browser-trace · claude-sonnet-4
```

## 6. 当前边界

- Trace Center 当前展示 bundle 摘要，还没有 trace detail drilldown。
- 当前没有 provider 配置保存功能，每次拉取从表单输入。
- 当前没有 SQLite 路径选择器，只支持手工输入路径。
- 当前没有把 trace record 与 event timeline 做逐条关联展示。
- 当前没有跨 provider adapter registry，仅接入 `ccrt`。

## 7. 下一步

Trace Center 后续应进入 Trace Explorer：

```text
trace bundle list
-> trace record detail
-> event / evidence / checkpoint correlation
-> provider deep link
-> redaction policy view
-> replay-oriented timeline
```

这会把 Trace 从“可拉取摘要”推进到“可排查、可回放、可关联”的运行观测面。
