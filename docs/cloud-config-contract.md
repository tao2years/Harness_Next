# 云端用户配置契约

更新时间：2026-06-15

本文定义 Harness_Next 与云端产品对接时的用户配置项。用户在云端配置工程流程意图，云端保存可编辑草稿并编译为锁定产物；Runtime 只消费锁定产物并回传运行事实。

机器可校验 schema 已落地：

```text
schemas/cloud-config/project-profile.schema.json
schemas/cloud-config/harness-spec.schema.json
schemas/cloud-config/instance-config.schema.json
schemas/cloud-config/run-request.schema.json
```

Workbench 配置中心已落地：

```text
GET  /api/cloud-config
POST /api/cloud-config/save
.harness/cloud-config/
```

## 1. 配置分层

| 层 | 用户是否配置 | 云端职责 | Runtime 职责 |
|---|---:|---|---|
| ProjectProfile | 是 | 保存项目、团队、仓库和默认偏好 | 读取默认边界 |
| HarnessSpec | 是，核心 | 保存流程编排草稿并编译 Package | 消费 PackageLock |
| InstanceConfig | 是 | 保存实例化边界和运行权限 | 消费 InstanceLock |
| RunRequest | 是，轻量 | 发起一次运行并传入参数 | 创建 Run 并执行 |
| PackageLock | 否 | 由云端或本地编译生成 | 作为运行契约 |
| InstanceLock | 否 | 由云端或本地实例化生成 | 作为运行边界 |
| Run Facts | 否 | 索引、展示、审计 | 写入事件、证据、trace、checkpoint |

用户配置的是意图，不直接修改 `events.jsonl`、`state.json`、`evidence`、`checkpoint`、`hook gateway record`、`policy decision` 或 `trace record`。

## 2. ProjectProfile

ProjectProfile 描述项目级默认值，适合作为云端项目设置页。

```yaml
project_id: moco
name: MOCO
primary_repo:
  provider: github
  url: git@github.com:tao2years/MOCO.git
  default_branch: main
workspace:
  default_target_paths:
    - .
team:
  owners:
    - taos
  approver_groups:
    - maintainers
default_runtime:
  adapter_id: codeagentcli
  command: codeagentcli
  plugin_dir: D:\harness_repos\Harness_Next
default_trace:
  provider: ccrt
  required: false
default_policy_set_ids:
  - org-default
  - repo-safe-mutation
```

关键字段：

| 字段 | 说明 |
|---|---|
| `project_id` | 云端项目稳定 ID |
| `primary_repo` | 默认仓库来源 |
| `workspace.default_target_paths` | 默认可操作路径 |
| `team.owners` | 默认责任人 |
| `team.approver_groups` | 人工审批组 |
| `default_runtime.adapter_id` | 默认 Runtime Host Adapter |
| `default_runtime.command` | 本机命令，当前统一为 `codeagentcli` |
| `default_trace` | 默认 trace provider |
| `default_policy_set_ids` | 默认组织 / 项目策略集合 |

## 3. HarnessSpec

HarnessSpec 是用户配置的核心对象，表达工程流程意图。它会被编译为 PackageLock。

```yaml
schema_version: 1
package_id: refactor-standard
version: 1.0.0
title: 重构标准流程
description: 面向代码重构的工程生命周期流程
entry_stage: design

stages:
  - stage_id: design
    title: 设计
    type: design
    description: 明确目标、约束、方案
    inputs:
      - request
      - repo_context
    outputs:
      - design_doc
    capabilities:
      - agent.design
    gates:
      - design-reviewed
    checkpoint:
      trigger: after_stage
    recovery:
      routes:
        - collect_required_evidence
        - rerun_validation

transitions:
  - from: design
    to: implementation
    condition: validation.pass

gates:
  - gate_id: design-reviewed
    title: 设计已审查
    required_evidence:
      - kind: file_artifact
        subject: design.md

capability_bindings:
  - capability_id: agent.design
    adapter_id: codeagentcli
    operation: execute
    enforceability: observed

policy:
  rules:
    - capability: agent.design
      resource_scope: repo
      effect: allow_observed
      enforceability: observed

trace:
  provider: ccrt
  required: false

context:
  items:
    - context_id: repo-readme
      source: repo_file
      path: README.md
      lifecycle:
        - load
        - inject

evolution:
  candidate_types:
    - pattern
    - pitfall
    - template_improvement

dependencies: []
```

## 4. Stage 配置

Stage 是用户可视化编排的主节点。

| 字段 | 必填 | 说明 |
|---|---:|---|
| `stage_id` | 是 | 稳定 ID，进入 event / evidence / checkpoint 引用 |
| `title` | 是 | UI 展示名 |
| `type` | 否 | `design`、`implementation`、`test`、`review`、`release`、`custom` |
| `description` | 否 | 阶段目标 |
| `inputs` | 否 | 本阶段需要的输入键 |
| `outputs` | 否 | 本阶段承诺产出 |
| `capabilities` | 是 | 本阶段可调用能力 |
| `gates` | 是 | 本阶段验收门禁 |
| `checkpoint` | 否 | checkpoint 触发策略 |
| `recovery` | 否 | 失败恢复路线 |
| `timeout_ms` | 否 | 阶段最长执行时间 |
| `retry` | 否 | 阶段级重试策略 |
| `lease` | 否 | 长任务租约策略 |
| `human_review` | 否 | 人工审核要求 |
| `artifact_contracts` | 否 | 产物路径、格式、hash 要求 |

## 5. Transition 配置

Transition 定义阶段转移。

```yaml
transitions:
  - from: implementation
    to: test
    condition: validation.pass
  - from: implementation
    to: recovery
    condition:
      evidence:
        kind: adapter_result
        subject: ci check
        status: failed
```

推荐支持的条件形态：

| 条件 | 说明 |
|---|---|
| `always` | 无条件转移 |
| `validation.pass` | 当前阶段 gate 全部通过 |
| `{ evidence: ... }` | 按证据匹配 |
| `{ all: [...] }` | 全部满足 |
| `{ any: [...] }` | 任一满足 |
| `{ not: ... }` | 条件取反 |

## 6. Gate 与 Evidence 配置

Gate 是验收标准，必须绑定 required evidence。

```yaml
gates:
  - gate_id: ci-pass
    title: 单元测试通过
    required_evidence:
      - kind: adapter_result
        subject: ci check
        status: success
```

常见 evidence 类型：

| kind | 用途 |
|---|---|
| `command_result` | 命令执行结果 |
| `adapter_result` | adapter 标准化结果 |
| `file_artifact` | 文件产物 |
| `diff_snapshot` | diff / 变更摘要 |
| `human_decision` | 人工审批 |
| `hook_gateway` | Hook Gateway 事实 |
| `trace_ref` | trace 引用，通常只做辅助证据 |

## 7. Capability Binding

Capability Binding 决定 Runtime 用哪个 adapter 执行某个能力。

```yaml
capability_bindings:
  - capability_id: ci.run_check
    adapter_id: ci
    operation: run_check
    enforceability: observed
    defaults:
      check: unit
    timeout_ms: 120000
    retry:
      max_attempts: 2
```

| 字段 | 说明 |
|---|---|
| `capability_id` | 流程中引用的能力 ID |
| `adapter_id` | 绑定的 adapter |
| `operation` | adapter operation |
| `enforceability` | `enforced`、`observed`、`unsupported` |
| `defaults` | 默认输入参数 |
| `timeout_ms` | 能力调用超时 |
| `retry` | 能力级重试 |

常见能力：

| capability | adapter | operation |
|---|---|---|
| `codeagentcli.execute` | `codeagentcli` | `execute` |
| `ci.run_check` | `ci` | `run_check` |
| `git.commit` | `git` | `commit` |
| `mcp.invoke` | `mcp` | `invoke` |
| `human.approve` | `human_approval` | `request_decision` |

## 8. Policy 配置

Policy 控制动作是否允许、观察、审批或阻断。

```yaml
policy:
  rules:
    - capability: codeagentcli.execute
      resource_scope: repo
      effect: allow_observed
      enforceability: observed
    - capability: git.commit
      resource_scope: repo
      effect: require_approval
      enforceability: enforced
```

| effect | 语义 |
|---|---|
| `allow` | 允许并可执行 |
| `allow_observed` | 允许但主要依赖事后观察 |
| `allow_with_evidence_requirement` | 允许但要求补充证据 |
| `require_approval` | 需要审批后执行 |
| `deny` | 阻断 |

## 9. Context 配置

Context 描述运行时上下文如何加载、注入、冻结、提升。

```yaml
context:
  items:
    - context_id: architecture-doc
      source: repo_file
      path: docs/design/harness-next-product-architecture.md
      lifecycle:
        - load
        - inject
        - freeze
```

| 字段 | 说明 |
|---|---|
| `context_id` | 上下文稳定 ID |
| `source` | `repo_file`、`cloud_doc`、`artifact` 等 |
| `path` | 来源路径或引用 |
| `lifecycle` | `load`、`inject`、`distill`、`unload`、`freeze`、`promote` |

## 10. Trace 配置

Trace 配置只定义观测来源，不作为单独真相来源。

```yaml
trace:
  provider: ccrt
  required: false
  privacy:
    raw_payload_stored: false
    raw_payload_policy: hash_only
```

## 11. Evolution 配置

Evolution 配置定义哪些经验可以进入候选池。

```yaml
evolution:
  candidate_types:
    - pattern
    - pitfall
    - policy_gap
    - template_improvement
  promotion:
    require_review: true
```

## 12. InstanceConfig

InstanceConfig 把 HarnessSpec 落到具体项目、权限和 adapter 边界。它会被编译为 InstanceLock。

```yaml
repo_set:
  - repo_id: primary
    path: .
target_paths:
  - src
  - test
actors:
  - actor_id: taos
    role: owner
permissions:
  - capability: codeagentcli.execute
    effect: allow
adapter_bindings:
  - adapter_id: codeagentcli
    kind: runtime_host
    operations:
      - execute
secret_profile:
  profile_id: default
  required: false
policy_overrides:
  rules: []
delivery_settings:
  mode: manual
  auto_advance: true
```

## 13. RunRequest

RunRequest 是一次运行的用户输入。

```yaml
request: 重构本项目，补齐 Harness runtime 闭环
spec_ref:
  package_id: refactor-standard
  version: 1.0.0
instance_ref: project-main
inputs:
  request: 重构本项目
  ci.run_check:
    check: unit
execution:
  mode: supervised
  auto_advance: true
  require_approval_on_risky_action: true
trace:
  provider: ccrt
```

## 14. 云端 API 边界

推荐云端 API：

```text
POST /projects/{project_id}/harness/specs
POST /projects/{project_id}/harness/specs/{spec_id}/compile
POST /projects/{project_id}/harness/instances
POST /projects/{project_id}/harness/runs
GET  /projects/{project_id}/harness/runs/{run_id}/events
GET  /projects/{project_id}/harness/runs/{run_id}/evidence
POST /projects/{project_id}/harness/runs/{run_id}/sync
```

云端应保存可编辑草稿和索引；Runtime 应保存运行事实。云端同步时不能覆盖 Runtime 的事实链，只能追加索引、镜像和审计记录。

Cloud -> Runtime 配置拉取使用：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --project-id demo --endpoint "https://cloud.example.com/projects/{project_id}/harness/configs"
```

本地 payload 联调：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --payload-path D:\path\to\cloud-config-bundle.json
```

dry-run 只校验 schema 和写回执，不保存草稿：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --payload-path D:\path\to\cloud-config-bundle.json --dry-run
```

支持三种云端返回形状：

```json
{ "configs": [{ "config_type": "harness_spec", "config": {} }] }
```

```json
{ "harness_spec": {}, "run_request": {} }
```

```json
{ "config_type": "run_request", "config": {} }
```

客户端会逐项使用 `schemas/cloud-config/*.schema.json` 校验，并通过 `saveCloudConfigDraft()` 写入 `.harness/cloud-config/`，因此会留下 `cloud_config.draft.saved` 事件。拉取回执写入 `.harness/cloud-config/pulls/`。

云端可以在每个配置项上带 `base_config_hash` 或 `expected_config_hash`。如果本地当前 hash 不匹配，客户端会写入 `conflict` 回执并跳过保存。需要强制覆盖时显式传入：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --payload-path D:\path\to\cloud-config-bundle.json --force
```

当前有效配置可以发布成本地不可变 release：

```powershell
npm run cloud-config:release -- --root D:\path\to\project --release-id rel-20260615 --channel latest
```

release 会写入：

```text
.harness/cloud-config/releases/{release_id}.json
```

并追加 `cloud_config.release.published` 事件到 `.harness/cloud-config/events.jsonl`。release 只固化当前有效 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest，不会修改已运行 Run 的事实链。

`POST /projects/{project_id}/harness/runs/{run_id}/sync` 的首版 Runtime 回传摘要可以使用 dogfood cloud sync JSON 形状：

```json
{
  "schema_version": 1,
  "kind": "harness_next.dogfood_cloud_sync",
  "run": {
    "run_id": "run-codeagentcli-acceptance-pack-20260615",
    "status": "validated",
    "current_stage": "runtime-host",
    "event_count": 8,
    "last_event_hash": "...",
    "projection_hash": "..."
  },
  "package": {
    "package_id": "codeagentcli-execute-dogfood",
    "package_hash": "..."
  },
  "instance": {
    "instance_id": "inst-ee4d142e2721"
  },
  "validation": {
    "status": "pass",
    "failures": []
  },
  "evidence": {
    "adapter_evidence_id": "ev-83893cadd4a7ce17",
    "normalized_kind": "codeagentcli_execute",
    "summary": "codeagentcli success",
    "exit_code": 0,
    "duration_ms": 22733,
    "trace_correlation_id": "corr-f159dba420f18b38",
    "prompt_hash": "..."
  },
  "trace": {
    "bundle_count": 1,
    "record_count": 2,
    "correlation_count": 0,
    "bundles": []
  },
  "recovery": {
    "run_id": "run-codeagentcli-acceptance-pack-20260615-recovery-demo",
    "validation_status": "fail",
    "failure_code": "missing_required_evidence",
    "recovery_id": "recovery-run-codeagentcli-acceptance-pack-20260615-recovery-demo",
    "next_actions": ["collect_required_evidence", "replay_checkpoint_state", "rerun_validation"],
    "execution_status": "blocked"
  },
  "sync": {
    "endpoint_hint": "POST /projects/{project_id}/harness/runs/{run_id}/sync",
    "mode": "append_only_mirror",
    "raw_payload_stored": false
  }
}
```

该摘要只用于云端索引、列表、审计和数据湖镜像。Runtime 的权威事实仍是本地 event / evidence / trace / report 文件链；云端不能用 sync payload 反向覆盖本地事实。

本地 Runtime 已提供第一版回传客户端：

```powershell
npm run cloud-sync:run -- --root D:\path\to\project --run-id latest --project-id demo --endpoint "https://cloud.example.com/projects/{project_id}/harness/runs/{run_id}/sync"
```

开发和联调时可以先使用 dry-run，只生成 payload 和回执，不发起网络请求：

```powershell
npm run cloud-sync:run -- --root D:\path\to\project --run-id latest --project-id demo --endpoint "https://cloud.example.com/projects/{project_id}/harness/runs/{run_id}/sync" --dry-run
```

脚本会在 `.harness/runs/{run_id}/cloud-sync/` 下写入 `harness_next.cloud_sync_receipt`，其中包含本次 payload、endpoint、HTTP 状态或 dry-run 状态。该回执是 Runtime 到 Cloud 的追加事实，不会修改本地 Run 状态。

本地 mock receiver：

```powershell
npm run cloud-sync:mock -- --root D:\path\to\project --port 8787
```

如需本地验证鉴权链路：

```powershell
npm run cloud-sync:mock -- --root D:\path\to\project --port 8787 --token dev-token
```

客户端需传入同一 token：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --project-id demo --endpoint "http://127.0.0.1:8787/projects/{project_id}/harness/configs" --token dev-token
```

Cloud Config Pull endpoint：

```text
http://127.0.0.1:8787/projects/{project_id}/harness/configs
```

如果存在 `.harness/cloud-sync/mock-configs/{project_id}.json`，mock 会优先返回该 bundle；否则从 `.harness/cloud-config/*.json` 汇总当前草稿。

Run Sync endpoint：

```text
http://127.0.0.1:8787/projects/{project_id}/harness/runs/{run_id}/sync
```

mock receiver 会把收到的 payload 存到：

```text
.harness/cloud-sync/mock/{project_id}/{run_id}/{receipt_id}.json
```

## 15. Schema 校验关系

云端保存草稿前应先按对象类型校验：

| 对象 | Schema |
|---|---|
| ProjectProfile | `schemas/cloud-config/project-profile.schema.json` |
| HarnessSpec | `schemas/cloud-config/harness-spec.schema.json` |
| InstanceConfig | `schemas/cloud-config/instance-config.schema.json` |
| RunRequest | `schemas/cloud-config/run-request.schema.json` |

Schema 只校验用户配置形状。PackageLock hash、InstanceLock hash、event chain、evidence hash 和 trace privacy 仍由 Runtime 自身校验。

## 16. 编译关系

```text
ProjectProfile + HarnessSpec + OrgPolicy
-> PackageLock

ProjectProfile + InstanceConfig + PackageLock
-> InstanceLock

RunRequest + PackageLock + InstanceLock
-> Run

Run
-> Event / Evidence / Checkpoint / Trace / Evolution Candidate
```

锁定产物必须带 hash。云端 UI 修改用户配置后，应生成新的 draft 或 package version，而不是原地修改已运行的 PackageLock。

## 17. Auto Driver Daemon 配置契约

ProjectProfile 字段：

```yaml
default_auto_driver_daemon:
  enabled: true
  interval_ms: 30000
  lock_ttl_ms: 60000
  max_ticks: 1
  max_runs: 10
  max_jobs_per_run: 1
  stale_job_ms: 300000
  retry_limit: 2
```

RunRequest 字段：

```yaml
execution:
  mode: automatic
  auto_advance: true
  auto_driver_daemon:
    interval_ms: 0
    max_ticks: 1
    max_runs: 4
    retry_limit: 1
```

Runtime 解析顺序：

```text
builtin_default
-> project_profile.default_auto_driver_daemon
-> run_request.execution.auto_driver_daemon
-> explicit_argument
```

`runAutoDriverSchedulerDaemon()` 会将最终参数写入 `.harness/scheduler/auto-driver/daemon/latest.json`，并在 `config_source` 中记录每个字段来源。`enabled: false` 时会写入 disabled session，不获取 daemon lock。

## Task Scheduler Daemon 配置

Task Scheduler 使用与 Auto Driver Daemon 对称的云端配置路径：

```text
ProjectProfile.default_task_scheduler_daemon
RunRequest.execution.task_scheduler_daemon
```

字段：

```yaml
default_task_scheduler_daemon:
  enabled: true
  interval_ms: 30000
  lock_ttl_ms: 60000
  max_ticks: 1
  max_runs: 10
  max_jobs_per_run: 1
  stale_job_ms: 300000
  retry_limit: 2
```

```yaml
execution:
  task_scheduler_daemon:
    enabled: true
    interval_ms: 10000
    lock_ttl_ms: 60000
    max_ticks: 2
    max_runs: 5
    max_jobs_per_run: 2
    stale_job_ms: 120000
    retry_limit: 3
```

Runtime 解析顺序：

```text
builtin_default
-> project_profile.default_task_scheduler_daemon
-> run_request.execution.task_scheduler_daemon
-> explicit_argument
```

`runTaskSchedulerDaemon()` 会将最终参数写入 `.harness/scheduler/tasks/daemon/latest.json`，并在 `config_source` 中记录每个字段来源。`enabled: false` 时会写入 disabled session，不获取 daemon lock。
