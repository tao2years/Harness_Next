# 云端 RunRequest 草稿启动 Run

日期：2026-06-15

## 目标

让 Workbench 配置中心保存的 `RunRequest` 草稿进入运行启动链路，直接创建 Runtime Run，并把单次运行输入写入 Runtime facts。

目标链路：

```text
RunRequest -> InstanceLock -> Run -> RunRequest Facts
```

## 实现范围

Workbench API 增强：

```text
POST /api/runs/start
```

该接口现在支持：

```json
{
  "run_request_source": "cloud_config"
}
```

当 `run_request_source` 为 `cloud_config` 时，接口会读取配置中心的 `run_request` 草稿，并按 `schemas/cloud-config/run-request.schema.json` 校验。

当前使用字段：

- `request`：作为 Run 请求说明。
- `instance_ref`：作为要加载的 Instance ID。
- `spec_ref`：写入 `run.request.json`。
- `inputs`：写入 `run.request.json`，并在事件中记录 input keys。
- `execution`：写入 `run.request.json` 和 `run.json` 摘要，并在事件中记录 execution mode。
- `trace`：写入 `run.request.json` 和 `run.json` 摘要，并在事件中记录 trace provider。

Runtime 运行目录新增：

```text
.harness/runs/{run_id}/run.request.json
```

运行事件新增：

```text
run.request.captured
```

该事件记录：

- `run_request_hash`
- `input_keys`
- `execution_mode`
- `trace_provider`

## Workbench 接入

“启动 Run”表单新增：

```text
使用 RunRequest 草稿启动
```

旧的 `instance_id` / `request` 表单字段仍保留，用于调试和兼容已有流程。

## 边界

RunRequest 已作为运行事实保存。后续如果 `execution.auto_advance` 要直接驱动自动执行，需要再接入 Stage Executor 调度策略；如果 `inputs` 要自动分发给 capability，需要再接入 Stage input resolver。

## 验证

更新测试：

```text
test/kernel.test.mjs
test/workbench.test.mjs
```

覆盖：

- 保存 cloud `RunRequest` 草稿。
- 使用 cloud `RunRequest` 草稿启动 Run。
- Run 使用草稿里的 `instance_ref` 和 `request`。
- Runtime 写入 `run.request.json`。
- Runtime 写入 `run.request.captured` 事件。
- Workbench snapshot 展示 `run_request` 摘要。
- Workbench snapshot 展示启动后的 Run。

已通过：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "startRun"
node --test test/workbench.test.mjs --test-name-pattern "cloud RunRequest|app shell"
```

## 下一步

1. 将 `RunRequest.execution.auto_advance` 接入 Stage Executor 调度策略。
2. 将 `RunRequest.inputs` 接入 Stage input resolver / capability invocation。
3. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
4. 将 schema validation finding 纳入发布前治理审查。
5. Stage executor resume / recover。
