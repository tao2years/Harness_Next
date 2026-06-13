# Workbench Package Publish 与 Registry-owned PackageLock 记录

日期：2026-06-13

## 1. 工作范围

本轮补齐 Workbench 从结构化 Spec 产生 Registry Package 的写入链路：

```text
Spec JSON
-> compilePackage
-> PackageLock
-> publishPackage
-> Registry version record
-> Registry channel record
-> Workbench snapshot
```

同时加固 Package Registry 的锁文件边界：发布后的 Registry record 不再指向可被后续编译覆盖的源 PackageLock，而是指向 Registry 自己持有的 PackageLock 副本。

## 2. 新增行为

Workbench 新增 HTTP API：

```text
POST /api/packages/publish
```

请求字段：

```json
{
  "channel": "latest",
  "source": "workbench",
  "spec": {
    "package_id": "workbench-publish",
    "version": "1.0.0",
    "gates": [
      {
        "gate_id": "tests",
        "required_evidence": [
          {
            "kind": "command_result",
            "subject": "npm test"
          }
        ]
      }
    ]
  }
}
```

页面新增：

```text
Publish Package
Spec JSON
Channel
Source
```

## 3. Registry-owned PackageLock

发布成功后，Registry version record 指向：

```text
.harness/registry/packages/{package-id}/locks/{version}-{package-hash}.package.lock.json
```

version record 继续保留 source path：

```text
source.path = 原始 PackageLock 路径
package_lock_path = Registry-owned PackageLock 路径
```

该边界保证：

- 同一 `package_id@version` 的不同 package hash 仍会被拒绝。
- 后续编译同名同版本 Spec 不会污染已发布版本。
- `package resolve` 从 Registry-owned PackageLock 读取和校验。
- 如果 Registry-owned PackageLock 自身漂移，resolve 仍会失败。

## 4. TDD 记录

新增 Workbench 成功路径测试：

```text
workbench server compiles and publishes a package spec through the runtime api
```

新增 Workbench 失败原子性测试：

```text
workbench package publish failure does not drift the published package lock
```

调整 Package Registry 测试：

```text
package registry publishes a package version and resolves latest deterministically
package registry resolves from registry-owned locks and rejects registry lock drift
```

## 5. 验证记录

定向验证：

```text
node --test test/workbench.test.mjs
tests 10
pass 10
fail 0
```

```text
node --test test/package-registry.test.mjs
tests 10
pass 10
fail 0
```

隔离工作区 API 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-publish-file-evidence-20260613-221543
url: http://127.0.0.1:4791/
package_id: browser-publish-file
registry_package_lock_path: .harness/registry/packages/browser-publish-file/locks/1.0.0-cd0d28da7b01c3c0ff4ccf36a64be0ea9df1476184d065b873375e42c60fe0e0.package.lock.json
source_package_lock_path: .harness/packages/browser-publish-file/1.0.0/package.lock.json
```

浏览器渲染验证：

```json
{
  "title": "Harness_Next Workbench",
  "hasPublishPackage": true,
  "packageCount": "1",
  "packagesText": "browser-publish-filelatest: 1.0.01 versions1.0.0 published",
  "consoleErrors": []
}
```

完整验证在 `docs/PROGRESS.md` 中维护。

## 6. 后续缺口

- Package signature。
- Package dependency compatibility。
- Package promote。
- 多级 scope 解析。
- install event ledger。
