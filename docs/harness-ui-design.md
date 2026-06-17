# Harness 前端界面配置设计

本文定义 Harness 前端需要让用户配置的内容、字段含义、取值范围、校验规则、页面结构、接口契约和运行看板模型。开发实现时应先完成用户配置闭环，再展开运行态看板、证据产物和归档能力。

前端职责是表达用户意图、保存配置、触发校验和生成动作、展示 Runtime 事实。Runtime 职责是解释配置、推进流程、写入状态、事件、证据、产物、日志和归档结果。

## 1. 用户需要配置什么

用户配置分为五组：

| 配置组 | 用户目标 | 页面 | 优先级 |
|---|---|---|---|
| 项目配置 | 告诉 Harness 项目、仓库、团队、Runtime 和默认策略是什么 | Project Settings | P1 |
| 流程配置 | 编排 stage、step、执行方式、产物、门禁、上下文和策略 | Workflow Designer | P0 |
| 运行环境配置 | 限定本次流程可以操作的仓库、路径、角色、adapter 和权限 | Instance Settings | P1 |
| 运行请求配置 | 输入本次运行需求、选择流程版本、设置执行模式和 trace | Run Launcher | P0 |
| 归档配置 | 定义 run 完成后可归档的来源、目标、审批和包含内容 | Archive Settings | P2 |

用户不配置 Runtime 事实。以下内容只展示，不编辑：

```text
state.json
next-action.json
events.jsonl
artifacts/**
evidence/**
checkpoints/**
traces/**
reports/**
locks/**
```

## 2. 表单字段规范

本文字段表使用以下列：

| 列 | 含义 |
|---|---|
| 字段 | 数据字段名，代码和 payload 使用该名称 |
| 必填 | 用户保存该对象时是否必须填写 |
| 类型 | 前端 state 和接口 payload 的数据类型 |
| 默认值 | 新建对象时的默认值 |
| 取值范围 | 枚举、格式或数值范围 |
| 控件 | 推荐 UI 控件 |
| 说明与校验 | 字段语义和前端校验规则 |

开发时，所有表单都要保留未知字段到 `extensions`，防止导入、保存、再导出后丢失配置。

## 3. 页面总览

```text
/                         工作台总览
/project/settings          项目配置
/workflows                 流程列表
/workflows/:workflowId     流程设计器
/workflows/:workflowId/package
/instances                 运行环境配置
/runs                      运行列表
/runs/new                  发起运行
/runs/:runId               运行详情
/runs/:runId/artifacts     产物和证据
/runs/:runId/archive       归档
/cloud-config              配置草稿、发布和同步
```

页面和对象关系：

| 页面 | 编辑对象 | 只读对象 | 主要操作 |
|---|---|---|---|
| Project Settings | `ProjectProfile` | 无 | 保存项目默认配置 |
| Workflow Designer | `HarnessSpec` | 校验结果、YAML 预览 | 编辑流程、校验、生成 YAML |
| Runtime Package | `PackageBuildRequest` | `PackageBuildResult` | 生成插件、下载 zip |
| Instance Settings | `InstanceConfig` | 无 | 保存实例边界 |
| Run Launcher | `RunRequest` | 无 | 发起 run |
| Run Console | 无 | `RunSummary`、`NextAction` | status、pause、resume、cancel |
| Evidence & Artifacts | 无 | `ArtifactSummary`、`EvidenceSummary` | 查看产物和证据 |
| Archive | `ArchiveApplyRequest` | `ArchivePlan`、`ArchiveReport` | plan、apply |

## 4. 统一前端数据模型

前端内部使用 `UiHarnessConfig` 组织配置。

```ts
type UiHarnessConfig = {
  project_profile: ProjectProfile
  harness_spec: HarnessSpec
  instance_config: InstanceConfig
  run_request: RunRequest
  package_build?: PackageBuildResult
  extensions?: Record<string, unknown>
}
```

导出关系：

```text
UiHarnessConfig.harness_spec -> Workflow YAML
UiHarnessConfig -> cloud config payload
UiHarnessConfig.run_request -> run request payload
UiHarnessConfig.harness_spec + plugin_name -> plugin build payload
```

保存规则：

- 用户编辑字段写入对应配置对象。
- 系统生成字段写入 build result、run summary 或 report summary。
- 未知字段写入 `extensions`。
- Runtime 事实不写入配置对象。

## 5. 项目配置 ProjectProfile

项目配置用于给流程提供默认仓库、默认 Runtime、团队和策略。

```ts
type ProjectProfile = {
  project_id: string
  name: string
  primary_repo: RepoConfig
  workspace: WorkspaceConfig
  team: TeamConfig
  default_runtime: RuntimeConfig
  default_trace: TraceConfig
  default_policy_set_ids: string[]
  default_auto_driver_daemon?: SchedulerDaemonConfig
  default_task_scheduler_daemon?: SchedulerDaemonConfig
  extensions?: Record<string, unknown>
}
```

### 5.1 基本信息

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `project_id` | 是 | string | 空 | 小写字母、数字、`-`、`_`，长度 2-64 | 文本输入 | 项目稳定 ID，保存后不建议自动修改 |
| `name` | 是 | string | 空 | 1-80 字符 | 文本输入 | 项目展示名 |

### 5.2 仓库配置 RepoConfig

```ts
type RepoConfig = {
  provider: 'github' | 'gitcode' | 'gitlab' | 'local' | string
  url: string
  default_branch: string
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `primary_repo.provider` | 是 | string | `local` | `github`、`gitcode`、`gitlab`、`local`、自定义 | 下拉选择 | 影响后续 repo adapter 和链接展示 |
| `primary_repo.url` | 是 | string | 空 | Git URL、本地路径或 HTTPS URL | 文本输入 | `local` 可填本地路径，远端仓库需 URL 格式 |
| `primary_repo.default_branch` | 是 | string | `main` | 非空字符串 | 文本输入 | 默认目标分支 |

### 5.3 工作区配置 WorkspaceConfig

```ts
type WorkspaceConfig = {
  default_target_paths: string[]
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `workspace.default_target_paths` | 是 | string[] | `["."]` | 相对路径列表 | 标签输入 / 多行输入 | Runtime 和 policy 的默认可操作范围；不允许为空 |

### 5.4 团队配置 TeamConfig

```ts
type TeamConfig = {
  owners: string[]
  approver_groups: string[]
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `team.owners` | 否 | string[] | `[]` | 用户 ID 或账号名 | 标签输入 | 项目负责人 |
| `team.approver_groups` | 否 | string[] | `[]` | 组名列表 | 标签输入 | 风险动作审批组 |

### 5.5 RuntimeConfig

```ts
type RuntimeConfig = {
  adapter_id: 'codeagentcli' | string
  command: string
  plugin_dir?: string
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `default_runtime.adapter_id` | 是 | string | `codeagentcli` | `codeagentcli`、自定义 adapter | 下拉选择 | Runtime Host Adapter |
| `default_runtime.command` | 是 | string | `codeagentcli` | 非空命令 | 文本输入 | 本机启动命令 |
| `default_runtime.plugin_dir` | 否 | string | 空 | 本地路径 | 路径输入 | 已生成插件目录 |

## 6. 流程配置 HarnessSpec

流程配置是前端最核心的用户配置。它描述流程基本信息、阶段、步骤、上下文、门禁、策略、能力绑定、trace 和归档策略。

```ts
type HarnessSpec = {
  schema_version: number
  package_id: string
  version: string
  title: string
  description?: string
  entry_stage: string
  stages: StageConfig[]
  steps: StepConfig[]
  transitions?: TransitionConfig[]
  gates?: GateConfig[]
  capability_bindings?: CapabilityBinding[]
  policy?: PolicyConfig
  trace?: TraceConfig
  context?: ContextConfig
  archive?: ArchiveConfig
  evolution?: EvolutionConfig
  dependencies?: string[]
  extensions?: Record<string, unknown>
}
```

### 6.1 流程基本字段

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `schema_version` | 是 | number | `1` | 正整数 | 隐藏字段 / 只读 | 配置 schema 版本 |
| `package_id` | 是 | string | `simple-dev-flow` | 小写字母、数字、`-`、`_`，长度 2-80 | 文本输入 | 流程稳定 ID；默认用于插件名 |
| `version` | 是 | string | `1.0.0` | semver 或任意非空版本号 | 文本输入 | 配置版本 |
| `title` | 是 | string | 空 | 1-80 字符 | 文本输入 | 流程展示名 |
| `description` | 否 | string | 空 | 0-2000 字符 | 多行文本 | 流程说明 |
| `entry_stage` | 是 | string | 第一个 stage | 必须引用已有 `stage_id` | 下拉选择 | 流程入口 stage |
| `dependencies` | 否 | string[] | `[]` | 包 ID 或流程 ID | 标签输入 | 依赖的流程、模板或包 |

### 6.2 StageConfig

Stage 是流程主节点，用于表达一个工程阶段。

```ts
type StageConfig = {
  stage_id: string
  title: string
  type: StageType
  description?: string
  inputs?: string[]
  outputs?: string[]
  capabilities?: string[]
  gates?: string[]
  checkpoint?: CheckpointPolicy
  recovery?: RecoveryPolicy
  timeout_ms?: number
  retry?: RetryPolicy
  lease?: LeasePolicy
  human_review?: HumanReviewPolicy
  artifact_contracts?: ArtifactContract[]
  ui?: StageUiState
  extensions?: Record<string, unknown>
}

type StageType =
  | 'requirement'
  | 'design'
  | 'implementation'
  | 'test'
  | 'review'
  | 'release'
  | 'archive'
  | 'custom'
  | string
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `stage_id` | 是 | string | 自动生成 | 小写字母、数字、`-`、`_`；同 workflow 内唯一 | 文本输入 | 稳定 ID，进入 state/event/evidence/checkpoint |
| `title` | 是 | string | 空 | 1-80 字符 | 文本输入 | 阶段展示名 |
| `type` | 是 | string | `custom` | `requirement`、`design`、`implementation`、`test`、`review`、`release`、`archive`、`custom` | 下拉选择 | 决定默认上下文、策略模板和图标 |
| `description` | 否 | string | 空 | 0-1000 字符 | 多行文本 | 阶段目标 |
| `inputs` | 否 | string[] | `[]` | 输入 key 或引用 | 标签输入 | 本阶段需要的输入 |
| `outputs` | 否 | string[] | `[]` | 输出 key 或 artifact path | 标签输入 | 阶段承诺产物 |
| `capabilities` | 否 | string[] | `[]` | capability id 列表 | 多选 | 本阶段可用能力 |
| `gates` | 否 | string[] | `[]` | gate id 列表 | 多选 | 阶段完成前必须通过的门禁 |
| `checkpoint` | 否 | object | `{ trigger: "after_stage" }` | 见 CheckpointPolicy | 折叠表单 | checkpoint 触发策略 |
| `recovery` | 否 | object | `{ routes: [] }` | 见 RecoveryPolicy | 折叠表单 | 失败恢复路线 |
| `timeout_ms` | 否 | number | 空 | 1000-86400000 | 数字输入 | 阶段超时 |
| `retry` | 否 | object | `{ max_attempts: 0 }` | 见 RetryPolicy | 步进器 | 阶段级重试 |
| `lease` | 否 | object | 空 | 见 LeasePolicy | 折叠表单 | 长任务租约 |
| `human_review` | 否 | object | 空 | 见 HumanReviewPolicy | 审批配置 | 人工审核要求 |
| `artifact_contracts` | 否 | object[] | `[]` | 见 ArtifactContract | 列表编辑 | 阶段产物约束 |

### 6.3 StepConfig

Step 是 Runtime 可执行的最小流程单元。

```ts
type StepConfig = {
  step_id: string
  stage_id: string
  title: string
  description?: string
  command: StepCommand
  outputs: string[]
  need_confirm?: boolean
  gates?: string[]
  context_refs?: string[]
  policy_refs?: string[]
  timeout_ms?: number
  retry?: RetryPolicy
  extensions?: Record<string, unknown>
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `step_id` | 是 | string | 自动生成 | 小写字母、数字、`-`、`_`；同 workflow 内唯一 | 文本输入 | 稳定 ID |
| `stage_id` | 是 | string | 当前选中 stage | 必须引用已有 stage | 下拉选择 | step 所属阶段 |
| `title` | 是 | string | 空 | 1-80 字符 | 文本输入 | step 展示名 |
| `description` | 否 | string | 空 | 0-1000 字符 | 多行文本 | step 目标 |
| `command` | 是 | object | `{ type: "prompt" }` | 见 StepCommand | 类型切换表单 | 执行方式 |
| `outputs` | 是 | string[] | `["{step_id}.md"]` | 相对路径列表 | 多行 / 标签输入 | expected artifacts |
| `need_confirm` | 否 | boolean | `false` | `true` / `false` | 开关 | 执行前是否人工确认 |
| `gates` | 否 | string[] | `[]` | gate id 列表 | 多选 | step 级门禁 |
| `context_refs` | 否 | string[] | `[]` | context id 列表 | 多选 | step 需要的上下文 |
| `policy_refs` | 否 | string[] | `[]` | policy rule id 列表 | 多选 | step 需要显式应用的策略 |
| `timeout_ms` | 否 | number | 空 | 1000-86400000 | 数字输入 | step 超时 |
| `retry` | 否 | object | `{ max_attempts: 0 }` | 见 RetryPolicy | 步进器 | step 级重试 |

### 6.4 StepCommand

Step command 决定 step 由谁执行。

```ts
type StepCommand =
  | PromptCommand
  | ShellCommand
  | ManualCommand
  | SubagentCommand
  | DynamicWorkflowCommand
  | SkillCommand
  | McpCommand
  | CiCommand
  | GitCommand
```

| `command.type` | 用户配置字段 | 必填 | 默认值 | 控件 | 说明 |
|---|---|---:|---|---|---|
| `prompt` | `prompt` | 是 | 空 | 多行文本 | 交给 Agent 执行 |
| `shell` | `command` | 是 | `harness:auto-validate` | 命令输入 | Runtime 在项目目录执行 |
| `manual` | `message` | 是 | `请确认后继续。` | 文本输入 | 等待用户确认 |
| `subagent` | `subagent`、`task` | 是 / 否 | 空 | subagent 选择器 | 调用指定 subagent |
| `dynamic_workflow` | `input.request`、`input.prefix`、`timeout_minutes` | 是 / 否 / 否 | 空 / `workflow` / `30` | 表单 | 调用动态 workflow |
| `skill` | `skill`、`input` | 是 / 否 | 空 | skill 选择器 + JSON | 调用 plugin skill |
| `mcp` | `server`、`tool`、`input` | 是 / 是 / 否 | 空 | 级联选择器 + JSON | 调用 MCP 工具 |
| `ci` | `check`、`input` | 是 / 否 | `unit` | 下拉 + JSON | 调用 CI 检查 |
| `git` | `operation`、`input` | 是 / 否 | 空 | 下拉 + JSON | 执行 git 能力，默认需要审批 |

取值说明：

```ts
type PromptCommand = {
  type: 'prompt'
  prompt: string
}

type ShellCommand = {
  type: 'shell'
  command: string
}

type ManualCommand = {
  type: 'manual'
  message: string
}

type SubagentCommand = {
  type: 'subagent'
  subagent: string
  task?: string
}

type DynamicWorkflowCommand = {
  type: 'dynamic_workflow'
  input: {
    prefix?: string
    request: string
  }
  timeout_minutes?: number
}

type SkillCommand = {
  type: 'skill'
  skill: string
  input?: Record<string, unknown>
}

type McpCommand = {
  type: 'mcp'
  server: string
  tool: string
  input?: Record<string, unknown>
}

type CiCommand = {
  type: 'ci'
  check: 'unit' | 'integration' | 'e2e' | 'build' | string
  input?: Record<string, unknown>
}

type GitCommand = {
  type: 'git'
  operation: 'status' | 'diff' | 'commit' | 'push' | 'create_pr' | string
  input?: Record<string, unknown>
}
```

## 7. 产物配置 ArtifactContract

产物配置告诉 Runtime 和看板 step 应该生成什么。

```ts
type ArtifactContract = {
  artifact_id: string
  path: string
  title?: string
  kind: 'markdown' | 'json' | 'text' | 'diff' | 'report' | 'directory' | string
  required: boolean
  hash_required?: boolean
  max_size_bytes?: number
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `artifact_id` | 是 | string | 自动生成 | 唯一 ID | 文本输入 | 产物稳定 ID |
| `path` | 是 | string | 空 | 相对路径，不允许 `..` | 路径输入 | 相对 run artifacts 或 change 目录 |
| `title` | 否 | string | 空 | 0-80 字符 | 文本输入 | 展示名 |
| `kind` | 是 | string | `markdown` | `markdown`、`json`、`text`、`diff`、`report`、`directory` | 下拉 | 产物类型 |
| `required` | 是 | boolean | `true` | `true` / `false` | 开关 | 是否阻断完成 |
| `hash_required` | 否 | boolean | `false` | `true` / `false` | 开关 | 是否要求记录 hash |
| `max_size_bytes` | 否 | number | 空 | 正整数 | 数字输入 | 最大文件大小 |

## 8. 门禁配置 GateConfig

Gate 定义阶段或 step 的完成条件。

```ts
type GateConfig = {
  gate_id: string
  title: string
  description?: string
  mode: 'all' | 'any'
  required_evidence: EvidenceRequirement[]
  extensions?: Record<string, unknown>
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `gate_id` | 是 | string | 自动生成 | 唯一 ID | 文本输入 | 门禁稳定 ID |
| `title` | 是 | string | 空 | 1-80 字符 | 文本输入 | 门禁展示名 |
| `description` | 否 | string | 空 | 0-1000 字符 | 多行文本 | 验收说明 |
| `mode` | 是 | string | `all` | `all`、`any` | 分段控件 | evidence 匹配方式 |
| `required_evidence` | 是 | array | `[]` | 至少 1 条 | 列表编辑 | 必需证据 |

### 8.1 EvidenceRequirement

```ts
type EvidenceRequirement = {
  kind: EvidenceKind
  subject: string
  status?: EvidenceStatus
  path?: string
  required?: boolean
}

type EvidenceKind =
  | 'command_result'
  | 'adapter_result'
  | 'file_artifact'
  | 'diff_snapshot'
  | 'human_decision'
  | 'hook_gateway'
  | 'trace_ref'
  | string

type EvidenceStatus =
  | 'success'
  | 'failed'
  | 'approved'
  | 'rejected'
  | 'missing'
  | string
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `kind` | 是 | string | `file_artifact` | 见 `EvidenceKind` | 下拉 | 证据类型 |
| `subject` | 是 | string | 空 | 1-200 字符 | 文本输入 | 证据主题 |
| `status` | 否 | string | 空 | 见 `EvidenceStatus` | 下拉 | 期望状态 |
| `path` | 否 | string | 空 | 相对路径 | 路径输入 | 文件证据路径 |
| `required` | 否 | boolean | `true` | `true` / `false` | 开关 | 是否必需 |

## 9. 上下文配置 ContextConfig

Context 定义 Agent 在某个 stage/step 需要读取哪些材料。

```ts
type ContextConfig = {
  items: ContextItem[]
}

type ContextItem = {
  context_id: string
  source: ContextSource
  path?: string
  ref?: string
  scope: ContextScope
  lifecycle: ContextLifecycle[]
  ttl: ContextTtl
  required?: boolean
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `context_id` | 是 | string | 自动生成 | 唯一 ID | 文本输入 | 上下文稳定 ID |
| `source` | 是 | string | `repo_file` | `repo_file`、`cloud_doc`、`artifact`、`run_summary`、`manual_input` | 下拉 | 上下文来源 |
| `path` | 条件 | string | 空 | 相对路径或文档路径 | 路径输入 | `repo_file` / `artifact` 需要 |
| `ref` | 条件 | string | 空 | 外部引用 | 文本输入 | `cloud_doc` / `run_summary` 可用 |
| `scope` | 是 | string | `stage` | `step`、`stage`、`run`、`project` | 下拉 | 生效范围 |
| `lifecycle` | 是 | string[] | `["load","inject"]` | `load`、`inject`、`distill`、`unload`、`freeze` | 多选 | 生命周期动作 |
| `ttl` | 是 | string | `stage` | `step`、`stage`、`run`、`project` | 下拉 | 默认卸载时机 |
| `required` | 否 | boolean | `false` | `true` / `false` | 开关 | 缺失是否阻断 |

约束：

- `lifecycle` 至少包含一个值。
- `source=repo_file` 时 `path` 必填。
- `source=manual_input` 时可不填 `path`，但 UI 要提供内容输入或引用。
- 长上下文只在 UI 展示摘要和引用，不直接塞进主表单。

## 10. 策略配置 PolicyConfig

Policy 控制能力、路径和风险动作。

```ts
type PolicyConfig = {
  rules: PolicyRule[]
}

type PolicyRule = {
  rule_id?: string
  capability?: string
  resource_scope?: ResourceScope
  paths?: string[]
  effect: PolicyEffect
  enforceability: Enforceability
  reason?: string
  approval?: ApprovalRequirement
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `rule_id` | 否 | string | 自动生成 | 唯一 ID | 文本输入 | 策略规则 ID |
| `capability` | 否 | string | 空 | capability id | 下拉 / 输入 | 适用能力 |
| `resource_scope` | 否 | string | `repo` | `repo`、`workspace`、`stage`、`step`、自定义 | 下拉 | 资源范围 |
| `paths` | 否 | string[] | `[]` | 相对路径 / glob | 标签输入 | 适用路径 |
| `effect` | 是 | string | `allow_observed` | 见 PolicyEffect | 下拉 | 策略结果 |
| `enforceability` | 是 | string | `observed` | `enforced`、`observed`、`unsupported` | 下拉 | 是否可强制执行 |
| `reason` | 条件 | string | 空 | 1-500 字符 | 文本输入 | `deny` 时必填 |
| `approval` | 条件 | object | 空 | 见 ApprovalRequirement | 折叠表单 | `require_approval` 时建议填写 |

```ts
type PolicyEffect =
  | 'allow'
  | 'allow_observed'
  | 'allow_with_evidence_requirement'
  | 'require_approval'
  | 'deny'

type Enforceability = 'enforced' | 'observed' | 'unsupported'
type ResourceScope = 'repo' | 'workspace' | 'stage' | 'step' | string

type ApprovalRequirement = {
  groups?: string[]
  required_count?: number
}
```

## 11. 能力绑定 CapabilityBinding

Capability Binding 定义某个能力由哪个 adapter 执行。

```ts
type CapabilityBinding = {
  capability_id: string
  adapter_id: AdapterId
  operation: string
  enforceability: Enforceability
  defaults?: Record<string, unknown>
  timeout_ms?: number
  retry?: RetryPolicy
}

type AdapterId =
  | 'codeagentcli'
  | 'ci'
  | 'git'
  | 'mcp'
  | 'human_approval'
  | string
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `capability_id` | 是 | string | 空 | capability id | 文本输入 / 选择器 | 能力 ID |
| `adapter_id` | 是 | string | `codeagentcli` | 见 AdapterId | 下拉 | 执行器 |
| `operation` | 是 | string | `execute` | adapter operation | 文本输入 / 下拉 | adapter 操作 |
| `enforceability` | 是 | string | `observed` | `enforced`、`observed`、`unsupported` | 下拉 | 可执行性 |
| `defaults` | 否 | object | `{}` | JSON object | JSON 编辑器 | 默认输入 |
| `timeout_ms` | 否 | number | 空 | 1000-86400000 | 数字输入 | 超时 |
| `retry` | 否 | object | 空 | 见 RetryPolicy | 步进器 | 重试 |

常见能力：

| capability | adapter | operation |
|---|---|---|
| `codeagentcli.execute` | `codeagentcli` | `execute` |
| `agent.design` | `codeagentcli` | `execute` |
| `agent.review` | `codeagentcli` | `execute` |
| `ci.run_check` | `ci` | `run_check` |
| `git.commit` | `git` | `commit` |
| `mcp.invoke` | `mcp` | `invoke` |
| `human.approve` | `human_approval` | `request_decision` |

## 12. TraceConfig

Trace 配置观测来源和隐私策略。

```ts
type TraceConfig = {
  provider: 'ccrt' | 'local' | 'none' | string
  required: boolean
  privacy?: {
    raw_payload_stored: boolean
    raw_payload_policy: 'hash_only' | 'redacted' | 'store_raw' | string
  }
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `provider` | 是 | string | `none` | `ccrt`、`local`、`none`、自定义 | 下拉 | trace provider |
| `required` | 是 | boolean | `false` | `true` / `false` | 开关 | trace 缺失是否阻断 |
| `privacy.raw_payload_stored` | 否 | boolean | `false` | `true` / `false` | 开关 | 是否保存原始 payload |
| `privacy.raw_payload_policy` | 否 | string | `hash_only` | `hash_only`、`redacted`、`store_raw` | 下拉 | 原始 payload 策略 |

Trace 默认只作为诊断引用，不作为 gate 独立通过依据。

## 13. 运行环境配置 InstanceConfig

InstanceConfig 定义流程落到具体项目时的仓库、路径和权限边界。

```ts
type InstanceConfig = {
  repo_set: RepoInstance[]
  target_paths: string[]
  actors: ActorConfig[]
  permissions: PermissionConfig[]
  adapter_bindings: AdapterBinding[]
  secret_profile?: SecretProfileRef
  policy_overrides?: PolicyConfig
  delivery_settings?: DeliverySettings
  extensions?: Record<string, unknown>
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `repo_set` | 是 | object[] | `[{ repo_id:"primary", path:"." }]` | 至少 1 个 | 列表编辑 | 本次运行关联仓库 |
| `target_paths` | 是 | string[] | `["."]` | 相对路径 | 标签输入 | 可操作路径 |
| `actors` | 否 | object[] | `[]` | 见 ActorConfig | 列表编辑 | 参与者 |
| `permissions` | 否 | object[] | `[]` | 见 PermissionConfig | 列表编辑 | 能力权限 |
| `adapter_bindings` | 否 | object[] | `[]` | 见 AdapterBinding | 列表编辑 | adapter 边界 |
| `secret_profile` | 否 | object | 空 | profile 引用 | 选择器 | 只展示引用，不展示密钥 |
| `policy_overrides` | 否 | object | 空 | PolicyConfig | PolicyEditor | 实例级策略覆盖 |
| `delivery_settings` | 否 | object | `{ mode:"manual", auto_advance:true }` | 见 DeliverySettings | 表单 | 运行交付偏好 |

```ts
type RepoInstance = {
  repo_id: string
  path: string
}

type ActorConfig = {
  actor_id: string
  role: 'owner' | 'reviewer' | 'executor' | string
}

type PermissionConfig = {
  capability: string
  effect: 'allow' | 'require_approval' | 'deny' | string
}

type AdapterBinding = {
  adapter_id: string
  kind: 'runtime_host' | 'ci' | 'git' | 'mcp' | string
  operations: string[]
}

type SecretProfileRef = {
  profile_id: string
  required: boolean
}

type DeliverySettings = {
  mode: 'manual' | 'automatic' | string
  auto_advance: boolean
}
```

## 14. 运行请求 RunRequest

RunRequest 是用户发起一次 run 时填写的内容。

```ts
type RunRequest = {
  request: string
  spec_ref: {
    package_id: string
    version: string
  }
  instance_ref: string
  inputs?: Record<string, unknown>
  execution: ExecutionConfig
  trace?: TraceConfig
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `request` | 是 | string | 空 | 1-10000 字符 | 多行文本 | 用户本次需求 |
| `spec_ref.package_id` | 是 | string | 当前流程 | 已存在流程 ID | 下拉选择 | 选择要运行的流程 |
| `spec_ref.version` | 是 | string | 当前版本 | 已存在版本 | 下拉选择 | 流程版本 |
| `instance_ref` | 是 | string | 默认实例 | 已存在 instance | 下拉选择 | 运行环境 |
| `inputs` | 否 | object | `{}` | JSON object | 参数表单 / JSON | 结构化输入 |
| `execution` | 是 | object | 见下方 | ExecutionConfig | 表单 | 执行偏好 |
| `trace` | 否 | object | ProjectProfile 默认值 | TraceConfig | 表单 | 本次 trace 偏好 |

```ts
type ExecutionConfig = {
  mode: 'supervised' | 'automatic' | string
  auto_advance: boolean
  require_approval_on_risky_action: boolean
  auto_driver_daemon?: Partial<SchedulerDaemonConfig>
  task_scheduler_daemon?: Partial<SchedulerDaemonConfig>
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明 |
|---|---:|---|---|---|---|---|
| `execution.mode` | 是 | string | `supervised` | `supervised`、`automatic` | 分段控件 | 监督执行或自动执行 |
| `execution.auto_advance` | 是 | boolean | `true` | `true` / `false` | 开关 | Runtime 是否自动推进可执行 step |
| `execution.require_approval_on_risky_action` | 是 | boolean | `true` | `true` / `false` | 开关 | 风险动作是否强制审批 |

## 15. 归档配置 ArchiveConfig

ArchiveConfig 定义 run 完成后的归档策略。

```ts
type ArchiveConfig = {
  enabled: boolean
  mode: 'manual' | 'after_stage' | 'after_review' | string
  require_approval: boolean
  trigger_stage_id?: string
  sources: string[]
  targets: {
    changes_archive: {
      path: string
    }
  }
  include: {
    artifacts: 'none' | 'selected' | 'all'
    evidence: 'none' | 'required' | 'all'
    reports: 'none' | 'summary' | 'all'
    traces: 'none' | 'index_only' | 'all'
  }
}
```

| 字段 | 必填 | 类型 | 默认值 | 取值范围 | 控件 | 说明与校验 |
|---|---:|---|---|---|---|---|
| `enabled` | 是 | boolean | `true` | `true` / `false` | 开关 | 是否启用归档能力 |
| `mode` | 是 | string | `manual` | `manual`、`after_stage`、`after_review` | 下拉 | 归档触发方式 |
| `require_approval` | 是 | boolean | `true` | `true` / `false` | 开关 | 是否需要用户确认 |
| `trigger_stage_id` | 条件 | string | 空 | stage id | 下拉 | `after_stage` 时必填 |
| `sources` | 是 | string[] | `[]` | 路径或 glob | 多行输入 | 归档来源 |
| `targets.changes_archive.path` | 是 | string | `.harness/changes/archive/{date}-{change_name}/` | 相对路径模板 | 文本输入 | 归档目标 |
| `include.artifacts` | 是 | string | `selected` | `none`、`selected`、`all` | 下拉 | artifact 归档范围 |
| `include.evidence` | 是 | string | `required` | `none`、`required`、`all` | 下拉 | evidence 归档范围 |
| `include.reports` | 是 | string | `summary` | `none`、`summary`、`all` | 下拉 | report 归档范围 |
| `include.traces` | 是 | string | `index_only` | `none`、`index_only`、`all` | 下拉 | trace 归档范围 |

归档状态：

```text
unavailable
available
planned
archiving
archived
skipped
failed
```

## 16. 通用策略对象

### 16.1 RetryPolicy

```ts
type RetryPolicy = {
  max_attempts: number
  backoff_ms?: number
}
```

| 字段 | 默认值 | 取值范围 | 控件 |
|---|---|---|---|
| `max_attempts` | `0` | 0-10 | 步进器 |
| `backoff_ms` | `0` | 0-3600000 | 数字输入 |

### 16.2 CheckpointPolicy

```ts
type CheckpointPolicy = {
  trigger: 'before_stage' | 'after_stage' | 'before_step' | 'after_step' | 'on_error' | 'on_pause' | string
}
```

默认值：

```json
{ "trigger": "after_stage" }
```

### 16.3 RecoveryPolicy

```ts
type RecoveryPolicy = {
  routes: RecoveryRoute[]
}

type RecoveryRoute =
  | 'retry_step'
  | 'skip_step'
  | 'restore_checkpoint'
  | 'request_manual_input'
  | 'mark_blocked'
  | 'abort_run'
  | 'skip_archive'
  | 'manual_archive'
  | string
```

### 16.4 LeasePolicy

```ts
type LeasePolicy = {
  ttl_ms: number
  renew_interval_ms?: number
}
```

### 16.5 HumanReviewPolicy

```ts
type HumanReviewPolicy = {
  required: boolean
  groups?: string[]
  required_count?: number
}
```

### 16.6 SchedulerDaemonConfig

```ts
type SchedulerDaemonConfig = {
  enabled: boolean
  interval_ms: number
  lock_ttl_ms: number
  max_ticks: number
  max_runs: number
  max_jobs_per_run: number
  stale_job_ms: number
  retry_limit: number
}
```

| 字段 | 默认值 | 取值范围 |
|---|---:|---|
| `enabled` | `true` | boolean |
| `interval_ms` | `30000` | 0-86400000 |
| `lock_ttl_ms` | `60000` | 1000-86400000 |
| `max_ticks` | `1` | 1-10000 |
| `max_runs` | `10` | 1-10000 |
| `max_jobs_per_run` | `1` | 1-10000 |
| `stale_job_ms` | `300000` | 1000-86400000 |
| `retry_limit` | `2` | 0-100 |

## 17. Workflow YAML 导出

前端生成 Runtime Workflow YAML 时使用以下映射。

| UI 字段 | YAML 字段 |
|---|---|
| `harness_spec.package_id` | `workflow.id` |
| `harness_spec.title` | `workflow.name` |
| `harness_spec.version` | `workflow.version` |
| `harness_spec.description` | `workflow.description` |
| `stages[].stage_id` | `workflow.stages[].id` |
| `stages[].title` | `workflow.stages[].name` |
| `stages[].description` | `workflow.stages[].description` |
| `steps[].step_id` | `workflow.steps[].id` |
| `steps[].stage_id` | `workflow.steps[].stage` |
| `steps[].title` | `workflow.steps[].name` |
| `steps[].description` | `workflow.steps[].description` |
| `steps[].command` | `workflow.steps[].command` |
| `steps[].outputs` | `workflow.steps[].outputs` |
| `steps[].need_confirm` | `workflow.steps[].need_confirm` |

YAML 示例：

```yaml
workflow:
  id: simple-dev-flow
  name: 简单开发流程
  version: 1.0.0
  description: 需求分析到验证的最小流程
  stages:
    - id: requirement
      name: 需求分析
      description: 明确目标和验收标准
      steps:
        - analyze-requirement
  steps:
    - id: analyze-requirement
      stage: requirement
      name: 分析需求
      description: 产出 requirement.md
      command:
        type: prompt
        prompt: |
          请分析用户需求，明确目标、边界、输入输出和验收标准。
      outputs:
        - requirement.md
```

## 18. 运行看板只读模型

### 18.1 RunSummary

```ts
type RunSummary = {
  run_id: string
  workflow_id: string
  workflow_version: string
  status: RunStatus
  archive_status?: ArchiveStatus
  current_stage?: string
  current_step?: string
  session_id?: string
  resource_locks?: string[]
  started_at?: string
  updated_at?: string
  errors: Array<{ message: string; code?: string }>
  next_action?: NextAction
}

type RunStatus =
  | 'created'
  | 'running'
  | 'paused'
  | 'completed'
  | 'closed'
  | 'cancelled'
  | 'failed'

type ArchiveStatus =
  | 'unavailable'
  | 'available'
  | 'planned'
  | 'archiving'
  | 'archived'
  | 'skipped'
  | 'failed'
```

### 18.2 NextAction

```ts
type NextAction =
  | { type: 'continue'; message?: string }
  | { type: 'agent_task'; stage: string; step: string; message: string; expected_outputs: string[]; context_refs?: string[] }
  | { type: 'manual_confirm'; message: string }
  | { type: 'failure'; message: string; recovery_refs?: string[] }
  | { type: 'pause'; message?: string }
  | { type: 'cancelled'; message?: string }
```

Run Console 展示字段：

```text
Run ID
Workflow
Status
Archive Status
Current Stage
Current Step
Next Action
Expected Outputs
Errors
Resource Locks
Updated At
```

## 19. 产物、证据和诊断摘要

```ts
type ArtifactSummary = {
  artifact_id: string
  path: string
  stage_id?: string
  step_id?: string
  producer?: string
  required?: boolean
  hash?: string
  created_at?: string
}

type EvidenceSummary = {
  evidence_id: string
  type: string
  subject: string
  status?: string
  stage_id?: string
  step_id?: string
  artifact_refs?: string[]
  gate_refs?: string[]
  producer?: string
  created_at?: string
}

type TraceSummary = {
  trace_id: string
  provider: string
  correlation_id?: string
  record_count?: number
  bundle_count?: number
  raw_payload_stored: boolean
  refs?: string[]
}

type CheckpointSummary = {
  checkpoint_id: string
  trigger: string
  state_hash?: string
  event_offset?: number
  created_at: string
  restorable: boolean
}
```

这些对象只读展示，前端不提供编辑入口。

## 20. 接口契约

### 20.1 Workflow 校验

```text
POST /api/workflow/validate
```

请求：

```json
{
  "workflow": {},
  "pluginName": "harness-simple-dev-flow"
}
```

响应：

```json
{
  "ok": true,
  "message": "Workflow 校验通过。",
  "errors": [],
  "yaml": "workflow:\n  id: simple-dev-flow\n"
}
```

### 20.2 Plugin 生成

```text
POST /api/plugin/build
```

响应：

```json
{
  "ok": true,
  "message": "Plugin 已生成并打包。",
  "pluginDir": "generated/dashboard/...",
  "zipPath": "generated/downloads/...",
  "fileCount": 12,
  "downloadUrl": "/api/plugin/download?file=..."
}
```

### 20.3 Plugin 下载

```text
GET /api/plugin/download?file=<zip-name>
```

响应为 zip 文件流。

### 20.4 配置保存

```text
GET  /api/cloud-config
POST /api/cloud-config/save
POST /api/cloud-config/release
POST /api/cloud-config/pull
```

保存请求：

```json
{
  "config_type": "harness_spec",
  "config": {},
  "expected_config_hash": "sha256:..."
}
```

保存成功响应：

```json
{
  "ok": true,
  "event_type": "cloud_config.draft.saved",
  "config_hash": "sha256:...",
  "path": ".harness/cloud-config/harness_spec.json"
}
```

冲突响应：

```json
{
  "ok": false,
  "code": "config_hash_conflict",
  "message": "本地配置已变化，请刷新后重试。",
  "current_config_hash": "sha256:..."
}
```

### 20.5 Run API

```text
GET  /api/harness/runs
GET  /api/harness/runs/{run_id}
GET  /api/harness/runs/{run_id}/reports
POST /api/harness/runs/{run_id}/pause
POST /api/harness/runs/{run_id}/resume
POST /api/harness/runs/{run_id}/cancel
POST /api/harness/runs/{run_id}/archive/plan
POST /api/harness/runs/{run_id}/archive/apply
```

读取类 API 读取 run index 和 summary reports。控制类 API 调用 Runtime command，不直接改本地事实文件。

## 21. 前端校验规则

### 21.1 必填校验

```text
project_id 必填
project name 必填
package_id 必填
workflow title 必填
workflow version 必填
entry_stage 必须引用已有 stage
至少一个 stage
至少一个 step
每个 step 必须属于一个 stage
每个 step 必须有 command
prompt command 必须有 prompt
shell command 必须有 command
manual command 必须有 message
outputs 必须是数组
```

### 21.2 唯一性校验

```text
stage_id 在 workflow 内唯一
step_id 在 workflow 内唯一
gate_id 在 workflow 内唯一
context_id 在 workflow 内唯一
artifact_id 在 stage 或 workflow 内唯一
```

### 21.3 引用校验

```text
step.stage_id 必须引用已有 stage
stage.gates 必须引用已有 gate
step.gates 必须引用已有 gate
step.context_refs 必须引用已有 context item
stage.capabilities 必须引用已有 capability binding
Archive trigger_stage_id 必须引用已有 stage
```

### 21.4 范围校验

```text
timeout_ms 必须为正整数
retry.max_attempts 范围 0-10
daemon interval / ttl / stale_job 必须为非负整数
path 不允许包含 .. 路径逃逸
deny policy 必须填写 reason
require_approval policy 建议填写 approval.groups
```

## 22. 组件拆分

| 组件 | 负责字段 | 说明 |
|---|---|---|
| `ProjectProfileForm` | ProjectProfile | 项目设置 |
| `RepoConfigForm` | RepoConfig | 仓库设置 |
| `RuntimeConfigForm` | RuntimeConfig | Runtime 设置 |
| `WorkflowDesigner` | HarnessSpec | 流程设计器容器 |
| `StageList` | StageConfig[] | Stage 列表和排序 |
| `StageEditor` | StageConfig | Stage 表单 |
| `StepList` | StepConfig[] | Step 列表 |
| `StepEditor` | StepConfig | Step 表单 |
| `CommandEditor` | StepCommand | command 类型切换 |
| `GateEditor` | GateConfig | 门禁配置 |
| `EvidenceRequirementEditor` | EvidenceRequirement | 证据要求 |
| `ContextEditor` | ContextConfig | 上下文配置 |
| `PolicyEditor` | PolicyConfig | 策略配置 |
| `CapabilityBindingEditor` | CapabilityBinding[] | adapter 绑定 |
| `InstanceConfigForm` | InstanceConfig | 运行环境 |
| `RunRequestForm` | RunRequest | 发起运行 |
| `PackageBuildPanel` | PackageBuildResult | 校验、生成、下载 |
| `RunList` | RunSummary[] | 运行列表 |
| `RunDetail` | RunSummary、NextAction | 运行详情 |
| `ArtifactTable` | ArtifactSummary[] | 产物列表 |
| `EvidenceTable` | EvidenceSummary[] | 证据列表 |
| `ArchivePanel` | ArchiveConfig、ArchivePlan | 归档 |

## 23. 实现顺序

```text
1. 定义 UiHarnessConfig、ProjectProfile、HarnessSpec、StageConfig、StepConfig 类型
2. 完成 Workflow Designer 的基础字段和 YAML 导出
3. 接入 validate/build/download API
4. 增加 ProjectProfile 和 InstanceConfig 表单
5. 增加 Gate、Context、Policy、Capability 高级配置
6. 增加 RunRequest 发起运行表单
7. 增加 Run Console 和 summary report 读取
8. 增加 Artifact / Evidence / Trace / Checkpoint 只读看板
9. 增加 Archive plan/apply 页面
10. 增加 Cloud Config 保存、发布、拉取和冲突处理
```

每一步都要保证：

- 配置可保存。
- 可导出 Workflow YAML。
- 未知字段不丢失。
- API 错误能展示。
- Runtime 事实不被前端直接改写。

