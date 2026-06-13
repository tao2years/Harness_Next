# Workbench Package Install 操作记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

让 Workbench 从只读状态面板推进到首批读写操作面：用户可以在浏览器中通过表单触发 `package install`，由 Workbench server 调用 Runtime，生成带 `registry_ref` 的 InstanceLock，并刷新页面状态。

## 2. 新增 API

```text
POST /api/packages/install
```

请求：

```json
{
  "package_id": "refactor-standard",
  "version": "latest",
  "scope": "project",
  "runtime_schema_version": 1,
  "request": "install from workbench"
}
```

响应：

```json
{
  "status": "installed",
  "package_id": "refactor-standard",
  "version": "1.0.0",
  "instanceId": "..."
}
```

## 3. 页面能力

Workbench 首屏新增 `Install Package` 表单：

- Package ID
- Version
- Scope
- Runtime Schema
- Request
- Install 按钮
- 安装状态反馈

提交成功后：

- server 调用 `installPackage`。
- Runtime 写入 InstanceLock。
- 页面重新请求 `/api/snapshot`。
- Instances 面板显示新实例。

## 4. TDD 记录

新增测试：

```text
workbench server installs a package through the runtime api
```

增强测试：

```text
workbench server serves the app shell and snapshot api
```

RED 结果：

```text
Method not allowed
The input did not match /Install Package/
```

GREEN 结果：

```text
node --test test/workbench.test.mjs
tests 4
pass 4
fail 0
```

## 5. 浏览器验证

临时 workspace：

```text
C:\Users\taos\AppData\Local\Temp\harness-workbench-browser-ec227ac092eb4a11939c844b6731939b
```

验证 URL：

```text
http://127.0.0.1:4789/
```

浏览器操作：

```text
Package ID: refactor-standard
Request: install from browser verification
Click: Install
```

结果：

```json
{
  "status": "Installed refactor-standard@1.0.0",
  "instanceCount": "1",
  "instanceText": "inst-d86dab4fe738refactor-standard@1.0.0compatibleinstall from browser verification"
}
```

浏览器 console error：

```json
[]
```

## 6. 后续缺口

- 还没有 Package publish 表单。
- 还没有 run start 表单。
- 还没有 Evidence 上传 / command evidence 表单。
- 还没有 Recovery Center 操作。
- 还没有 Evolution Inbox 操作。
