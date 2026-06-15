# 云端 RunRequest 草稿启动 Run

日期：2026-06-15

## 目标

让 Workbench 配置中心保存的 `RunRequest` 草稿进入运行启动链路，直接创建 Runtime Run。

目标链路：

```text
RunRequest -> InstanceLock -> Run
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

## Workbench 接入

“启动 Run”表单新增：

```text
使用 RunRequest 草稿启动
```

旧的 `instance_id` / `request` 表单字段仍保留，用于调试和兼容已有流程。

## 边界

本轮先把 RunRequest 接到 Run 创建入口。

后续还需要把以下字段正式写入 Runtime run facts：

- `spec_ref`
- `inputs`
- `execution`
- `trace`

## 验证

更新测试：

```text
test/workbench.test.mjs
```

覆盖：

- 保存 cloud `RunRequest` 草稿。
- 使用 cloud `RunRequest` 草稿启动 Run。
- Run 使用草稿里的 `instance_ref` 和 `request`。
- Workbench snapshot 展示启动后的 Run。

已通过：

```text
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "cloud RunRequest|app shell"
```

## 下一步

1. 将 `RunRequest.inputs`、`execution`、`trace` 写入 Runtime run facts。
2. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
