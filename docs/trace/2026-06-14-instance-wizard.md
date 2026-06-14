# Instance Wizard

更新时间：2026-06-14 21:18:42 +08:00

## 目标

把模板实例化和变更工作区继续推进到可运行实例边界，使链路从：

```text
Template -> Change -> Package
```

继续闭合为：

```text
Template -> Change -> Package -> Instance -> Runtime
```

Instance Wizard 负责把 PackageLock 与运行边界绑定，生成可追踪、可恢复、可审计的 `instance.lock.json`。

## 已落地能力

- Runtime 新增 `createInstanceWizard()`。
- Runtime `createInstance()` 支持写入 `source_ref`。
- Instance Wizard 支持从 change workspace 解析 PackageLock：
  - 优先读取 `.harness/changes/{change_id}/template.instantiation.json` 中的 `package_lock_path`。
  - 如果没有模板实例化记录，则读取 `.harness/changes/{change_id}/package.spec.json` 并重新编译 PackageLock。
  - 也支持直接传入显式 `packageLockPath`。
- Instance Wizard 生成：
  - `.harness/instances/{instance_id}/instance.lock.json`
  - `.harness/instances/{instance_id}/wizard.json`
  - `.harness/changes/{change_id}/instance.wizard.json`
- `instance.lock.json` 的 `source_ref` 保留：
  - change id
  - template ref
  - package ref
  - package lock path
- `wizard.json` 记录：
  - `status`
  - `source_ref`
  - `instance_id`
  - `instance_hash`
  - `instance_lock_path`
  - `package_ref`
  - 创建人和创建时间
- CLI 新增：
  - `instance wizard`
  - 支持 `--change-id`
  - 支持 `--package-lock`
  - 支持 `--environment`
  - 复用 `--instance-config-json` / `--instance-config-file`
- Workbench 新增：
  - `POST /api/instances/wizard`
  - `Instance Wizard` 面板
  - repo set、target paths、permissions、adapter bindings、secret profile、delivery settings 表单
- Workbench snapshot 的 `instances[]` 新增：
  - `source_ref`
  - `wizard`
- Workbench Instance 卡片展示来源 change、模板 id 和 wizard 状态。
- `POST /api/packages/install` 现在也会透传结构化 `instance_config`，使 registry-backed install 与 wizard 使用同一套边界配置。

## 关键文件

- `src/runtime/kernel.mjs`
- `scripts/harness-next.mjs`
- `src/workbench/model.mjs`
- `src/workbench/server.mjs`
- `test/kernel.test.mjs`
- `test/codeagentcli.test.mjs`
- `test/workbench.test.mjs`

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test\kernel.test.mjs --test-name-pattern "instance"
node --test test\codeagentcli.test.mjs
node --test test\workbench.test.mjs --test-name-pattern "template center|app shell|installs a package"
```

覆盖点：

- Runtime 可从模板实例化产生的 change workspace 创建 InstanceLock。
- Runtime 写入 `source_ref`，保留 change/template/package 来源。
- Runtime 持久化 instance 级 `wizard.json` 与 change 级 `instance.wizard.json`。
- 生成的 InstanceLock 可以直接启动 Run。
- CLI 可解析 `instance wizard`。
- Workbench app shell 暴露 Instance Wizard 表单和 API。
- Workbench API 可从 change workspace 生成 Instance。
- Workbench snapshot 可以看到 instance 的 wizard 状态、来源 change、来源 template 和权限边界。

## 后续缺口

- Instance Wizard 仍需要可视化步骤状态和配置校验提示。
- Instance Wizard 仍需要与 Package Registry 的 publish / install 决策统一编排。
- Secret profile 仍需要真实密钥 provider、签名校验和租户级 scope。
- Delivery settings 仍需要自动推进策略、失败退避和人工接管策略。
- Instance Wizard 仍需要接入模板参数 schema，做到从模板参数到实例边界的自动推荐。
