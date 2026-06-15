# Lifecycle Recovery Governance Audit

## 目标

把 Lifecycle Recovery 从 Workbench detail 中的局部可视信息推进为 Governance Audit 的正式治理事实。审计报告需要能回答：

- 当前 workspace 有多少 lifecycle 被纳入 recovery 审计。
- 每个 lifecycle 的 recovery phase 状态是什么。
- 哪些 phase 处于 failed、blocked、pending、running 或 approval required。
- 是否存在需要人工处理或审批的 recovery execution。
- 哪些 recommended action 仍待执行。

## Runtime 落点

`generateGovernanceAuditReport()` 新增 `lifecycle_recoveries` 报告段。

每条 lifecycle recovery record 包含：

- `lifecycle_id`
- `run_id`
- `status`
- `lifecycle_status`
- `latest_recovery_id`
- `latest_recovery_status`
- `latest_recovery_mode`
- `phase_count`
- `phases`
- `recommended_actions`
- `latest_actions`
- `event_log`

phase 来源复用 Runtime 侧已有的 lifecycle recovery analysis：

```text
run
auto_driver_queue
auto_driver_scheduler
recovery
```

这样 Workbench Lifecycle Detail 和 Governance Audit 对同一条 run 的 recovery phase 判断保持一致。

## Coverage

Governance Audit coverage 新增：

```text
lifecycle_recovery_count
lifecycle_recovery_phase_count
lifecycle_recovery_needs_recovery_count
lifecycle_recovery_in_progress_count
lifecycle_recovery_completed_count
lifecycle_recovery_latest_execution_count
lifecycle_recovery_recommended_action_count
lifecycle_recovery_failed_phase_count
lifecycle_recovery_waiting_phase_count
```

## Finding

新增 finding：

```text
lifecycle_event_log_invalid
lifecycle_recovery_needs_recovery
lifecycle_recovery_manual_required
lifecycle_recovery_approval_required
lifecycle_recovery_partial
```

其中：

- lifecycle event log invalid 为 critical。
- lifecycle recovery needs recovery 为 error。
- partial recovery execution 为 error。
- manual required 和 approval required 为 warning。

## Workbench

Workbench Governance Audit 面板新增 `Lifecycle Recovery Governance` 卡片，展示：

- lifecycle 数量。
- phase 数量。
- completed / in progress / needs recovery 数量。
- failed phase 和 waiting phase 数量。
- latest recovery execution 数量。
- recommended action 数量。
- 每条 lifecycle 的 phase 状态和建议动作。

## 验证

已新增测试：

```text
test/kernel.test.mjs
  generateGovernanceAuditReport audits lifecycle recovery phases

test/workbench.test.mjs
  workbench governance audit surfaces lifecycle recovery phase coverage
```

定向验证：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "lifecycle recovery phases|GovernanceAuditReport audits"
node --test test\workbench.test.mjs --test-name-pattern "lifecycle recovery phase coverage|Auto Driver scheduler recovery phases|app shell"
```

## 后续

- 将 daemon interval、lock TTL、max runs、retry limit 等托管参数接入云端配置来源。
- `codeagentcli.execute` adapter 需要外部项目真实 dogfood。
- 默认策略集解析来源展示为更细的来源标签。
