# Harness_Next 执行引擎设计

日期：2026-06-15

## 1. 定位

执行引擎是 Harness_Next 的 Runtime Kernel。它运行在用户项目上下文中，负责加载 `PackageLock` 与 `InstanceLock`，创建 `Run`，驱动 Agent、Skill、Tool、MCP、CI、Git、Human Approval 等能力，并把全过程写成可验证的事件、证据、检查点、恢复记录和轨迹引用。

执行引擎不是普通任务顺序调度器，也不是只解释 Workflow YAML 的脚本引擎。它的核心职责是：

```text
加载不可变运行契约
-> 计算受控执行边界
-> 调用能力
-> 记录事实
-> 采集证据
-> 校验 gate
-> 推进阶段、阻断、等待审批或进入恢复
```

执行引擎遵守全局主链：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 2. 权威输入

执行引擎只消费已锁定或运行期明确提交的对象，不直接消费云端编辑草稿。

| 输入 | 来源 | 作用 |
|---|---|---|
| `PackageLock` | `HarnessSpec` 编译产物 | 固化阶段、转移、能力绑定、gate、policy、context、checkpoint、recovery、evolution 计划 |
| `InstanceLock` | `InstanceConfig` 实例化产物 | 固化 repo、target path、actor、approver、adapter、secret、权限、交付模式 |
| `RunRequest` | 单次运行请求 | 提供自然语言请求、运行输入、执行模式、Trace 偏好和 daemon 覆盖参数 |
| Adapter Manifest | `adapters/*.manifest.json` | 声明 adapter 能力、operation、enforceability、evidence surface 和信任等级 |
| Policy Bundle | Package 与 Instance 合并 | 裁决 capability 是否允许、观察、审批或拒绝 |
| Context Plan | PackageLock | 决定上下文 load、inject、freeze、distill、unload、promote 的生命周期 |

不作为权威输入：

- Workbench draft。
- 用户聊天中的自述完成。
- 外部 trace 原文。
- 未锁定 Workflow YAML。
- 手工伪造 Evidence。
- 运行中的 Package 或 Instance 原地修改。

## 3. 权威输出

执行引擎的权威输出写入 `.harness/runs/{run-id}/`。

```text
.harness/runs/{run-id}/
  run.json
  package.lock.json
  instance.lock.json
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

| 输出 | 权威性 | 说明 |
|---|---|---|
| `events.jsonl` | 事实权威 | hash-chained event ledger，记录运行事实 |
| `state.json` | 投影缓存 | 从事件投影出的当前状态，用于快速读取 |
| `evidence/` | Gate 依据 | 结构化 EvidenceRecord，带 payload hash 和 producer event |
| `checkpoints/` | 恢复锚点 | 绑定 event hash、state projection、artifact/evidence 索引 |
| `approvals/` | 审批事实 | 结构化 approval request / decision |
| `traces/` | 观测材料 | 外部 trace ref 与记录，不替代 Evidence |
| `recovery/` | 恢复事实 | recovery plan、execution、approval 和 replay 结果 |
| `reports/` | 校验结果 | validation、audit、governance 报告 |

`events.jsonl` 是运行事实的唯一权威日志。面向数据湖的 `runtime.log` 可以由 event/evidence/trace/report 生成镜像，但不应成为第二套事实源。

## 4. 内部分层

```mermaid
flowchart TD
  A["Run Orchestrator"] --> B["Package / Instance Loader"]
  B --> C["Stage Executor"]
  C --> D["Context Manager"]
  D --> E["Policy Engine"]
  E --> F["Approval Broker"]
  F --> G["Hook Gateway"]
  G --> H["Adapter Dispatcher"]
  H --> I["Evidence Engine"]
  I --> J["Validation Engine"]
  J --> K{"Gate pass?"}
  K -->|yes| L["Transition / Advance"]
  K -->|no| M["Recovery Planner"]
  L --> N["Checkpoint Manager"]
  M --> N
  N --> O["Event Ledger / State Projector"]
  O --> P["Trace Correlator"]
  P --> Q["Evolution Candidate Extractor"]
```

### 4.1 Run Orchestrator

职责：

- 创建 Run 目录。
- 复制 `PackageLock` 与 `InstanceLock`。
- 写入 `run.started`。
- 进入入口 stage。
- 驱动 stage 执行、阻断、恢复、完成。
- 管理自动执行器和 worker lease。

当前主要入口：

- `startRun()`
- `executeCurrentStage()`
- `executeRunAutoDriver()`
- `resumeCurrentStageExecution()`
- `recoverRun()`

### 4.2 Package / Instance Loader

职责：

- 读取 PackageLock。
- 读取 InstanceLock。
- 校验 hash。
- 提供 stage contract、capability plan、policy bundle、context plan 和 recovery plan。

原则：

- PackageLock 启动后不可变。
- InstanceLock 启动后不可变。
- Runtime 只能消费 lock，不消费 Workbench draft。

### 4.3 Stage Executor

职责：

- 读取当前 stage。
- 找到 stage 声明的 capabilities。
- 从 capability binding 解析 adapter operation。
- 合并 RunRequest inputs 与显式 inputs。
- 对每个 capability 执行受控调用。
- 采集 evidence。
- 运行 validation。
- 根据结果推进、暂停、阻断或恢复。

当前实现以 stage capability 为主运行单位。参考资料中的 Task DAG 应作为下一层 runtime plan 编译进 PackageLock：

```text
stage
  -> step/task
  -> capability
  -> adapter operation
```

Task/Step 进入 Runtime 后必须仍然经过同一条 policy、approval、adapter、evidence、validation 链路。

### 4.4 Context Manager

职责：

- 加载 PackageLock 中的 context plan。
- 从 rules、specs、changes、artifact、cloud doc 等来源装载上下文。
- 写入 `context.loaded`、`context.injected`、`context.frozen` 等事件。
- 为长任务提供 distill、unload、promote、drift validation 和 governance review。

上下文事实与源文件区分：

- 源文件可由用户或云端维护。
- Run 中的 frozen context 是运行事实，不随源文件变化而改写。

### 4.5 Policy Engine

职责：

- 对所有受控 capability 执行动作裁决。
- 计算 `actor + capability + resource_scope -> decision`。
- 支持 `allow`、`deny`、`require_approval`、`allow_observed`、`allow_with_evidence_requirement`。
- 写入 `policy.evaluated`。

不变量：

- 被拒绝的动作不得产生成功 mutation event。
- 需要审批的动作在审批通过前不得执行。
- observed / unsupported 能力不能静默满足 required gate。

### 4.6 Approval Broker

职责：

- 根据 policy 生成 approval request。
- 持久化 approval 文件。
- 写入 `approval.requested` 和 `approval.decided`。
- 校验审批是否在 scope、期限和责任人范围内。

审批必须结构化，不能从自然语言聊天内容推断。

### 4.7 Hook Gateway

Hook Gateway 是 Runtime Kernel 的事件边界。它接入 Runtime Host、Tool、MCP、CI、Git 和 Human 侧事件，并归一化为 Kernel 可理解的 action/event/evidence。

内部 hook slot：

| Slot | 触发时机 | 是否可阻断 |
|---|---|---|
| `before_run` | Run 创建前后 | 是 |
| `before_stage` | 进入 stage 前 | 是 |
| `before_capability` | capability 调用前 | 是 |
| `after_capability` | capability 调用后 | 否 |
| `before_tool` | tool / command 调用前 | 是 |
| `after_tool` | tool / command 结束后 | 否 |
| `before_checkpoint` | checkpoint 创建前 | 是 |
| `after_checkpoint` | checkpoint 创建后 | 否 |
| `on_failure` | failure 分类后 | 否 |

参考资料中的 `before_task`、`before_command`、`after_command` 可以映射到 `before_capability`、`before_tool`、`after_tool`。

### 4.8 Adapter Dispatcher

职责：

- 根据 capability binding 找到 adapter operation。
- 校验 InstanceLock 中的 adapter binding。
- 调用 adapter executor。
- 将结果归一化为 adapter result。
- 生成 `adapter.invocation.requested`、`adapter.invocation.completed` 和 `adapter_result` evidence。
- 生成 correlation，用于 trace 与 evidence 关联。

当前已落地的执行器：

| Adapter | Operation | 当前状态 |
|---|---|---|
| `git` | `commit` | 已实现并有测试 |
| `ci` | `run_check` | 已实现并有测试 |
| `mcp` | `invoke` | 已实现本地命令型调用并有测试 |
| `mcp` | `read_resource` | 已实现 root 内资源读取和越界保护 |
| `human_approval` | `record_decision` | 已实现并有非法 decision 保护 |
| `human_approval` | `request_decision` | 已实现并有必填 approver group 保护 |
| `codeagentcli` | `execute` | 已补本地 executor、结果归一化和 CLI adapter invoke wrapper 测试；真实外部项目 dogfood 待执行 |

`codeagentcli` 是当前本机 Runtime Host 命令。执行器补齐后，应支持 `codeagentcli --plugin-dir <Harness_Next> -p <prompt>` 进入同一条 Runtime 事实链。

### 4.9 Evidence Engine

职责：

- 从 command、adapter、artifact、approval、recovery、governance 等来源生成 EvidenceRecord。
- 记录 producer event。
- 计算 payload hash。
- 绑定 gate refs。
- 归一化 adapter result。

Evidence 类型包括：

- `command_result`
- `adapter_result`
- `file_artifact`
- `policy_violation`
- `human_decision`
- `ci_check`
- `recovery` / `governance` 相关证据

Artifact 是 Evidence 可引用的产物，不是 gate 通过的替代物。

### 4.10 Checkpoint Manager

职责：

- 在 Run 启动、Stage 进入、Capability 执行、Recovery 前后创建 checkpoint。
- 记录 event hash、state projection hash、artifact/evidence 索引和恢复原因。
- 支持 checkpoint replay 校验。
- 为 workspace recovery 提供锚点。

Checkpoint 不只是当前 stage id，它必须能证明恢复点对应的事实链、状态投影和产物索引。

### 4.11 Validation Engine

职责：

- 校验 event chain。
- 校验 PackageLock / InstanceLock hash。
- 校验 state projection hash。
- 校验 EvidenceRecord schema、payload hash 和 producer event。
- 校验 approval reference。
- 按当前 stage contract 判定 gate 是否满足。
- 生成 validation report。

只有 validation pass 才允许 stage transition 或 run complete。

### 4.12 Recovery Planner

职责：

- 对 validation failure、adapter failure、approval rejection、evidence missing、context drift、artifact drift 等生成 recovery plan。
- 给出 safe checkpoint candidates。
- 标记 affected artifacts 和 required approval。
- 执行 checkpoint replay、artifact restore 或下一步补证据动作。
- 恢复后重新 validation。

Recovery 不得绕过 validation，也不得绕过 required approval。

### 4.13 Trace Correlator

职责：

- 接入 ccrt、Runtime Host trace、tool logs、CI logs 等外部轨迹。
- 保存 trace ref 和摘要，不默认复制 raw prompt / raw response。
- 使用 `correlation_id` 关联 adapter evidence、trace record 和 invocation event。

Trace 是观测材料，不是 Evidence truth。

### 4.14 Evolution Candidate Extractor

职责：

- 从 completed / blocked / recovered run facts 中提取 lesson candidate。
- 关联 supporting evidence 和 counter evidence。
- 生成 pattern、pitfall、policy gap、template improvement 等候选。
- 等待 review 和 promotion。

Evolution candidate 不得自动成为正式 policy、template、rule 或 package。

## 5. 运行循环

```text
load PackageLock
-> load InstanceLock
-> create Run
-> append run.started
-> enter stage
-> freeze scoped context
-> evaluate policy for capability
-> request approval if required
-> invoke adapter
-> append adapter invocation events
-> create evidence
-> validate gate
-> checkpoint
-> advance / block / recover
-> attach trace refs
-> extract evolution candidate
```

stage 执行伪代码：

```text
executeCurrentStage(run):
  packageLock = load package.lock.json
  instanceLock = load instance.lock.json
  stage = current_stage(state)
  capabilities = packageLock.stage_contracts[stage].capabilities

  for capability in capabilities:
    binding = resolve capability binding
    policy = evaluate policy

    if policy denies:
      append action.blocked
      mark run blocked
      return blocked

    if policy requires approval and approval is pending:
      append approval.requested
      mark run blocked
      return approval_required

    result = invoke adapter operation
    append adapter.invocation.completed
    evidence = create adapter_result evidence

  report = validate current stage gates

  if report passes:
    checkpoint
    advance stage or complete run
  else:
    recovery = plan recovery
    mark run blocked
```

## 6. 状态机

### 6.1 Run 状态

```text
new
-> running
-> validated
-> completed

running
-> blocked
-> recovered
-> completed

running
-> failed

blocked
-> running
-> recovered
-> failed
```

当前 `state.json` 是投影缓存，至少包含：

- `run_id`
- `status`
- `current_stage`
- `event_count`
- `last_event_hash`
- `projection_hash`
- `blocked_reason`

### 6.2 Stage 状态

Stage 状态由事件和 validation 共同决定：

```text
stage.entered
-> capability invocation
-> evidence.created
-> validation.completed
-> stage.exited
```

Stage 是否完成不由 Agent 自述决定，而由当前 stage 的 gate 是否被 Evidence 满足决定。

### 6.3 Task / Step 状态

参考资料中的 Task DAG 应进入 Package runtime plan。建议状态：

```text
pending -> ready -> running -> completed
                 -> blocked
                 -> failed
                 -> needs_approval
                 -> needs_human_input
```

Task/Step 的每次 capability 调用仍然必须进入 `recordAdapterInvocation()` 或同等治理链路。

## 7. 命令与能力模型

参考资料中的 command 类型应收敛为 capability binding。

| 业务命令类型 | Runtime 表达 |
|---|---|
| instruction | `codeagentcli.execute` 或 Agent Host Adapter |
| skill | Skill Adapter / Runtime Host Adapter |
| subagent | Agent Host Adapter，带 lease 和 stage scope |
| tool | Tool Adapter / Shell Adapter |
| human | `human_approval.request_decision` / `record_decision` |
| mcp | `mcp.invoke` / `mcp.read_resource` |
| ci | `ci.run_check` |
| git | `git.commit`、后续扩展 diff / branch / worktree |

能力调用必须包含：

- capability id
- adapter id
- operation
- enforceability
- policy decision
- input hash
- output hash
- evidence result
- trace correlation

## 8. next-action 设计

参考资料提出 `next-action.json`。在当前模型中，next-action 应作为投影，不作为事实源。

生成来源：

- `state.json`
- `latest.json`
- `events.jsonl`
- `approvals/`
- `recovery/plan.json`
- `reports/validation.json`

建议输出位置：

```text
.harness/runs/{run-id}/next-action.json
```

建议结构：

```json
{
  "schema_version": 1,
  "run_id": "run-id",
  "status": "blocked",
  "source_event_hash": "event-hash",
  "next_action": {
    "type": "approval_required",
    "stage_id": "implementation",
    "capability": "git.commit",
    "approval_id": "ap-...",
    "allowed_actions": ["approve", "reject", "inspect_evidence", "recover"]
  }
}
```

不变量：

- next-action 可以删除后重建。
- next-action 不得作为 approval、evidence、checkpoint 或 recovery 的权威依据。
- Workbench 可以直接读取 next-action 投影提升交互体验。

## 9. 日志与数据湖同步

当前系统不应新增第二套权威 runtime log。数据湖同步应以事件和证据为源。

同步输入：

- event cursor
- evidence cursor
- trace cursor
- report cursor
- recovery cursor

同步输出：

- append-only remote receipt
- synced offset
- remote audit hash
- failed sync retry record

建议数据湖事件视图字段：

- run id
- package id / version
- instance id
- stage id
- event type
- actor
- adapter id
- capability
- policy decision
- evidence id
- validation status
- recovery id
- trace provider
- duration
- failure code

数据湖只做镜像、索引和运营分析，不回写本地 event ledger。

## 10. 与云端配置的关系

```text
ProjectProfile
  -> 默认 runtime / trace / policy / daemon

HarnessSpec
  -> compilePackage()
  -> PackageLock

InstanceConfig
  -> createInstance()
  -> InstanceLock

RunRequest
  -> startRun()
  -> run.request.json
  -> executeCurrentStage() / executeRunAutoDriver()
```

云端可编辑的是 draft。Runtime 消费的是 lock 和 run request。云端展示运行结果时，只能读取、索引、镜像或审计 Run facts，不能覆盖本地事实链。

## 11. 当前实现状态

| 能力 | 当前状态 |
|---|---|
| Package 编译 | 已实现 |
| Instance 锁定 | 已实现 |
| Run 创建 | 已实现 |
| Hash-chained event ledger | 已实现 |
| State projection | 已实现 |
| Evidence record / gate validation | 已实现 |
| Policy decision | 已实现 |
| Approval request / decision | 已实现 |
| Stage capability executor | 已实现 |
| Auto Driver / worker lease / daemon defaults | 已实现 |
| Recovery plan / replay / artifact restore | 已实现 |
| Context lifecycle | 已部分实现并进入事件链 |
| Trace correlation | 已实现 correlation 基础 |
| Evolution candidate | 已实现基础候选与治理候选 |
| Workbench 操作台 | 已实现本地配置、运行、证据、trace、recovery、governance 部分视图 |
| Task DAG 一等运行 | 未完整落地 |
| next-action 投影 | 未完整落地 |
| AgentCenter 真实集成 | 未落地 |
| 云端沙箱验证 | 未落地 |
| 数据湖同步 daemon | 未落地 |
| `codeagentcli.execute` 真实 executor | 本地主链已验证，真实外部项目 dogfood 待执行 |

## 12. 后续实现要求

1. 用真实 `codeagentcli --plugin-dir` 在外部项目执行端到端 dogfood，并记录 trace / evidence。
2. 将 Task DAG 编译为 Package runtime plan，不直接在 Runtime 解释未锁定草稿。
3. 新增 next-action 投影，由权威事实生成。
4. 定义数据湖同步 adapter，源头只读 event/evidence/trace/report cursor。
5. 定义 AgentCenter connector，负责 Skill / Agent / MCP 查询与 Plugin bundle 发布。
6. 定义云端 sandbox validation adapter，输出 validation report 和 evidence，不写正式 Run facts。
7. 保持 `events.jsonl`、Evidence、Approval、Recovery 和 Validation 的权威边界不变。
