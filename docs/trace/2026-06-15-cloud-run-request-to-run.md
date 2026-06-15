# 云端 RunRequest 草稿启动 Run

日期：2026-06-15

## 目标

让 Workbench 配置中心保存的 `RunRequest` 草稿进入运行启动链路，直接创建 Runtime Run，把单次运行输入写入 Runtime facts，驱动 Stage Executor 的默认输入与自动推进策略，并在 automatic 模式下触发 Runtime 自动执行。

目标链路：

```text
RunRequest -> InstanceLock -> Run -> RunRequest Facts -> Stage Executor -> Auto Driver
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

## Stage Executor 接入

`executeCurrentStage()` 现在会读取：

```text
.harness/runs/{run_id}/run.request.json
```

当调用方没有显式传入 stage inputs 时，Runtime 会使用 `RunRequest.inputs`。

输入匹配顺序保持不变：

```text
capability_id
adapter_id.operation
operation
default
```

当调用方显式传入 inputs 时，显式输入覆盖 `RunRequest.inputs` 的同名顶层 key。

`RunRequest.execution.auto_advance` 现在会作为 Stage Executor 的默认自动推进策略。调用方显式传入 `autoAdvance` 时仍优先生效。

Stage execution record 新增：

```text
input_source.run_request_hash
input_source.run_request_input_keys
input_source.explicit_input_keys
```

## 自动执行 Driver

Runtime 新增：

```text
executeRunAutoDriver()
```

当 `RunRequest.execution` 满足以下条件时，Workbench 的 Run start API 会在创建 Run 后触发自动执行：

```json
{
  "mode": "automatic",
  "auto_advance": true
}
```

Auto Driver 会循环调用 `executeCurrentStage()`，直到：

- Run completed。
- Run blocked。
- Run approval_required。
- Run validated 但没有继续推进。
- 达到 stage 数量上限。

运行目录新增：

```text
.harness/runs/{run_id}/executions/auto/{driver_id}.json
```

运行事件新增：

```text
run.auto_driver.started
run.auto_driver.completed
```

## Workbench 接入

“启动 Run”表单新增：

```text
使用 RunRequest 草稿启动
```

旧的 `instance_id` / `request` 表单字段仍保留，用于调试和兼容已有流程。

## 边界

RunRequest 已作为运行事实保存，并能驱动 Stage Executor 默认输入、自动推进策略和 automatic 模式下的 Runtime 自动执行。后续如果要支持长任务后台队列、租约和暂停恢复，需要在 Auto Driver 之上补异步 scheduler。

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
- `executeCurrentStage()` 可使用 `RunRequest.inputs` 执行 capability。
- `executeCurrentStage()` 可使用 `RunRequest.execution.auto_advance` 控制是否推进。
- `executeRunAutoDriver()` 可按 automatic RunRequest 连续执行 stage。
- Workbench Run start 可触发 automatic RunRequest 自动执行。
- Workbench snapshot 展示启动后的 Run。

已通过：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "startRun"
node --test test/kernel.test.mjs --test-name-pattern "executeCurrentStage|RunRequest inputs"
node --test test/kernel.test.mjs --test-name-pattern "executeRunAutoDriver|executeCurrentStage uses RunRequest"
node --test test/workbench.test.mjs --test-name-pattern "cloud RunRequest|app shell"
node --test test/workbench.test.mjs --test-name-pattern "cloud RunRequest|execute stage uses saved cloud|app shell"
node --test test/workbench.test.mjs --test-name-pattern "auto-drives automatic|execute stage uses saved cloud|cloud RunRequest|app shell"
```

## 下一步

1. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
2. 将 schema validation finding 纳入发布前治理审查。
3. Stage executor resume / recover。
4. Auto Driver 常驻 daemon / scheduler、跨 run 调度、worker 心跳和失败重试。
