# 云端配置 JSON Schema

更新时间：2026-06-15

本轮把云端用户配置契约从中文设计文档推进为机器可校验 JSON Schema。云端可以用这些 schema 校验用户提交的 ProjectProfile、HarnessSpec、InstanceConfig 和 RunRequest，Runtime 仍消费编译后的 PackageLock、InstanceLock 与 Run facts。

## 已完成

新增 schema：

```text
schemas/cloud-config/project-profile.schema.json
schemas/cloud-config/harness-spec.schema.json
schemas/cloud-config/instance-config.schema.json
schemas/cloud-config/run-request.schema.json
```

新增测试：

```text
test/cloud-config-schema.test.mjs
```

测试覆盖：

- 代表性 ProjectProfile 可通过 schema。
- 代表性 HarnessSpec 可通过 schema。
- 代表性 InstanceConfig 可通过 schema。
- 代表性 RunRequest 可通过 schema。
- `ProjectProfile.default_runtime.command` 不接受旧短命令别名，命令入口保持 `codeagentcli`。
- 空 stages、缺失 `delivery_settings.auto_advance`、非法 execution mode 会被拒绝。

## 边界

- Schema 约束云端用户输入，不替代 Runtime 的 PackageLock / InstanceLock hash 校验。
- Schema 不直接修改 Workbench UI；后续需要把 Workbench 配置面切到 schema 驱动。
- Schema 允许部分扩展对象使用 `additionalProperties: true`，用于保留 adapter、policy 和 recovery 的后续扩展空间。

## 验证命令

```text
node --check test/cloud-config-schema.test.mjs
node --test test/cloud-config-schema.test.mjs
```

## 后续优先级

1. 将 Workbench 配置面与云端配置 schema 对齐。
2. 为 schema 增加云端 API contract 示例和错误返回格式。
3. Stage executor resume / recover。
4. Lifecycle resume / recover Runtime API。
