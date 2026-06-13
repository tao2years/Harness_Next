# Package Registry 安装链路记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

补齐 Registry -> Instance 的安装链路，让 Workbench 或 CLI 不再把 PackageLock 路径当成唯一入口，而是通过 Registry 解析、兼容性检查、InstanceLock 冻结来创建可运行实例。

本轮范围：

- `package install` 从 Registry 解析 package id / version / scope。
- 安装前执行 schema compatibility check。
- 默认拒绝 deprecated package。
- InstanceLock 记录 `registry_ref` 和 `compatibility`。
- `run start --instance-lock` 可从 InstanceLock 找回冻结的 PackageLock。

## 2. Runtime API

新增：

```text
installPackage({
  root,
  packageId,
  version,
  scope,
  runtimeSchemaVersion,
  request,
  environment,
  actor,
  approver
})
```

增强：

```text
createInstance({ registryRef, compatibility })
startRun({ instanceLockPath })
```

## 3. CLI

新增命令：

```powershell
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --scope project --runtime-schema-version 1 --request <text>
```

安装结果包含：

```json
{
  "status": "installed",
  "package_id": "registry-install",
  "version": "1.0.0",
  "instanceId": "...",
  "instanceLockPath": "...",
  "registry_ref": {
    "requested_version": "latest",
    "resolved_version": "1.0.0",
    "package_hash": "..."
  },
  "compatibility": {
    "compatible": true,
    "package_schema_version": 1,
    "runtime_schema_version": 1
  }
}
```

## 4. InstanceLock 增强

新增字段：

```json
{
  "package_lock_path": "...",
  "registry_ref": {
    "package_id": "registry-install",
    "requested_version": "latest",
    "resolved_version": "1.0.0",
    "channel": "latest",
    "pin_scope": null,
    "package_hash": "...",
    "registry_record_path": "...",
    "package_lock_path": "..."
  },
  "compatibility": {
    "compatible": true,
    "package_schema_version": 1,
    "runtime_schema_version": 1,
    "checked_at": "2026-06-13T00:00:00.000Z"
  }
}
```

## 5. 运行语义

- InstanceLock 是 Runtime 的冻结输入。
- 如果 `run start` 收到 `--instance-lock` 但没有 `--package-lock`，会从 InstanceLock 的 `registry_ref.package_lock_path` 或 `package_lock_path` 找回 PackageLock。
- Registry 后续 rollback / pin / deprecate 不会静默改变已创建 Instance。
- 安装链路不会允许 deprecated package。
- 安装链路不会允许 schema 不兼容 package。

## 6. TDD 记录

新增测试：

```text
package install creates a registry-backed instance that can start a run
package install rejects deprecated and incompatible package versions
```

RED 结果：

```text
Unsupported harness command: package
```

GREEN 结果：

```text
node --test test/package-registry.test.mjs
tests 10
pass 10
fail 0
```

## 7. 验收点

1. `package install` 能从 latest 解析确定版本。
2. InstanceLock 记录 package id / resolved version / package hash。
3. InstanceLock 记录 registry_ref。
4. InstanceLock 记录 compatibility check 事实。
5. `run start --instance-lock` 能使用安装时冻结的 package。
6. deprecated package 不能安装。
7. schema incompatible package 不能安装。

## 8. 后续缺口

- install 尚未写入独立 install event ledger。
- install 尚未生成 registry-owned PackageLock copy。
- compatibility 仍只覆盖 schema version。
- Workbench UI 尚未接入 `package install`。
