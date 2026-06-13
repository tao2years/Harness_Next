# ccrt Trace Import 记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

把 Trace Plane 从“只 attach 外部链接”推进到“可导入 ccrt / LLM Router trace 导出数据，并形成 Harness run 内可审计事实”。

边界：

- Trace 是观测材料，不是 Evidence。
- Trace 不能单独满足 required gate。
- 默认不保存 raw prompt / raw response。
- raw request / response 只进入 hash，方便排查漂移和关联。

## 2. 本地参考

ccrt / LLM Router 的本地事实：

```text
ref_material/llm_router
```

关键字段来自：

```text
ref_material/llm_router/proxy/src/db.ts
ref_material/llm_router/web/lib/types.ts
```

ccrt SQLite 默认路径：

```text
proxy/data/traces.db
```

本轮不引入 SQLite 原生依赖，先支持 JSON / JSONL / 导出对象导入。

## 3. 新增 Runtime API

```text
importTraceFile({ root, runId, path, provider, label })
```

支持输入：

- JSON 数组。
- JSON 对象。
- `{ traces: [...] }`。
- `{ records: [...] }`。
- JSONL。

## 4. CLI

新增命令：

```powershell
node scripts/harness-next.mjs trace import --root <repo> --run-id latest --provider ccrt --path <trace.jsonl> --label "ccrt session"
```

## 5. 输出文件

路径：

```text
.harness/runs/{run-id}/traces/{trace-id}.json
```

结构要点：

```json
{
  "schema_version": 1,
  "trace_id": "trace-...",
  "run_id": "run-...",
  "provider": "ccrt",
  "label": "ccrt session",
  "source": {
    "kind": "file",
    "path": "ccrt-traces.jsonl",
    "content_hash": "..."
  },
  "privacy": {
    "raw_payload_stored": false,
    "raw_payload_policy": "hash_only"
  },
  "stats": {
    "record_count": 2,
    "tokens_input": 19,
    "tokens_output": 8
  },
  "records": [
    {
      "record_id": "tr-...",
      "source_id": "trace-1",
      "session_id": "session-a",
      "agent": "codeagent_cli",
      "protocol": "anthropic",
      "model": "claude-sonnet-4",
      "request": {
        "method": "POST",
        "path": "/v1/messages"
      },
      "response": {
        "status": 200
      },
      "tokens": {
        "input": 12,
        "output": 5,
        "cache": 0
      },
      "hashes": {
        "raw_record_hash": "...",
        "request_body_hash": "...",
        "response_body_hash": "..."
      }
    }
  ]
}
```

## 6. Event

导入后写入：

```text
trace.imported
```

事件包含：

- `trace_refs`
- `provider`
- `record_count`
- `source_hash`

## 7. TDD 记录

新增测试：

```text
trace import ingests ccrt JSONL as hashed trace facts without raw bodies
```

RED 结果：

```text
Error: Unsupported harness command: trace
```

GREEN 结果：

```text
node --test test/trace-import.test.mjs
tests 1
pass 1
fail 0
```

## 8. 验收点

1. `trace import` 能导入 ccrt JSONL。
2. Run 内生成 trace bundle。
3. Trace bundle 记录 provider、label、source hash、record stats。
4. 每条 record 记录 session、agent、protocol、model、request path、response status、tokens。
5. raw request / response 不写入 bundle。
6. raw request / response hash 写入 bundle。
7. Event ledger 写入 `trace.imported`。

## 9. 后续缺口

- 尚未直接读取 ccrt SQLite。
- 尚未从 ccrt REST API 拉取 session traces。
- 尚未在 MOCO dogfood 中接入真实 ccrt session。
- 尚未做 Trace Browser UI。
