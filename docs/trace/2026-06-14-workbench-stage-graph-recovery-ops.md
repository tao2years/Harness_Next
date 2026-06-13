# Workbench Stage Graph 与 Recovery 操作层

本轮目标是把 Runtime 已有的 stage contract、transition、checkpoint replay 和 artifact restore 事实带入 Workbench 页面层，让用户可以在一个工作台里观察工程流程状态和恢复动作结果。

## 新增能力

- Workbench snapshot 的 `runs[]` 新增 `stage_graph`。
- `stage_graph` 汇总 PackageLock 的 `runtime_plan`、`stage_contracts`、`checkpoint_plan` 和 `recovery_plan`。
- 每个 stage 节点标记 `current`、`completed` 或 `pending`。
- 每个 stage 节点展示 gates、capabilities、checkpoint、recovery routes 和 outgoing transitions。
- Workbench 页面新增 `Stage Graph` 面板。
- Recovery Center 展示 checkpoint replay 候选、affected artifacts 和 execution action 明细。
- Recovery Center DOM 增加 `data-actions="replay_checkpoint_state restore_artifact_snapshots"`，为页面操作层提供稳定锚点。
- Workbench server 对 `/favicon.ico` 返回 204，浏览器验证不再产生无关 404 console error。

## 数据契约

```text
run.package.lock
-> runtime_plan
-> stage_contracts
-> checkpoint_plan
-> recovery_plan
-> workbench snapshot runs[].stage_graph
-> Stage Graph panel
```

Recovery 页面链路：

```text
recovery/plan.json
-> checkpoint_replay
-> affected_artifacts
-> recovery/executions/*.json
-> execution.actions[]
-> Recovery Center
```

## TDD 记录

红灯：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench snapshot summarizes registry packages instances and runs from harness facts"
```

失败原因：

```text
snapshot.runs[0].stage_graph 不存在。
```

红灯：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench server serves the app shell and snapshot api"
```

失败原因：

```text
Workbench app shell 没有 Stage Graph 面板和 Recovery 操作锚点。
```

绿灯：

```text
node --test test\workbench.test.mjs
```

## 浏览器验证

使用系统 Chrome 通过 Playwright 打开：

```text
http://127.0.0.1:4789
```

验证结果：

```json
{
  "title": "Harness_Next Workbench",
  "hasStageGraph": 1,
  "hasStageGraphsNode": 1,
  "hasRecoveryCenter": 1,
  "recoveryActions": "replay_checkpoint_state restore_artifact_snapshots",
  "bodyTextIncludesNoStageGraphRecorded": false,
  "consoleErrors": []
}
```

## 涉及文件

```text
src/workbench/model.mjs
src/workbench/server.mjs
test/workbench.test.mjs
```

## 当前边界

- Stage Graph 当前是运行观察面，不直接编辑 Package Spec。
- Recovery Center 当前展示 replay / restore 动作结果；更细的按钮级分步执行仍可继续增强。
