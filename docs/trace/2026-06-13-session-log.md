# Harness_Next 会话溯源记录

日期：2026-06-13

## 1. 工作范围

本轮工作围绕 Harness_Next 成品系统设计展开，覆盖：

- 原始需求材料整理。
- 本地参考材料检查。
- CodeAgentCLI、ccrt、旧 Harness、MOCO 的集成边界分析。
- 开源方案调研。
- 多 agent 对抗审视。
- 成品系统主设计沉淀。
- `.harness/` 工作区入口与规则更新。

## 2. 当前主入口

- `docs/INDEX.md`
- `docs/design/harness-next-product-architecture.md`
- `docs/implementation/harness-next-delivery-plan.md`
- `docs/implementation/codeagentcli-first-runtime-slice-contract.md`
- `docs/review/2026-06-13-complete-system-design-adversarial-review.md`
- `docs/context/project-memory.md`

## 3. 关键结论

- Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。
- 主链路为 `Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution`。
- Workbench 负责意图建模，不是运行事实源。
- Assembler 负责确定性编译，不执行任务。
- Package 与 Instance 进入 Runtime 前必须锁定。
- Event Ledger 是 Run 事实权威。
- Evidence 是 gate 判定依据。
- Trace 是 observability。
- Evolution 必须经审查后提升规则、模板、包或策略。

## 4. 本地路径

- 原始需求材料：`C:\Users\taos\.codex\attachments\cd98324c-487e-46d1-834f-ab5ba95ab9ef\pasted-text.txt`
- 旧 Harness plugin：`D:\harness_repos\Harness_Next\ref_material\harness`
- CodeAgentCLI：`D:\harness_repos\Harness_Next\ref_material\CodeAgent`
- LLM Router / ccrt：`D:\harness_repos\Harness_Next\ref_material\llm_router`
- MOCO：`D:\harness_repos\Harness_Next\ref_material\MOCO`

## 5. 集成命令

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

```powershell
$env:CCRT_TARGET="codeagentcli"
ccrt --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

## 6. 文档状态

旧阶段化文档已从主阅读路径移出。当前主设计直接定义成品系统。
