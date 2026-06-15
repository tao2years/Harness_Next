# 云端用户配置项清单

更新时间：2026-06-15

本文面向云端产品和 API 对接，梳理用户需要提供的配置项。Harness_Next 的原则是：用户配置工程流程意图，平台编译、锁定、执行并回传事实。用户不直接编辑运行事实链。

现有机器校验入口：

```text
schemas/cloud-config/project-profile.schema.json
schemas/cloud-config/harness-spec.schema.json
schemas/cloud-config/instance-config.schema.json
schemas/cloud-config/run-request.schema.json
```

现有本地草稿入口：

```text
GET  /api/cloud-config
POST /api/cloud-config/save
.harness/cloud-config/
```

## 1. 配置对象总览

| 对象 | 云端产品位置 | 用户是否填写 | 主要用途 | 输出产物 |
|---|---|---:|---|---|
| `ProjectProfile` | 项目设置 | 是 | 项目、仓库、团队、默认运行器、默认策略和默认 Trace | 默认值、发布和运行时推导输入 |
| `HarnessSpec` | 流程编排器 / Spec 设计器 | 是，核心 | 定义模板、阶段、转移、输入输出、验收、能力、策略、上下文和演进规则 | `PackageLock` |
| `InstanceConfig` | 实例化 / 环境配置 | 是 | 把 Spec 落到具体仓库、路径、角色、权限、Adapter、Secret 和交付模式 | `InstanceLock` |
| `RunRequest` | 发起运行面板 | 是 | 提供一次运行的用户请求、参数、执行模式和 Trace 偏好 | `Run` 与 `run.request.json` |
| `PackageLock` | 包管理 / 审计 | 否 | 由 `HarnessSpec` 编译生成，作为不可变运行契约 | Runtime 消费 |
| `InstanceLock` | 实例 / 审计 | 否 | 由 `InstanceConfig` 实例化生成，作为不可变运行边界 | Runtime 消费 |
| Run Facts | 运行详情 / 审计 | 否 | Runtime 写入事件、证据、checkpoint、trace、recovery、evolution | 云端索引和展示 |

云端保存用户可编辑草稿，Runtime 保存不可变事实。云端同步运行事实时只能追加镜像、索引和审计记录，不能覆盖 Runtime 的事件链。

## 2. ProjectProfile

ProjectProfile 是项目级默认配置，适合由云端项目设置页维护。

| 字段 | 必填 | 建议 UI | 说明 |
|---|---:|---|---|
| `project_id` | 是 | 文本输入 | 云端项目稳定 ID |
| `name` | 是 | 文本输入 | 项目展示名 |
| `primary_repo.provider` | 是 | 下拉 | 仓库提供方，例如 `github`、`gitlab`、`local` |
| `primary_repo.url` | 是 | 文本输入 | 仓库 URL 或本地路径 |
| `primary_repo.default_branch` | 否 | 文本输入 | 默认分支 |
| `workspace.default_target_paths[]` | 否 | 路径列表 | 默认允许 Harness 操作的路径 |
| `team.owners[]` | 否 | 成员选择 | 默认负责人 |
| `team.approver_groups[]` | 否 | 组选择 | 默认审批组 |
| `default_runtime.adapter_id` | 是 | 下拉 | 默认 Runtime Host Adapter，当前主要是 `codeagentcli` |
| `default_runtime.command` | 是 | 固定值 | 当前必须是 `codeagentcli` |
| `default_runtime.plugin_dir` | 是 | 路径输入 | Harness plugin 目录 |
| `default_trace.provider` | 否 | 下拉 | 默认 Trace provider，例如 `ccrt` |
| `default_trace.required` | 否 | 开关 | 是否要求运行必须关联 trace |
| `default_policy_set_ids[]` | 否 | 多选 | 组织或项目默认策略集合 |

ProjectProfile 不直接进入运行，但会参与默认值推导：Package 发布、Instance 创建、Run 发起、Trace 关联和策略审查都可以读取它。

## 3. HarnessSpec

HarnessSpec 是云端最核心的用户配置对象，表达工程流程意图。它不是执行日志，也不是临时任务记录，而是可版本化、可审查、可编译的流程契约草稿。

| 字段 | 必填 | 建议 UI | 说明 |
|---|---:|---|---|
| `schema_version` | 是 | 固定值 | 当前为 `1` |
| `package_id` | 是 | 文本输入 | 编译后的 Package 稳定 ID |
| `version` | 是 | 文本输入 | Package 版本 |
| `title` | 否 | 文本输入 | 流程显示名 |
| `description` | 否 | 多行文本 | 流程说明 |
| `entry_stage` | 是 | 阶段选择 | 运行进入的第一个 stage |
| `stages[]` | 是 | 图编辑器 | 阶段节点列表 |
| `transitions[]` | 否 | 连线编辑器 | 阶段转移规则 |
| `gates[]` | 是 | 验收配置器 | 验收门禁和所需证据 |
| `capability_bindings[]` | 是 | 能力绑定表 | 将能力绑定到 Adapter operation |
| `policy.rules[]` | 是 | 策略表 | 控制能力调用是否允许、观察、审批或拒绝 |
| `trace` | 否 | Trace 设置 | 流程级 Trace 偏好 |
| `context.items[]` | 否 | 上下文清单 | 运行时上下文加载、注入、冻结、沉淀 |
| `evolution` | 否 | 演进设置 | 允许沉淀的经验类型 |
| `dependencies[]` | 否 | 依赖选择 | 依赖其他 Harness Package |

## 4. Stage

Stage 是流程编排器中的主节点。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `stage_id` | 是 | 稳定 ID，会进入 event、evidence、checkpoint、trace 引用 |
| `title` | 是 | 阶段展示名 |
| `type` | 否 | `design`、`implementation`、`test`、`review`、`release`、`custom` |
| `description` | 否 | 阶段目标和约束 |
| `inputs[]` | 否 | 本阶段需要的输入键，例如 `request`、`repo_context`、`design_doc` |
| `outputs[]` | 否 | 本阶段承诺产出，例如 `design_doc`、`diff`、`test_report` |
| `capabilities[]` | 是 | 本阶段可调用能力 ID |
| `gates[]` | 是 | 本阶段验收门禁 ID |
| `checkpoint.trigger` | 否 | checkpoint 触发点，例如 `after_stage` |
| `recovery.routes[]` | 否 | 失败后的恢复路线 |
| `timeout_ms` | 否 | 阶段最长执行时间 |
| `retry` | 否 | 阶段级重试策略 |
| `lease` | 否 | 长任务租约策略 |
| `human_review` | 否 | 人工审核要求 |
| `artifact_contracts[]` | 否 | 产物路径、格式、hash、留存要求 |

云端 UI 需要保证 `entry_stage`、`transitions[].from/to`、`stages[].gates[]`、`stages[].capabilities[]` 都能引用到同一份 Spec 内的有效对象。

## 5. Transition

Transition 是阶段之间的可审计转移规则。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `from` | 是 | 来源 stage ID |
| `to` | 是 | 目标 stage ID |
| `condition` | 是 | 转移条件 |

推荐云端支持的条件形态：

| 形态 | 示例 | 说明 |
|---|---|---|
| 字符串 | `validation.pass` | 当前阶段验收通过后转移 |
| 字符串 | `always` | 无条件转移 |
| 证据匹配 | `{ evidence: { kind, subject, status } }` | 按 Evidence 查询结果判断 |
| 全部满足 | `{ all: [...] }` | 所有条件满足 |
| 任一满足 | `{ any: [...] }` | 任一条件满足 |
| 取反 | `{ not: ... }` | 条件取反 |

## 6. Gate 与 Evidence 要求

Gate 是验收标准，用户配置的是“需要什么事实”，事实本身由 Runtime 产生。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `gate_id` | 是 | 验收门禁稳定 ID |
| `title` | 否 | 展示名 |
| `required_evidence[]` | 是 | 通过该 gate 所需的证据匹配条件 |

`required_evidence[]` 常用字段：

| 字段 | 必填 | 说明 |
|---|---:|---|
| `kind` | 是 | 证据类型，例如 `adapter_result`、`file_artifact`、`command_result`、`human_decision` |
| `subject` | 是 | 证据主题，例如 `ci check`、`design.md` |
| `status` | 否 | 期望状态，例如 `success`、`approved` |

云端可以把 Gate 做成“验收条件编辑器”，但不允许用户手工伪造 Evidence 作为通过依据。

## 7. Capability Binding

Capability Binding 决定流程能力由哪个 Adapter operation 执行。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `capability_id` | 是 | 流程内引用的能力 ID |
| `adapter_id` | 是 | Adapter ID，例如 `codeagentcli`、`ci`、`git`、`mcp`、`human_approval` |
| `operation` | 是 | Adapter operation，例如 `execute`、`run_check`、`commit`、`invoke` |
| `enforceability` | 是 | `enforced`、`observed`、`unsupported` |
| `defaults` | 否 | 能力默认输入 |
| `timeout_ms` | 否 | 能力级超时 |
| `retry` | 否 | 能力级重试策略 |

建议云端把能力选择拆成三层：业务能力、Adapter、operation。保存前必须校验 Adapter manifest 是否覆盖该 operation。

## 8. Policy

Policy 是流程和实例的治理约束。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `rules[]` | 是 | 策略规则列表 |
| `rules[].capability` | 是 | 被约束的能力 |
| `rules[].resource_scope` | 是 | 资源范围，例如 `repo`、`target_path`、`secret` |
| `rules[].effect` | 是 | `allow`、`allow_observed`、`allow_with_evidence_requirement`、`require_approval`、`deny` |
| `rules[].enforceability` | 是 | `enforced`、`observed`、`unsupported` |

云端可以提供低门槛策略模板，但保存到底层契约时必须变成显式 `policy.rules[]`，方便审计和 diff。

## 9. Context

Context 描述运行时上下文的来源和生命周期。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `items[].context_id` | 是 | 上下文稳定 ID |
| `items[].source` | 是 | 来源类型，例如 `repo_file`、`cloud_doc`、`artifact` |
| `items[].path` | 否 | 仓库路径、云端引用或产物引用 |
| `items[].lifecycle[]` | 是 | `load`、`inject`、`distill`、`unload`、`freeze`、`promote` |

云端需要区分“可编辑上下文源”和“运行时冻结上下文事实”。用户改了上下文源，不应修改旧 Run 的 frozen context。

## 10. Trace 与 Evolution

Trace 配置：

| 字段 | 必填 | 说明 |
|---|---:|---|
| `trace.provider` | 否 | Trace provider，例如 `ccrt` |
| `trace.required` | 否 | 是否要求 Trace |
| `trace.privacy` | 否 | 脱敏、原文保存、hash-only 等策略 |

Evolution 配置：

| 字段 | 必填 | 说明 |
|---|---:|---|
| `candidate_types[]` | 否 | 允许沉淀的类型：`pattern`、`pitfall`、`policy_gap`、`template_improvement` |
| `promotion` | 否 | 晋升审查策略，当前 schema 允许扩展 |

## 11. InstanceConfig

InstanceConfig 把 HarnessSpec 落到具体项目和运行边界。

| 字段 | 必填 | 建议 UI | 说明 |
|---|---:|---|---|
| `repo_set[]` | 是 | 仓库列表 | 本次实例允许访问的仓库 |
| `repo_set[].repo_id` | 是 | 文本输入 | 仓库稳定 ID |
| `repo_set[].path` | 是 | 路径输入 | 本地运行路径或挂载路径 |
| `target_paths[]` | 是 | 路径列表 | 允许变更的目标路径 |
| `actors[]` | 否 | 成员和角色 | 参与者、责任人、执行者 |
| `permissions[]` | 是 | 权限表 | 实例级能力授权 |
| `adapter_bindings[]` | 是 | Adapter 表 | 实例允许使用的 Adapter 和 operation |
| `secret_profile` | 否 | Secret 档案选择 | Secret 使用边界，不直接保存 Secret 明文 |
| `policy_overrides` | 否 | 策略覆盖 | 实例级策略补充 |
| `delivery_settings.mode` | 是 | 单选 | `manual`、`supervised`、`automatic` |
| `delivery_settings.auto_advance` | 是 | 开关 | 阶段验收通过后是否自动推进 |

InstanceConfig 会生成 InstanceLock。已生成的 InstanceLock 不应被原地修改，用户变更实例边界时应生成新实例版本或新实例记录。

## 12. RunRequest

RunRequest 是用户发起一次运行时填写的轻量配置。

| 字段 | 必填 | 建议 UI | 说明 |
|---|---:|---|---|
| `request` | 是 | 多行文本 | 本次运行的自然语言任务请求 |
| `spec_ref.package_id` | 是 | Package 选择 | 使用哪个 HarnessSpec 编译出的 Package |
| `spec_ref.version` | 是 | 版本选择 | Package 版本 |
| `instance_ref` | 是 | Instance 选择 | 使用哪个 InstanceLock 边界 |
| `inputs` | 是 | JSON / 表单 | 单次运行输入，会被 Stage Executor 读取 |
| `execution.mode` | 是 | 单选 | `manual`、`supervised`、`automatic` |
| `execution.auto_advance` | 是 | 开关 | 是否自动推进 stage |
| `execution.require_approval_on_risky_action` | 否 | 开关 | 高风险动作是否必须审批 |
| `trace.provider` | 否 | 下拉 | 本次运行 Trace provider |
| `trace.required` | 否 | 开关 | 本次运行是否强制 Trace |

`inputs` 建议支持两种编辑方式：

1. 结构化表单：根据 `stages[].inputs[]` 和 `capability_bindings[].defaults` 自动生成。
2. JSON 高级模式：允许为能力提供专用输入，例如 `"ci.run_check": { "command": "npm", "args": ["test"] }`。

## 13. 云端 API 建议

云端可以按对象拆分 API，也可以在一个配置中心 API 内按 `config_type` 保存。推荐逻辑边界如下：

| API | 输入 | 输出 | 说明 |
|---|---|---|---|
| `POST /projects/{project_id}/harness/project-profile` | `ProjectProfile` | draft hash | 保存项目默认配置 |
| `POST /projects/{project_id}/harness/specs` | `HarnessSpec` | draft hash | 保存流程编排草稿 |
| `POST /projects/{project_id}/harness/specs/{spec_id}/compile` | spec draft ref | `PackageLock` ref | 编译并锁定 Package |
| `POST /projects/{project_id}/harness/instances` | `InstanceConfig` + package ref | `InstanceLock` ref | 创建运行实例 |
| `POST /projects/{project_id}/harness/runs` | `RunRequest` | run ref | 发起运行 |
| `GET /projects/{project_id}/harness/runs/{run_id}/events` | run ref | event list | 查询事件 |
| `GET /projects/{project_id}/harness/runs/{run_id}/evidence` | run ref | evidence list | 查询证据 |
| `POST /projects/{project_id}/harness/runs/{run_id}/sync` | runtime fact cursor | sync result | 同步运行事实 |

当前本地 Workbench 已实现等价的配置中心保存能力：

```json
{
  "config_type": "harness_spec",
  "config": {}
}
```

其中 `config_type` 取值：

```text
project_profile
harness_spec
instance_config
run_request
```

## 14. 字段进入运行链路的位置

```text
ProjectProfile
  -> 默认 runtime / trace / policy / repo / target path 推导

HarnessSpec
  -> compilePackage()
  -> .harness/packages/{package_id}/{version}/package.lock.json

InstanceConfig
  -> createInstance() / Instance Wizard
  -> .harness/instances/{instance_id}/instance.lock.json

RunRequest
  -> startRun()
  -> .harness/runs/{run_id}/run.request.json
  -> executeCurrentStage() 默认输入
  -> executeRunAutoDriver() 自动执行条件
```

## 15. 不能让用户直接配置的内容

以下对象由 Runtime 或治理链路生成，云端只能展示、索引、同步、审计：

| 对象 | 原因 |
|---|---|
| `events.jsonl` | 需要 hash chain 和顺序一致性 |
| `state.json` | 是事件和运行结果的投影 |
| `evidence/*` | 是执行产生的事实 |
| `checkpoint/*` | 是恢复锚点 |
| `trace/*` | 是观测记录或外部 trace 引用 |
| `approval/*` | 是审批请求和决策事实 |
| `recovery/*` | 是恢复计划和执行事实 |
| `policy decision` | 是策略运行结果 |
| `PackageLock` | 是 Spec 编译产物 |
| `InstanceLock` | 是实例边界锁定产物 |

## 16. 对接校验规则

云端保存前至少需要做以下校验：

1. 按 `schemas/cloud-config/*.schema.json` 校验字段形状。
2. 校验 ID 引用完整性：stage、transition、gate、capability、adapter、policy。
3. 校验 `default_runtime.command` 只能是 `codeagentcli`。
4. 校验 Adapter manifest 覆盖所有 `capability_bindings[].operation`。
5. 校验 `target_paths[]` 不越过实例允许范围。
6. 校验 Secret 只引用 profile，不保存明文。
7. 校验已运行的 PackageLock、InstanceLock、Run Facts 不被覆盖。
8. 对 HarnessSpec 和 InstanceConfig 的修改生成新 draft hash、审查记录和新锁定产物。

## 17. 最小云端表单组合

要让用户完成一条完整链路，云端至少需要四组表单：

| 表单 | 绑定对象 | 用户必须提供 |
|---|---|---|
| 项目设置 | `ProjectProfile` | 仓库、默认运行器、plugin 目录、Trace 和默认策略 |
| 流程编排器 | `HarnessSpec` | stage、transition、gate、capability binding、policy |
| 实例化向导 | `InstanceConfig` | repo set、target path、权限、Adapter、Secret profile、交付模式 |
| 发起运行 | `RunRequest` | request、Package 版本、Instance、inputs、执行模式 |

这四组配置足够覆盖核心链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 18. Auto Driver Daemon 托管参数

云端可以在 ProjectProfile 中配置项目级默认 daemon 参数：

```json
{
  "default_auto_driver_daemon": {
    "enabled": true,
    "interval_ms": 30000,
    "lock_ttl_ms": 60000,
    "max_ticks": 1,
    "max_runs": 10,
    "max_jobs_per_run": 1,
    "stale_job_ms": 300000,
    "retry_limit": 2
  }
}
```

单次运行可以在 RunRequest 中覆盖：

```json
{
  "execution": {
    "mode": "automatic",
    "auto_advance": true,
    "auto_driver_daemon": {
      "interval_ms": 0,
      "max_ticks": 1,
      "max_runs": 4,
      "retry_limit": 1
    }
  }
}
```

Runtime 生效优先级：

```text
内置默认 -> ProjectProfile.default_auto_driver_daemon -> RunRequest.execution.auto_driver_daemon -> 显式参数
```

daemon session 会记录 `config_source`，云端可以用它解释每个字段来自项目默认、运行覆盖还是显式参数。

### Task Scheduler Daemon

`project_profile.default_task_scheduler_daemon` 用于配置项目级任务调度守护进程默认值；`run_request.execution.task_scheduler_daemon` 用于配置单次运行覆盖值。

```json
{
  "default_task_scheduler_daemon": {
    "enabled": true,
    "interval_ms": 30000,
    "lock_ttl_ms": 60000,
    "max_ticks": 1,
    "max_runs": 10,
    "max_jobs_per_run": 1,
    "stale_job_ms": 300000,
    "retry_limit": 2
  }
}
```

```json
{
  "execution": {
    "task_scheduler_daemon": {
      "enabled": true,
      "interval_ms": 10000,
      "lock_ttl_ms": 60000,
      "max_ticks": 2,
      "max_runs": 5,
      "max_jobs_per_run": 2,
      "stale_job_ms": 120000,
      "retry_limit": 3
    }
  }
}
```

解析顺序：

```text
内置默认 -> ProjectProfile.default_task_scheduler_daemon -> RunRequest.execution.task_scheduler_daemon -> 显式参数
```

Task Scheduler daemon session 会记录 `config_source`，云端可以用它解释 task 调度参数的实际来源。
