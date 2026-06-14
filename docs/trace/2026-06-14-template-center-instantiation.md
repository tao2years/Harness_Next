# Template Center 与模板实例化

更新时间：2026-06-14 21:03:22 +08:00

## 目标

把 `.harness/templates/` 从占位目录推进为可用的模板中心能力，使用户可以把工程流程模板沉淀为 Harness Package Spec，并从模板直接实例化出变更工作区。实例化后的产物必须继续进入既有主链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 已落地能力

- Runtime 新增内置模板集合：
  - `frontend-feature-delivery`
  - `refactor-standard`
- Runtime 新增 `listTemplates()`，合并内置模板与 `.harness/templates/{template_id}/template.json` 工作区模板。
- Runtime 新增 `createTemplate()`，把输入 Spec 编译校验后持久化为工作区模板。
- Runtime 新增 `instantiateTemplate()`，从模板生成 `.harness/changes/{change_id}/` 工作区。
- 模板实例化会生成：
  - `change.json`
  - `spec.md`
  - `design.md`
  - `test.md`
  - `proposal.md`
  - `tasks.md`
  - `package.spec.json`
  - `contract.preview.json`
  - `contract.diff.json`
  - `template.instantiation.json`
- 实例化时会调用 `compilePackage()`，同步生成 `.harness/packages/{package_id}/{version}/package.lock.json`。
- `change.json` 写入 `template_ref`，保留模板 id、模板 hash 和来源。
- `template.instantiation.json` 写入 `status`、`template_ref`、`package_ref`、`package_lock_path`、创建人和创建时间。
- CLI 新增：
  - `template list`
  - `template create`
  - `template instantiate`
- Workbench snapshot 新增 `templates[]`。
- Workbench `changes[]` 新增 `template_ref` 和 `template_instantiation` 摘要。
- Workbench 新增“模板中心”面板：
  - 模板列表
  - 保存模板表单
  - 实例化模板表单
- Workbench 新增 API：
  - `POST /api/templates/create`
  - `POST /api/templates/instantiate`

## 关键文件

- `src/runtime/kernel.mjs`
- `scripts/harness-next.mjs`
- `src/workbench/model.mjs`
- `src/workbench/server.mjs`
- `test/codeagentcli.test.mjs`
- `test/workbench.test.mjs`

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test\codeagentcli.test.mjs
node --test test\workbench.test.mjs
```

覆盖点：

- CLI 可解析 `template instantiate` 参数。
- Workbench app shell 暴露模板中心表单和模板 API。
- Snapshot 暴露内置模板。
- Workbench API 可创建工作区模板。
- Workbench API 可从内置模板实例化 change workspace。
- 实例化后的 `package.spec.json` 保留 `metadata.template_id`。
- 实例化后的 `contract.preview.json` 包含编译后的 runtime plan。
- 实例化后的 `template.instantiation.json` 保留 template/package 引用。
- Snapshot 中的 change 能看到模板来源和实例化状态。

## 后续缺口

- 模板版本化与模板发布通道仍未实现。
- 模板参数表单、变量替换和强类型输入 schema 仍未实现。
- 模板中心尚未接入权限策略、团队可见范围和模板推荐。
- 模板实例化后的 Instance Wizard 仍需继续补齐。
- Contract Editor 仍需要图形化编排和策略模板。
- 模板质量评分、复用次数、失败经验回灌到 Evolution 的闭环仍需继续实现。
