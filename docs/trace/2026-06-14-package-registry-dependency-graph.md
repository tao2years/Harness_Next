# Package Registry 递归依赖图

## 目标

把 Package install 的依赖治理从直接依赖解析推进到递归依赖图，并在安装前检测循环依赖。

## 新增行为

- `installPackage()` 会生成完整 `dependency_graph`。
- `instance.lock.json` 的 `registry_ref` 写入 `dependency_graph`。
- `.harness/registry/events.jsonl` 的 `package.installed` 事件写入 `dependency_graph`。
- 依赖图包含 root package、所有递归依赖节点和依赖边。
- 依赖链回到当前路径内的 package 时阻断安装。

## 数据契约

`registry_ref.dependencies[]` 继续保留一层直接依赖，方便现有调用方读取。

完整图写入：

```text
registry_ref.dependency_graph.schema_version
registry_ref.dependency_graph.root
registry_ref.dependency_graph.nodes[]
registry_ref.dependency_graph.edges[]
```

节点字段：

```text
package_id
requested_version
resolved_version
package_hash
package_lock_path
registry_record_path
scope
depth
```

边字段：

```text
from
to
package_id
requested_version
resolved_version
scope
```

## TDD 记录

```text
node --test test\package-registry.test.mjs --test-name-pattern "package install writes recursive dependency graph and rejects dependency cycles"
红灯:
TypeError: Cannot read properties of undefined (reading 'root')

绿灯:
tests 12
pass 12
fail 0
```

## 涉及文件

```text
src/runtime/kernel.mjs
test/package-registry.test.mjs
docs/trace/2026-06-14-package-registry-dependency-graph.md
```

## 当前边界

- 当前 graph 固化安装时的解析结果。
- 当前仍使用 exact version / channel 语义，还没有版本范围解析。
- 当前签名仍为本地 sha256 摘要，不是外部密钥签名。
