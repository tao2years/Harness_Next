# 云端 InstanceConfig 草稿进入 Instance Wizard

日期：2026-06-15

## 目标

让 Workbench 配置中心保存的 `InstanceConfig` 草稿进入实例化链路，生成具体项目边界下的 InstanceLock。

目标链路：

```text
InstanceConfig -> InstanceLock -> Runtime Run Boundary
```

## 实现范围

Workbench API 增强：

```text
POST /api/instances/wizard
POST /api/packages/install
```

这些接口现在支持：

```json
{
  "instance_config_source": "cloud_config"
}
```

当 `instance_config_source` 为 `cloud_config` 时，接口会读取配置中心的 `instance_config` 草稿，并按 `schemas/cloud-config/instance-config.schema.json` 校验。

## 字段映射

云端契约使用：

```text
repo_set[].path
```

Runtime Instance 内部使用：

```text
repo_set[].root
```

API 边界会将 `path` 映射为 `root`，不改变云端契约字段。

## Workbench 接入

“Instance Wizard”表单新增：

```text
使用 InstanceConfig 草稿生成
```

该按钮会提交：

```json
{
  "instance_config_source": "cloud_config"
}
```

旧的表单字段仍保留，用于调试和兼容已有流程。

## 验证

更新测试：

```text
test/workbench.test.mjs
```

覆盖：

- 保存 cloud `InstanceConfig` 草稿。
- 使用 cloud `InstanceConfig` 草稿调用 Instance Wizard。
- 生成 InstanceLock。
- Workbench snapshot 展示 cloud `InstanceConfig` 传入的 `target_paths` 和 `delivery_settings`。

已通过：

```text
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "cloud InstanceConfig|app shell"
```

## 下一步

1. 用配置中心 RunRequest 驱动 lifecycle / run 启动。
2. 将 ProjectProfile 默认 runtime / trace / policy 接入配置中心默认值推导。
3. 将 schema validation finding 纳入发布前治理审查。
4. Stage executor resume / recover。
