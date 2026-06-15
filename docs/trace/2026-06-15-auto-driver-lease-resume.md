# Auto Driver Lease / Resume

更新时间：2026-06-15

## 目标

Auto Driver 不能只是一段同步循环。完整控制平面需要知道谁正在驱动 run、何时暂停、暂停原因、从哪里恢复，以及恢复后是否释放租约。

本轮把 Auto Driver 推进为具备 lease、pause 和 resume 事实的运行时对象。

## 本次落点

- Auto Driver 启动时创建 lease：
  - `.harness/runs/{run_id}/executions/auto/leases/{lease_id}.json`
  - `.harness/runs/{run_id}/executions/auto/leases/latest.json`
- 新增 lease 事件：
  - `run.auto_driver.lease_acquired`
  - `run.auto_driver.paused`
  - `run.auto_driver.resumed`
  - `run.auto_driver.lease_released`
- Auto Driver 遇到 `approval_required` 或 blocked stage 时写入 `paused` record。
- 新增 Runtime API：
  - `resumeRunAutoDriver()`
- 新增 CLI：
  - `run auto-driver`
  - `run resume-auto-driver`
- 新增 Workbench API：
  - `POST /api/runs/resume-auto-driver`
- Workbench Run 操作区新增 `Resume Auto Driver`。
- Workbench snapshot 的 run 摘要暴露 `auto_driver.latest_lease` 和最近 driver records。

## 运行语义

启动链路：

```text
run.auto_driver.started
-> run.auto_driver.lease_acquired
-> stage.execution.started
-> stage.execution.completed
-> run.auto_driver.paused | run.auto_driver.lease_released
```

恢复链路：

```text
approval.decided
-> run.auto_driver.resumed
-> stage.execution.resumed
-> stage.execution.completed
-> run.auto_driver.lease_released
-> run.auto_driver.completed
```

## 用户可观察行为

- 自动模式 RunRequest 会继续触发 Auto Driver。
- 如果 capability 需要审批，Auto Driver 不会丢失上下文，而是暂停并保留 lease。
- 审批通过后，可以通过 Runtime API、CLI 或 Workbench 恢复 Auto Driver。
- 恢复会优先 resume 当前 stage execution，再继续自动推进。
- 完成后 lease 状态变为 `released`。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "executeRunAutoDriver|resumeRunAutoDriver|approval-required adapter stage"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "app shell|auto-drives automatic cloud RunRequest"
```

## 后续

- Auto Driver 队列 worker、外部进程级 lease 续约和 active lease 抢占保护已在 `docs/trace/2026-06-15-auto-driver-worker-lease-renewal.md` 落地。
- pause 后的审批信号可以继续与 Workbench Approval Decision 表单自动联动。
- Lifecycle 需要把 Auto Driver lease / pause / resume 纳入 phase 级恢复视图。
