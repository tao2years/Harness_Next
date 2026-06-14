# Workbench Event 与 Recovery 图谱详情

日期：2026-06-14

## 目标

本轮把 Trace Explorer 从 evidence / trace / trace_record 节点联动推进到 event detail 与 recovery action 节点。用户可以从 Trace 图谱进入运行事件事实，也可以看到 recovery execution 与 recovery action 在同一运行图谱中的位置。

## 新增能力

- 新增 `GET /api/events/detail`。
- Workbench 新增 `Event 详情` 面板。
- Trace 图谱 event 节点点击或回车后联动 Event Detail。
- Event Detail 展示 event hash、seq、type、stage、关联 evidence、关联 trace 和 recovery execution。
- `trace_graphs[]` 覆盖所有 run，不再只覆盖已有 evidence / trace 的 run。
- Trace 图谱新增 `recovery_execution` 节点。
- Trace 图谱新增 `recovery_action` 节点。
- Recovery execution 与 action 通过 `run_recovery_execution` 和 `recovery_action` 边连接。

## 交互链路

```text
Trace 图谱 event 节点
-> loadEventDetail()
-> /api/events/detail
-> Event 详情
```

```text
Recovery execution
-> recovery_action
-> Trace 图谱节点详情
```

## 验证

目标测试：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "event detail|recovery action"
```

结果：

```text
tests 25
pass 25
fail 0
```

全量验证：

```powershell
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
git diff --check
```

结果：

```text
npm test: tests 131, pass 131, fail 0
plugin validate: Validation passed
git diff --check: no whitespace errors; CRLF warnings only
```

浏览器验证：

```text
url: http://127.0.0.1:4793
title: Harness_Next Workbench
has Trace 图谱: true
has Event 详情: true
event_node_count: 11
recovery_action_count: 3
replay_checkpoint_state node click: details rendered
recovery.executed event click: Event Detail rendered
console_errors: []
```

## 当前边界

- event detail 当前是事实摘要，不展示完整 raw event JSON。
- recovery action 节点当前展示动作状态、execution 和 recovery id，尚未接入 action replay 的专用详情视图。
- Trace 图谱仍是列表式节点视图，尚未提供筛选、展开折叠和缩放。
