# Auto Driver Scheduler Daemon

更新时间：2026-06-15

## 目标

Auto Driver scheduler 已经能执行单次 tick，处理跨 run queue、worker heartbeat、stale retry 和失败事实。但完整控制平面不能长期依赖人工点击或一次性 CLI 调用；需要一个可托管、可锁定、可观测、可关闭的调度循环，作为本地后台进程与云端定时任务的同构入口。

本轮新增 Auto Driver Scheduler Daemon：它在 Runtime 内部复用 `runAutoDriverScheduler()`，用部署级 lock 防止多实例抢占，并把每次 tick、daemon session 和 lock 状态都写成 Harness 事实。

## 本次落点

- 新增 Runtime API `runAutoDriverSchedulerDaemon()`。
- 新增 CLI 子命令 `run auto-driver-daemon`。
- CLI 支持：
  - `--max-ticks`
  - `--interval-ms`
  - `--lock-ttl-ms`
  - `--max-runs`
  - `--max-jobs-per-run`
  - `--stale-job-ms`
  - `--retry-limit`
  - `--actor`
- 新增 daemon lock：

```text
.harness/scheduler/auto-driver/daemon/lock.json
```

- 新增 daemon session：

```text
.harness/scheduler/auto-driver/daemon/sessions/{daemon_id}.json
.harness/scheduler/auto-driver/daemon/latest.json
```

- Scheduler event ledger 新增：
  - `auto_driver.scheduler.daemon_lock_acquired`
  - `auto_driver.scheduler.daemon_started`
  - `auto_driver.scheduler.daemon_tick_completed`
  - `auto_driver.scheduler.daemon_stopped`
- Workbench snapshot 的 `auto_driver_scheduler` 新增：
  - `daemon`
  - `daemon_lock`
- Workbench Run 列表展示 daemon 状态与 tick 数。

## 运行语义

```text
run auto-driver-daemon
-> acquire daemon lock
-> tick loop
   -> runAutoDriverScheduler()
   -> write daemon_tick_completed
   -> refresh lock heartbeat
-> release lock
-> write daemon session
```

锁语义：

- lock 未存在时直接获取。
- lock 已释放、失败或过期时可以被新 daemon 接管。
- lock 仍 active 且未过期时拒绝新 daemon，避免多实例重复消费 queue。
- 正常结束时 lock 状态变为 `released`。
- 异常结束时 lock 状态变为 `failed`，session 记录错误信息。

## 用户可观察行为

- 本地无人值守执行：

```text
node scripts/harness-next.mjs run auto-driver-daemon --root <project> --interval-ms 30000
```

- 云端定时任务可以使用相同入口，只需设置 `--max-ticks 1` 做单次托管 tick。
- Workbench snapshot 可以看到最新 daemon session、tick 数和 lock 状态。
- Scheduler event ledger 能追踪 daemon 生命周期与每次 tick。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check scripts\harness-next.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "runAutoDriverSchedulerDaemon|runAutoDriverScheduler processes"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test\workbench.test.mjs --test-name-pattern "Auto Driver scheduler|app shell"
```

## 后续

- 把 Workbench 审批信号自动带入 Approval Decision 表单。
- 把 Lifecycle Recovery phase 纳入 Governance Audit coverage。
- 增加云端部署策略配置：daemon interval、lock TTL、max runs、retry limit 的 ProjectProfile / RunRequest 来源。
- 用外部项目继续验证 `codeagentcli.execute` adapter 的长任务和恢复链路。
