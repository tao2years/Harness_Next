# ProjectProfile 默认策略集治理审查

## 目标

把 `ProjectProfile.default_policy_set_ids` 从云端配置字段推进为治理审查输入。云端或用户保存 ProjectProfile 后，默认策略集不能只停留在配置草稿里，必须能被 Runtime 解析、进入 Governance Audit Report，并在缺失或未绑定时影响发布前治理门禁。

## 本次落点

- `src/runtime/kernel.mjs`
  - Governance Audit 生成时新增 `cloud_configs.default_policy_sets`。
  - 只审查已保存的 ProjectProfile 草稿，不让内置默认样例在空工作区制造阻断。
  - `default_policy_set_ids[]` 会解析到两类既有治理事实：
    - active Formalized Evolution policy。
    - registry package policy snapshot，兼容 `package_id` 或 `package_id@version`。
  - 未解析的策略集生成 `project_profile_default_policy_set_unresolved` error finding。
  - Coverage 新增：
    - `project_profile_default_policy_set_count`
    - `project_profile_default_policy_set_resolved_count`
    - `project_profile_default_policy_set_unresolved_count`

- `src/workbench/server.mjs`
  - `Cloud Config Governance` 卡片展示默认策略集总数、已解析数和未解析数。

- `test/kernel.test.mjs`
  - 覆盖 ProjectProfile 同时引用可解析策略集与缺失策略集的场景。
  - 验证可解析项指向 active formalized policy。
  - 验证缺失项进入 Governance Audit finding，并使报告状态失败。

- `test/workbench.test.mjs`
  - App shell 覆盖默认策略集 coverage 字段，防止 Workbench 治理卡片回退。

## 审查语义

已保存 ProjectProfile：

```text
ProjectProfile.default_policy_set_ids[]
-> Formalized Evolution policy / package policy snapshot
-> Governance Audit coverage
-> Governance Audit finding
-> Publish Review
```

如果所有策略集都能解析，审计报告记录 resolved 数量。

如果存在未解析策略集，审计报告生成：

```text
severity: error
subject: cloud_config.project_profile.default_policy_set_ids
reason: project_profile_default_policy_set_unresolved
```

发布前审查已经消费 latest Governance Audit Report。由于该 finding 会让报告状态进入 `fail`，`/api/changes/publish` 会沿用现有门禁阻断发布。

## 设计边界

- 不新建孤立策略库；策略集来源复用已有治理事实。
- 不审查未保存的内置 ProjectProfile 默认值；只有云端或用户保存过的 ProjectProfile 草稿才进入默认策略集绑定审查。
- 解析策略集时不复制策略规则到 ProjectProfile，只记录解析关系和来源事实。
- `default_policy_set_ids` 的正式策略执行仍由现有 Runtime policy decision 和 formalized policy 机制承担。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "cloud config schema findings|default policy set"
node --test test/workbench.test.mjs --test-name-pattern "app shell|contract publication governance review blocks failed audit state"
```

提交前仍需执行：

```text
npm test
codeagentcli plugin validate .
git diff --check
```

## 后续

1. Cloud Config Center 与 Governance Audit finding 已在 `docs/trace/2026-06-15-cloud-config-governance-linkage.md` 建立点击跳转关系。
2. 默认策略集解析结果已展示到 Cloud Config Center 的 ProjectProfile 条目，后续需要更细的来源标签。
3. Stage executor resume / recover。
4. Auto Driver Scheduler Daemon 已落地，后续将 daemon 参数接入云端配置来源。
5. Lifecycle recover Runtime API 已在后续增量落地。
