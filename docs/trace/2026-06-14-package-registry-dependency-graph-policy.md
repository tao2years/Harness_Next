# Package Registry Dependency Graph Policy Validation

## 目标

把 Package install 的递归依赖图纳入 root Package 的治理策略，避免依赖图生成后仍把不合规依赖冻结进 InstanceLock。

## 新增行为

- Registry version record 保存 root PackageLock 的 `policy_bundle`。
- `installPackage()` 在生成 `dependency_graph` 后、写入 InstanceLock 前执行 graph policy validation。
- `policy_bundle.dependency_graph.denied_packages[]` 可以阻断指定依赖包。
- `policy_bundle.dependency_graph.max_depth` 可以限制递归依赖深度。

## 策略契约

```json
{
  "policy": {
    "rules": [],
    "dependency_graph": {
      "denied_packages": ["base-rules"],
      "max_depth": 1
    }
  }
}
```

校验点：

```text
registry_ref.dependency_graph.nodes[]
```

当前 root node 不参与 `denied_packages` 校验；策略作用在依赖节点上。

## TDD 记录

```text
node --test test\package-registry.test.mjs --test-name-pattern "package install rejects dependencies denied by graph policy"
红灯:
AssertionError: Missing expected rejection

绿灯:
tests 15
pass 15
fail 0

node --test test\package-registry.test.mjs --test-name-pattern "package install rejects dependency graphs deeper than policy allows"
红灯:
AssertionError: Missing expected rejection

绿灯:
tests 16
pass 16
fail 0
```

## 涉及文件

```text
src/runtime/kernel.mjs
test/package-registry.test.mjs
docs/trace/2026-06-14-package-registry-dependency-graph-policy.md
```

## 当前边界

- 当前支持 deny package 和 max depth 两类 graph policy。
- 当前 graph policy 作用于 install 阶段。
- 当前还没有组织级策略继承、外部策略仓库或远端审计锚点。
