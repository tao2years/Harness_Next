# 云端 ProjectProfile 默认值推导

更新时间：2026-06-15

本轮把 ProjectProfile 从“可保存的孤立项目设置”推进为配置中心默认值推导来源。云端保存项目级仓库、团队、运行器、Trace 和目标路径后，未显式保存的 HarnessSpec、InstanceConfig、RunRequest 默认草稿会从 ProjectProfile 推导，减少用户重复填写，并让云端项目设置进入主链路。

## 1. 目标

完整链路要求用户配置的是工程流程意图，平台补齐治理与运行事实。ProjectProfile 是项目级意图的入口，应影响后续配置草稿：

```text
ProjectProfile
-> HarnessSpec 默认 runtime capability / trace
-> InstanceConfig 默认 repo / target paths / actors / adapter bindings
-> RunRequest 默认 spec_ref / trace
```

## 2. 实现

改动文件：

```text
src/runtime/cloud-config.mjs
test/cloud-config.test.mjs
```

新增默认值解析路径：

```text
buildCloudConfigCenter()
loadCloudConfig()
  -> resolvedDefaultCloudConfig()
  -> resolveEffectiveProjectProfile()
  -> resolveEffectiveHarnessSpec()
```

行为：

- `ProjectProfile` 默认值仍由 `defaultProjectProfile()` 生成。
- 保存了有效 `ProjectProfile` 草稿后，配置中心会用它推导其他对象默认草稿。
- 保存了有效 `HarnessSpec` 草稿后，默认 `RunRequest.spec_ref` 会引用该 spec 的 `package_id` 和 `version`。
- 无效草稿不会参与默认值推导，会回退到内置默认值。

## 3. 字段映射

| 来源 | 目标 | 说明 |
|---|---|---|
| `ProjectProfile.default_runtime.adapter_id` | `HarnessSpec.capability_bindings[].adapter_id` | 默认 Runtime Host Adapter |
| `ProjectProfile.default_runtime.adapter_id` | `HarnessSpec.stages[].capabilities[]` | 默认能力为 `{adapter_id}.execute` |
| `ProjectProfile.default_runtime.adapter_id` | `InstanceConfig.adapter_bindings[].adapter_id` | 默认实例 Adapter |
| `ProjectProfile.default_runtime.adapter_id` | `InstanceConfig.permissions[].capability` | 默认实例权限 |
| `ProjectProfile.default_trace` | `HarnessSpec.trace` | 流程级 Trace 默认值 |
| `ProjectProfile.default_trace` | `RunRequest.trace` | 单次运行 Trace 默认值 |
| `ProjectProfile.workspace.default_target_paths[]` | `InstanceConfig.target_paths[]` | 默认目标路径 |
| `ProjectProfile.team.owners[]` | `InstanceConfig.actors[]` | 默认实例参与者 |
| 有效 `HarnessSpec.package_id/version` | `RunRequest.spec_ref` | 默认运行目标 Package |

## 4. 验证

新增测试：

```text
cloud config defaults derive HarnessSpec InstanceConfig and RunRequest from ProjectProfile
```

已验证：

```text
node --check src/runtime/cloud-config.mjs
node --check test/cloud-config.test.mjs
node --test test/cloud-config.test.mjs
```

测试证明：

- 保存 `ProjectProfile.default_trace.required = true` 后，默认 HarnessSpec 和 RunRequest 都继承该 Trace 要求。
- 保存 `workspace.default_target_paths = ["src", "test"]` 后，默认 InstanceConfig 继承目标路径。
- 保存 `team.owners = ["alice", "bob"]` 后，默认 InstanceConfig 生成对应 actors。
- 保存 HarnessSpec 草稿后，默认 RunRequest 引用该 spec 的 `package_id` 和 `version`。

## 5. 当前边界

- 当前只做默认值推导，不自动覆盖用户已经保存的 HarnessSpec、InstanceConfig 或 RunRequest 草稿。
- `default_policy_set_ids` 已在 `docs/trace/2026-06-15-project-profile-default-policy-sets.md` 进入默认策略集治理审查。
- 非 `codeagentcli` 的 runtime adapter 仍需要对应 adapter manifest 覆盖 `execute` operation，否则后续编译或运行会被 adapter coverage 校验阻断。

## 6. 后续

1. ProjectProfile 默认策略集已接入发布前治理审查，后续需要在配置中心展示解析来源。
2. 将 schema validation finding 纳入 Governance Audit Report。
3. 在 Workbench 配置中心展示“默认值来自 ProjectProfile”的来源提示。
