# 云端 HarnessSpec 草稿进入 Runtime 主链路

日期：2026-06-15

## 目标

让 Workbench 配置中心保存的 `HarnessSpec` 草稿不只停留在展示和保存层，而是可以直接进入成品主链路：

```text
HarnessSpec -> Package -> Instance -> Runtime -> Run
```

## 实现范围

Runtime 配置模块新增：

```text
loadCloudConfig({ root, configType })
```

该函数会：

- 优先读取 `.harness/cloud-config/harness-spec.json` 草稿。
- 没有草稿时使用默认 `HarnessSpec`。
- 按 `schemas/cloud-config/harness-spec.schema.json` 校验。
- 返回配置来源、hash、草稿路径和配置内容。

Workbench API 增强：

```text
POST /api/packages/publish
POST /api/lifecycle/start
POST /api/templates/create
```

这些接口现在支持：

```json
{
  "spec_source": "cloud_config"
}
```

当 `spec_source` 为 `cloud_config` 时，接口会读取配置中心的 `harness_spec`，而不是要求调用方传入 `spec_json`。

Workbench UI 增强：

- “发布 Package”表单新增“使用 HarnessSpec 草稿发布”按钮。
- “Lifecycle Orchestrator”表单新增“使用 HarnessSpec 草稿启动”按钮。
- 旧的 `spec_json` 输入仍保留，用于调试和兼容已有流程。

## 边界

本轮只把 `HarnessSpec` 接入 compile / publish / lifecycle。

`InstanceConfig` 和 `RunRequest` 仍是下一步：

- `InstanceConfig` 需要接入 Instance Wizard。
- `RunRequest` 需要接入 run / lifecycle 启动参数。

## 验证

新增和更新测试：

```text
test/cloud-config.test.mjs
test/workbench.test.mjs
```

覆盖：

- `loadCloudConfig()` 可读取已保存草稿。
- Workbench 可从保存的 cloud `HarnessSpec` 发布 Package。
- Workbench 可从保存的 cloud `HarnessSpec` 启动 Lifecycle，并生成 Package、Instance 和 Run facts。

已通过：

```text
node --check src/runtime/cloud-config.mjs
node --check src/workbench/server.mjs
node --check test/cloud-config.test.mjs
node --check test/workbench.test.mjs
node --test test/cloud-config.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "cloud HarnessSpec|cloud config|app shell|compiles and publishes"
```

## 下一步

1. 用配置中心 InstanceConfig 驱动 Instance Wizard。
2. 用配置中心 RunRequest 驱动 lifecycle / run 启动。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
