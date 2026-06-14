# Workbench Recovery 审批联动

本轮目标是把 Recovery 中有数据恢复风险的动作纳入 Approval Broker，并在 Workbench 中提供可见、可提交、可继续执行的审批闭环。

## 背景

此前 Recovery 已能生成 plan、校验 checkpoint replay，并在可信来源存在时恢复 run 内 artifact snapshot。但 artifact snapshot restore 属于会改写运行产物快照的恢复动作，不能只由一次 `recover --execute` 直接执行。

本轮将该动作推进为：

```text
recover plan
-> execute recovery
-> approval_required
-> record approval decision
-> execute recovery again
-> restore artifact snapshot
-> rerun validation
-> recovered
```

## Runtime 行为

- `recoverRun()` 在发现 `affected_artifacts[]` 时，将 plan 标记为 `required_approval = true`。
- 对应风险标记为 `data_loss_risk = artifact_restore`。
- `executeRecovery()` 在审批未完成时写入 `approval.requested` 和 `run.blocked`，返回 `approval_required`，不恢复 artifact snapshot。
- 审批被拒绝时写入 `action.blocked`。
- 审批通过后，`recovery.started`、execution record 和 `recovery.executed` 会带上 `approval_id`。

## Workbench 行为

- Recovery Center 会展示需要审批的恢复计划。
- 恢复计划 DOM 暴露 `data-approval-id`，便于页面操作和测试定位。
- 页面新增 `审批决策` 面板。
- `POST /api/approvals/decide` 调用 Runtime `recordApprovalDecision()`。
- 审批通过后再次执行恢复，可以完成 artifact snapshot restore 和 validation。

## 中文化边界

Workbench 当前以中文为主文案：

- 面板标题、表单标签、按钮和操作反馈使用中文。
- `Spec`、`Package`、`Instance`、`Run`、`Evidence`、`Trace`、`Recovery`、`Adapter` 等核心对象名保留英文。
- API 路径、事件类型、字段名和状态枚举不翻译，继续作为事实链稳定锚点。

## 测试覆盖

新增或扩展的测试覆盖：

- recovery plan 对 artifact restore 标记 `required_approval`。
- 未审批时 `executeRecovery()` 返回 `approval_required`。
- Workbench snapshot 暴露 recovery plan approval 状态。
- Workbench `审批决策` 表单存在。
- Workbench API 可记录审批决定。
- 审批通过后再次执行恢复，状态进入 `recovered`。

本轮已刷新：

```powershell
node --test test\stage-transition.test.mjs
node --test test\workbench.test.mjs
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
git diff --check
```

结果：

```text
stage-transition: tests 10, pass 10, fail 0
workbench: tests 23, pass 23, fail 0
npm test: tests 129, pass 129, fail 0
plugin validate: Validation passed
git diff --check: no whitespace errors; CRLF warnings only
```

## 浏览器验证

使用验证工作区：

```text
D:\harness_repos\Harness_Next\.tmp\workbench-recovery-approval-browser
```

构造的 run：

```text
run_id: run-browser-recovery-approval
initial recovery execute status: approval_required
approval_id: ap-27ec350958d2cafe
```

Workbench 页面验证：

```text
title: Harness_Next Workbench
has 设计工作台: true
has 审批决策: true
has Recovery 恢复中心: true
has 审批：需要: true
approval decision submitted: approved
recover execute result: recovered
has restore_artifact_snapshots restored: true
console_errors: []
```

## 历史局部验证

早期局部验证：

```powershell
node --test test\workbench.test.mjs
```

结果：

```text
tests 23
pass 23
fail 0
```

## 当前边界

- 当前恢复的是 run 内 evidence artifact snapshot，不直接改写用户工作区文件。
- 当前审批入口是 Workbench 内的结构化记录，不是外部组织审批系统。
- 外部签名锚点、审批过期、责任链和组织级 audit anchor 仍是后续治理工作。
