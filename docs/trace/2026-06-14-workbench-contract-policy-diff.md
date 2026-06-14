# Workbench 契约治理与 PackageLock 差异预览

日期：2026-06-14

## 目标

本轮把 Contract Editor 从结构化契约保存推进到治理可审视：用户在变更工作区内显式编辑 Policy JSON，保存时由 Assembler 编译 PackageLock，并与上一次契约预览做差异摘要。差异结果作为事实文件持久化，供 Workbench、追踪和后续发布前审查使用。

## 产品链路

```text
Workbench Contract Editor
-> package.spec.json
-> compilePackage()
-> contract.preview.json
-> contract.diff.json
-> Workbench snapshot
-> publishChangeWorkspace()
```

该链路仍服务完整系统主链：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 新增能力

- Contract Editor 新增 `Policy JSON` 编辑区。
- `POST /api/changes/contract` 接收 `policy_json`，校验对象结构和 `rules[]`，并写入 `package.spec.json` 的 `policy`。
- `contract.preview.json` 新增 `spec_snapshot`、`policy_bundle`、`checkpoint_plan`、`recovery_plan`、`context_plan`、`dependencies` 和 `gates`，与实际 PackageLock 编译产物保持一致。
- 每次保存契约前读取上一版 `contract.preview.json`，保存后生成 `contract.diff.json`。
- 差异摘要覆盖：
  - `spec_snapshot`
  - `runtime_plan`
  - `stage_contracts`
  - `capability_plan`
  - `evidence_contract`
  - `policy_bundle`
  - `checkpoint_plan`
  - `recovery_plan`
  - `context_plan`
  - `trace_plan`
  - `evolution_plan`
  - `dependencies`
  - `gates`
- 差异摘要记录 previous / next package hash、section hash、section item count 和 changed sections。
- Workbench preview 卡片展示 Policy 规则数、PackageLock Diff 状态和变更章节。
- Workbench changes 列表展示契约摘要中的 Policy 规则数、diff 状态和 changed sections。

## 持久化文件

每次保存契约会更新：

```text
.harness/changes/{change_id}/package.spec.json
.harness/changes/{change_id}/contract.preview.json
.harness/changes/{change_id}/contract.diff.json
.harness/changes/{change_id}/change.json
```

`contract.diff.json` 保存：

```text
schema_version
status
previous_package_hash
next_package_hash
changed
changed_sections
sections
generated_at
```

## 验证

目标测试：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "contract editor|serves the app shell"
```

结果：

```text
tests 29
pass 29
fail 0
```

覆盖点：

- Workbench app shell 包含 `policy_json` 字段。
- 前端脚本提交 `policy_json`。
- 首次保存生成 `created` diff。
- 二次保存仅改变 Policy 时生成 `changed` diff。
- `changed_sections` 包含 `policy_bundle`。
- Recovery plan 变化时 `changed_sections` 包含 `recovery_plan`。
- 非法 Policy JSON 会被拒绝。
- `contract.preview.json` 保存编译后锁定契约字段与 diff。
- snapshot 的 `changes[].contract` 暴露 `policy_rule_count`、`diff_status` 和 `diff_changed_sections`。
- 变更工作区仍可发布为 Package。

## 当前边界

- 当前 diff 是结构化 section hash 摘要，不展开字段级 JSON patch。
- 当前编辑器仍是结构化文本与 JSON 编辑，流程图编辑尚未接入。
- Policy JSON 由用户直接编辑，后续需要补策略模板、校验提示和审批规则推荐。
