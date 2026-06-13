# Package Registry 治理记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

把 Package Registry 从“可发布、可解析”推进到“可治理、可回拨、可冻结、可安装前检查”的运行控制面能力。

本轮范围：

- deprecate：保留历史版本，但默认解析拒绝 deprecated 版本。
- rollback：只能通过显式治理动作移动 channel，不能靠重新 publish 暗中回拨。
- pin / unpin：按 scope 冻结解析结果，解除后回到当前 channel。
- compatibility check：安装前检查 Package schema 与 Runtime schema 是否兼容。
- resolve drift check：解析时重新校验 PackageLock，防止 registry record 指向的锁文件漂移。

## 2. Runtime API

新增：

```text
deprecatePackage({ root, packageId, version, reason, actor })
rollbackPackage({ root, packageId, version, channel, reason, actor })
pinPackage({ root, packageId, version, scope, reason, actor })
unpinPackage({ root, packageId, scope })
checkPackageCompatibility({ root, packageId, version, runtimeSchemaVersion, scope, allowDeprecated })
```

加强：

```text
resolvePackage({ root, packageId, version, scope, allowDeprecated })
publishPackage({ root, packageLockPath, channel, source })
```

## 3. CLI

新增命令：

```powershell
node scripts/harness-next.mjs package deprecate --root <repo> --package-id <package-id> --version <version> --reason <reason>
node scripts/harness-next.mjs package rollback --root <repo> --package-id <package-id> --version <version> --channel latest --reason <reason>
node scripts/harness-next.mjs package pin --root <repo> --package-id <package-id> --version <version> --scope project --reason <reason>
node scripts/harness-next.mjs package unpin --root <repo> --package-id <package-id> --scope project
node scripts/harness-next.mjs package check-compatibility --root <repo> --package-id <package-id> --version latest --runtime-schema-version 1
```

`resolve` 增强参数：

```powershell
node scripts/harness-next.mjs package resolve --root <repo> --package-id <package-id> --version latest --scope project --allow-deprecated
```

## 4. 文件结构

新增 pin 文件：

```text
.harness/
  registry/
    pins/
      {scope}/
        {package-id}.json
```

deprecated version record 会保留原有 package hash、source、signature、compatibility，并增加：

```json
{
  "status": "deprecated",
  "deprecation": {
    "reason": "unsafe policy contract",
    "deprecated_by": "system",
    "deprecated_at": "2026-06-13T00:00:00.000Z"
  }
}
```

rollback 后 channel record 会增加：

```json
{
  "previous_version": "1.1.0",
  "rolled_back_from": "1.1.0",
  "rollback_reason": "restore stable contract"
}
```

pin record：

```json
{
  "schema_version": 1,
  "package_id": "registry-governance",
  "scope": "project",
  "version": "1.0.0",
  "package_hash": "...",
  "package_lock_path": "...",
  "reason": "freeze delivery"
}
```

## 5. 治理不变量

- 同一个 `package_id@version` 仍然不可变。
- deprecated 版本不删除，保证历史 Instance / Run 仍可追溯。
- 默认 resolve 不返回 deprecated 版本；显式 `--allow-deprecated` 只用于历史追溯。
- rollback 只移动 channel 指针，不改写 version record。
- rollback 不能指向 missing 或 deprecated 版本。
- scope pin 优先于 channel；unpin 后回到当前 channel。
- 重新 publish 已存在版本不能用来把 channel 暗中回拨，必须使用 `package rollback`。
- resolve 会重新读取 `package_lock_path` 并校验 PackageLock hash、package id、version 与 registry record 一致。

## 6. TDD 记录

新增测试：

```text
package registry deprecates a version and rejects default resolution of deprecated packages
package registry rolls a channel back to a published non-deprecated version
package registry pins and unpins scoped resolution
package registry checks runtime schema compatibility before install
package registry rejects implicit channel rewinds through publish
package registry rejects package lock drift during resolution
```

RED 结果：

```text
Unsupported harness command: package
Unknown argument: --scope
Unknown argument: --runtime-schema-version
Missing expected rejection
```

GREEN 结果：

```text
node --test test/package-registry.test.mjs
tests 8
pass 8
fail 0
```

## 7. 验收点

1. Package 可被 deprecated，且默认 resolve 会拒绝。
2. deprecated 版本可通过 `--allow-deprecated` 做历史追溯。
3. latest channel 可显式 rollback 到已发布且未 deprecated 的版本。
4. rollback 会记录 previous version 和 reason。
5. rollback 到 deprecated 版本会被拒绝。
6. project scope pin 会覆盖 latest 解析。
7. unpin 后解析回到当前 latest。
8. compatibility check 能识别 schema mismatch。
9. 重新 publish 已存在旧版本不能暗中移动 latest。
10. resolve 能发现 PackageLock 漂移。

## 8. 后续缺口

- signature 仍是 `unsigned`，尚未接入签名和校验。
- dependency compatibility 尚未实现。
- scope 目前是单层显式值，尚未实现 org / team / project 解析优先级。
- 当时 Package channel 推进动作还没有进入 Registry API。
- Registry 仍记录 PackageLock 路径，没有生成 registry-owned PackageLock 副本。
- compatibility 当前只检查 schema version，尚未覆盖 adapter / capability / policy / evidence contract。

后续补齐记录：

- `docs/trace/2026-06-14-package-registry-signature-dependencies.md`
- `docs/trace/2026-06-14-package-registry-dependency-graph.md`
- `docs/trace/2026-06-14-package-registry-dependency-graph-policy.md`
- `docs/trace/2026-06-14-package-registry-promote-scope.md`
