# Cloud Config 默认策略集来源审计联动

日期：2026-06-15

## 1. 背景

ProjectProfile 默认策略集已经能够在 Governance Audit Report 中解析出 `resolution_sources[]`，Workbench Cloud Config Center 也能展示来源标签、状态、规则数量和来源引用摘要。

本轮补齐交互闭环：默认策略集来源项和未解析项不再只是静态展示，而是可以直接打开对应 Governance Audit finding detail。

## 2. 实现内容

### 2.1 Workbench Cloud Config Center

`src/workbench/server.mjs` 的 `renderCloudConfigGovernanceSummary()` 新增：

- `defaultPolicySetFinding`：识别 `project_profile_default_policy_set_unresolved` finding。
- resolved source 节点增加：
  - `detail-link`
  - `data-audit-report-id`
  - `data-audit-finding-id`
  - `data-policy-set-id`
  - `data-policy-source`
- unresolved policy set 节点增加同样的审计 detail-link 属性。

Cloud Config Center 已有事件委托：

```text
data-audit-report-id + data-audit-finding-id
-> loadAuditReportDetailFromElement()
-> /api/audit/report/detail
-> audit-report-detail
```

因此本轮没有新建交互通道，而是复用现有 Audit Detail 机制。

### 2.2 Audit Detail

测试确认 `/api/audit/report/detail` 可以通过 finding id 打开：

```text
subject: cloud_config.project_profile.default_policy_set_ids
reason: project_profile_default_policy_set_unresolved
refs.resolution_sources[0].source_label: Formalized Evolution Policy
```

## 3. 验证

已通过：

```text
node --check src\workbench\server.mjs
node --test test\workbench.test.mjs --test-name-pattern "default policy set"
```

测试覆盖：

- Workbench snapshot 中默认策略集解析来源存在。
- Audit Detail API 可按 finding id 打开对应详情。
- selected finding refs 保留 `resolution_sources[]`。
- app shell 包含 `data-policy-set-id` 和 `data-policy-source`。

## 4. 影响范围

- 不改变 Governance Audit 的 finding 生成规则。
- 不改变 Cloud Config schema。
- 不改变策略集解析语义。
- 只增强 Workbench 的来源项到审计详情的跳转能力。

## 5. 后续

1. package policy snapshot 来源补充 registry event hash 与 audit anchor 引用。
2. 将 `codeagentcli.execute` 与 ccrt trace provider 做真实 query 级关联。
