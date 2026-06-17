# 05. Context / Policy / Evidence / Report 开发规格

本文定义 Context、Policy、Artifact、Evidence、Report 的开发行为。它们是 Runtime 从“流程执行器”升级为“可审计工程流程系统”的核心。

## 1. Context Resolver

### 1.1 目标

Context Resolver 根据当前 run/stage/step 生成 Agent 可读取的上下文引用。

它解决：

```text
不同 stage 需要不同上下文
主 Agent 会话不应塞入全部历史内容
stage 结束后要卸载无关上下文
subagent 只应拿 scoped context
```

### 1.2 输入

```ts
type ResolveContextInput = {
  projectRoot: string
  runId: string
  workflow: Workflow
  state: HarnessState
  stageId: string
  stepId?: string
}
```

来源：

```text
workflow.context
.harness/rules/**
.harness/specs/**
.harness/changes/{change-id}/**
.harness/runs/{run-id}/artifacts/**
.harness/runs/{run-id}/evidence/**
stage summary
subagent summary
dynamic workflow summary
```

### 1.3 输出

```text
context/current-context.json
context/current-stage.md
context/current-step.md
context/injection-package.md
events: context.loaded, context.injected
```

### 1.4 生成规则

1. 根据 `stage.type` 和 `step.command.type` 选择默认规则。
2. 合并 workflow 显式配置的 context items。
3. 加载 source metadata，不直接把长文塞进 event。
4. 对每个 source 记录 hash、scope、ttl、loaded_reason。
5. 生成面向 Agent 的短文档。
6. 在 next-action 中只返回 context refs。

### 1.5 卸载规则

stage 完成时：

```text
写 frozen/stage-{stage-id}-summary.md
写 context.frozen event
清理或覆盖 current-stage.md/current-step.md/injection-package.md
写 context.unloaded event
```

ttl：

| ttl | 卸载时机 |
|---|---|
| `step` | step 完成后 |
| `stage` | stage 完成后 |
| `run` | run 完成后只保留 summary/index |
| `project` | 不在 run 目录内卸载 |

### 1.6 验收

- `agent_task` next-action 中包含 context refs。
- Stop hook 输出中包含读取 context refs 的短指令。
- stage 切换后旧 step context 不继续注入。
- `current-context.json` 中每个 source 有 hash、ttl、scope、loaded_reason。

## 2. Policy Evaluator

### 2.1 目标

Policy Evaluator 对工具、路径、shell、archive、approval 和 resource lock 做统一判定。

### 2.2 输入

```ts
type EvaluatePolicyInput = {
  runId: string
  stageId?: string
  stepId?: string
  actor: 'runtime' | 'agent' | 'subagent' | 'user'
  action: string
  capability?: string
  toolName?: string
  toolInput?: unknown
  paths?: string[]
  command?: string
  policyRefs?: string[]
}
```

### 2.3 输出

```ts
type PolicyDecision = {
  effect: 'allow' | 'allow_observed' | 'allow_with_evidence_requirement' | 'require_approval' | 'deny'
  enforceability: 'enforced' | 'observed' | 'unsupported'
  reason: string
  evidence_requirements?: EvidenceRequirement[]
  approval?: ApprovalRequirement
  updatedInput?: unknown
}
```

### 2.4 执行点

| 执行点 | 检查内容 |
|---|---|
| `before_run` | workflow 参数、project initialized、resource lock |
| `before_stage` | stage policy、required context |
| `before_step` | step policy、timeout/retry |
| `PreToolUse` | tool、shell、path、approval、input rewrite |
| `before_archive` | approval、target path、resource lock |
| `resume` | manual approval、failure recovery |

### 2.5 结果处理

| effect | Runtime 行为 |
|---|---|
| `allow` | 放行 |
| `allow_observed` | 放行并记录 `policy.evaluated` |
| `allow_with_evidence_requirement` | 放行并增加 gate/evidence requirement |
| `require_approval` | 写 approval.requested，阻断或等待确认 |
| `deny` | 阻断，写 policy.denied |

### 2.6 验收

- `PreToolUse(Bash)` 可阻断 deny command。
- `PreToolUse(Write/Edit)` 可阻断 protected path。
- `require_approval` 能生成 `manual_confirm` next-action。
- 每次评估写 `policy.evaluated` event。

## 3. Artifact Manager

### 3.1 目标

Artifact Manager 维护 `artifact-index.json`，让产物不只是文件存在，而是带来源、hash、stage/step 关联。

### 3.2 输入

```ts
type RegisterArtifactInput = {
  runId: string
  stageId?: string
  stepId?: string
  path: string
  kind?: string
  required?: boolean
  producer: 'agent' | 'runtime' | 'subagent' | 'tool'
  producerEventId?: string
}
```

### 3.3 行为

1. 校验 path 在 run 或允许目录内。
2. 读取文件 metadata。
3. 计算 hash。
4. 更新 `artifact-index.json`。
5. 写 `artifact.created` 或 `artifact.updated` event。

### 3.4 缺失处理

required artifact 缺失：

```text
写 artifact.missing event
step.status=blocked 或 waiting_artifact
next-action 保持 agent_task
Stop hook 继续 block
```

### 3.5 验收

- submit 缺 output 时不完成 step。
- submit 有 output 时 artifact index 可见。
- artifact hash 可重复计算。

## 4. Evidence Manager

### 4.1 目标

Evidence Manager 生成结构化证据，用于 gate 和审计。

### 4.2 输入

```ts
type RecordEvidenceInput = {
  type: EvidenceType
  runId: string
  stageId?: string
  stepId?: string
  subject: string
  status: 'success' | 'failed' | 'approved' | 'rejected'
  artifactRefs?: string[]
  gateRefs?: string[]
  producer: string
  producerEventId?: string
  summary?: string
  metadata?: Record<string, unknown>
}
```

EvidenceType：

```text
file_artifact
command_result
test_result
review_result
manual_approval
subagent_summary
dynamic_workflow_summary
policy_violation
archive_result
```

### 4.3 Gate 判断

```ts
type EvaluateGateInput = {
  runId: string
  stageId?: string
  stepId?: string
  gateIds: string[]
}
```

Gate 通过条件：

```text
required evidence 存在
evidence status 满足要求
artifact refs 可解析
policy 未拒绝
```

Trace 只能作为 evidence ref，不能单独使 gate 通过。

### 4.4 验收

- shell 成功生成 `command_result` evidence。
- manual confirm 生成 `manual_approval` evidence。
- required evidence 缺失时 stage/step blocked。
- evidence index 和单个 evidence 文件一致。

## 5. Report Writer

### 5.1 目标

Report Writer 生成 UI 可读摘要，避免前端直接扫描所有底层文件。

### 5.2 输入

```text
state.json
events.jsonl
artifact-index.json
evidence/evidence-index.json
traces/trace-index.json
checkpoints/**
recovery/recovery-plan.json
archive/archive-report.json
```

### 5.3 输出

```text
reports/run-summary.json
reports/stage-summary.json
reports/step-summary.json
reports/artifact-summary.json
reports/evidence-summary.json
reports/hook-summary.json
reports/trace-summary.json
reports/checkpoint-summary.json
reports/recovery-summary.json
reports/archive-summary.json
```

### 5.4 更新时机

| 时机 | 更新 report |
|---|---|
| run started/completed/failed | run-summary |
| stage started/completed/blocked | stage-summary |
| step started/completed/blocked/failed | step-summary |
| artifact created/updated/missing | artifact-summary |
| evidence recorded | evidence-summary |
| hook completed/blocked/failed | hook-summary |
| checkpoint created/restored | checkpoint-summary |
| recovery planned/applied | recovery-summary |
| archive planned/applied/failed | archive-summary |

### 5.5 重建

`report rebuild --run-id <run-id>`：

1. 读取所有权威事实。
2. 重新生成 reports。
3. 写 `report.rebuilt` event。

### 5.6 验收

- run status 不需要前端解析 `events.jsonl` 即可展示。
- artifact/evidence 列表来自 summary 或 index。
- report 可以删除后重建。

## 6. 组合流程

### 6.1 Prompt step 完成流程

```text
before_step
  -> policy.evaluated
  -> next-action agent_task
  -> Stop hook block
  -> Agent 写 artifact
  -> submit
  -> Artifact Manager 注册 artifact
  -> Evidence Manager 生成 file_artifact evidence
  -> Gate 判断
  -> after_step
  -> Report Writer 刷新 summary
```

### 6.2 Shell step 完成流程

```text
before_step
  -> policy.evaluated
  -> 执行 shell
  -> 写 runtime.log
  -> command_result evidence
  -> outputs artifact
  -> after_step
```

### 6.3 Tool hook 流程

```text
PreToolUse
  -> Policy Evaluator
  -> allow/block/updateInput
PostToolUse
  -> Artifact Manager
  -> Evidence Manager
  -> Report Writer
```

## 7. 开发顺序

建议顺序：

```text
1. event-log.js
2. artifact-manager.js
3. evidence-manager.js
4. report-writer.js
5. context-resolver.js
6. policy-evaluator.js
7. lock-manager.js
8. recovery-manager.js
9. archive-manager.js
```

原因：

- Event 是所有能力的事实基础。
- Artifact/Evidence/Report 能直接提升现有 MVP 可观测性。
- Context/Policy/Lock 依赖已有状态和事件。
- Recovery/Archive 需要前面能力稳定。

