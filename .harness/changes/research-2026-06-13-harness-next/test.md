# 验证计划：Harness_Next 成品系统设计

## 文档验证

- 主设计必须为中文。
- 主设计必须直接描述成品系统。
- 主设计必须包含 Runtime Kernel、Adapter、Evidence、Policy、Checkpoint、Recovery、Trace、Evolution、Governance。
- 主设计不得使用对话式元叙事。
- 索引必须指向当前主设计和实施计划。
- JSON / JSONL 文件必须可解析。

## Dogfood 验证

- CodeAgentCLI plugin 能加载。
- `/harness` 命令能进入 Runtime Kernel command。
- Run 能生成 event ledger、state projection、evidence、checkpoint、validation report。
- 缺少 required evidence 时 validation fail。
