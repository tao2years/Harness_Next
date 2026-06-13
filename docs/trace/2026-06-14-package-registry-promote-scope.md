# Package Registry Promote 与多级 Scope Resolution

## 目标

把 Package Registry 的治理动作从 publish / rollback / pin 扩展到显式 promote，并让 scope pin 支持父级继承。

## 新增行为

- CLI 新增 `package promote`。
- Runtime 新增 `promotePackage()`。
- Promote 会把已发布且未 deprecated 的版本写入目标 channel。
- Promote 会写入 `.harness/registry/events.jsonl` 的 `package.promoted` 事件。
- Resolve 在 `version = latest` 且传入多级 scope 时，会按从具体到父级的顺序查找 pin。

## CLI 契约

```powershell
node scripts/harness-next.mjs package promote --root <repo> --package-id <package-id> --version <version> --from-channel <source> --to-channel <target> --reason <reason>
```

多级 scope resolution：

```powershell
node scripts/harness-next.mjs package resolve --root <repo> --package-id <package-id> --version latest --scope org/team/project
```

解析顺序：

```text
org/team/project
org/team
org
```

## 数据契约

Promote 写入目标 channel：

```text
schema_version
package_id
channel
version
package_hash
package_lock_path
promoted_from_channel
previous_version
promotion_reason
updated_by
updated_at
```

Resolve 返回：

```text
pin_scope
scope_resolution_chain[]
```

## TDD 记录

```text
node --test test\package-registry.test.mjs --test-name-pattern "package registry promotes|package registry resolves pins through parent scopes"
红灯:
Error: Unknown argument: --from-channel
Error: Invalid package pin scope: org/team/project

绿灯:
tests 14
pass 14
fail 0
```

## 涉及文件

```text
src/runtime/kernel.mjs
scripts/harness-next.mjs
test/package-registry.test.mjs
docs/trace/2026-06-14-package-registry-promote-scope.md
```

## 当前边界

- Promote 以 channel 为治理目标，还没有接入外部审批流。
- Scope pin 使用路径式父级继承，还没有组织目录服务。
- Version 仍是 exact version / channel 语义。
