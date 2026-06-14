# Template Registry 治理操作

更新时间：2026-06-14 22:17:38 +08:00

本轮目标是把 Template Registry 从“可发布、可解析”推进到“可治理、可回滚、可废弃、可审计”。模板现在不只是 workspace 草稿或 registry 记录，而是具备 channel 生命周期的受治理对象。

## 已完成能力

- Runtime 新增 `promoteTemplate()`。
- Runtime 新增 `rollbackTemplate()`。
- Runtime 新增 `deprecateTemplate()`。
- `resolveTemplate()` 新增 `allowDeprecated`，默认拒绝解析已废弃模板版本。
- template channel 文件新增 `previous_version` 与 `history[]`。
- `publishTemplate()` 写入 channel history，形成后续 promote / rollback 的连续上下文。
- 模板治理动作写入 `.harness/registry/events.jsonl`：
  - `template.promoted`
  - `template.rolled_back`
  - `template.deprecated`
- `listTemplates()` 的 registry 摘要新增：
  - `channel_count`
  - `channels[]`
  - 每个 channel 的当前版本、上一版本、更新时间和历史计数。
- CLI 新增：
  - `template promote`
  - `template rollback`
  - `template deprecate`
- CLI `template resolve` 支持 `--allow-deprecated`。
- Workbench 新增模板治理 API：
  - `POST /api/templates/promote`
  - `POST /api/templates/rollback`
  - `POST /api/templates/deprecate`
- Workbench 模板中心新增治理表单。
- Workbench 模板卡片展示 registry channel 摘要和历史计数。

## 语义边界

模板版本记录仍保持不可变：同一个 `template_id@template_version` 不能用不同 `template_hash` 覆盖。

`publishTemplate()` 负责把 workspace / builtin 模板发布为 registry 版本，并可以创建或刷新 channel 指针。

`promoteTemplate()` 负责把已经发布的模板版本提升到目标 channel，例如从 `candidate` 提升到 `stable`。

`rollbackTemplate()` 负责把已有 channel 指回某个已发布且未废弃的历史版本。

`deprecateTemplate()` 负责将某个模板版本标记为废弃。默认解析和实例化不会再使用该版本；只有显式 `allowDeprecated` 的读取才会返回它。

## 当前验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --check src/workbench/server.mjs
node --test test/kernel.test.mjs --test-name-pattern "template registry"
node --test test/codeagentcli.test.mjs
node --test test/workbench.test.mjs --test-name-pattern "app shell|template"
```

覆盖点：

- 多版本模板发布。
- candidate channel 提升到 stable。
- stable channel 回滚到历史版本。
- channel history 写入。
- 废弃版本默认拒绝解析。
- `allowDeprecated` 显式读取废弃版本。
- 废弃版本禁止被 channel rollback 重新指向。
- registry ledger 记录 promote / rollback / deprecate 事件。
- Workbench API 和 snapshot 可见 channel 摘要。

## 后续优先级

1. 模板发布前治理审查：参数 schema、证据契约、policy coverage、实例化预检和 Governance Audit 联动。
2. 模板版本详情视图：版本记录、签名、channel 历史、废弃原因和使用情况。
3. 模板质量评分与复用统计。
4. Evolution 将经验沉淀回流为模板改进候选。
5. 根据审视代理本轮结论，下一条全局主线优先推进 Provider 真实公钥 / 证书验签、key rotation 和 provider identity。
