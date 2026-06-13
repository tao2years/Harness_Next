# Package Registry 签名、依赖与安装账本记录

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`  
主题：把 Package Registry 从基础版本管理推进到更接近成品治理边界。

## 1. 目标

本轮深化 Package Registry 的三项治理能力：

```text
package record signature
package dependencies
package install event ledger
```

目标是让 Package Registry 更符合成品控制平面的要求：

- Package record 可校验，不再只是普通 JSON 记录。
- Package 可以声明依赖，并在 install 时解析和冻结依赖结果。
- Package install 会生成递归依赖图并检测循环依赖。
- Package install 会执行 dependency graph policy validation。
- Package 可以通过 promote 显式推进到目标 channel。
- Package pin 支持多级 scope 继承。
- Package install 不再是静默创建 InstanceLock，而是写入 registry event ledger。

## 2. 代码范围

```text
src/runtime/assembler.mjs
src/runtime/kernel.mjs
test/package-registry.test.mjs
```

Assembler 新增：

```text
dependencies[]
```

Package record 新增本地签名：

```json
{
  "signature": {
    "status": "signed",
    "algorithm": "sha256-local",
    "signer": "harness-next-local",
    "payload_hash": "<sha256>",
    "signature_hash": "<sha256>",
    "signed_at": "<iso timestamp>"
  }
}
```

Install 后新增 registry ledger：

```text
.harness/registry/events.jsonl
```

事件类型：

```text
package.installed
```

## 3. 行为变化

发布 Package 时：

- Registry 复制 registry-owned PackageLock。
- Registry version record 记录 `dependencies[]`。
- Registry version record 生成本地签名。

Promote Package 时：

- 校验目标版本存在。
- 拒绝 deprecated 版本。
- 校验 source channel 指向目标版本。
- 更新 target channel。
- 写入 `package.promoted` registry event。

解析 Package 时：

- 校验 registry record signature。
- 校验 registry-owned PackageLock hash。
- 校验 PackageLock identity。
- 当 `version = latest` 且传入多级 scope 时，从具体 scope 逐级查找父级 pin。

安装 Package 时：

- 解析目标 Package。
- 解析目标 Package 声明的依赖。
- 递归解析依赖声明的依赖。
- 拒绝缺失依赖。
- 拒绝 schema 不兼容依赖。
- 将依赖解析结果冻结到 `instance.lock.json` 的 `registry_ref.dependencies[]`。
- 将递归依赖图冻结到 `instance.lock.json` 的 `registry_ref.dependency_graph`。
- 根据 root Package 的 `policy_bundle.dependency_graph` 校验依赖图。
- 写入 `.harness/registry/events.jsonl`。

## 4. TDD 记录

新增和调整测试：

```text
package registry publishes a package version and resolves latest deterministically
package registry promotes a published version to a target channel
package registry resolves pins through parent scopes
package install resolves package dependencies and writes an install event ledger
package install writes recursive dependency graph and rejects dependency cycles
package install rejects dependencies denied by graph policy
package install rejects dependency graphs deeper than policy allows
```

RED：

```text
node --test test\package-registry.test.mjs
fail: expected signature.status signed, got unsigned
fail: .harness\registry\events.jsonl not found
```

GREEN：

```text
node --test test\package-registry.test.mjs
tests 11
pass 11
fail 0
```

覆盖点：

- package record 必须为 signed。
- signature payload hash 和 signature hash 必须是 sha256 hex。
- dependent package install 会解析 dependency。
- dependency resolved version 被写入 InstanceLock。
- dependency graph 被写入 InstanceLock 和 registry install event。
- dependency graph policy 可以阻断 denied package。
- dependency graph policy 可以阻断超过最大深度的依赖图。
- promote 会写入目标 channel 和 `package.promoted` event。
- `org/team/project` 可继承 `org/team` 或 `org` 上的 pin。
- registry event ledger 写入 `package.installed`。
- 缺失 dependency 会阻断 install。
- 循环 dependency 会阻断 install。

## 5. 当前边界

- 当前签名是本地 sha256 签名摘要，不是外部密钥签名。
- 当前没有远端 append-only audit anchor。
- 当前 dependencies 已支持递归依赖图和循环检测，还没有版本范围语义。
- 当前 install ledger 是 registry 级 hash-chained event log，不是组织级审计系统。

## 6. 下一步

Package Registry 还需要继续补齐：

```text
external signature provider
audit anchor
registry governance view
```

这批能力会把 Registry 从本地项目级治理推进到组织级 Package 控制面。
