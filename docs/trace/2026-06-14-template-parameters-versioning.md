# Template Parameters 与模板版本化记录

更新时间：2026-06-14 21:35:56 +08:00

## 本轮目标

把模板中心从固定蓝图推进为可配置产品模板：模板自身带版本、参数 schema、默认值和实例化参数；实例化时把参数编译进 Package Spec，并把参数 hash 写入 change workspace，保证后续 Package、Instance、Run、Evidence、Trace 都能追溯模板来源和参数输入。

## 已完成能力

- 内置模板新增 `template_version`。
- 内置 `frontend-feature-delivery` 新增参数 schema：
  - `test_command`
  - `trace_provider`
  - `trace_required`
- 模板记录新增 `parameter_schema` 与 `parameter_defaults`。
- `createTemplate()` 支持创建带版本和参数 schema/defaults 的工作区模板。
- `instantiateTemplate()` 支持 `parameters` 输入。
- Runtime 会校验参数名、参数类型、必填项和 enum。
- Runtime 会递归替换 Package Spec 里的 `{{parameter_name}}` 占位符。
- 如果字符串完整等于 `{{parameter_name}}`，替换结果保留原始 JSON 类型，例如 boolean。
- 实例化生成的 `package.spec.json` 写入：
  - `metadata.template_id`
  - `metadata.template_version`
  - `metadata.template_hash`
  - `metadata.template_parameters_hash`
- `change.json` 的 `template_ref` 写入：
  - `template_id`
  - `template_version`
  - `template_hash`
  - `source`
  - `parameter_hash`
- `template.instantiation.json` 写入完整参数解析记录：
  - schema
  - defaults
  - provided
  - values
  - parameter_hash
- `listTemplates()` 摘要新增：
  - `template_version`
  - `parameter_count`
  - `required_parameter_count`
  - `parameters`
- Workbench snapshot 保留 `changes[].template_ref.template_version` 和 `parameter_hash`。
- Workbench snapshot 保留 `changes[].template_instantiation.parameters`。
- CLI 新增：
  - `--template-version`
  - `--parameter-json`
  - `--parameter-file`
  - `--parameter-schema-file`
  - `--parameter-defaults-json`
- Workbench 模板中心新增：
  - 模板版本输入
  - 参数 schema JSON
  - 参数默认值 JSON
  - 实例化参数 JSON
  - 模板卡片参数摘要

## 关键文件

- `src/runtime/kernel.mjs`
- `scripts/harness-next.mjs`
- `src/workbench/model.mjs`
- `src/workbench/server.mjs`
- `test/kernel.test.mjs`
- `test/codeagentcli.test.mjs`
- `test/workbench.test.mjs`

## 验证记录

已通过：

```text
node --check src\runtime\kernel.mjs scripts\harness-next.mjs src\workbench\server.mjs src\workbench\model.mjs
node --test test\codeagentcli.test.mjs
node --test test\kernel.test.mjs
node --test test\workbench.test.mjs
```

覆盖点：

- CLI 参数解析覆盖模板参数入口。
- Runtime 测试覆盖参数 schema、默认值、实例化参数、占位符替换、boolean 类型保留和参数 hash。
- Workbench 测试覆盖页面字段、API、snapshot、模板实例化、Instance Wizard 串联和参数落盘。

## 当前边界

- 参数 schema 已能支撑产品模板配置，但还没有模板发布通道、模板质量评分、模板 marketplace 和模板复用统计。
- 参数 UI 仍是 JSON 编辑区，后续应根据 `parameter_schema.fields[]` 自动生成表单控件。
- 参数值当前会完整持久化，后续如果引入 secret 类型，需要增加脱敏、引用式传参和 Secret Provider。

## 后续优先级

1. 模板发布通道：把 workspace template 变成可发布、可回滚、可提升 channel 的治理对象。
2. 参数 UI 自动生成：基于 schema 生成输入框、开关、枚举选择和校验提示。
3. Template -> Change -> Package -> Instance 的统一编排：减少用户在 draft、registry、change workspace 之间手动判断。
4. 模板质量与 Evolution 回灌：记录复用次数、失败模式、改进建议和沉淀路径。
5. Contract Editor 图形化编排和策略模板。
