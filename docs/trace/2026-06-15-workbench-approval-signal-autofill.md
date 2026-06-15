# Workbench Approval Signal Autofill

更新时间：2026-06-15

## 目标

Stage Execution、Auto Driver pause 和 Recovery Executor 都已经能生成结构化 approval request，但 Workbench 审批表单此前仍需要用户手工复制 `approval_id`。完整控制平面需要把待审批信号从运行事实自动带入审批决策入口，减少人为错填，并让云端也能直接读取待审批队列。

本轮把 approval signal 纳入 Workbench snapshot，并让 Approval Decision 表单自动加载最新 pending approval。

## 本次落点

- Workbench snapshot 新增顶层 `approvals`。
- 每个 run summary 新增 `approvals`：
  - `count`
  - `pending_count`
  - `approved_count`
  - `rejected_count`
  - `latest_pending`
  - `records`
- approval record 增加来源识别：
  - `stage_execution`
  - `auto_driver`
  - `recovery`
- Workbench `approval-decision-form` 自动填入：
  - `run_id`
  - `approval_id`
  - 默认 reason
- Workbench 页面新增 `approval-signal` 状态行。
- Runtime run status 的 approval pending 统计修正为读取 `pending` 状态。

## 运行语义

```text
approval.requested
-> .harness/runs/{run_id}/approvals/{approval_id}.json
-> Workbench snapshot approvals.pending[]
-> approvals.latest_pending
-> approval-decision-form 自动填入
-> POST /api/approvals/decide
-> approval.decided
```

来源判定：

- 如果 approval id 与 Auto Driver paused lease 的 `pause.approval_id` 一致，来源为 `auto_driver`。
- 如果 capability 是 `recovery.execute`，来源为 `recovery`。
- 其他运行期 capability 审批来源为 `stage_execution`。

## 用户可观察行为

- 打开 Workbench 后，若存在 pending approval，审批表单会自动填入最新 `run_id` 和 `approval_id`。
- Recovery Center、Stage Execution 和 Auto Driver pause 产生的审批可以进入同一个结构化待审批队列。
- 云端可以直接读取 `/api/snapshot` 的 `approvals.latest_pending` 或 `approvals.pending[]` 驱动自己的审批 UI。

## 已验证

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\workbench.test.mjs --test-name-pattern "pending approval signals|recovery center surfaces approval|required|app shell"
node --test test\kernel.test.mjs --test-name-pattern "recordCommandEvidence requests structured approval|approval decide CLI"
```

## 后续

- 把 Lifecycle Recovery phase 纳入 Governance Audit coverage。
- 将 daemon interval、lock TTL、max runs、retry limit 等托管参数接入云端配置来源。
- `codeagentcli.execute` adapter 与外部项目真实 dogfood。
