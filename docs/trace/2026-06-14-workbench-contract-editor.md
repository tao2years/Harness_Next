# Workbench Contract Editor

日期：2026-06-14

## 目标

本轮把 Workbench 从固定 Design Studio 模板推进到结构化契约编辑。用户可以在变更工作区内编辑 stage、transition、gate、capability binding、Trace 与 Evolution 配置，系统保存 `package.spec.json`，并立即用 Assembler 编译出 Package 预览。

## 产品链路

```text
Workbench Contract Editor
-> .harness/changes/{change_id}/package.spec.json
-> compilePackage()
-> contract.preview.json
-> publishChangeWorkspace()
-> Package Registry
```

该链路保持成品系统主链不变：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 新增能力

- Workbench 新增 `契约编辑器` 面板。
- 新增 `POST /api/changes/contract`。
- Contract Editor 以结构化行格式编辑：
  - Stage 契约：`stage_id|title|gate1,gate2|capability1,capability2|recovery1,recovery2`
  - Transition 契约：`from|to|condition`
  - Gate 契约：`gate_id|evidence_kind|subject`
  - 能力绑定：`capability_id|adapter_id|operation|enforceability`
- 服务端生成完整 Package Spec，包含 `stages`、`transitions`、`gates`、`capability_bindings`、`policy`、`trace`、`evolution`。
- 保存前调用 `compilePackage()`，复用 Assembler 的 stage、transition、gate、adapter coverage 校验。
- 写入 `.harness/changes/{change_id}/contract.preview.json`，保存可追溯的编译预览。
- Workbench snapshot 的 `changes[]` 新增 contract 摘要：stage、transition、gate、capability 数量。
- 后续追踪 `docs/trace/2026-06-14-workbench-contract-policy-diff.md` 已补充显式 Policy JSON、`policy_bundle`、`contract.diff.json` 和 section-level PackageLock diff preview。

## 持久化文件

每次保存契约会更新：

```text
.harness/changes/{change_id}/package.spec.json
.harness/changes/{change_id}/contract.preview.json
.harness/changes/{change_id}/change.json
```

`contract.preview.json` 保存：

```text
package_id
version
package_hash
spec_hash
runtime_plan
stage_contracts
capability_plan
evidence_contract
policy_bundle
checkpoint_plan
recovery_plan
context_plan
trace_plan
evolution_plan
dependencies
gates
```

## 验证

目标测试：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "contract editor"
```

结果：

```text
tests 24
pass 24
fail 0
```

覆盖点：

- Workbench app shell 包含 `契约编辑器`。
- 前端脚本调用 `/api/changes/contract`。
- API 保存结构化契约。
- `package.spec.json` 写入 stage、transition、gate、capability binding、trace、evolution。
- `contract.preview.json` 写入 Package 编译预览。
- snapshot 暴露 contract 摘要。
- 变更工作区可继续发布为 Package。

## 当前边界

- 当前编辑器使用结构化文本行，尚未做可拖拽流程图编辑。
- 当前已在后续追踪中补充 section-level PackageLock diff preview，字段级 JSON patch 展开仍需后续产品化。
- 当前已在后续追踪中补充显式 Policy JSON 编辑与结构校验，策略模板和规则推荐仍需后续产品化。
