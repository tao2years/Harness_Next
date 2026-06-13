# Harness_Next 成品系统完整设计

日期：2026-06-13

## 1. 产品定位

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

它的核心职责不是画流程图，也不是简单调度多个 agent，而是把软件工程过程中的意图、上下文、权限、工具调用、证据、检查点、恢复和经验沉淀统一纳入一个可执行、可审计、可演进的运行体系。

完整产品链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

这条链路是成品系统的主轴，所有模块都围绕它展开。

## 2. 产品要解决的问题

软件工程中的 agent 不是只需要“能写代码”。它还需要被放入一个明确的工程生命周期中。

Harness_Next 解决的问题包括：

1. 工程流程不明确  
   同一个任务可能需要需求澄清、方案设计、任务拆解、实现、验证、评审、交付等阶段。agent 必须知道自己处于哪个阶段。

2. 上下文可信度不明确  
   设计是否已批准、测试是否真的跑过、结论是否来自工具结果，这些都需要区分。

3. 权限边界不明确  
   不同阶段允许读写的文件、运行的命令、调用的工具不同，不能让 agent 自由行动。

4. 完成标准不明确  
   “我完成了”不能作为完成依据。必须有可检查的 Evidence。

5. 失败恢复不明确  
   失败后需要知道失败发生在哪个阶段、基于哪个 Package、改了哪些文件、有什么 checkpoint。

6. 经验沉淀不可控  
   一次 run 的 lesson、pitfall、pattern 可以成为候选知识，但不能自动污染团队规则。

## 3. 成品系统总览

成品系统由 8 个一等子系统组成：

```text
Workbench Authoring
Spec & Rule Store
Assembler
Package Registry
Instance Manager
Runtime Kernel
Adapter Layer
Evidence / Trace / Evolution Plane
```

它们之间的数据流：

```text
用户/团队
  -> Workbench Authoring
  -> Harness Spec
  -> Assembler
  -> Harness Package
  -> Harness Instance
  -> Runtime Kernel
  -> Harness Run
  -> Evidence / Trace / Checkpoint / Recovery
  -> Lessons / Evolution Candidate
  -> Rule / Template Review
```

## 4. Workbench Authoring

Workbench 是用户配置工程流程意图的地方。

成品系统中，Workbench 应该提供：

- 模板选择与创建
- 阶段图编辑
- 阶段输入/输出定义
- 阶段 gate 定义
- 能力绑定
- 策略选择
- 实例创建
- Run 控制台
- Evidence / Checkpoint / Trace 时间线
- Evolution candidate 审查

Workbench 不直接写 Runtime 状态。Workbench 的输出必须落为 Harness Spec、Rule 或 Instance。

### 4.1 用户在 Workbench 中配置什么

用户配置的是工程意图：

- 这个流程有哪些阶段
- 每个阶段要产出什么
- 每个阶段允许哪些能力
- 什么证据才能通过
- 哪些步骤需要人工审批
- 失败时应回到哪里

用户不需要手写低层 hook 脚本、checkpoint 细节、evidence hash 规则。平台负责补齐这些治理能力。

### 4.2 Workbench 的产品界面

成品界面建议包括：

- 左侧：模板、变更、实例、运行历史导航
- 中间：阶段图和当前阶段详情
- 右侧：阶段契约、能力绑定、策略、证据要求
- 底部或独立页：Run console、事件流、证据链、checkpoint、recovery

Workbench 第一屏应该是工作台，不是营销落地页。

## 5. Spec & Rule Store

Spec & Rule Store 保存用户意图和团队规则。

### 5.1 Harness Spec

Spec 是用户批准的工程流程意图。

Spec 应包含：

- metadata
- template reference
- stages
- transitions
- inputs
- outputs
- gates
- capability requirements
- instance parameter schema
- policy toggles
- rule references

Spec 不包含：

- runtime state
- tool result
- evidence record
- checkpoint
- trace

Spec 回答的问题是：

```text
我们打算按什么工程流程做？
```

### 5.2 Rules

Rules 是团队和项目的长期偏好与约束：

- design rules
- code rules
- security rules
- delivery rules
- testing rules
- review rules
- context rules

Rules 可以被 Assembler 读取，用来补齐 Package。

Rules 不是 Run 事实，不能替代 evidence。

## 6. Assembler

Assembler 是从 Spec 到 Package 的编译器。

它读取：

- Harness Spec
- Rules
- Template
- Capability registry
- Policy defaults
- Evidence defaults
- Recovery defaults

输出：

- Harness Package

Assembler 不执行任务，不调用 agent，不写 run success。

### 6.1 Assembler Pipeline

```text
Collect
-> Normalize
-> Validate
-> Resolve
-> Merge Governance
-> Generate Runtime Plans
-> Build Package
-> Register Package
```

### 6.2 Assembler 必须校验

- stage graph 有入口和终态
- 所有 stage 可达
- transition 条件明确
- downstream input 来自 upstream output 或 instance input
- capability reference 存在
- policy 不超过 stage contract
- evidence gate 可满足
- approval actor 明确
- checkpoint trigger 明确
- recovery route 明确
- delivery action 必须显式授权

### 6.3 Assembler 输出的 Package 内容

Harness Package 应包含：

```text
manifest.yaml
spec.snapshot.yaml
generated/
  workflow.plan.yaml
  stage-contracts.yaml
  capability-plan.yaml
  context-plan.yaml
  policy-bundle.yaml
  hook-bindings.yaml
  checkpoint-plan.yaml
  evidence-plan.yaml
  recovery-plan.yaml
  trace-plan.yaml
  evolution-plan.yaml
assets/
  guidance/
  templates/
  references/
```

Package 是 Runtime Kernel 可加载的控制资产。

## 7. Package Registry

Package Registry 管理可复用、可版本化、可审计的 Harness Package。

成品系统中，Package Registry 应支持：

- package version
- package hash
- spec snapshot
- generated plan hash
- dependency metadata
- compatibility metadata
- author / reviewer
- changelog
- deprecation
- promotion workflow

Package 一旦被 Instance 引用，就必须可追溯。修改 Package 必须生成新版本，不能静默覆盖。

## 8. Instance Manager

Instance 是 Package 与具体运行环境的绑定。

Instance 包含：

- package id / version
- repo root
- branch / worktree
- request
- actor
- approver
- environment
- execution mode
- trace provider
- policy overrides
- target paths
- delivery settings

Instance 回答的问题是：

```text
这次在什么项目、什么请求、什么环境下运行哪个 Package？
```

Instance Manager 负责：

- 创建 instance
- 校验 instance 参数
- 绑定 package
- 锁定运行环境
- 生成 run-ready snapshot

## 9. Runtime Kernel

Runtime Kernel 是成品系统的执行核心。

它负责：

- 加载 Package
- 加载 Instance
- 创建 Run
- 推进 stage
- 管理 context
- 计算 policy
- 调用 adapter
- 分发 hook
- 记录 event
- 采集 evidence
- 创建 checkpoint
- 执行 validation
- 路由 recovery
- 生成 evolution candidate

Runtime Kernel 不发明用户意图。它只能执行 Package 和 Instance 描述的计划。

### 9.1 Kernel 内部模块

Runtime Kernel 包括：

- Workflow State Machine
- Stage Executor
- Capability Runner
- Context Manager
- Policy Engine
- Hook Gateway
- Evidence Store
- Checkpoint Manager
- Trace Collector
- Recovery Engine
- Evolution Engine
- State Projector
- Validator

### 9.2 Kernel 运行循环

```text
load package
-> load instance
-> create run
-> enter stage
-> build context
-> compute policy envelope
-> fire internal hooks
-> invoke capability through adapter
-> intercept tool/action events
-> record event
-> capture evidence
-> validate gate
-> create checkpoint when needed
-> transition / block / recover
-> emit trace
-> extract evolution candidate
```

## 10. Adapter Layer

Adapter Layer 把 Runtime Kernel 与外部执行环境连接起来。

成品系统中应支持：

- CodeAgentCLI Adapter
- MCP Adapter
- Shell / Command Adapter
- Git / Worktree Adapter
- CI / Test Adapter
- Human Approval Adapter
- ccrt Trace Adapter
- future Agent Host Adapter

Adapter 的职责：

- 规范化外部事件
- 执行能力调用
- 上报结果
- 提供可观测性
- 遵守 Kernel policy

Adapter 不拥有 workflow，不决定 gate，不写最终状态。

### 10.1 CodeAgentCLI Adapter

CodeAgentCLI 是首个落地 adapter，但不是架构中心。

它通过：

```text
.cac-plugin/plugin.json
commands/harness.md
hooks/hooks.json
scripts/harness-next.mjs
scripts/hook-bridge.mjs
```

接入 Runtime Kernel。

CodeAgent native hook 只作为 host event：

- SessionStart
- UserPromptSubmit
- PreToolUse
- PostToolUse
- PostToolUseFailure
- Stop

Harness internal hook slot 不直接暴露给 CodeAgent：

- before_stage
- before_step
- before_tool
- after_tool
- before_complete
- on_failure

### 10.2 ccrt Trace Adapter

ccrt 是 trace provider，不是 Runtime truth。

它记录：

- session id
- trace id
- query id
- UI / API URL
- DB hint
- summary

默认不复制 raw prompt / raw response。

ccrt trace 可以用于排查和 replay，但不能替代 evidence gate。

## 11. Run 与事件模型

Run 是一次执行事实。

Run 目录应包含：

```text
.harness/runs/{run-id}/
  run.yaml
  package.lock.yaml
  instance.lock.yaml
  events.jsonl
  state.json
  latest.json
  evidence/
  checkpoints/
  approvals/
  traces/
  recovery/
  stages/
```

### 11.1 events.jsonl

`events.jsonl` 是 Run 的事实权威。

每个 event 应包含：

- schema_version
- event_id
- seq
- previous_event_hash
- event_hash
- run_id
- timestamp
- actor
- stage_id
- step_id
- capability_id
- event_type
- policy_decision_id
- input_hash
- scope
- result
- evidence_refs
- checkpoint_ref

### 11.2 state.json

`state.json` 是投影缓存，不是权威。

它必须能从 `events.jsonl` 重建。

State Projector 负责：

- 读取 events
- 校验 hash chain
- 计算当前 stage
- 计算 gate 状态
- 计算 evidence 状态
- 计算 policy gap
- 计算 next action

## 12. Evidence Plane

Evidence 是 gate 的证明材料。

成品系统中的 Evidence 类型：

- command_result
- test_result
- compile_result
- diff_snapshot
- repo_probe
- tool_call_result
- mcp_result
- ci_result
- review_result
- human_decision
- trace_link
- artifact_hash

Evidence 必须包含：

- evidence_id
- run_id
- producer_event_id
- kind
- subject
- payload
- artifact refs
- hashes
- verdict
- gate_refs

Markdown 只能作为解释材料，不能单独满足 required gate。

## 13. Policy 与权限模型

Policy Engine 负责计算当前 action 是否允许。

Policy 类型：

- path policy
- command policy
- tool policy
- MCP policy
- context policy
- approval policy
- delivery policy
- retry policy
- sensitive boundary policy

Policy decision 类型：

```text
allow
deny
require_approval
observe_only
unsupported
```

完整系统中，所有副作用都必须有 policy decision。

## 14. Hook Gateway

Hook Gateway 是 Runtime Kernel 的事件边界。

它支持内部 hook slot：

- before_run
- after_run
- before_stage
- after_stage
- before_step
- after_step
- before_capability
- after_capability
- before_tool
- after_tool
- on_failure
- before_checkpoint
- after_checkpoint
- before_complete

Host adapter 可以把外部 hook 映射到这些内部 slot。

内部 slot 是 Harness 语义，不依赖某一个 host 的 hook 名称。

## 15. Checkpoint 与 Recovery

Checkpoint 是恢复锚点。

完整系统中 checkpoint 应支持：

- metadata checkpoint
- workspace snapshot
- git/worktree ref
- package lock hash
- instance lock hash
- state projection hash
- dirty diff hash
- artifact snapshot
- replay pointer

Recovery Engine 负责：

- failure classification
- recovery route
- rollback plan
- retry plan
- human approval for destructive action
- stage rewind
- evidence recollection

自动 destructive rollback 必须受 policy 和 approval 控制。

## 16. Trace 与 Replay

Trace Plane 记录外部执行轨迹。

Trace 来源：

- Harness events
- adapter events
- ccrt traces
- tool logs
- CI logs
- human decisions

Replay 应支持：

- 按 run 回放
- 按 stage 回放
- 按 tool call 回放
- 查看 evidence 链
- 查看 policy decision
- 查看 checkpoint

Trace 不能替代 evidence。Trace 只能帮助理解发生过程。

## 17. Lessons 与 Evolution

Evolution Plane 从 Run 中提取候选经验。

候选类型：

- lesson
- pattern
- pitfall
- invariant
- template improvement
- rule suggestion
- policy adjustment

候选不能自动进入正式规则。

Promotion workflow 必须包含：

- candidate review
- impact analysis
- human approval
- rule/template version update
- rollback path

## 18. Human Approval

Human approval 是系统中的一等能力，不是聊天文本。

结构化 approval 应包含：

- actor_id
- role
- decision
- scope
- reason
- timestamp
- related gate
- related evidence

不能从一句自然语言聊天中推断 approval。

## 19. 成品系统的 `.harness/` 目录

项目级 `.harness/`：

```text
.harness/
  index.md
  harness.yaml
  rules/
  changes/
  specs/
  templates/
  packages/
  instances/
  runs/
  evo/
  legacy/
```

其中：

- `rules/` 保存项目/团队规则。
- `changes/` 保存需求变更工作区。
- `specs/` 保存长期规格。
- `templates/` 保存可复用流程模板。
- `packages/` 保存编译后的 Harness Package。
- `instances/` 保存具体绑定。
- `runs/` 保存执行事实。
- `evo/` 保存候选经验。
- `legacy/` 保存导入旧 Harness 的映射。

## 20. 成品用户流程

### 20.1 创建流程模板

用户在 Workbench 中定义：

- 阶段
- 输入输出
- gate
- capability
- policy
- evidence
- recovery

系统生成 Template。

### 20.2 创建 Spec

用户基于模板配置本次工程流程意图。

系统生成 Harness Spec。

### 20.3 编译 Package

Assembler 读取 Spec 和 Rules，生成 Harness Package。

### 20.4 创建 Instance

用户选择 repo、branch、request、actor、approver、trace provider。

系统创建 Instance。

### 20.5 启动 Run

Runtime Kernel 加载 Package 和 Instance，创建 Run。

### 20.6 执行与治理

Runtime 通过 Adapter 调用 agent/tool/MCP/human，并用 Policy/Hook/Evidence/Checkpoint 控制。

### 20.7 验证与恢复

Validator 决定 gate 是否通过。Recovery Engine 根据失败类型给出恢复路径。

### 20.8 完成与演进

Run 完成后生成 evidence bundle、trace summary、lesson candidates。候选经验经审核后进入 rules/templates。

## 21. 工程实施策略

工程实施可以分批，但产品架构不分裂。

实施原则：

```text
先搭完整骨架，再逐层加深能力。
```

### 批次 1：完整链路骨架

实现：

- Workbench/CLI entry
- Spec schema
- Assembler skeleton
- Package model
- Instance model
- Runtime Kernel skeleton
- Run event store
- Evidence model
- Checkpoint model
- Adapter interface

验收：能从 Design/Spec 到 Run/Evidence 走通。

### 批次 2：CodeAgentCLI 落地

实现：

- CodeAgentCLI plugin
- Hook bridge
- Policy decision
- Command/tool evidence
- State projection
- Validation

验收：能在 MOCO 产生可信 run。

### 批次 3：Workbench 与 Package Registry

实现：

- Template editor
- Stage graph
- Package registry
- Instance manager
- Run console

验收：用户能通过 Workbench 创建流程并启动 run。

### 批次 4：多 Adapter 与 Recovery

实现：

- MCP adapter
- Git/CI adapter
- Human approval adapter
- Recovery plan
- Replay

验收：多能力运行仍保持统一事件、证据、policy、checkpoint。

### 批次 5：Evolution 与组织治理

实现：

- lesson candidate
- pattern/pitfall review
- rule promotion
- org policy
- audit console

验收：经验能进入治理流程，但不会自动污染规则。

## 22. 关键不变量

1. Spec 是用户意图。
2. Package 是编译控制资产。
3. Instance 是一次具体绑定。
4. Run 是执行事实。
5. Runtime 不发明用户意图。
6. Assembler 不执行任务。
7. Evidence 不能只有 agent self-report。
8. Trace 不能替代 Evidence。
9. Checkpoint 必须可定位状态和工作区。
10. Human approval 必须结构化。
11. Evolution candidate 不能自动成为正式规则。
12. 所有副作用必须有 policy decision。

## 23. 完整设计的一句话总结

Harness_Next 要做的是一套成品级 Agentic Runtime 控制平面：

```text
让用户配置软件工程生命周期意图，
让平台编译出可执行治理 Package，
让 Runtime 在真实项目中控制 Agent/Skill/Tool/MCP/Human，
用事件、证据、检查点、trace、恢复和演进机制保证过程可信。
```

工程实施可以分批，但架构从第一天就按这个成品系统设计。

