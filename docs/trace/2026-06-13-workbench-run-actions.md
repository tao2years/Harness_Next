# Workbench Run Actions 操作记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

把 Workbench Run Console 从“能启动 run”推进到“能驱动 Runtime run 操作”：validate、advance、recover 和 recover execute 通过 Workbench server 进入 Runtime API，并刷新页面上的 run 状态。

## 2. 新增 API

```text
POST /api/runs/validate
POST /api/runs/advance
POST /api/runs/recover
```

`/api/runs/recover` 支持：

```json
{
  "run_id": "latest",
  "execute": true
}
```

## 3. 页面能力

Workbench 首屏新增 `Run Actions` 表单：

- Run ID
- Validate
- Advance
- Recover
- Recover Execute
- 操作状态反馈

操作成功后：

- server 调用对应 Runtime API。
- 页面重新请求 `/api/snapshot`。
- Runs 面板展示最新 run 状态。

## 4. TDD 记录

新增测试：

```text
workbench server validates a run and refreshes blocked state
```

增强测试：

```text
workbench server serves the app shell and snapshot api
```

RED 结果：

```text
The input did not match /Run Actions/
404 !== 200
```

GREEN 结果：

```text
node --test test/workbench.test.mjs
tests 6
pass 6
fail 0
```

## 5. 验证记录

验证 workspace：

```text
C:\Users\taos\AppData\Local\Temp\harness-workbench-actions-4c5cb425a578423aae3b861ad7cba364
```

服务：

```text
http://127.0.0.1:4791/
```

API validate 验证：

```json
{
  "validateStatus": 200,
  "reportStatus": "fail",
  "runStatus": "blocked",
  "blockedReason": "missing_required_evidence"
}
```

浏览器渲染验证：

```json
{
  "hasRunActions": true,
  "runCount": "1",
  "latestRun": "run-actions-browser",
  "runsText": "run-actions-browserblockedimplementationrefactor-standard@1.0.0"
}
```

浏览器 console error：

```json
[]
```

## 6. 后续缺口

- Evidence Browser 尚未接入，用户还不能在 Workbench 提供 evidence。
- Run detail view 尚未实现。
- Recovery Center 尚未做独立视图。
- advance / recover API 已接入，但还缺浏览器交互级专项验证。
