# Workbench Run Start 操作记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

把 Workbench 从 Package Install 操作推进到 Run Console 的首批写入链路：用户可以从已安装 Instance 启动一个 Runtime Run，并在页面上看到 runs 列表和 latest run 更新。

## 2. 新增 API

```text
POST /api/runs/start
```

请求：

```json
{
  "instance_id": "inst-...",
  "run_id": "run-from-workbench",
  "request": "start from workbench"
}
```

响应来自 Runtime `startRun`：

```json
{
  "runId": "run-from-workbench",
  "runDir": "...",
  "packageLockPath": "...",
  "instanceLockPath": "..."
}
```

## 3. 页面能力

Workbench 首屏新增 `Start Run` 表单：

- Instance ID
- Run ID
- Request
- Start 按钮
- 启动状态反馈

提交成功后：

- server 根据 `instance_id` 定位 `.harness/instances/{instance-id}/instance.lock.json`。
- server 调用 `startRun`。
- Runtime 写入 run 目录、event ledger、checkpoint、state projection。
- 页面重新请求 `/api/snapshot`。
- Runs 面板显示新 run。

## 4. TDD 记录

新增测试：

```text
workbench server starts a run from an installed instance
```

增强测试：

```text
workbench server serves the app shell and snapshot api
```

RED 结果：

```text
The input did not match /Start Run/
404 !== 201
```

GREEN 结果：

```text
node --test test/workbench.test.mjs
tests 5
pass 5
fail 0
```

## 5. 验证记录

验证 workspace：

```text
C:\Users\taos\AppData\Local\Temp\harness-workbench-run-browser-7679add27d4a45e480f47a4fb52325b6
```

服务：

```text
http://127.0.0.1:4790/
```

API 写入验证：

```json
{
  "status": 201,
  "run": "run-browser-start",
  "snapshotRunCount": 1,
  "latest": "run-browser-start"
}
```

浏览器渲染验证：

```json
{
  "hasStartRun": true,
  "runCount": "1",
  "latestRun": "run-browser-start",
  "runsText": "run-browser-startrunningimplementationrefactor-standard@1.0.0"
}
```

浏览器 console error：

```json
[]
```

## 6. 后续缺口

- Run Console 还没有 validate / advance / recover 操作按钮。
- Run Console 还没有 run detail view。
- Evidence Browser 尚未接入。
- Recovery Center 尚未接入。
