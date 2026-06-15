# Lifecycle Orchestrator 运行链路

更新时间：2026-06-15

## 定位

Lifecycle Orchestrator 是 Harness_Next 控制平面面向成品系统链路的统一入口。它把已经存在但需要手工串联的能力合并为一条可追踪链路：

```text
Spec -> Package -> Registry -> Instance -> Run -> Lifecycle Events -> Workbench Snapshot
```

这一层不替代 Package、Instance、Run、Evidence、Recovery、Evolution 的领域模型，而是负责把它们按产品链路装配成一次明确的生命周期运行记录。

## 本轮落地

Runtime 新增 `startLifecycleRun()`：

- 初始化 `.harness/lifecycle/` 工作区目录。
- 接收显式 package spec，或接收已有 `package.lock.json`。
- 在未传入 package lock 时调用 `compilePackage()`。
- 默认调用 `publishPackage()`，把 PackageLock 纳入 registry。
- 基于 registry lock 调用 `createInstance()`。
- 调用 `startRun()` 启动运行。
- 写入 `.harness/lifecycle/{lifecycle_id}/lifecycle.json`。
- 写入 `.harness/lifecycle/{lifecycle_id}/events.jsonl`。
- 写入 `.harness/lifecycle/latest.json`。
- 写入 `.harness/runs/{run_id}/lifecycle_ref.json`。
- 返回 package、instance、run、registry record path 和事件路径。

Lifecycle 事件链包括：

```text
lifecycle.started
lifecycle.package_compiled
lifecycle.package_published
lifecycle.instance_created
lifecycle.run_started
```

事件使用现有 append-only event chain，Workbench snapshot 会校验事件链状态。

## CLI 入口

`scripts/harness-next.mjs` 新增：

```text
lifecycle start
```

支持参数：

- `--root`
- `--lifecycle-id`
- `--run-id`
- `--spec-file`
- `--package-lock`
- `--channel`
- `--source`
- `--request`
- `--environment`
- `--actor`
- `--approver`
- `--instance-config-json`
- `--instance-config-file`
- `--publish`
- `--no-publish`

本机真实宿主入口仍以 `codeagentcli` 为准。

## Workbench 入口

Workbench 新增 `POST /api/lifecycle/start`：

- 允许从 Workbench 传入 `spec` 或 `spec_json`。
- 允许传入 `package_lock_path` 复用已编译 package。
- 允许传入 instance wizard config。
- 返回完整 lifecycle 记录。

Workbench 页面新增 `Lifecycle Orchestrator` 面板：

- 可编辑 Lifecycle ID。
- 可编辑 Run ID。
- 可编辑发布 channel。
- 可编辑 actor。
- 可编辑 request。
- 可编辑 package spec JSON。
- 提交后刷新 snapshot。

Workbench snapshot 新增 `lifecycles`：

- 展示 lifecycle id、状态、request、package、instance、run。
- 展示 lifecycle event log 状态和事件数。
- 展示每个 lifecycle phase 的 seq、type、status。

## 目录与事实

新增运行目录：

```text
.harness/
  lifecycle/
    latest.json
    {lifecycle_id}/
      lifecycle.json
      latest.json
      events.jsonl
```

Run 目录新增反向引用：

```text
.harness/runs/{run_id}/lifecycle_ref.json
```

这使得从 Run 可以回到 Lifecycle，从 Lifecycle 可以回到 Package、Registry、Instance 与 Run。

## 边界

Lifecycle Orchestrator 当前负责启动链路，不负责伪造后续 evidence 或自动判定 run 完成。

后续 Evidence、Recovery、Lessons、Evolution 仍沿用已有运行时事实推进：

- Evidence 由命令、文件、adapter、trace 等入口记录。
- Recovery 由 validation 失败和恢复策略生成。
- Lessons 和 Evolution 由已存在的 candidate、review、promotion、formalization 机制推进。

这个边界保证 Orchestrator 是控制平面入口，而不是把领域状态混成一个不可审计的大任务对象。

## 验证

已新增测试：

- `test/kernel.test.mjs`
  - `lifecycle orchestrator compiles publishes instantiates and starts a traceable run`
  - 验证 compile、publish、create instance、start run、lifecycle event chain、latest pointer、run 反向引用。
- `test/workbench.test.mjs`
  - `workbench lifecycle orchestrator starts package instance and run facts`
  - 验证 Workbench API 真实创建 lifecycle/package/instance/run，并进入 snapshot。
- `test/codeagentcli.test.mjs`
  - `parseCliArgs dispatches supported harness commands`
  - 验证 `lifecycle start` 参数解析。

已通过聚焦验证：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check scripts/harness-next.mjs
node --test test/kernel.test.mjs --test-name-pattern "lifecycle orchestrator"
node --test test/workbench.test.mjs --test-name-pattern "lifecycle orchestrator|app shell"
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

## 下一步

1. 把 Lifecycle record 与 Evidence / Recovery / Evolution 的后续状态建立更强汇总视图。
2. Lifecycle phase 级恢复视图已在 `docs/trace/2026-06-15-lifecycle-recovery-view.md` 落地，下一步是 Runtime API 执行动作。
3. 把 Workbench Lifecycle 面板从单次启动扩展为 lifecycle detail drilldown。
4. 用真实 `codeagentcli --plugin-dir` 在外部测试项目执行端到端 dogfood。
