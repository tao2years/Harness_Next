# 参考资料与当前实现一致性检查

日期：2026-06-15

## 1. 检查范围

本次检查覆盖两份新增参考资料：

- `ref_material/Harness工程平台实现设计方案.md`
- `ref_material/执行引擎设计.docx`

对照的当前实现范围包括：

- 云端配置与 schema：`schemas/cloud-config/*.schema.json`、`src/runtime/cloud-config.mjs`
- Runtime Kernel：`src/runtime/kernel.mjs`
- 事件、状态、证据、验证：`src/runtime/events.mjs`、`src/runtime/state.mjs`、`src/runtime/evidence.mjs`、`src/runtime/validation.mjs`
- Adapter 与执行器：`adapters/*.manifest.json`、`src/runtime/adapter-executor.mjs`、`src/runtime/adapter-result.mjs`
- Workbench：`src/workbench/*`
- 现有设计文档：`docs/design/harness-next-product-architecture.md`、`docs/design/cloud-user-config-fields.md`

本轮检查后，`codeagentcli.execute` 已补齐本地 Runtime Host executor、`codeagentcli_execute` 结果归一化和 CLI adapter invoke 测试。该测试使用临时 wrapper 验证 Runtime 参数拼装和 Evidence 主链；真实外部项目中的 `codeagentcli --plugin-dir` dogfood 仍需要单独执行。

## 2. 总体结论

两份参考资料的核心方向与 Harness_Next 当前目标一致：平台负责编排工程流程意图，本地 Runtime 负责受控执行、状态持久化、证据沉淀、检查点、恢复和日志/轨迹上报。

当前实现已经从参考资料中的“Workflow + Plugin 执行引擎”推进为更完整的控制平面模型：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

因此，后续文档和实现应采用 Harness_Next 的对象模型作为权威表达：

- 参考资料中的 `Workflow YAML` 对应当前 `HarnessSpec`。
- 参考资料中的 `Plugin 包` 对应当前 `Harness Package` 与 Adapter manifest。
- 参考资料中的 `Workflow 实例` 对应当前 `InstanceLock + Run`。
- 参考资料中的 `runtime.log` 对应当前 `events.jsonl`、`evidence/`、`traces/`、`reports/`，数据湖同步可在此基础上做镜像。
- 参考资料中的 `Task DAG` 应编译进 Package 的 runtime plan，而不是绕过 PackageLock 在运行期直接解释用户草稿。

## 3. 已一致的内容

### 3.1 产品定位

参考资料把系统定义为面向 SDD / 软件工程流程的编排与执行平台，强调 Workflow、Plugin、AgentCenter、执行引擎和经验沉淀。

当前 Harness_Next 的定位更明确：面向软件工程生命周期的 Agentic Runtime 控制平面。它不只是 workflow builder，也不只是 agent orchestrator，而是把 Spec、Package、Instance、Run、Evidence、Recovery、Trace、Evolution 放进同一条治理链路。

一致点：

- 用户配置工程流程意图。
- 平台生成可复用、可发布的运行包。
- Runtime 在本地项目中执行。
- 执行过程需要可追踪、可恢复、可审计。
- 经验需要进入演进闭环。

差异点：

- 参考资料仍偏“Workflow/Plugin 业务平台”表述。
- 当前实现已引入不可变 `PackageLock`、`InstanceLock`、hash-chained event ledger 和 Evidence gate，权威边界更强。

结论：方向一致，术语应统一到 Harness_Next 当前对象模型。

### 3.2 云端用户配置

参考资料要求云端提供 Workflow 编排、Plugin 管理、AI 资产选择、验证、发布和运营分析。

当前实现已经把云端用户配置拆成四类：

| 配置对象 | 当前落点 | 作用 |
|---|---|---|
| `ProjectProfile` | `project-profile.schema.json` | 项目、仓库、默认 runtime、Trace、策略与 daemon 默认值 |
| `HarnessSpec` | `harness-spec.schema.json` | 阶段、转移、Gate、能力绑定、策略、上下文和演进意图 |
| `InstanceConfig` | `instance-config.schema.json` | repo、target path、actor、permission、adapter、secret、交付模式 |
| `RunRequest` | `run-request.schema.json` | 单次运行请求、输入、执行模式、Trace 与自动执行参数 |

Workbench 已提供本地等价入口：

```text
GET  /api/cloud-config
POST /api/cloud-config/save
.harness/cloud-config/
```

一致点：

- 云端负责用户可编辑配置。
- Runtime 负责生成和维护事实。
- 用户不直接编辑运行事实、Evidence、Checkpoint、Approval、Recovery。

需补齐：

- 云端真实 API 服务与账号、项目、组织权限体系尚未接入。
- AgentCenter 的 Skill / Agent / MCP 查询、发布和同步仍是外部集成目标。
- 云端沙箱验证当前还没有形成真实服务闭环。

### 3.3 Runtime 执行引擎

参考资料中的执行引擎职责包括 Workflow 加载、DAG 调度、约束校验、状态管理、Checkpoint、Artifact、next-action、Hook Gateway、Evidence、Recovery。

当前实现已经落地的主链包括：

- `compilePackage()`：从 Spec 生成 PackageLock。
- `createInstance()`：从配置生成 InstanceLock。
- `startRun()`：创建 Run、写入 `run.started`、`stage.entered`、初始 checkpoint。
- `executeCurrentStage()`：按当前 stage 执行 capability，经过 policy、approval、adapter invocation、evidence、validation、advance。
- `executeRunAutoDriver()`：按 RunRequest 和 daemon 配置自动推进阶段。
- `recoverRun()`：生成 recovery plan，支持 checkpoint replay、artifact restore 和 approval 保护。
- `recordAdapterInvocation()`：统一 Adapter 调用事实、policy decision、approval、evidence 和 trace correlation。
- `validateRunById()`：验证事件链、lock hash、evidence、approval 和 gate。

一致点：

- Runtime 不是简单任务调度器，而是控制内核。
- 运行事实必须持久化。
- Checkpoint 和 Recovery 是执行引擎的核心职责。
- Hook / Policy / Evidence 是受控执行的基础。

需调整的参考资料语义：

- 参考资料中的 Task DAG 当前尚未作为独立一等运行对象完全落地；当前运行主单位是 `stage + capability`。
- `next-action.json` 当前不是权威输出形式；当前系统更多通过 `latest.json`、`state.json`、event ledger、approval/recovery 文件和 Workbench snapshot 表达下一步状态。
- 参考资料中的 `.harness/runs/{run-id}/logs/runtime.log` 当前应映射为 `events.jsonl`，不要另起一套权威事实日志。

### 3.4 目录结构

参考资料要求在用户项目生成 `.harness/`，包含 rules、changes、specs、runs、evo 等目录。

当前目标目录已扩展为：

```text
.harness/
  rules/
  changes/
  specs/
  templates/
  packages/
  instances/
  runs/
  evo/
  governance/
  cloud-config/
```

Run 目录当前以以下对象为核心：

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

一致点：

- 项目级本地目录是必要资产。
- rules / changes / specs / runs / evo 是长期结构。
- 运行记录需要隔离在 run-id 下。

当前实现比参考资料更完整的部分：

- 增加 `packages/` 和 `instances/`，让 PackageLock / InstanceLock 可追溯。
- 增加 `evidence/`、`traces/`、`reports/`、`approvals/`、`recovery/`，使运行事实不只停留在日志。
- 增加治理和云端配置目录，支持组织策略和云端对接。

需统一的差异：

- 参考资料使用 `ckp/`，当前实现使用 `checkpoints/`。
- 参考资料使用 `config.yaml`、`task-graph.json`、`next-action.json`，当前实现以 `package.lock.json`、`instance.lock.json`、`events.jsonl`、`state.json` 为权威。
- 后续如需兼容旧目录名，应通过 importer 或 compatibility view 做映射，不应改变当前权威结构。

## 4. 部分一致但需收敛的内容

### 4.1 Workflow / Task 与 HarnessSpec / Stage / Capability

参考资料里的 Workflow YAML 包含：

- workflow id / version
- stages
- tasks
- previous_tasks
- command
- dependencies
- constraints
- need_confirm

当前 `HarnessSpec` 包含：

- package id / version
- entry stage
- stages
- transitions
- gates
- capability bindings
- policy
- context
- trace
- evolution
- dependencies

建议映射：

| 参考资料 | Harness_Next 当前模型 |
|---|---|
| workflow | HarnessSpec |
| workflow stage | stage |
| task | stage 内 step / runtime plan item |
| previous_tasks | transitions 或 package runtime plan dependency |
| command.type | capability binding + adapter operation |
| dependencies | package dependency / adapter manifest / context item |
| constraints | gate required evidence / policy rule / transition condition |
| need_confirm | human approval policy / human_review / approval gate |

判断：

- 参考资料适合作为 Spec 编辑器的业务输入形态。
- Runtime 不应直接消费用户编辑中的 Workflow YAML。
- Assembler 应把 Task DAG 编译为 PackageLock 中的 runtime plan、stage contracts、capability plan 和 evidence contract。

### 4.2 日志模块

参考资料提出三层日志：

- `runtime.log`
- `agent.log`
- `debug.log`

当前实现的事实链路是：

- `events.jsonl`：hash-chained run event ledger。
- `evidence/`：结构化证据。
- `traces/`：外部 trace 引用和记录。
- `reports/`：validation / audit 报告。
- Adapter output 只以 `normalized_result` 和 `output_hash` 入 Evidence，不保存任意原始输出。

建议收敛：

- `events.jsonl` 保持唯一权威事实日志。
- `runtime.log` 可作为导出/同步格式，但不作为 Runtime 状态权威。
- `agent.log`、`debug.log` 可作为 Trace Provider 或 adapter artifact，不参与 gate 判定。
- 数据湖同步应从 event/evidence/trace/report 生成 append-only 镜像，避免反向覆盖本地事实链。

### 4.3 Hook Gateway

参考资料提出 Hook 点：

- before_workflow
- before_stage
- before_task
- before_command
- after_command
- after_task
- on_error
- before_commit

当前实现已经具备：

- policy 在 command / adapter invocation 前裁决。
- approval broker 在 require_approval 时阻断并等待结构化 decision。
- Hook bridge 能接入 codeagentcli host event。
- Stage executor 中的 capability slot 能被 policy 阻断。
- Adapter invocation 有 correlation，能关联 trace record。

需补齐：

- 将参考资料中的 hook 名称收敛为 Harness internal hook slots。
- 为每个 hook slot 明确输入、输出、是否可阻断、是否产生 evidence。
- codeagentcli host hook、adapter executor、policy 和 trace 之间需要继续形成完整闭环。

### 4.4 Evidence 与 Artifact

参考资料把 Artifact 视为 Task 产物索引，后续升级为 Evidence Gate。

当前实现已经把 Evidence 作为 gate 判断的一等对象：

- `command_result`
- `adapter_result`
- `file_artifact`
- `policy_violation`
- recovery / lifecycle / governance 相关 evidence

判断：

- 当前实现比参考资料更接近目标系统。
- 后续不应退回“只登记 artifact 再人工判断”的模型。
- Artifact 可以是 Evidence 的 payload ref 或 artifact ref，但不能替代 EvidenceRecord。

### 4.5 Recovery

参考资料提出失败分类、checkpoint 恢复、人工介入和保守策略。

当前实现已经支持：

- missing evidence 触发 recovery plan。
- checkpoint replay 验证。
- artifact snapshot restore。
- affected artifacts 需要 approval。
- recovery 事件写入 event ledger。
- validation 在恢复后重新执行。

需补齐：

- Task/Step 级 failure taxonomy 还需要与 stage executor 结合。
- 多次失败后的自动 lesson candidate 提取需要继续增强。
- Workspace recovery 仍需与 git/worktree 更深结合，并继续保持 approval 保护。

## 5. 明显不一致或尚未落地的内容

| 项目 | 参考资料要求 | 当前状态 | 建议 |
|---|---|---|---|
| AgentCenter 集成 | 查询 Skill / Agent / MCP，发布 Plugin 包 | 当前主要是本地 manifest、plugin validate、CodeAgentCLI adapter | 后续做 Adapter Registry 与外部 AgentCenter API 的 connector |
| 云端沙箱验证 | Workflow 发布前云端试运行 | 当前没有真实云端沙箱服务 | 先定义 sandbox validation adapter，再接云端 |
| Task DAG 一等运行 | previous_tasks 驱动 Task 调度 | 当前主运行模型为 stage capability executor | 在 Package runtime plan 中引入 step/task，不绕过 Stage contract |
| next-action.json | 每个暂停点输出文件 | 当前更多通过 event/state/latest/approval/recovery 表达 | 可以新增兼容投影，但权威仍是 event ledger |
| runtime.log 数据湖同步 | JSONL runtime.log 上报数据湖 | 当前没有独立 log sync daemon | 从 events/evidence/traces/reports 生成数据湖镜像 |
| `codeagentcli.execute` 真实执行器 | Runtime Host 执行 Agent/Instruction | 已补本地 executor、结果归一化和 CLI adapter invoke wrapper 测试；真实外部项目 dogfood 未执行 | 继续用真实 `codeagentcli --plugin-dir` 在外部项目跑端到端验证 |
| Plugin Publisher | 打包发布到 AgentCenter | 当前插件本地可验证，未接发布中心 | 先定义 Package -> Plugin bundle 映射 |
| 用户可视 DAG 编排器 | Stage/Task 拖拽编排 | Workbench 已有配置中心和部分编辑能力，完整图形编排仍需增强 | UI 继续围绕 Spec / Instance draft，不直接写 Run facts |

## 6. 对当前系统的文档修正原则

1. 使用 `HarnessSpec / PackageLock / InstanceLock / Run` 作为权威术语。
2. 参考资料中的 `Workflow` 可以作为云端产品 UI 词，但底层协议必须落到 HarnessSpec。
3. 参考资料中的 `Task` 应作为 Package runtime plan 的 step，不应绕过 stage contract。
4. `events.jsonl` 是事实日志，`runtime.log` 只能作为导出或数据湖同步格式。
5. `state.json` 是投影缓存，不是事实权威。
6. Evidence 是 gate 判定依据，Artifact 是 Evidence 可引用的产物。
7. Human approval 必须结构化，不能从聊天文本推断。
8. AgentCenter、云端沙箱、数据湖同步是外部系统集成，不应写成当前已落地。
9. `codeagentcli` 是当前本机 Runtime Host 命令，不再使用旧短命令别名。
10. 任何新增设计文档都应保持中文主文档，并只保留必要英文对象名作为协议术语。

## 7. 后续落地顺序

1. 用真实 `codeagentcli --plugin-dir` 在外部项目执行 `codeagentcli.execute` 端到端 dogfood，并记录 trace / evidence。
2. 将参考资料中的 Task DAG 语义编译进 Package runtime plan：明确 stage、step、capability、gate 的层级关系。
3. 增加 next-action 兼容投影：由 event/state/approval/recovery 生成，不作为权威事实。
4. 定义 runtime facts 到数据湖的同步契约：输入为 event/evidence/trace/report cursor，输出为 append-only receipt。
5. 定义 AgentCenter connector：Skill / Agent / MCP 查询、Plugin bundle 发布、版本与权限校验。
6. 定义云端沙箱验证 adapter：以 PackageLock + InstanceConfig draft 为输入，输出 sandbox validation report。
7. Workbench 继续围绕 Spec / Instance draft 增强图形编排，不允许 UI 直接改写 Run facts。
