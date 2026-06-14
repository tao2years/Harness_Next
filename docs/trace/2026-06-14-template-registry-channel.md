# Template Registry 与发布通道记录

更新时间：2026-06-14 21:57:33 +08:00

## 本轮目标

把模板从工作区草稿推进为可治理发布对象：模板可以发布到本地 registry，形成不可变版本记录、channel 指针和签名记录；实例化时可以通过 `latest`、`stable` 或具体模板版本解析，生成的 change workspace 保留 requested/resolved 版本事实。

## 已完成能力

- 新增模板 registry 路径：
  - `.harness/registry/templates/{template_id}/versions/{template_version}.json`
  - `.harness/registry/templates/{template_id}/channels/{channel}.json`
- Runtime 新增 `publishTemplate()`。
- Runtime 新增 `resolveTemplate()`。
- Runtime `instantiateTemplate()` 新增 `templateVersion`，可接收版本号或 channel。
- 模板版本记录使用本地 registry 签名：
  - `signature.status`
  - `signature.algorithm`
  - `signature.payload_hash`
  - `signature.signature_hash`
- 模板版本不可变：同一 `template_id@template_version` 如果 hash 不一致，发布会被拒绝。
- 模板 channel 可指向已发布版本。
- 模板发布会写入 registry event ledger：
  - `type: template.published`
  - `template_id`
  - `template_version`
  - `template_hash`
  - `channel`
- `listTemplates()` 会合并 registry 摘要；如果工作区仍有同名模板，也会保留 registry latest/version_count 信息。
- `change.json` 与 `template.instantiation.json` 的 `template_ref` 新增：
  - `requested_version`
  - `resolved_version`
  - `channel`
  - `registry_record_path`
- CLI 新增：
  - `template publish`
  - `template resolve`
  - `template instantiate --template-version latest|stable|<version>`
- Workbench 新增：
  - `POST /api/templates/publish`
  - `POST /api/templates/resolve`
  - 模板发布表单
  - 模板实例化表单的 Template Version / Channel 输入
  - 模板卡片 registry 摘要
  - change 卡片模板 requested/resolved/channel 摘要

## 关键文件

- `src/runtime/kernel.mjs`
- `scripts/harness-next.mjs`
- `src/workbench/server.mjs`
- `src/workbench/model.mjs`
- `test/kernel.test.mjs`
- `test/codeagentcli.test.mjs`
- `test/workbench.test.mjs`

## 验证记录

已通过：

```text
node --check src\runtime\kernel.mjs scripts\harness-next.mjs src\workbench\server.mjs src\workbench\model.mjs
node --test test\kernel.test.mjs
node --test test\codeagentcli.test.mjs
node --test test\workbench.test.mjs
```

覆盖点：

- Runtime 覆盖模板创建、发布、解析、从 channel 实例化、签名记录和 requested/resolved 版本落盘。
- CLI 覆盖 `template publish`、`template resolve` 和 `template instantiate --template-version` 参数解析。
- Workbench 覆盖模板创建、发布到 latest、从 latest 实例化 change workspace、Instance Wizard 串联和 snapshot 回显。

## 当前边界

- 已有 publish/resolve/channel，但还没有 `template promote`、`template rollback`、`template deprecate`。
- 模板 registry 已签名，但还没有专门的模板审计报告章节和模板质量评分。
- Workbench 发布表单仍是轻量入口，还没有模板版本历史、channel 管理和发布前审查门。
- Evolution 还没有把 `template_improvement` 候选自动转成模板版本草案。

## 后续优先级

1. 模板治理操作：promote、rollback、deprecate 和 channel 历史。
2. 模板发布前审查：参数 schema、证据契约、policy coverage 和实例化预检。
3. 模板 registry 审计视图：版本历史、签名、channel、复用次数和失败模式。
4. Evolution 回灌模板改进：从 lesson candidate 生成模板变更草案。
5. 参数 schema 驱动的 Workbench 自动表单。
