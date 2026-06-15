# Lifecycle Detail 聚合视图

更新时间：2026-06-15

## 目标

Lifecycle Orchestrator 已经把 Spec -> Package -> Registry -> Instance -> Run 串成统一入口。本轮继续把 Run 之后的事实纳入 lifecycle 视角，避免用户只能看到启动链路，而看不到 Evidence、Trace、Recovery、Lessons、Evolution 的后续状态。

## 本轮落地

Workbench model 新增 `buildLifecycleDetail()`：

- 以 `lifecycle_id` 或 `latest` 定位 lifecycle record。
- 读取 `.harness/lifecycle/{lifecycle_id}/events.jsonl`。
- 校验 lifecycle event chain。
- 找到 lifecycle 对应 run。
- 聚合 run event。
- 聚合 run evidence。
- 聚合 run trace bundle。
- 聚合 context lifecycle summary。
- 聚合 recovery plan / execution。
- 聚合与 run 或 evidence 相关的 evolution candidate / review / promotion / draft。
- 聚合 latest Governance Audit Report 中与 run 或 evidence 相关的 finding。

Workbench server 新增：

```text
GET /api/lifecycle/detail?lifecycle_id={id}
```

Workbench 页面新增：

- Lifecycle 卡片可点击。
- `#lifecycle-detail` 详情容器。
- `loadLifecycleDetail()`。
- `renderLifecycleDetail()`。
- 详情中的 Evidence / Trace / Run Event / Audit finding 可继续跳转既有 detail 面板。

## 详情数据覆盖

Lifecycle Detail 返回结构包含：

```text
lifecycle
lifecycle_events
run
run_events
evidence
traces
context
recovery
evolution
audit_report
audit_findings
```

这使 lifecycle 从启动记录升级为贯穿主链路的观察入口：

```text
Spec -> Package -> Registry -> Instance -> Run -> Evidence -> Lessons -> Evolution
```

## 验证

已扩展测试：

- `workbench server serves the app shell and snapshot api`
  - 验证 Lifecycle Detail DOM 容器、API 字符串和渲染函数存在。
- `workbench lifecycle orchestrator starts package instance and run facts`
  - 通过 Workbench API 启动 lifecycle。
  - 提交 command evidence。
  - 推进 run 至 completed。
  - 提取 evolution candidate。
  - 调用 lifecycle detail API。
  - 验证 detail 能看到 lifecycle events、run status、evidence、run events 和 evolution candidates。

已通过聚焦验证：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/workbench.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "lifecycle orchestrator|app shell"
```

## 下一步

1. Lifecycle phase 级恢复视图已在 `docs/trace/2026-06-15-lifecycle-recovery-view.md` 落地，下一步是 Runtime API 执行动作。
2. Runtime stage executor。
3. Hook Gateway 一等化。
4. 外部项目 `codeagentcli --plugin-dir` dogfood。
