# 变更提案：Harness_Next 成品系统设计

## 背景

Harness_Next 需要成为面向软件工程生命周期的 Agentic Runtime 控制平面。系统不以通用流程画布或简单 agent 编排器为中心，而是把工程流程意图编译成可运行、可验证、可恢复、可演进的 Harness Package。

## 提案

建立三层文档体系：

- 主设计：`docs/design/harness-next-product-architecture.md`
- 实施计划：`docs/implementation/harness-next-delivery-plan.md`
- 设计溯源：研究、审视、trace、项目记忆

主设计直接定义成品系统，不按阶段化叙事组织。

## 核心决策

- Runtime Kernel 是运行事实中心。
- Event Ledger 是 Run 事实权威。
- Evidence 是 gate 判定依据。
- Trace 是 observability。
- Adapter 只负责能力接入。
- Evolution 必须走审查和 promotion。
