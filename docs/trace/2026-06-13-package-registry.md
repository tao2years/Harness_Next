# Package Registry 记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

补齐 Package Registry 的首批本地能力，让 Package 从“编译后散落在 packages 目录”推进到“可发布、可解析、可追溯、不可静默覆盖”的 Registry 对象。

成品边界：

- Package Registry 是一等模块。
- Runtime 必须加载确定版本的 PackageLock。
- 同一个 package id / version 一旦发布，不能被不同 package hash 覆盖。
- `latest` 是 channel 指针，不是运行事实源。

## 2. 新增 Runtime API

```text
publishPackage({ root, packageLockPath, channel, source })
resolvePackage({ root, packageId, version })
listPackages({ root })
```

## 3. CLI

新增命令：

```powershell
node scripts/harness-next.mjs package publish --root <repo> --package-lock <package.lock.json> --channel latest --source workbench
node scripts/harness-next.mjs package resolve --root <repo> --package-id <package-id> --version latest
node scripts/harness-next.mjs package list --root <repo>
```

## 4. 文件结构

```text
.harness/
  registry/
    packages/
      {package-id}/
        versions/
          {version}.json
        channels/
          latest.json
```

版本记录：

```json
{
  "schema_version": 1,
  "package_id": "registry-flow",
  "version": "1.0.0",
  "package_hash": "...",
  "spec_hash": "...",
  "status": "published",
  "package_lock_path": "...",
  "source": {
    "kind": "workbench",
    "path": "..."
  },
  "compatibility": {
    "schema_version": 1
  },
  "signature": {
    "status": "unsigned"
  }
}
```

channel 记录：

```json
{
  "schema_version": 1,
  "package_id": "registry-flow",
  "channel": "latest",
  "version": "1.0.0",
  "package_hash": "...",
  "package_lock_path": "...",
  "updated_at": "..."
}
```

## 5. 不可变语义

发布同一个 `package_id@version` 时：

- 如果 package hash 相同，允许幂等发布并更新 channel。
- 如果 package hash 不同，拒绝发布。

错误：

```text
Package version is immutable
```

## 6. TDD 记录

新增测试：

```text
package registry publishes a package version and resolves latest deterministically
package registry rejects publishing the same version with a different package hash
```

RED 结果：

```text
Error: Unknown argument: publish
```

GREEN 结果：

```text
node --test test/package-registry.test.mjs
tests 2
pass 2
fail 0
```

## 7. 验收点

1. `package publish` 能发布 PackageLock。
2. 发布后生成 version record。
3. 发布后生成 latest channel。
4. `package resolve --version latest` 能解析到确定版本。
5. `package list` 能列出包和版本。
6. PackageLock hash 漂移会被拒绝。
7. 同版本不同 package hash 不能覆盖已发布版本。

## 8. 后续缺口

- signature 仍是 `unsigned`，尚未接入签名。
- 首批 deprecate / rollback / pin / unpin / schema compatibility check 已在 `docs/trace/2026-06-13-package-registry-governance.md` 落地。
- dependency compatibility、adapter/capability compatibility、promote、多级 scope 解析尚未实现。
- Registry 仍记录 PackageLock 路径，没有生成 registry-owned PackageLock 副本。
- Workbench UI 尚未接入 Registry。
