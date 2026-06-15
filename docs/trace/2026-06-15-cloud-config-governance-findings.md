# 云端配置校验进入治理审查

更新时间：2026-06-15

本轮把云端配置 schema validation 从“配置中心即时校验”推进到 Governance Audit Report 和发布前治理审查。即使外部同步或手工写入绕过 `POST /api/cloud-config/save`，治理报告也能发现非法 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest，并让发布前审查看到失败状态。

## 1. 背景

配置中心保存 API 已经会按 schema 拒绝非法配置，但成品系统还需要防御以下情况：

- 云端同步写入了非法草稿。
- 文件被手工修改。
- 旧版本草稿在 schema 更新后不再合法。
- 发布前审查只看 PackageLock / Audit Report，无法定位配置草稿问题。

因此 cloud config validation 必须进入治理事实链：

```text
Cloud Config Draft -> Schema Validation -> Governance Audit Report -> Publish Review -> Package Release Gate
```

## 2. 实现

改动文件：

```text
src/runtime/kernel.mjs
test/kernel.test.mjs
test/workbench.test.mjs
```

Runtime 新增：

```text
collectCloudConfigAuditReport()
```

`generateGovernanceAuditReport()` 现在会写入：

```text
report.cloud_configs
report.coverage.cloud_config_count
report.coverage.cloud_config_valid_count
report.coverage.cloud_config_invalid_count
report.coverage.cloud_config_draft_count
report.coverage.cloud_config_default_count
report.coverage.cloud_config_event_count
```

当发现问题时会生成 finding：

| 条件 | severity | reason |
|---|---|---|
| `.harness/cloud-config/events.jsonl` hash chain 无效 | `critical` | `cloud_config_event_log_invalid` |
| 任一配置对象 schema 校验失败 | `error` | `cloud_config_schema_invalid` |

`generateGovernanceAuditReport()` 的返回摘要也新增：

```text
findings
cloud_configs
```

便于 CLI / Workbench API 调用方直接读取治理结论。

## 3. 发布前审查链路

Workbench 发布前审查已经消费 latest Governance Audit Report：

```text
reviewChangeWorkspacePublication()
-> readLatestAuditReportForReview()
-> buildChangePublishReview()
```

当 cloud config schema invalid 进入 Governance Audit Report 后：

- audit report status 为 `fail`。
- publish review 生成 `audit_report_failed`。
- `publish_allowed` 为 `false`。
- `/api/changes/publish` 被阻断。
- `publish.review.json` 的 `checks.audit_findings[]` 能看到 `cloud_config.project_profile` 等 finding。

## 4. 验证

新增 / 增强测试：

```text
generateGovernanceAuditReport reports invalid cloud config schema findings
workbench contract publication governance review blocks failed audit state
```

已验证：

```text
node --check src/runtime/kernel.mjs
node --check test/kernel.test.mjs
node --check test/workbench.test.mjs
node --test test/kernel.test.mjs --test-name-pattern "cloud config schema findings|generateGovernanceAuditReport"
node --test test/workbench.test.mjs --test-name-pattern "contract publication governance review blocks failed audit state|governance audit|app shell"
```

## 5. 当前边界

- 配置中心正常保存路径仍由 schema validation 直接拒绝非法配置。
- Governance Audit 主要防御绕过保存 API、文件漂移和旧草稿不兼容。
- 发布前审查消费 latest report；如果没有先生成 Governance Audit Report，仍会给出 `audit_report_missing` warning。

## 6. 后续

1. Workbench Governance Audit 面板已在 `docs/trace/2026-06-15-workbench-cloud-config-governance-panel.md` 展示 Cloud Config coverage 与 finding。
2. 配置中心 UI 已在 `docs/trace/2026-06-15-cloud-config-governance-linkage.md` 跳转对应 Governance finding。
3. ProjectProfile `default_policy_set_ids` 已在 `docs/trace/2026-06-15-project-profile-default-policy-sets.md` 解析为正式策略集审查输入。
