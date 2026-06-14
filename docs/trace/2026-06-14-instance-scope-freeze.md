# Instance 冻结范围深化

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 1. 背景

Instance 的权威语义是：这次在什么项目、什么环境、什么权限和什么参与者边界下运行哪个 Package。此前 InstanceLock 已能绑定 Package、request、environment、actor、approver、adapter 和 registry ref，但冻结范围仍偏窄，无法完整表达 repo set、workspace、target path、permission、secret、policy override 和 delivery setting。

本轮把 InstanceLock 扩展为更完整的运行上下文冻结契约，并让 CLI、Runtime、Workbench snapshot 共同承认这些字段。

## 2. 本轮落地

涉及文件：

```text
src/runtime/kernel.mjs
scripts/harness-next.mjs
src/workbench/model.mjs
src/workbench/server.mjs
test/kernel.test.mjs
test/workbench.test.mjs
```

新增 InstanceLock 字段：

```text
repo_set[]
branch
workspace
target_paths[]
permissions[]
adapter_bindings[]
secret_profile
policy_overrides
delivery_settings
```

这些字段参与 `instance_hash` 计算。Run 启动时复制的 `instance.lock.json` 保留同一份冻结边界。

## 3. CLI 入口

`instance create` 和 `package install` 均支持结构化 Instance 配置：

```powershell
node scripts/harness-next.mjs instance create --root <repo> --package-lock <package.lock.json> --instance-config-file <instance.config.json>
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --instance-config-json "<json>"
```

`--instance-config-json` 与 `--instance-config-file` 互斥。

## 4. 保护规则

- `workspace.root` 必须留在 Harness root 内。
- `target_paths[]` 必须留在 Harness root 内。
- 未显式配置时生成稳定默认值：primary repo、当前分支、local workspace、`.` target、observed 默认权限、CodeAgentCLI runtime host、无 secret profile、manual delivery。
- adapter id、repo id、secret profile id 使用安全 path segment 校验。

## 5. Workbench 可见性

Workbench snapshot 现在暴露：

```text
instances[].repo_set
instances[].workspace
instances[].target_paths
instances[].permissions
instances[].adapter_bindings
instances[].secret_profile
instances[].policy_overrides
instances[].delivery_settings
runs[].repo_set
runs[].workspace
runs[].target_paths
runs[].permissions
runs[].adapter_bindings
```

Instances 面板展示 Repo、Branch、Target、Permission、Adapter 和 Secret 摘要。

## 6. 验收

已通过：

```powershell
node --test test\kernel.test.mjs --test-name-pattern "Instance|instance|startRun writes"
node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes"
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
git diff --check
```

结果：

```text
kernel related tests 35 pass
workbench tests 27 pass
npm test 137 pass
codeagentcli plugin validate passed
git diff --check passed with LF/CRLF working-copy warnings only
```

浏览器验收：

```text
Workbench title: Harness_Next Workbench
Instance summary rendered: Repo / Branch / Target / Permission / Adapter / Secret
console_errors: []
```

新增覆盖点：

- 完整 Instance 配置进入 `instance.lock.json`。
- Instance hash 覆盖扩展字段。
- workspace 和 target 越界路径被拒绝。
- CLI 从 `instance.config.json` 读取结构化配置。
- Workbench snapshot 暴露冻结字段。

## 7. 后续衔接

下一层应把这些冻结边界接入 Governance / Audit 视图，并让 Policy validation 校验受控 mutation 是否落在 Instance 权限、target path、adapter binding 和 secret profile 允许范围内。
