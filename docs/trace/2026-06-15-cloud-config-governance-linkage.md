# Cloud Config Center 与治理审计联动

## 目标

Cloud Config Center 不能只展示云端配置草稿。用户在 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest 上看到配置问题时，应能直接看到对应治理审计结果，并跳转到同一份 Governance Audit Report Detail。

## 本次落点

- `src/workbench/model.mjs`
  - `readLatestGovernanceAuditReport()` 的轻量摘要新增 `cloud_configs.default_policy_sets`。
  - Workbench snapshot 可以在 Cloud Config Center 中读取默认策略集解析结果。

- `src/workbench/server.mjs`
  - `renderCloudConfigs()` 调用 `renderCloudConfigGovernanceSummary()`。
  - ProjectProfile 条目展示默认策略集总数、已解析数和未解析数。
  - ProjectProfile 条目展示 resolved / unresolved policy set ids。
  - Cloud Config 条目筛选 `cloud_config.*` findings，并渲染为可点击审计节点。
  - Cloud Config Center 点击事件优先处理 `data-audit-report-id` / `data-audit-finding-id`，再回退到配置编辑器填充。

- `test/workbench.test.mjs`
  - App shell 覆盖 Cloud Config governance summary 渲染入口。
  - 新增 Workbench snapshot 测试，验证 ProjectProfile 默认策略集 finding 和 `default_policy_sets` 摘要进入工作台。

## 用户可观察行为

生成 Governance Audit Report 后，Cloud Config Center 的 ProjectProfile 卡片会展示：

```text
default policy sets 1 - resolved 0 - unresolved 1
resolved none - unresolved missing-policy
```

如果存在关联 finding，会在配置条目内出现可点击审计节点：

```text
project_profile_default_policy_set_unresolved
cloud_config.project_profile.default_policy_set_ids
```

点击该节点会打开 Governance Audit Report Detail，并定位对应 finding。

## 关系链路

```text
ProjectProfile draft
-> Governance Audit Report
-> latest_report.cloud_configs.default_policy_sets
-> Cloud Config Center ProjectProfile card
-> Governance Audit Report Detail
```

## 验证

已通过：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "app shell|ProjectProfile default policy set audit findings|contract publication governance review blocks failed audit state"
```

提交前仍需执行：

```text
npm test
codeagentcli plugin validate .
git diff --check
```

## 后续

1. 将默认策略集解析来源展示为更细的来源标签，包括 formalized policy 与 package policy snapshot。
2. Stage executor resume / recover。
3. Auto Driver Scheduler Daemon 已落地，后续将 daemon 参数接入云端配置来源。
4. Lifecycle recover Runtime API 已在后续增量落地。
5. `codeagentcli.execute` adapter 与外部项目真实 dogfood。
