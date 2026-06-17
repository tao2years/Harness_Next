# Harness Full Design 开发指导目录

本目录承接 `docs/harness-full-design.md` 的开发落地说明。`harness-full-design.md` 负责说明总体架构和方向，本目录负责把方向拆成可以开发、测试和验收的规格。

阅读顺序：

1. `01-implementation-scope-and-module-map.md`：开发范围、模块拆分、现有代码落点。
2. `02-hook-gateway-development-spec.md`：Hook Gateway 和各 hook / lifecycle event 的用途、输入输出、handler、验收标准。
3. `03-runtime-state-machine-and-handlers.md`：Runtime 状态机、handler 设计、状态迁移和错误处理。
4. `04-file-schemas-and-storage.md`：`.harness` 文件结构、JSON schema、写入者和读取者。
5. `05-context-policy-evidence-report.md`：Context、Policy、Artifact、Evidence、Report 的开发规格。
6. `06-cli-api-and-dashboard-contract.md`：CLI、Plugin command、本地 API、看板读取契约。
7. `07-implementation-plan-and-acceptance.md`：分阶段开发计划、验收清单和测试建议。
8. `08-hook-event-implementation-matrix.md`：将 Full Design 中的 hook/event 点位逐项落到 handler、触发者、写入文件和测试场景。

## 开发总原则

- Runtime 是唯一状态事实写入者。
- Hook 脚本只做薄壳转发，不直接改 `state.json`。
- 前端只编辑用户配置，只读 Runtime 事实。
- `events.jsonl` 是权威事实账本，`state.json` 和 `reports/*.json` 是派生视图。
- 每个能力必须有明确输入、输出、写入文件、失败处理和验收标准。
- 先做可观测和状态事实，再做高级 Agent 能力。

## 能力优先级

| 优先级 | 能力 | 目标 |
|---|---|---|
| P0 | Event ledger、Hook Gateway、Stop hook 兼容、state/next-action schema | 让现有 hook-driven MVP 更可观测、更可维护 |
| P1 | PreToolUse/PostToolUse、artifact metadata、evidence index、report summary | 让流程完成从“文件存在”升级到“有证据和摘要” |
| P2 | Context package、Policy evaluator、resource lock、多 active run | 让上下文和并发治理可控 |
| P3 | Subagent、Dynamic Workflow、Archive、Recovery restore | 接入高级执行器和完整生命周期 |

## 开发任务拆分方式

每个任务应写清：

```text
目标
涉及文件
输入数据
输出数据
状态变化
事件记录
错误处理
测试和验收
```

不建议只按“增加某 hook 点”拆任务。应按 Runtime 能力拆，例如：

```text
实现 Hook Gateway dispatch
实现 PreToolUse policy decision
实现 Artifact index 和 artifact.created event
实现 Evidence Gate
实现 report writer
实现 archive plan
```
