# Workbench 治理审计控制面

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 目标

把 Registry audit ledger、audit anchor、Package policy snapshot、Instance 冻结范围和 Run 范围事实接入 Workbench，使控制面能够直接审视治理与审计事实。

该能力属于目标系统中的 Governance / Audit 控制面，不改变主链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 已落地能力

- Workbench snapshot 新增 `governance.audit`。
- `governance.audit.registry_event_log` 汇总 `.harness/registry/events.jsonl` 的状态、事件数、head seq、head event hash 和校验失败数。
- `governance.audit.registry_events` 暴露 registry 事件摘要，覆盖 package install / promote 等 Package 事件。
- `governance.audit.latest_anchor` 读取 `.harness/registry/audit-anchors/latest.json`。
- `governance.audit.anchor_chain` 读取完整 audit anchor 文件，并保留签名摘要。
- `governance.audit.policy_snapshots` 从 registry package versions 中汇总 policy bundle、签名状态和 dependency graph policy。
- `governance.audit.instance_scopes` 汇总 InstanceLock 中 repo、target path、permission、adapter、secret、policy override 和 delivery 边界。
- `governance.audit.run_scopes` 汇总 Run 中继承的 instance hash、event、evidence、trace、target、permission 和 adapter 范围。
- Workbench 页面新增“治理审计”面板，展示 registry ledger、Package audit events、policy snapshots 和 Instance / Run scope。

## 数据边界

当前治理审计视图只读取 Harness 已经持久化的事实，不合成外部审计结论。

- audit ledger 的权威来源是 `.harness/registry/events.jsonl`。
- audit anchor 的完整签名事实来自 `.harness/registry/audit-anchors/{anchor-id}.json`。
- `latest.json` 是轻量指针，只用于定位最新锚点。
- policy snapshot 来源于 registry-owned package version record。
- Instance / Run scope 来源于冻结后的 InstanceLock 和 Run state。

## 验证

本轮新增断言覆盖：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes|serves the app shell"
```

验证点：

- registry event ledger 被 Workbench snapshot 标记为 `valid`。
- audit anchor 进入 `latest_anchor` 与 `anchor_chain`。
- anchor chain 保留 `signed` 签名状态。
- `package.installed` 进入 Package audit events。
- package policy bundle 进入 policy snapshots。
- Instance 冻结权限和 Run adapter scope 进入治理审计摘要。
- Workbench HTML 暴露 `governance-audit` 容器。
- Workbench `/app.js` 暴露 `renderGovernanceAudit` 渲染逻辑。

## 后续延伸

- 增加 remote append-only audit provider。
- 增加审计报告导出 API。
- 将 Context Lifecycle 面板与 governance audit 联动。
- 将 Instance-aware policy validation 产生的 violation evidence 接入审计面板。
