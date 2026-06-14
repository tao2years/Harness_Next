# 正式化 Evolution 治理运行时接入

更新时间：2026-06-15 06:50:09 +08:00

## 目标

把已经 formalization review / apply 的 Evolution 治理变更纳入控制平面事实链和 Runtime 执行约束。

本轮推进的闭环：

```text
Governance Finding -> Evolution Candidate -> Policy Draft -> Formalization Review -> Apply -> Governance Audit Coverage -> Trace Graph -> Runtime Policy Decision
```

## 已落地能力

- Governance Audit Report 新增 `formalized_evolution_governance`。
- Governance Audit coverage 新增正式化 rule / policy / template 计数。
- Governance Audit coverage 新增正式化 policy rule 计数。
- Workbench snapshot 新增正式化 Evolution 治理摘要。
- Workbench Governance Audit 面板新增 `Formalized Evolution Governance` 卡片。
- Workbench Trace Graph 新增 `formalized_evolution` 节点类型。
- Runtime policy decision 会加载 active formalized Evolution policy/rule 中声明的 `policy_rules`。
- formalized policy 可以覆盖 package policy allow，并触发 `require_approval`。
- JWKS pin mismatch 类 policy draft 默认生成 `anchor_provider_key_refresh` 审批规则。

## Runtime 执行边界

正式化治理文件不会因为存在就自动拦截所有动作。

Runtime 只加载满足以下条件的规则：

```text
.harness/rules/policy/evolution/*.json
.harness/rules/evolution/*.json
status = active
policy_rules[] 或 runtime_policy_rules[] 存在
rule.capability 与 rule.effect 存在
```

合并顺序：

```text
instance policy overrides
formalized evolution policy rules
package policy bundle rules
```

因此实例级 override 仍是最高优先级，正式化 Evolution 规则可以覆盖 package 默认 allow。

## 审计覆盖

Audit Report 会统计：

- `formalized_evolution_governance_count`
- `formalized_evolution_rule_count`
- `formalized_evolution_policy_count`
- `formalized_evolution_template_count`
- `formalized_evolution_policy_rule_count`
- `formalized_evolution_malformed_count`

如果正式化文件缺少 `source_candidate_id`、`review_ref`、`applied_at` 等来源字段，会生成 `formalized_evolution_governance_metadata_incomplete` finding。

## 验证记录

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/evolution.test.mjs
node --check test/workbench.test.mjs
node --test test/evolution.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "evolution inbox|app shell"
npm test
codeagentcli plugin validate .
git diff --check
Workbench browser smoke: title=Harness_Next Workbench, Formalized Evolution Governance card visible, policy rules metric visible, formalized_evolution filter checked
```

## 后续重点

1. 扩展 formalized template improvement，使其能进入模板版本与发布链路。
2. 增强 formalized governance provenance 审计，反查 candidate、review、draft、apply record 与 target hash drift。
3. 建立 Lifecycle Orchestrator，把 Design、Package、Instance、Run、Evidence、Evolution 串成可恢复的统一执行链。
