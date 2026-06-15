# ProjectProfile 默认策略集来源明细

日期：2026-06-15

## 1. 背景

`ProjectProfile.default_policy_set_ids[]` 已经进入 Governance Audit Report，并能识别可解析与不可解析的默认策略集。此前 Workbench 和审计 finding 主要展示数量与 ID 列表，无法清楚说明每个已解析策略集来自哪类治理事实、对应哪个文件或包、规则数量是多少。

本轮把默认策略集解析结果补成可读、可机读的来源明细，便于云端配置中心、治理审查详情页和后续 API 直接消费。

## 2. 实现内容

### 2.1 Runtime Governance Audit

`src/runtime/kernel.mjs` 的 `collectProjectProfileDefaultPolicySetAudit()` 新增：

- `source_label`：面向 UI 的来源标签。
- `source_ref`：来源事实引用。
- `resolution_sources[]`：已解析策略集的统一来源摘要。

Formalized Evolution policy 来源示例：

```json
{
  "policy_set_id": "org-default",
  "source": "formalized_evolution_policy",
  "source_label": "Formalized Evolution Policy",
  "status": "active",
  "policy_rule_count": 1,
  "source_ref": {
    "kind": "formalized_evolution_policy",
    "policy_id": "org-default",
    "target_hash": "sha256:...",
    "applied_by": "policy-board"
  }
}
```

Package policy snapshot 来源示例：

```json
{
  "policy_set_id": "delivery-flow@1.0.0",
  "source": "package_policy_snapshot",
  "source_label": "Package Policy Snapshot",
  "status": "active",
  "policy_rule_count": 3,
  "source_ref": {
    "kind": "package_policy_snapshot",
    "package_id": "delivery-flow",
    "version": "1.0.0",
    "package_hash": "sha256:...",
    "signature_status": "valid"
  }
}
```

### 2.2 Governance finding

`project_profile_default_policy_set_unresolved` finding 的 `refs` 新增 `resolution_sources[]`。

这样在存在未解析策略集时，审计详情仍能展示已解析项的来源，避免只看到失败项而看不到部分成功项。

### 2.3 Workbench

`src/workbench/server.mjs` 的 Cloud Config ProjectProfile 卡片新增默认策略集来源展示：

- 策略集 ID。
- 来源标签。
- 状态。
- 规则数量。
- 来源引用摘要。

该展示直接读取 `latest_report.cloud_configs.default_policy_sets.resolution_sources[]`。

## 3. 验证

已通过：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "default policy set"
node --test test\workbench.test.mjs --test-name-pattern "default policy set"
```

## 4. 影响范围

- 不改变 `default_policy_set_ids[]` 的解析规则。
- 不改变治理审查状态判定。
- 不复制策略规则到 ProjectProfile。
- 仅增强审计报告、finding refs 和 Workbench 展示中的来源解释能力。

## 5. 后续

1. 在 Cloud Config Center 进一步增加来源项到 Governance finding detail 的点击联动。
2. 对 package policy snapshot 来源补充 registry event hash 与 audit anchor 引用。
3. 将默认策略集来源明细纳入云端 API 响应契约。
