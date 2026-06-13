# Workbench 首批可用界面记录

日期：2026-06-13

分支：`wt/runtime-kernel-dev`

## 1. 目标

建立 Harness_Next Workbench 的第一条真实可用界面链路，让用户能用浏览器查看当前 `.harness/` 事实，而不是只通过 CLI 和 JSON 文件理解系统状态。

本轮范围：

- Workbench snapshot 数据模型。
- 本地 Workbench HTTP server。
- `/api/snapshot` API。
- 浏览器首屏界面。
- packages / instances / runs 三类核心事实展示。
- 本地启动命令。

## 2. 新增模块

```text
src/workbench/model.mjs
src/workbench/server.mjs
scripts/workbench-server.mjs
```

`buildWorkbenchSnapshot({ root })` 从当前 `.harness/` 事实源读取：

- workspace root。
- Package Registry 列表。
- InstanceLock 列表。
- Run state / run metadata。
- latest run。

## 3. 启动命令

```powershell
npm run workbench -- --root D:\harness_repos\Harness_Next --host 127.0.0.1 --port 4788
```

当前验证 URL：

```text
http://127.0.0.1:4788/
http://127.0.0.1:4788/api/snapshot
```

## 4. 页面结构

首屏不是营销页，而是工作台事实面板：

- 顶部：Workbench 标识、workspace root、刷新按钮。
- 总览：Package / Instance / Run / Latest Run 数量。
- Package Registry：package id、latest、version status。
- Instances：instance id、registry ref、compatibility、request。
- Runs：run id、status、current stage、package ref。

## 5. 运行语义

- Workbench 不创建新的事实源。
- Workbench 只读取 `.harness/` 和 Runtime API 聚合结果。
- UI 中的 package / instance / run 均来自已落盘事实。
- 刷新按钮重新请求 `/api/snapshot`。

## 6. TDD 记录

新增测试：

```text
workbench snapshot summarizes registry packages instances and runs from harness facts
workbench server serves the app shell and snapshot api
package scripts expose the workbench server command
```

RED 结果：

```text
Cannot find module src/workbench/model.mjs
Cannot find module src/workbench/server.mjs
pkg.scripts.workbench is undefined
```

GREEN 结果：

```text
node --test test/workbench.test.mjs
tests 3
pass 3
fail 0
```

## 7. 浏览器验证

本地服务：

```text
http://127.0.0.1:4788/
```

浏览器 DOM 验证结果：

```text
Harness_Next Workbench
workspace: D:\harness_repos\Harness_Next
Packages: 0
Instances: 1
Runs: 3
Latest Run: dev-20260613
```

移动视口验证：

```json
{
  "grid": "351.849px",
  "summary": "350.182px",
  "title": "Harness_Next Workbench",
  "runs": [
    "adversarial-20260613",
    "dev-20260613",
    "research-20260613"
  ]
}
```

浏览器 console error：

```json
[]
```

## 8. 后续缺口

- Workbench 目前是只读界面。
- 尚未提供 Design Studio。
- 尚未提供 Package install 表单。
- 尚未提供 Run Console 操作。
- 尚未提供 Evidence Browser 详情页。
- 尚未提供 Recovery Center。
- 尚未提供 Evolution Inbox。
