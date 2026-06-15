# Auto Driver Daemon 云端配置来源

## 目标

Auto Driver Scheduler Daemon 已经可以本地托管运行，但此前 interval、lock TTL、max runs、max jobs、stale job 和 retry limit 只能来自 CLI / API 参数。完整控制平面需要让云端项目设置和单次 RunRequest 都能声明这些托管参数，并让 Runtime 记录最终生效值和来源。

## 配置层级

生效优先级：

```text
内置默认
-> ProjectProfile.default_auto_driver_daemon
-> RunRequest.execution.auto_driver_daemon
-> Runtime / CLI 显式参数
```

说明：

- ProjectProfile 是项目级默认值。
- RunRequest 只有在存在草稿时才覆盖项目默认值。
- 默认 RunRequest 是从 ProjectProfile 推导出来的，不会重复覆盖来源。
- CLI 显式参数优先级最高。

## ProjectProfile 字段

```json
{
  "default_auto_driver_daemon": {
    "enabled": true,
    "interval_ms": 30000,
    "lock_ttl_ms": 60000,
    "max_ticks": 2,
    "max_runs": 10,
    "max_jobs_per_run": 1,
    "stale_job_ms": 300000,
    "retry_limit": 2
  }
}
```

## RunRequest 字段

```json
{
  "execution": {
    "mode": "automatic",
    "auto_advance": true,
    "auto_driver_daemon": {
      "interval_ms": 0,
      "max_ticks": 1,
      "max_runs": 4,
      "retry_limit": 1
    }
  }
}
```

## Runtime 行为

`runAutoDriverSchedulerDaemon()` 现在会在启动时解析云端配置：

- `enabled: false` 时写入 disabled session，不抢 daemon lock。
- 没有显式参数时使用云端配置。
- 显式参数覆盖云端配置。
- session 记录最终参数：
  - `interval_ms`
  - `max_ticks`
  - `lock_ttl_ms`
  - `max_runs`
  - `max_jobs_per_run`
  - `stale_job_ms`
  - `retry_limit`
  - `config_source`

`config_source` 会记录每个字段来自：

```text
builtin_default
default:project_profile.default_auto_driver_daemon
draft:project_profile.default_auto_driver_daemon
draft:run_request.execution.auto_driver_daemon
explicit_argument
```

## Workbench

Workbench snapshot 的 `auto_driver_scheduler.daemon` 新增：

- `enabled`
- `max_runs`
- `max_jobs_per_run`
- `stale_job_ms`
- `retry_limit`
- `config_source`

Run 列表中的 daemon 摘要会展示 interval 和 max runs。

## 验证

已新增或扩展测试：

```text
test/cloud-config-schema.test.mjs
test/cloud-config.test.mjs
test/kernel.test.mjs
test/workbench.test.mjs
test/codeagentcli.test.mjs
```

定向验证：

```text
node --test test\cloud-config.test.mjs test\cloud-config-schema.test.mjs
node --test test\kernel.test.mjs --test-name-pattern "runAutoDriverSchedulerDaemon"
node --test test\workbench.test.mjs --test-name-pattern "Auto Driver scheduler"
node --test test\codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
```

## 后续

- `codeagentcli.execute` adapter 与外部项目真实 dogfood。
- 默认策略集解析来源展示为更细的来源标签。
