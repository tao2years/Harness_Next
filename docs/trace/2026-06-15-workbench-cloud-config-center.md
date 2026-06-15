# Workbench 云端配置契约中心

日期：2026-06-15

## 目标

把云端用户配置契约从文档和 JSON Schema 推进到 Workbench 可操作能力。Workbench 需要直接展示并保存 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest 四类用户可编辑配置，配置保存前必须按本地 schema 校验，并留下事件账本，方便云端对接、审计和回退。

## 实现范围

新增 Runtime 配置模块：

```text
src/runtime/cloud-config.mjs
```

该模块提供：

- `buildCloudConfigCenter()`：读取四类配置 schema、默认配置、已保存草稿和事件账本。
- `saveCloudConfigDraft()`：校验并保存配置草稿。
- `readCloudConfigSchema()`：读取本地 schema。
- `validateCloudConfig()`：按 JSON Schema 子集校验用户配置。
- `defaultCloudConfig()`：生成四类配置对象的默认草稿。

草稿保存位置：

```text
.harness/cloud-config/project-profile.json
.harness/cloud-config/harness-spec.json
.harness/cloud-config/instance-config.json
.harness/cloud-config/run-request.json
.harness/cloud-config/events.jsonl
```

## Workbench 接入

Workbench snapshot 新增：

```text
snapshot.cloud_configs
```

Workbench API 新增：

```text
GET  /api/cloud-config
POST /api/cloud-config/save
```

Workbench 首页新增“云端配置契约”面板：

- 展示四类配置对象。
- 展示 schema 文件名、配置 hash、保存时间、保存 actor 和校验状态。
- 点击配置卡片可把当前配置载入编辑器。
- 保存配置草稿时按 schema 校验。
- 保存成功后写入 `.harness/cloud-config/events.jsonl`。

## 边界

用户保存的是可编辑草稿，不是 PackageLock、InstanceLock 或 Runtime facts。

Runtime facts 仍由运行时写入：

```text
events
evidence
checkpoint
trace
policy decision
hook gateway record
evolution candidate
```

云端可以同步、索引和展示这些事实，但不能用用户配置覆盖事实链。

## 验证

已新增测试：

```text
test/cloud-config.test.mjs
```

覆盖：

- Workbench 配置中心暴露四类用户可编辑对象。
- 默认配置全部通过 schema。
- 保存配置草稿会写入事件账本。
- `ProjectProfile.default_runtime.command` 只接受 `codeagentcli`。
- Workbench app shell 暴露配置面板和保存 API。

已通过：

```text
node --check src/runtime/cloud-config.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/cloud-config.test.mjs
node --check test/workbench.test.mjs
node --test test/cloud-config.test.mjs test/cloud-config-schema.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "workbench server serves the app shell and snapshot api"
```

## 下一步

1. 用配置中心的 HarnessSpec 直接驱动 compile / publish，减少旧表单里的 `spec_json` 分叉。
2. 用配置中心的 InstanceConfig 直接驱动 Instance Wizard。
3. 用配置中心的 RunRequest 直接驱动 lifecycle / run 启动。
4. Stage executor resume 与 Lifecycle recover Runtime API 已落地，后续深化后台托管、审批联动和治理审计。
