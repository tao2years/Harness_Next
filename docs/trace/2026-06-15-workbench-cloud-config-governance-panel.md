# Workbench 云端配置治理面板

## 目标

把 Cloud Config 的治理结果从 Runtime 报告推进到 Workbench 可见界面。用户或云端把 `ProjectProfile`、`HarnessSpec`、`InstanceConfig`、`RunRequest` 写入 `.harness/cloud-config/` 后，治理审计已经能生成 coverage 和 finding；本次增量让 Workbench Governance Audit 面板直接展示这些结果，便于在发布前看到配置是否会阻断交付。

## 本次落点

- `src/workbench/model.mjs`
  - `readLatestGovernanceAuditReport()` 继续读取轻量 `latest.json`。
  - 当 `latest.json` 不含完整 findings 时，按 `report_path` 读取完整 Governance Audit Report。
  - snapshot 的 `governance.audit.latest_report.findings[]` 输出轻量字段：`finding_id`、`severity`、`subject`、`reason`、`detail`、`refs`。

- `src/workbench/server.mjs`
  - `renderGovernanceAudit()` 新增 `Cloud Config Governance` 卡片。
  - 卡片展示 `cloud_config_count`、`cloud_config_valid_count`、`cloud_config_invalid_count`、`cloud_config_default_count`、`cloud_config_draft_count`、`cloud_config_event_count`。
  - 卡片筛选 `subject` 以 `cloud_config.` 开头的 finding，展示配置错误原因和关联对象。
  - 有无效配置或配置 finding 时，卡片状态显示为失败；无 finding 时显示为空状态。

- `test/workbench.test.mjs`
  - App shell 测试覆盖 `Cloud Config Governance` 渲染入口。
  - 发布治理阻断测试覆盖 snapshot 中的 Cloud Config coverage 与 finding subject。

## 用户可观察行为

执行一次治理审计后：

```text
harness audit report
```

Workbench 的 Governance Audit 区域会出现 `Cloud Config Governance` 卡片。

当云端配置有效时，卡片显示有效配置数、默认配置数、草稿数和事件数。

当云端配置无效时，卡片会显示无效数量，并列出类似以下 finding：

```text
cloud_config_schema_invalid
cloud_config.project_profile
```

发布前治理审查仍然会读取完整审计报告；如果配置 finding 是阻断级别，`/api/changes/publish` 会拒绝发布。

## 与目标系统的关系

这一步补齐了云端配置进入治理闭环后的 Workbench 可视化面：

```text
Cloud Config -> Schema Validation -> Governance Audit Report -> Workbench Governance Panel -> Publish Review
```

它保证用户配置不只是被保存和校验，还能在同一个工作台里被审计、展示、追踪和用于发布门禁。

## 验证

已通过：

```text
node --test test/workbench.test.mjs
```

本次增量还需要在提交前执行全量验证：

```text
npm test
codeagentcli plugin validate .
git diff --check
```

## 后续

1. ProjectProfile 的 `default_policy_set_ids` 已在 `docs/trace/2026-06-15-project-profile-default-policy-sets.md` 进入正式策略集审查。
2. Cloud Config Center 与 Governance Audit finding 已在 `docs/trace/2026-06-15-cloud-config-governance-linkage.md` 建立点击跳转关系。
3. Stage executor resume / recover。
4. Auto Driver Scheduler Daemon 已落地，后续将 daemon 参数接入云端配置来源。
5. Lifecycle recover Runtime API 已在后续增量落地。
