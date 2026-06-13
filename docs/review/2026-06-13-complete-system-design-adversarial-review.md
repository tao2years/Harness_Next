# Harness_Next 成品系统设计对抗审视

日期：2026-06-13

## 1. 审视结论

五个独立审视结论一致：Harness_Next 的主设计必须直接定义成品系统，实施批次只能作为工程落地安排，不能成为产品形态叙事。

成品系统主线：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

核心修正：

- Workbench 是 Spec authoring surface，不是运行事实源。
- Assembler 是确定性编译器，不执行任务。
- Package Registry 是一等模块，不是附属目录。
- Instance 冻结项目、环境、权限、参与者和 adapter 绑定。
- Runtime Kernel 是运行事实、策略、证据、恢复和演进控制核心。
- Adapter Layer 只做外部能力接入，不拥有流程语义。
- Event Ledger 是事实权威。
- State Projection 是缓存。
- Evidence 是 gate 依据。
- Trace 是观测材料。
- Evolution 是受审查的经验提升流程。

## 2. 产品架构审视

成品系统必须包含：

- Workbench Authoring
- Spec / Rule / Template Store
- Assembler
- Package Registry
- Instance Manager
- Runtime Kernel
- Hook Gateway
- Adapter Layer
- Evidence Plane
- Checkpoint / Recovery Plane
- Trace Plane
- Evolution Plane
- Governance / Audit Plane

主设计文档应按能力域和信任链组织，不应按实施阶段组织。

## 3. Runtime 审视

Runtime Kernel 必须拆成一等模块：

- Run Orchestrator
- State Projector
- Policy Engine
- Hook Gateway
- Adapter Registry
- Evidence Engine
- Checkpoint Manager
- Recovery Planner
- Validation Engine
- Trace Correlator
- Approval Broker
- Evolution Engine

Runtime Kernel 只能执行 PackageLock 与 InstanceLock 描述的计划，不能静默修改意图。

## 4. Adapter 审视

CodeAgentCLI 是首个 Runtime Host Adapter，不是架构中心。

ccrt 是 Trace Provider，不是 Runtime truth。

旧 Harness 是经验来源，不是新系统流程母体。

每个 Adapter 必须声明：

- capabilities
- events_produced
- actions_supported
- policy_surface
- evidence_surface
- enforceability
- privacy_profile
- failure_semantics

Adapter 覆盖等级必须是：

- enforced
- observed
- unsupported

## 5. Evidence / Trace 审视

Evidence 与 Trace 的边界必须写成硬约束。

Evidence：

- 有 producer event。
- 有 payload hash。
- 有 schema。
- 有 verifier。
- 可用于 gate validation。

Trace：

- 记录 trajectory。
- 关联 prompt、tool、host、adapter。
- 支持排查与 replay。
- 不能单独满足 required gate。

agent summary、聊天文本、markdown 总结不能单独满足 required gate。

## 6. Recovery / Evolution 审视

Recovery 必须分层：

- Replay recovery。
- Logical recovery。
- Workspace recovery。

RecoveryPlan 必须说明 failure code、checkpoint、风险、影响产物、审批要求和恢复后 validation。

Evolution 必须按治理流程运行：

```text
Run facts
-> LessonCandidate
-> Evidence-backed Review
-> Proposed Change
-> Approval
-> New Rule / Template / Package / Policy Version
```

Evolution candidate 不能自动修改正式规则，不能修改运行中的 PackageLock 或 InstanceLock。

## 7. 文档体系审视

文档体系应分三层：

- 主设计：只讲成品系统架构。
- 实施计划：讲工程批次和验收。
- 设计溯源：保存研究、审视、历史记录。

主入口：

- `docs/design/harness-next-product-architecture.md`

实施入口：

- `docs/implementation/harness-next-delivery-plan.md`
- `docs/implementation/codeagentcli-first-runtime-slice-contract.md`

主阅读路径不能依赖旧阶段化文档。

## 8. 最终架构原则

1. 成品架构一次定义，工程能力分批激活。
2. Design / Spec / Package / Instance / Runtime / Run / Evidence / Evolution 是不可拆散的主链。
3. Event Ledger 是 Run 事实权威。
4. Evidence 是 gate truth。
5. Trace 是 observability。
6. Adapter 是外部能力边界。
7. Governance 贯穿编译、运行、证据、恢复和演进。
8. Lessons 必须经审查后进入规则、模板、包或策略。
