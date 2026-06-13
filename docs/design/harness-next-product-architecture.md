# Harness_Next 成品系统架构

日期：2026-06-13

## 1. 产品定位

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

它不是普通 workflow builder，也不是普通 agent orchestrator。它的职责是把软件工程活动中的流程意图、上下文、策略、能力调用、证据、检查点、恢复、轨迹和经验演进统一纳入一套可声明、可编译、可实例化、可运行、可验证、可审计、可恢复、可演进的系统。

成品系统主链路固定为：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

这条链路是产品骨架。所有模块、数据对象、运行时协议、目录结构、界面和实施批次都必须围绕它展开。

## 2. 设计范围

Harness_Next 承诺提供：

- 软件工程生命周期意图建模。
- Harness Spec 的规范化表达。
- Harness Package 的确定性编译。
- Package Registry 的版本、签名、依赖、兼容性和发布治理。
- Instance 对具体 repo、环境、权限、审批人与能力绑定的冻结。
- Runtime Kernel 对 agent、skill、tool、MCP、CI、Git、人类审批和交付动作的受控驱动。
- 基于事件账本的运行事实链。
- 基于 Evidence contract 的 gate 判定。
- Checkpoint、Replay、Recovery 和 Validation。
- Trace 与外部观测系统的关联。
- Lessons candidate、review、promotion 和 Evolution 治理。
- 组织级 Policy、权限、审计、数据留存和敏感边界。

Harness_Next 不承诺替代：

- Git host。
- CI/CD 系统。
- IDE。
- MCP server。
- Agent host。
- 组织内所有审批系统。
- 通用低代码工作流平台。

外部系统通过 Adapter Layer 接入。Harness_Next 保持运行事实、证据判定、策略裁决和演进治理的控制权。

## 3. 成品系统总览

成品系统由十一个一等能力域组成：

```text
Workbench Authoring
Spec / Rule / Template Store
Assembler
Package Registry
Instance Manager
Runtime Kernel
Hook Gateway
Adapter Layer
Evidence / Trace / Checkpoint / Recovery Plane
Evolution Plane
Governance / Audit Plane
```

系统数据流：

```text
User / Team Intent
-> Design
-> Harness Spec
-> Assembler
-> Harness Package
-> Package Registry
-> Harness Instance
-> Runtime Kernel
-> Harness Run
-> Event Ledger
-> Evidence / Checkpoint / Trace / Recovery
-> Lessons Candidate
-> Reviewed Evolution Change
-> Rule / Template / Package / Policy Version
```

权威边界：

- Design 是高层工程意图。
- Spec 是结构化、可审查、可版本化的工程意图。
- Package 是编译后的不可变运行契约。
- Instance 是 Package 在具体项目、环境、权限、审批和能力绑定下的冻结。
- Run Event Ledger 是运行事实权威。
- State Projection 是事件投影缓存。
- Evidence Store 是 gate 判定依据。
- Trace 是过程观测材料。
- Evolution 是受审查的经验提升机制。

## 4. 信息架构

```text
Workspace
  Designs
  Specs
  Rules
  Templates
  Packages
  Instances
  Runs
  Evidence
  Checkpoints
  Recovery
  Traces
  Lessons
  Governance
  Integrations
```

产品界面按能力域组织：

- Design Studio：工程流程设计、阶段图、输入输出、gate、能力绑定。
- Spec Review：结构化 Spec、diff、schema validation、治理补齐结果。
- Package Registry：Package 版本、依赖、签名、发布状态、兼容性。
- Instance Console：repo、environment、request、actor、approver、adapter、权限绑定。
- Run Console：阶段状态、事件流、能力调用、policy decision、lease、open issue。
- Evidence Browser：证据类型、来源、hash、gate coverage、缺口。
- Recovery Center：失败分类、恢复路径、checkpoint、人工动作。
- Trace Explorer：外部 trace ref、agent trajectory、tool timeline、replay。
- Evolution Inbox：lesson candidate、pattern、pitfall、promotion review。
- Governance Console：组织策略、权限、审批、交付、审计。

## 5. Workbench Authoring

Workbench 是工程流程意图的产品入口。

Workbench 负责：

- 创建和维护 Design。
- 定义 stage graph、transition、artifact、acceptance criteria。
- 绑定 agent、skill、tool、MCP、CI、Git、人类审批和交付能力。
- 配置实例参数：repo、branch、request、target path、owner、approver、environment。
- 展示 Package、Instance、Run、Evidence、Checkpoint、Recovery、Trace、Evolution 状态。
- 审批能力使用、交付动作、经验提升。

Workbench 不直接写 Run 事实。Workbench 的输出必须落为 Design、Spec、Rule、Template 或 Instance draft。Runtime 只能读取 PackageLock 与 InstanceLock。

## 6. Spec / Rule / Template

### 6.1 Spec

Harness Spec 是工程流程意图的结构化表达。

Spec 应包含：

- metadata
- design reference
- template reference
- stages
- transitions
- inputs
- outputs
- artifacts
- gates
- capability bindings
- policy choices
- approval requirements
- evidence requirements
- checkpoint strategy
- recovery strategy
- instance parameter schema
- rule references

Spec 的权威语义：

```text
团队准备按什么工程流程完成这类软件工程任务。
```

Spec 不包含：

- runtime state
- tool result
- evidence payload
- checkpoint snapshot
- trace payload
- run completion verdict

### 6.2 Rule

Rule 是团队与项目的长期偏好和约束。

Rule 类型：

- design rule
- code rule
- security rule
- testing rule
- review rule
- delivery rule
- context rule
- governance rule

Rule 可被 Assembler 引用并编译进 Package。Rule 不是 Run 事实，不能替代 Evidence。

### 6.3 Template

Template 是可复用工程流程骨架。

Template 可包含：

- stage graph
- default gates
- default capability bindings
- default evidence contract
- default checkpoint triggers
- recovery route presets
- evolution extraction hints

Template 不是固定生命周期。旧流程经验可以进入 Template，但 Runtime Kernel 不应内置某一套固定软件工程流程。

## 7. Assembler

Assembler 是从 Spec 到 Package 的确定性编译器。

Assembler 读取：

- Harness Spec
- Rules
- Template
- Capability Registry
- Adapter Capability Manifest
- Governance Policy
- Evidence Defaults
- Recovery Defaults
- Trace Defaults

Assembler 输出：

- Harness Package
- package manifest
- spec snapshot
- runtime plan
- stage contracts
- capability plan
- context plan
- policy bundle
- hook bindings
- evidence contract
- checkpoint plan
- recovery plan
- trace plan
- evolution plan

Assembler 不执行任务，不调用 agent，不写 Run success。

Assembler pipeline：

```text
Collect
-> Normalize
-> Validate
-> Resolve
-> Merge Governance
-> Compile Runtime Plan
-> Build Package
-> Sign / Hash
-> Register
```

Assembler 必须校验：

- stage graph 有入口和终态。
- 所有 stage 可达。
- transition 条件明确。
- downstream input 来自 upstream output 或 instance input。
- capability reference 存在。
- adapter coverage 与 policy 要求匹配。
- policy 不超过 stage contract。
- evidence gate 可满足。
- approval actor 明确。
- checkpoint trigger 明确。
- recovery route 明确。
- delivery action 被显式授权。

## 8. Package Registry

Package Registry 管理可复用、可版本化、可审计的 Harness Package。

Package Registry 负责：

- 存储 Package。
- 管理 package id、version、hash、signature。
- 管理 dependency、compatibility、schema version。
- 提供组织包、团队包、项目包和模板市场。
- 支持 promote、deprecate、rollback、pin、unpin。
- 记录来源：Workbench 编译、模板发布、Evolution 提升、外部导入。
- 保证 Runtime 加载确定版本，不读取漂移中的设计草稿。

Package 一旦被 Instance 引用，就必须可追溯。修改 Package 必须生成新版本。

## 9. Instance Manager

Instance 是 Package 在具体工程上下文中的绑定。

Instance 包含：

- package id / version
- repo / repo set
- branch / worktree
- request
- workspace root
- target paths
- actor
- approver
- environment
- adapter bindings
- trace provider
- secret profile
- policy overrides
- delivery settings

Instance 的权威语义：

```text
这次在什么项目、什么环境、什么权限和什么参与者边界下运行哪个 Package。
```

Instance Manager 负责：

- 创建 Instance。
- 校验 Instance 参数。
- 绑定 Package。
- 绑定 adapter 和权限。
- 生成 InstanceLock。
- 管理 active、paused、archived Instance。

Instance 不改变 Package 的工程流程定义，只绑定运行上下文。

## 10. Runtime Kernel

Runtime Kernel 是成品系统的控制核心。

Runtime Kernel 负责：

- 加载 PackageLock。
- 加载 InstanceLock。
- 创建 Run。
- 驱动 stage / step / capability invocation。
- 构建 scoped context。
- 计算 policy envelope。
- 分发 internal hook slots。
- 调用 Adapter Layer。
- 写入 hash-chained event ledger。
- 采集 Evidence。
- 创建 Checkpoint。
- 执行 gate validation。
- 进入下一阶段、阻断、等待审批或进入 recovery。
- 生成 Lessons candidate。

Runtime Kernel 是运行事实的生产者。它不能静默修改用户意图，也不能把 agent 自述当作完成事实。

Kernel 内部模块：

| 模块 | 职责 | 权威输入 | 权威输出 |
|---|---|---|---|
| Run Orchestrator | 启动、暂停、恢复、完成 Run；调度 stage、step、actor | PackageLock、InstanceLock | run events |
| State Projector | 从事件流重建状态 | events | projection |
| Policy Engine | 判断动作是否允许、需审批、需阻断 | policy bundle、context、action intent | policy decision |
| Hook Gateway | 接入 host、tool、MCP、CI、human hooks | adapter event | normalized action event |
| Adapter Registry | 管理 adapter 能力、覆盖级别、信任等级 | adapter manifest | capability map |
| Evidence Engine | 采集、封装、校验证据 | adapter output、command output、human decision | evidence records |
| Checkpoint Manager | 建立恢复锚点和快照索引 | event offset、workspace state | checkpoint |
| Recovery Planner | 生成恢复方案 | failure class、checkpoint graph | recovery plan |
| Validation Engine | 转阶段、完成、恢复前做确定性校验 | events、locks、evidence、state | validation report |
| Trace Correlator | 关联 prompt、tool、agent trajectory | trace provider output | trace refs |
| Approval Broker | 管理人工审批、权限升级、例外接受 | approval request | signed decision |
| Evolution Engine | 提炼候选 lesson、pattern、pitfall | completed/blocked run facts | evolution candidate |

Kernel 运行循环：

```text
load package lock
-> load instance lock
-> create run
-> enter stage
-> build scoped context
-> compute policy envelope
-> fire internal hooks
-> invoke capability through adapter
-> normalize external events
-> append event
-> capture evidence
-> validate gate
-> checkpoint
-> transition / block / recover
-> attach trace ref
-> extract evolution candidate
```

## 11. Hook Gateway

Hook Gateway 是 Runtime Kernel 的事件边界。

Hook Gateway 负责：

- 接收 host hook、tool hook、MCP hook、CI webhook、人类审批事件。
- 标准化为 Kernel event。
- 请求 Policy Engine 裁决。
- 将允许动作分发给 Adapter。
- 将结果转为 event、evidence、trace ref。
- 分发 Harness internal hook slots。

外部 hook 名称不进入 Kernel 生命周期语义。Kernel 使用自己的 internal hook slots：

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
- before_checkpoint
- after_checkpoint
- before_complete
- on_failure

## 12. Adapter Layer

Adapter Layer 是 Runtime Kernel 与外部能力之间的边界层。

Adapter 类型：

- Runtime Host Adapter
- Agent Host Adapter
- Tool Adapter
- Shell / Command Adapter
- MCP Adapter
- Git / Worktree Adapter
- CI / Test Adapter
- Human Approval Adapter
- Trace Adapter
- Notification Adapter
- Artifact Storage Adapter

每个 Adapter 必须声明能力契约：

```yaml
adapter:
  adapter_id:
  kind:
  capabilities:
    - capability_id:
      operation:
      resource_scope:
      enforceability: enforced | observed | unsupported
      evidence_producer: true | false
      mutation_surface:
      trust_level:
  events_produced:
  actions_supported:
  policy_surface:
  evidence_surface:
  privacy_profile:
  failure_semantics:
```

覆盖等级：

- `enforced`：可事前阻断。
- `observed`：可事后观察和校验。
- `unsupported`：不可可靠覆盖。

Adapter 不拥有流程语义。流程语义属于 Package 与 Runtime Kernel。

### 12.1 CodeAgentCLI Adapter

CodeAgentCLI 是首个 Runtime Host Adapter，不是架构中心。

CodeAgentCLI Adapter 负责把宿主事件转为 Kernel event：

- SessionStart
- UserPromptSubmit
- PreToolUse
- PostToolUse
- PostToolUseFailure
- Stop

CodeAgentCLI Adapter 的边界：

- `/harness` 命令调用 Runtime Kernel command。
- `.cac-plugin/plugin.json`、command、hook bridge 只是加载与事件转译入口。
- Host hook 映射为 adapter event。
- Harness internal hook slot 由 Kernel / Hook Gateway 分发。
- CodeAgentCLI `PreToolUse` 可提供部分 enforced 覆盖。
- shell 内部副作用、未覆盖 MCP mutation 必须标为 observed 或 unsupported。

### 12.2 ccrt Trace Adapter

ccrt 是可选 Trace Provider。

Kernel 保存的 trace ref 包含：

- provider
- session key
- trace id
- query id
- UI / API URL
- DB hint
- summary path
- privacy profile

默认不复制 raw prompt、raw response、headers、完整上下文到 Evidence。

ccrt 不可用时 Run 仍可执行，trace capability 降级为 unavailable 或 unsupported。Trace 是 observability，不是 truth。

### 12.3 旧 Harness 资产进入方式

旧 Harness 进入成品系统的方式分为四类：

- Kernel primitive：runtime-owned state、gate、evidence-first completion、artifact ownership、task lease、reviewer identity separation、validation、checkpoint、blocker、trace event、evolution candidate。
- Template：proposal、design、decompose、sprint、evaluate、verify、archive 等流程经验可进入模板。
- Legacy importer：旧 lifecycle、task、evidence、archive 导入为新协议对象。
- Evolution source：旧 patterns、pitfalls、review rules、失败恢复经验进入 candidate pool，经审查后提升。

旧流程名不能成为 Runtime Kernel 的固定生命周期。

## 13. Run、Event 与 State

Run 是一次执行事实。

项目级 Run 目录：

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
  reports/
```

### 13.1 Event Ledger

`events.jsonl` 是 Run 的事实权威。

事件 envelope：

```yaml
event:
  schema_version:
  event_id:
  run_id:
  seq:
  prev_event_hash:
  event_hash:
  timestamp:
  actor:
    actor_id:
    actor_type:
    adapter_id:
  stage_id:
  step_id:
  type:
  intent_ref:
  action_ref:
  policy_decision_id:
  input_hash:
  output_hash:
  scope:
  result:
  evidence_refs:
  trace_refs:
  checkpoint_ref:
  causality:
    parent_event_id:
    correlation_id:
```

事件类型：

- run.started
- stage.entered
- step.started
- action.requested
- policy.evaluated
- approval.requested
- approval.decided
- tool.invoked
- tool.completed
- tool.failed
- mcp.invoked
- command.completed
- artifact.changed
- evidence.created
- checkpoint.created
- validation.completed
- recovery.planned
- stage.exited
- run.completed
- run.blocked
- lesson.candidate.created

事件记录发生事实。意图属于 Spec / Package，事实属于 Event Ledger。

### 13.2 State Projection

`state.json` 是投影缓存，不是权威。

投影类型：

- RunState
- StageState
- ArtifactState
- PolicyState
- LeaseState
- EvidenceState
- RecoveryState
- EvolutionState

不变量：

```text
删除 projection 后，必须能从 events 完整重建同一状态 hash。
```

## 14. Evidence Plane

Evidence 是 gate 的证明材料。

证据流：

```text
Action / Event
-> Producer Runtime / Adapter / Hook
-> Evidence Payload
-> Hash + Schema Validate
-> Evidence Record
-> Gate Verifier
-> Validation Report
```

Evidence 类型：

| 类型 | 示例 | 可否满足 gate |
|---|---|---|
| command_result | test、build、lint 输出 | 可以 |
| file_artifact | 生成文件、报告 | 可以 |
| diff_snapshot | changed files、diff hash | 可以 |
| repo_probe | 目录、依赖、测试结构 | 可以 |
| ci_check | CI job、GitHub check | 可以 |
| review_decision | reviewer approval、request changes | 可以 |
| human_decision | 结构化人工接受或豁免 | 可以，需范围与期限 |
| trace_ref | agent trajectory | 只能辅助 |
| agent_summary | markdown 总结 | 不能单独满足 required gate |

EvidenceRecord 包含：

- evidence_id
- run_id
- producer_event_id
- kind
- source
- subject
- scope
- payload_ref
- payload_hash
- artifact_refs
- verifier
- validation_status
- gate_refs

## 15. Policy、权限与审批

Policy Engine 治理动作三元组：

```text
actor + capability + resource_scope -> decision
```

决策结果：

- allow
- deny
- require_approval
- allow_observed
- allow_with_evidence_requirement
- unsupported_block
- unsupported_warn

Policy 类型：

- path policy
- command policy
- tool policy
- MCP policy
- Git policy
- CI policy
- context policy
- approval policy
- delivery policy
- retry policy
- sensitive boundary policy

完整系统中，所有受控副作用都必须有 policy decision。`denied` action 不得产生成功 mutation event。`unsupported` action 未被结构化接受时不得完成相关 gate。

Human approval 是一等结构化事件。

ApprovalDecision 包含：

- approval_id
- approver
- role
- decision
- scope
- reason
- expiry
- related gate
- related evidence
- signature

不能从一句自然语言聊天中推断 approval。

## 16. Checkpoint、Recovery 与 Replay

Checkpoint 是恢复锚点。

Checkpoint 数据模型：

```yaml
checkpoint:
  checkpoint_id:
  run_id:
  event_seq:
  event_hash:
  package_lock_hash:
  instance_lock_hash:
  state_projection_hash:
  workspace_ref:
  vcs_ref:
  dirty_diff_hash:
  artifact_index_hash:
  evidence_index_hash:
  open_leases:
  reason:
  created_by:
```

Recovery 分三层：

- Replay recovery：从事件重建状态。
- Logical recovery：从失败点生成下一步计划。
- Workspace recovery：基于 git、worktree、snapshot 回到锚点，需审批。

RecoveryPlan 包含：

- failure_code
- safe_checkpoint_candidates
- data_loss_risk
- affected_artifacts
- required_approval
- replay_start_seq
- actions_to_resume
- validation_after_recovery

Replay 不执行外部副作用，只重放事件和投影。恢复执行由 RecoveryPlan 管理。

## 17. Validation

Validation 是确定性过程。

`validate(target)` 流程：

1. 加载 PackageLock、InstanceLock、Run manifest。
2. 校验 lock hash、schema version、签名或来源。
3. 顺序读取 events。
4. 校验 seq 连续性、prev hash、event hash。
5. 校验 event schema 和 actor、adapter、capability 引用。
6. 从事件重放 State Projection。
7. 校验 projection hash。
8. 校验 evidence refs 是否存在。
9. 校验证据 payload hash、producer event、schema、verifier。
10. 校验 policy decision 覆盖所有 action。
11. 检查 denied action 是否真的未执行。
12. 检查 unsupported / observed action 是否有补偿证据或审批。
13. 检查 open lease、pending approval、unresolved recovery。
14. 检查 workspace drift、artifact drift、package drift、instance drift。
15. 按当前 gate 规则计算 gate satisfaction。
16. 生成 ValidationReport。
17. 只有 report 为 pass，才允许 stage transition 或 run complete。

## 18. Trace

Trace Plane 记录外部执行轨迹。

Trace 来源：

- Harness event refs
- Runtime Host trace
- ccrt trace
- tool logs
- CI logs
- adapter span refs
- human decision refs

Trace 支持：

- run trajectory 浏览
- stage replay
- tool timeline
- prompt/tool correlation
- external trace provider deep link
- redaction policy

Trace 解释过程，Evidence 证明条件。两者可关联，不能混同。

## 19. Evolution Governance

Evolution 不是自动学习规则，而是治理流程。

```text
Run facts
-> LessonCandidate
-> Evidence-backed Review
-> Proposed Spec / Template / Policy Change
-> Human / Org Approval
-> New Package / Rule / Template Version
-> Future Instance adopts explicitly
```

LessonCandidate 数据模型：

```yaml
lesson_candidate:
  candidate_id:
  source_run_ids:
  type: pattern | pitfall | policy_gap | template_improvement
  claim:
  supporting_evidence_refs:
  counter_evidence_refs:
  affected_templates:
  proposed_change:
  confidence:
  status: proposed | reviewed | accepted | rejected | superseded
```

Evolution 的权威边界：

- 可以创建候选经验。
- 可以创建变更提案。
- 可以生成新 Rule、Template、Package 或 Policy 版本。
- 不能直接修改运行中的 PackageLock 或 InstanceLock。
- 不能自动污染正式规则。

## 20. Governance / Audit

Governance 是贯穿全链路的横切控制面。

Governance 负责：

- organization policy
- project policy
- package publish policy
- actor permission
- secret boundary
- approval rule
- evidence contract
- delivery authorization
- audit log
- data retention
- adapter trust level
- evolution promotion gate

Governance 必须进入 Assembler、Runtime、Adapter、Evidence、Recovery、Evolution 的核心协议。它不是附属后台设置。

Audit 要求：

- Package 编译可追溯。
- Instance 创建可追溯。
- Run event hash chain 可验证。
- Evidence hash 可验证。
- Approval decision 可验证。
- Recovery action 可验证。
- Evolution promotion 可验证。

## 21. 多项目、多 Agent、多 Adapter

扩展场景的设计原则：

| 场景 | 原则 |
|---|---|
| 多 adapter | adapter 只产生 normalized events / evidence，不能写权威状态 |
| 多 agent | agent 通过 lease、scope、stage binding 并发，不能绕过 policy |
| 多项目 | Project / Workspace / Instance 明确隔离 |
| 多 run | 每个 Run 独立 event ledger，跨 run 只通过索引和 evolution 引用 |
| 跨 repo | Instance 显式声明 repo set，每个 repo 有独立 workspace ref 和 drift hash |
| 人工审批 | approval 是结构化事件，有 scope、期限、审批人、理由、签名 |
| 组织策略 | org policy 编译进 Package / Instance lock，运行时读取冻结副本 |

多能力接入只能增加事件来源，不能增加事实源头。事实源头仍是 Run Event Ledger。

## 22. 项目级 `.harness/` 目录

成品系统在用户项目中生成：

```text
.harness/
  index.md
  harness.yaml

  rules/
    index.md
    design/
    code/
    security/
    delivery/
    preference/

  changes/
    {change-id}-{change-name}/
      spec.md
      design.md
      test.md
      proposal.md
      tasks.md
    archive/

  specs/
    arch/
      decisions.md
      debts.md
    design.md
    references/
    spec.md

  templates/
    {template-id}/
      template.yaml
      stages/
      evidence.yaml
      recovery.yaml

  packages/
    {package-id}/
      {version}/
        manifest.yaml
        spec.snapshot.yaml
        generated/
        assets/

  instances/
    {instance-id}/
      instance.yaml
      instance.lock.yaml

  runs/
    {run-id}/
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
      reports/

  evo/
    index.md
    candidates/
    reviewed/
    promoted/
    patterns/
    pitfalls/

  legacy/
    imports/
    mappings/
```

本地目录保存项目级事实与投影；平台级 Registry、Run Store、Evidence Store、Audit Store、Governance Store 负责跨项目索引和组织治理。

## 23. 成品用户流程

### 23.1 设计流程

用户在 Workbench 中定义阶段、转移、产物、验收标准、能力绑定、审批规则、恢复策略和经验提取策略。系统实时显示策略覆盖、证据要求和权限边界。

### 23.2 生成 Spec

Workbench 将 Design 落成结构化 Spec。Spec 可审查、可 diff、可版本化。

### 23.3 编译 Package

Assembler 读取 Spec、Rules、Template 与 Governance，生成 Package。Package 固化流程、策略、证据契约、运行计划和恢复策略。

### 23.4 创建 Instance

用户选择 Package，绑定 repo、branch、request、environment、approver、adapter、tool、MCP、CI 权限，生成 InstanceLock。

### 23.5 启动 Run

Runtime Kernel 加载 PackageLock 和 InstanceLock，创建 Run，写入 event ledger，进入第一个 stage。

### 23.6 受控执行

Agent、tool、MCP、CI、Git、人类审批通过 Adapter Layer 被 Runtime 调用。每次能力调用都经过 policy envelope、hook、event、evidence、checkpoint 机制。

### 23.7 证据验收

每个 stage 完成前，Runtime 使用 Evidence contract 校验 gate。没有机器可验证证据时不能宣布完成。

### 23.8 恢复与阻断

失败时系统进入 Recovery，给出可执行下一步：重试、补证据、请求审批、收紧范围、回滚到 checkpoint、人工决策或阻断。

### 23.9 经验沉淀

Run 结束后生成 Lessons candidate。经审核后，经验可提升为 Rule、Template update、Package revision 或 Governance policy。

## 24. 工程实施策略

工程实施可以分批，产品架构不分裂。

实施原则：

```text
成品架构一次定义，工程能力分批激活。
```

批次只决定能力实现深度，不改变对象模型、权威边界、事实链和治理协议。

### 批次 A：可信运行主链

交付：

- CLI / plugin entry。
- Spec、Package、Instance 文件协议。
- Runtime event ledger。
- Policy decision。
- Evidence record。
- Checkpoint record。
- Validation report。
- CodeAgentCLI Runtime Host Adapter。

验收：

- 能阻断缺证据完成。
- 能发现 lock drift、evidence drift、state projection drift。
- 能区分 compile evidence、test evidence、review evidence。
- 能在真实 repo 产生可信 Run。

### 批次 B：协议产品化

交付：

- 完整 schema。
- Assembler。
- Template 文件化。
- Package / Instance 校验。
- Evidence / Checkpoint 标准格式。
- Registry 基础能力。

验收：

- Spec 可编辑、可审查。
- Package 可复现编译。
- Instance 可跨环境绑定。
- 修改 lock 必须触发验证失败。

### 批次 C：Workbench 与 Registry

交付：

- 模板列表。
- 阶段图。
- 阶段契约编辑。
- 能力绑定。
- Run console。
- Evidence timeline。
- Package Registry。

验收：

- UI 只写 Spec / Instance draft。
- Registry 能做版本、安装、回滚、兼容性检查。

### 批次 D：多 Adapter Runtime

交付：

- MCP Adapter。
- Git / GitHub Adapter。
- CI Adapter。
- Human Approval Adapter。
- 多 agent lease。
- command wrapper 或 sandbox integration。

验收：

- 每个 adapter 都声明 policy 覆盖等级。
- unsupported gap 默认阻断完成，除非有结构化接受。

### 批次 E：Recovery / Evolution / Governance

交付：

- 恢复计划。
- rollback approval。
- trajectory replay。
- lesson review。
- promotion workflow。
- organization policy。
- audit console。

验收：

- 失败可定位、可恢复、可审计。
- 经验必须经审查才能提升为正式规则或模板改进。

## 25. 核心对象模型

```text
Organization
  org_id
  policy_set_ids
  audit_config

Project
  project_id
  repo_refs
  owners
  default_instance_policy

Workspace
  workspace_id
  project_id
  root
  vcs_ref
  isolation_mode

Design
  design_id
  author
  source
  objective
  constraints
  stage_graph
  artifacts
  acceptance_criteria
  capability_bindings

Spec
  spec_id
  design_id
  schema_version
  stages
  transitions
  inputs
  outputs
  gates
  policies
  approvals

Package
  package_id
  version
  spec_hash
  runtime_plan
  policy_envelope
  evidence_contract
  checkpoint_plan
  recovery_plan
  package_hash
  signature

PackageLock
  package_lock_id
  package_hash
  resolved_templates
  resolved_policies

Instance
  instance_id
  project_id
  package_id
  environment
  actors
  approvals
  adapter_bindings

InstanceLock
  instance_lock_id
  instance_hash
  workspace_ref
  adapter_bindings

Run
  run_id
  instance_lock_id
  package_hash
  status
  current_stage
  event_log_ref
  state_projection_ref

RunEvent
  event_id
  seq
  prev_event_hash
  event_hash
  actor
  stage_id
  step_id
  capability_id
  policy_decision_id
  result
  evidence_refs
  checkpoint_ref

EvidenceRecord
  evidence_id
  kind
  source
  hash
  scope
  produced_by
  event_ref
  validation_status

Checkpoint
  checkpoint_id
  run_id
  event_offset
  package_hash
  instance_hash
  workspace_ref
  diff_hash
  state_hash
  reason

RecoveryState
  recovery_id
  run_id
  failure_type
  route
  required_action
  owner
  status

LessonCandidate
  candidate_id
  source_run_id
  source_events
  type
  proposal
  target
  review_status
```

## 26. 架构不变量

1. PackageLock 启动后不可变。
2. InstanceLock 启动后不可变。
3. Event Ledger 是 Run 事实权威。
4. Projection 只能由 Event Ledger 重建。
5. Evidence 必须有 producer event 和 payload hash。
6. Agent 自述不能单独满足 required gate。
7. Trace 不是 evidence truth。
8. Policy decision 必须先于受控 mutation，或明确标为 observed / unsupported。
9. Denied action 不得产生成功 mutation event。
10. Unsupported action 未被接受时不得 complete。
11. Human approval 必须结构化、限域、可审计。
12. Checkpoint 必须锚定 event seq / hash 和 workspace / artifact 状态。
13. Recovery 不得绕过 validation。
14. Evolution candidate 不得自动成为正式 policy / template。
15. 跨 agent 并发必须通过 lease 或 stage scope 仲裁。
16. 跨项目数据不得在 Run 事实账本中混写。

## 27. 总结

Harness_Next 的成品形态是一套 Agentic Runtime 控制平面：

```text
用户表达软件工程生命周期意图，
平台编译成 Harness Package，
Instance 绑定具体项目与权限，
Runtime Kernel 驱动 Agent / Skill / Tool / MCP / CI / Git / Human，
Run Event Ledger 记录事实，
Evidence 判定完成，
Checkpoint 和 Recovery 管理失败，
Trace 支持排查与回放，
Evolution 将经验经审查后提升为规则、模板、包或策略。
```

所有工程实施批次共享同一套对象模型、信任链和治理协议。
