# Harness Hook-driven Runtime 下一阶段方案设计

## 1. 背景与目标

当前 Harness MVP 已经跑通了一条最小但完整的 hook-driven 工程闭环：

```text
用户配置 Workflow
  -> Plugin Builder 生成 CodeAgentCLI Plugin
  -> Plugin 包含 command / hook / runtime / workflow snapshot
  -> Slash command 启动 Harness Runtime
  -> Runtime 写入 .harness/runs/{run-id}
  -> Stop hook 读取 next-action.json
  -> Agent 根据 next-action 完成当前 step 并写 artifact
  -> Agent 调用 runtime submit
  -> Runtime 校验 artifact 并推进后续 step
```

下一阶段继续强化以下主线：

```text
Workflow 定义流程；
Plugin Builder 生成 hook wiring；
Hook 触发 Runtime；
Runtime 解释 workflow / state / context / policy / archive；
Agent / subagent / dynamic workflow 执行具体任务；
Artifact / Evidence / Event 驱动流程推进；
Visual UI 读取 Runtime 生成的看板摘要视图；
Run 完成后由用户显式执行 Archive，将本次 changes 冻结归档。
```

本方案中的 Runtime 指随 Plugin 分发的本地执行内核。它不是默认常驻 daemon，而是一组由 command 或 hook 拉起的短生命周期 Node.js 进程。每次运行时读取 `.harness/` 中的状态文件，完成一次状态迁移、事件记录或下一步动作计算，然后退出。Harness 的持续性来自 `.harness/runs/{run-id}` 下的文件状态，而不是来自常驻进程。

## 2. 当前 MVP 现状分析

### 2.1 当前已实现主链

当前 MVP 的真实主链是：

```text
Web 看板 / CLI
  -> Workflow YAML
  -> src/builder/build-plugin.js
  -> generated plugin
  -> commands/<plugin-name>.md
  -> runtime/harness-launcher.js
  -> runtime/harness-runner.js
  -> src/runtime/runner.js
  -> .harness/runs/{run-id}
  -> hooks/harness-stop-hook.js
  -> Agent 执行 artifact
  -> runtime submit
```

其中最关键的 hook-driven 行为是：Runtime 遇到 `prompt` step 且 `--prompt-mode agent` 时，不直接伪造模型输出，而是写入 `next-action.json`，随后 Stop hook 阻断 Agent 停止，并要求 Agent 完成当前 step、写入 expected artifacts、执行 `submit`。

### 2.2 现状清单

| 分析项 | 当前状态 | 说明 |
|---|---|---|
| plugin builder 生成内容 | 已实现 | 生成 `plugin.json`、`.claude-plugin/plugin.json`、`package.json`、`commands/`、`hooks/`、`workflows/`、`runtime/`、`README.md`、空 `skills/`。 |
| command 启动 workflow | 已实现 | 主命令执行 `node runtime/harness-launcher.js run --workflow-name ... --project-root . --prompt-mode agent --input "$ARGUMENTS"`。 |
| 当前 hooks | 部分实现 | 当前只生成并注册 `Stop` hook，文件为 `hooks/harness-stop-hook.js`。 |
| hooks 调用 runtime | 部分实现 | Stop hook 目前直接读取 `.harness/runs/latest.json`、`state.json`、`next-action.json`，并拼接 submit/status/resume/cancel 命令；还没有统一 `runtime.dispatchHook()`。 |
| runtime 读取 workflow/state | 已实现 | run 时复制 workflow 到 run 目录；resume/submit/status 从 run 目录读取 workflow/state。 |
| stage / step 推进 | 已实现基础版 | 按 `workflow.stages[].steps[]` 顺序展开执行。无 DAG、并行、依赖表达式。 |
| artifacts 识别 | 部分实现 | `step.outputs[]` 映射为 `artifacts/<output>`。prompt submit 检查文件是否存在；shell/manual 成功后 Runtime 写输出文件。 |
| checkpoint | 部分实现 | 已有 `checkpoints/ckp-xxx/state.json`，创建点包括 run start、before/after step、pause、failure、cancel；未实现 restore。 |
| `.harness/runs` 结构 | 已实现基础版 | 包含 `latest.json`、`RYYYYMMDD-xxx/workflow.yaml/state.json/next-action.json/artifacts/logs/checkpoints`。 |
| status / pause / resume / cancel | 已实现基础版 | 支持 latest/active run，支持 `--run` 指定；无多 active run 索引、无资源锁、无 archive。 |
| CodeAgentCLI 集成点 | 已实现基础版 | 使用 plugin commands、plugin hook、plugin runtime；CodeAgentCLI/Claude Code plugin 能力支持 agents、skills、hooks，但当前 Harness 尚未生成或调用。 |
| 已经 hook-driven 的部分 | 已实现核心链路 | prompt step 的推进由 Stop hook + Runtime submit 驱动。 |
| 依赖 prompt 的部分 | 部分存在 | step 的具体任务说明仍通过 hook block message 交给 Agent；artifact 内容质量依赖 Agent 执行。|
| archive / complete / finalize | 未实现 | run completed 后不会生成 archive plan/evidence，也没有用户显式 archive 命令。 |
| changes/specs/evo | 部分实现 | `ensureHarness()` 会创建目录，但当前流程基本不读写、不治理。 |

### 2.3 已实现、部分实现、未实现、已确认事项

**已实现**

- Workflow YAML 基础 schema。
- Workflow 校验。
- Web 配置看板与 plugin zip 打包。
- Plugin command 入口。
- Stop hook 驱动 prompt step。
- Runtime 顺序推进 step。
- `.harness/runs` 状态落盘。
- 基础 checkpoint create。
- status/pause/resume/cancel/submit。
- shell `harness:auto-validate`。

**部分实现**

- Hook-driven runtime：只有 Stop hook，尚无 Hook Gateway。
- Artifact：只做存在性检查，尚无 metadata/hash/evidence。
- Checkpoint：只能创建，不能 restore。
- Logs：`runtime.log` 是 JSONL，但还不是权威 event ledger。
- Context：next-action 包含 message/expected_outputs，但无治理模型。
- 多 run：有 latest/active，但无 lock/session 隔离策略。

**未实现**

- Policy Engine。
- Evidence Gate。
- Event / Trace 体系。
- 看板摘要视图 reports。
- Archive。
- Recovery plan/history。
- Plugin agents / subagent / multi-subagent / dynamic workflow step。
- before/after tool/file/shell hook wiring。
- `.harness/rules` 初始化模板和治理。

**已确认但尚未接入 Harness**

- CodeAgentCLI 启用的 hooks 与 Claude Code 官方 hooks/plugins 基本一致。
- `PreToolUse` 支持阻断、权限决策和 tool input 改写。
- Claude Code plugin 支持 `agents/`，因此 Harness Plugin 可以生成或引用 plugin subagent。
- `SubagentStart` / `SubagentStop` 可作为 subagent 生命周期 hook 使用，主要用于上下文注入、状态记录和 trace 关联。
- Dynamic Workflow 生成的脚本可以获取，但路径不应在 Harness 中写死，应通过底层返回引用、workflow 配置或 repo 配置解析。

## 3. 设计原则

1. Runtime 是唯一状态写入者，Agent 与 hook 不直接修改 `state.json`。
2. Hook 脚本只做薄壳转发，统一进入 `runtime.dispatchHook(hookName, event)`。
3. Workflow 只描述流程、上下文、产物、policy、archive 策略，不承载大段流程控制 prompt。
4. `events.jsonl` 作为权威运行事实；`state.json` 和 `reports/*.json` 是派生摘要。
5. Artifact 是文件产物；Evidence 是证明某个 gate/stage/archive 完成的结构化记录。
6. Run `completed` 只表示 workflow 执行结束；是否 archive 由用户显式命令决定。
7. Archive 只负责冻结本次 run/change 的增量材料；长期 specs 主文档更新作为后续扩展点，不在当前阶段展开。
8. 默认允许多个 active run，并通过 run-scoped 目录和资源锁隔离共享资源。
9. 先做最小可观测、上下文治理、policy/evidence、archive，再逐步接入 subagent/dynamic workflow。

## 4. 总体架构

### 4.1 模块边界

```text
Generated Plugin
  commands/
    <workflow-command>.md
    harness-status.md
    harness-pause.md
    harness-resume.md
    harness-cancel.md
    harness-submit.md        # 建议新增
    harness-archive.md       # 建议新增
  hooks/
    hooks.json
    harness-hook-gateway.js  # 建议替代单一 stop hook 直读 state
  workflows/
    <workflow-id>.yaml
  agents/                   # 后续：按 workflow 声明生成/引用
  skills/                   # 后续：按 workflow 声明生成/引用
  runtime/
    harness-launcher.js
    harness-runner.js
    lib/
      runtime/
        runner
        hook-dispatcher
        event-log
        context-resolver
        policy-evaluator
        artifact-manager
        evidence-manager
        checkpoint-manager
        recovery-manager
        archive-manager
        report-writer
```

### 4.2 Runtime 执行模型

Runtime 的执行形态是短生命周期本地进程，而不是常驻服务。它由三类入口拉起：

```text
Slash command
  -> node runtime/harness-launcher.js run/status/pause/resume/cancel/archive

Agent 执行 Harness 命令
  -> node runtime/harness-launcher.js submit/status/resume/cancel

CodeAgentCLI hook
  -> hooks/harness-hook-gateway.js
  -> node runtime/harness-launcher.js dispatch-hook --hook <hook-name>
```

每次 Runtime 进程只完成一次明确动作：

```text
读取 .harness 当前状态
  -> 读取 workflow/state/context/policy
  -> 处理 command 或 hook event
  -> 写入 events/state/next-action/checkpoint/evidence/report
  -> 返回 command 输出或 hook decision
  -> 退出
```

因此 Runtime 的状态连续性由 `.harness/` 文件系统保证：

```text
.harness/runs/{run-id}/state.json
.harness/runs/{run-id}/events.jsonl
.harness/runs/{run-id}/next-action.json
.harness/runs/{run-id}/reports/*.json
.harness/locks/*.json
```

长期可以增加本地 daemon 或 API server 来提升看板体验，但默认架构不依赖常驻进程。

### 4.3 运行目录

```text
.harness/
  index.md
  locks/
    resources/
      {resource-lock-id}.json
  sessions/
    {session-id}.json
  rules/
    index.md
    design/
    code/
    test/
    review/
    archive/
    preference/
  changes/
    {change-id}/
      spec.md
      design.md
      test.md
      proposal.md
      tasks.md
    archive/
  specs/
    spec.md
    design.md
    references/
  evo/
    patterns/
    pitfalls/
    lessons/
  runs/
    latest.json
    index.json
    {run-id}/
      workflow.yaml
      state.json
      next-action.json
      events.jsonl
      artifacts/
      artifact-index.json
      evidence/
      context/
      checkpoints/
      recovery/
      traces/
      reports/
      archive/
```

## 5. Hook Lifecycle 设计

### 5.1 设计方向

当前 Stop hook 已经证明 hook-driven 主链可行。下一阶段应把 hook 层改为统一 gateway：

```text
CodeAgent Hook Event
  -> harness-hook-gateway.js
  -> runtime dispatch-hook --hook <name> --event-json <stdin>
  -> Runtime 读取 workflow/state/context/policy
  -> Runtime 写 event/evidence/report/checkpoint
  -> Runtime 返回 hook decision/additional context/block reason
```

Harness Hook 分为三类，不要求所有抽象 hook 都有原生 CodeAgentCLI hook 点位：

| 类型 | 来源 | 示例 | 说明 |
|---|---|---|---|
| 原生 hook | CodeAgentCLI / Claude Code 触发 | `PreToolUse`、`PostToolUse`、`Stop`、`UserPromptSubmit`、`SubagentStart`、`SubagentStop` | 由 `hooks.json` 注册，hook gateway 接收 stdin 后转发 Runtime。 |
| Runtime 调度事件 | Runtime 自己掌握流程时触发 | `before_stage`、`after_stage`、`before_step`、`after_step`、`before_archive` | 因为 stage/step/archive 是 Runtime 调度的，所以 Runtime 在状态迁移或命令执行前后主动 emit。 |
| 派生事件 | Runtime 根据状态、文件和 evidence 推导 | `on_artifact_detected`、`stage.blocked`、`step.waiting_artifact` | 来自 artifact scan、policy result、evidence gate、checkpoint/recovery 结果。 |

这种分层可以避免把 Harness 内部生命周期硬塞进原生 hook。原生 hook 负责捕捉 Agent/工具/会话侧事件，Runtime 事件负责捕捉 Harness 自己掌握的流程节点。

### 5.2 Hook 映射表

本表用于说明方案层的能力入口和触发来源。开发实现时应以 `docs/harness-full-design-dev-guide/08-hook-event-implementation-matrix.md` 为落地矩阵，逐项确认触发者、handler、写入文件、阻断行为和测试场景。

| Harness Hook Point | CodeAgent / Claude Hook 或 Runtime Event | 触发时机 | 是否阻断 | 主要用途 | MVP 状态 | 后续建议 |
|---|---|---|---|---|---|---|
| `before_run` | `UserPromptSubmit` / Runtime `run.started` | 用户提交 workflow command | 可部分阻断 | 初始化、锁、policy、context | 部分 | command 启动前校验；写 `run.started` |
| `after_run` | Runtime `run.completed` / `Stop` | 所有 step 完成 | 可阻断 | 标记 archive 可用、刷新看板摘要 | 未实现 | completed 后写 `archive_status=available` |
| `on_run_error` | Runtime `run.failed` / `StopFailure` | run 失败 | 可阻断 | recovery 提示 | 部分 | 统一 error event 和 recovery plan |
| `before_stage` | Runtime `stage.started` | stage 第一个 step 前 | Runtime 可阻断 | context、checkpoint、policy | 未实现 | Runtime 内部模拟 |
| `after_stage` | Runtime `stage.completed` | stage gate 通过 | 否 | evidence、report | 未实现 | 写 stage evidence summary |
| `on_stage_blocked` | Runtime `stage.blocked` / `Stop` | 缺 artifact/evidence/approval | 是 | 阻断停止并提示下一步 | 部分 | 标准化 block reason |
| `on_stage_failed` | Runtime `stage.failed` / `StopFailure` | stage 失败 | 可阻断 | recovery | 部分 | 生成 recovery-plan |
| `before_step` | Runtime `step.started` | step 执行前 | Runtime 可阻断 | checkpoint、policy | 部分 | 补事件与状态版本 |
| `after_step` | Runtime `step.completed` | step 完成后 | 否 | artifact/evidence/report | 部分 | 输出 evidence |
| `on_step_completed` | Runtime `step.completed` | step gate 通过 | 否 | 推进下一步 | 部分 | 语义上并入 after_step |
| `on_step_failed` | Runtime `step.failed` / `PostToolUseFailure` | step 失败 | 可阻断 | recovery | 部分 | 记录失败 evidence |
| `on_step_waiting_confirm` | `Stop` / Runtime `approval.requested` | manual/approval | 是 | 人工确认 | 已实现基础 | 改为 approval evidence |
| `before_agent_turn` | `UserPromptSubmit` / `Stop` additional context | Agent 获得任务前 | 可阻断 | context 注入 | 部分 | 返回 context refs |
| `after_agent_turn` | `Stop` / `SubagentStop` | Agent 尝试停止 | 是 | 检查 next-action | 已实现 Stop | 加 SubagentStop |
| `before_tool` | `PreToolUse` | 工具执行前 | 是 | policy、改写 input | 未实现 | 重点接入 |
| `after_tool` | `PostToolUse` | 工具成功后 | 可阻断 | artifact scan、trace | 未实现 | 写 hook/tool event |
| `on_tool_failed` | `PostToolUseFailure` | 工具失败后 | 可阻断 | recovery | 未实现 | 写 failure evidence |
| `before_file_write` | `PreToolUse` matcher `Write|Edit` | 写文件前 | 是 | protected files | 未实现 | policy 强制点 |
| `after_file_write` | `PostToolUse` / `FileChanged` | 写文件后 | 通常否 | artifact detect | 未实现 | 写 artifact-index |
| `on_artifact_detected` | Runtime event / `PostToolUse` | 发现产物 | 否 | artifact -> evidence | 部分 | 增加 artifact metadata |
| `before_shell` | `PreToolUse(Bash)` / Runtime shell event | shell 前 | 是 | shell allow/deny | 部分 | Agent Bash 用 hook，Runtime shell 内部检查 |
| `after_shell` | `PostToolUse(Bash)` / Runtime shell event | shell 后 | 可阻断 | test evidence | 部分 | shell result -> evidence |
| `on_pause` | Runtime `run.paused` | pause command | 是 | 生命周期 | 已实现基础 | 写 event/checkpoint |
| `on_resume` | Runtime `run.resumed` | resume command | 是 | 生命周期 | 已实现基础 | 检查 lock/context |
| `on_cancel` | Runtime `run.cancelled` | cancel command | 是 | 生命周期 | 已实现基础 | 释放 lock |
| `on_interrupt` | `StopFailure` / Runtime event | 中断或异常 | 可阻断 | recovery | 未实现 | 区分 user interrupt/system error |
| `on_error` | Runtime `error.raised` | 任意错误 | 视场景 | recovery | 部分 | 标准化错误码 |
| `before_archive` | Runtime finalization | archive 前 | 是 | approval、checkpoint、policy | 未实现 | 必须 checkpoint |
| `after_archive` | Runtime finalization | archive 后 | 否 | evidence/report | 未实现 | 写 archive evidence |
| `on_archive_failed` | Runtime finalization | archive 失败 | 可阻断 | recovery | 未实现 | retry/manual_archive |

### 5.3 阻断策略

推荐需要阻断的 hook：

- `PreToolUse`：路径、shell、protected file、approval。
- `Stop`：存在 `next-action`、缺 artifact、waiting confirm、failure recovery。
- `UserPromptSubmit`：resource lock 冲突、workflow 参数不合法。
- `before_archive`：缺 approval、缺 checkpoint、归档目标冲突。

只记录 event、不阻断的 hook：

- `PostToolUse` 成功场景。
- `FileChanged`。
- `InstructionsLoaded`。
- `SubagentStart` 默认只注入 context。
- `after_stage` / `after_step` 看板摘要更新。

### 5.4 Tool input 改写策略（谨慎，可能引入ood，导致参数构造失败，污染上下文...）

`PreToolUse` 支持在工具执行前改写 tool input。Harness 可以使用该能力，但默认应谨慎使用，避免静默改变用户或 Agent 的真实意图。

允许改写的典型场景：

```text
Bash: 自动补充 HARNESS_RUN_ID / HARNESS_STAGE_ID / HARNESS_STEP_ID 环境变量
Bash: 将项目验证命令规范化为 workflow 配置指定的命令
Write/Edit: 将 Harness artifact 输出路径规范化到当前 run 目录
Tool input: 注入 run_id / stage_id / step_id / policy_context 这类元信息
```

不建议改写的场景：

```text
把业务文件路径改到另一个业务文件
把危险命令静默改成语义不同的命令
自动改写全量 specs 主文档
绕过用户需要感知的 approval_required 操作
```

所有 input 改写都必须写审计事件：

```text
policy.evaluated
tool.input_updated
```

事件只保存必要摘要和 hash：

```json
{
  "type": "tool.input_updated",
  "hook": "PreToolUse",
  "tool_name": "Bash",
  "old_input_hash": "sha256:...",
  "new_input_hash": "sha256:...",
  "reason": "inject harness run environment",
  "policy_ref": "policy/stages/coding"
}
```

## 6. Stage / Step 生命周期设计

### 6.1 状态枚举

Run：

```text
created
running
paused
completed
closed
cancelled
failed
```

Archive status：

```text
unavailable
available
planned
archiving
archived
skipped
failed
```

Stage：

```text
pending
running
completed
failed
blocked
skipped
waiting_approval
```

Step：

```text
pending
ready
running
completed
failed
blocked
waiting_confirm
waiting_artifact
skipped
```

Capability / Agent Action：

```text
planned
context_prepared
policy_checked
executing
artifact_recorded
validated
failed
timeout
```

### 6.2 状态迁移规则

- stage started：Runtime 准备执行该 stage 的第一个 ready step 前。
- stage completed：该 stage 所有 required steps 完成，且 required evidence/gates 通过。
- step started：Runtime 写 `before_step` checkpoint 并将 step 置为 `running` 后。
- step completed：step outputs 存在，policy 未拒绝，required evidence 生成，必要 gate 通过。
- Agent 自述完成不可信，只能作为 evidence 的 `summary` 字段。
- hook 不能直接改 state，只能返回 decision 或 event payload。
- Runtime 用 `state.version` 或 `event.seq` 防止并发写错乱。

### 6.3 completed 与 archived

`run.completed` 表示 workflow 执行链路结束，不代表本次 change 已经沉淀为长期项目知识。

归档不是默认状态迁移，而是用户显式动作。run 完成后 Runtime 只把 `archive_status` 置为 `available`，表示可以执行归档；是否执行由用户通过 `/harness archive --run-id <run-id>` 决定。

`archive_status=archived` 表示 archive 已执行并生成 evidence。

`run.closed` 表示该 run 生命周期关闭，可以被看板折叠或长期归档。

Archive 默认不是业务 stage，而是 run finalization action。看板可以将它展示为虚拟节点，但底层事实仍来自 `archive.*` events 与 archive evidence。

## 7. Context Governance 设计（上下文治理）

### 7.1 目录

```text
.harness/runs/{run-id}/context/
  current-context.json
  current-stage.md
  current-step.md
  injection-package.md
  loaded/
    code-rules.md
    design-rules.md
  frozen/
    context-0001.json
    stage-{stage-id}-summary.md
```

### 7.2 Workflow context schema（思考要不要人为定义 or 自动识别生成，context注入不一定是好事）

```yaml
workflow:
  context:
    defaults:
      sources:
        - type: project_spec
          path: .harness/specs/**
        - type: project_rule
          path: .harness/rules/preference/**
    stages:
      requirement:
        sources:
          - type: project_rule
            path: .harness/rules/design/**
          - type: project_spec
            path: .harness/specs/spec.md
      design:
        sources:
          - type: project_rule
            path: .harness/rules/design/**
          - type: change_artifact
            path: .harness/changes/{change_id}/spec.md
      coding:
        sources:
          - type: project_rule
            path: .harness/rules/code/**
          - type: change_artifact
            path: .harness/changes/{change_id}/design.md
          - type: change_artifact
            path: .harness/changes/{change_id}/tasks.md
      validation:
        sources:
          - type: project_rule
            path: .harness/rules/test/**
          - type: run_artifact
            path: .harness/runs/{run_id}/artifacts/**
      review:
        sources:
          - type: project_rule
            path: .harness/rules/review/**
      archive:
        sources:
          - type: change_artifact
            path: .harness/changes/{change_id}/**
          - type: run_evidence
            path: .harness/runs/{run_id}/evidence/**
```

### 7.3 上下文来源与生成

ContextResolver 只负责把当前 stage/step 需要的上下文整理成可审计的上下文包，不直接把大段文本塞进 prompt。

上下文来源分三类：

1. 用户配置来源：用户在 Web 或 workflow stage/step 中配置的 rules、refs、required docs、approval note。
2. 项目已有来源：`.harness/rules/**`、`.harness/specs/**`、repo 内已有 README/ADR/API 文档、代码结构摘要。
3. 运行生成来源：探索过程沉淀的 artifacts、evidence、stage summary、subagent summary、dynamic workflow summary。

每个 source 被加载后写入 `current-context.json`，至少记录：

```json
{
  "source_id": "ctx-src-001",
  "type": "project_rule",
  "path": ".harness/rules/code/index.md",
  "scope": "stage:coding",
  "loaded_reason": "coding stage requires code rules",
  "hash": "sha256:...",
  "ttl": "stage",
  "loaded_at": "2026-06-16T10:20:00Z"
}
```

`current-stage.md`、`current-step.md` 和 `injection-package.md` 是面向 Agent 的当前上下文入口；`current-context.json` 是 Runtime 的权威索引。面向 Agent 的文件只保留短摘要、约束、必须读取的引用和 expected outputs。

### 7.4 Coding spec 注入示例

当 Runtime 识别进入 coding 阶段：

1. 推断 stage type：优先使用 `stage.type`，其次根据 stage id/name 映射。
2. ContextResolver 读取 `workflow.context.stages.coding.sources`。
3. 加载 `.harness/rules/code/**`、当前 change 的 `design.md/tasks.md`、必要 historical artifacts。
4. 写 `current-context.json`，记录 source、hash、scope、loaded_at。
5. 写 `current-stage.md` 和 `current-step.md`，只包含短摘要与引用路径。
6. 写 `injection-package.md`，聚合本轮必须执行的上下文读取指令。
7. 在 `next-action.json` 增加 `context_refs`。
8. `Stop` / `UserPromptSubmit` / `SubagentStart` hook 返回少量 additional context，要求 Agent 读取这些 refs。

示例 `next-action.json` 片段：

```json
{
  "next_action": {
    "type": "agent_task",
    "stage": "coding",
    "step": "implement-code",
    "message": "根据设计文档完成实现。",
    "context_refs": [
      ".harness/runs/R20260616-001/context/current-stage.md",
      ".harness/runs/R20260616-001/context/current-step.md",
      ".harness/runs/R20260616-001/context/injection-package.md"
    ],
    "expected_outputs": ["artifacts/implementation-summary.md"]
  }
}
```

Agent 可靠读取的路径不是依赖它自动扫描本地文件，而是通过 hook 注入短指令：

```text
当前 Harness step 需要读取以下上下文引用：
- .harness/runs/{run-id}/context/current-stage.md
- .harness/runs/{run-id}/context/current-step.md
- .harness/runs/{run-id}/context/injection-package.md
完成后按 next-action.json 写入 expected outputs，并调用 runtime submit。
```

hook 输出只放引用和短指令，不放长上下文。长上下文由 Agent 按引用读取，Runtime 通过 artifact/evidence 判断是否完成。

### 7.5 上下文卸载与阶段轮换

主 Agent 会话应尽量保持干净。Runtime 在 stage 转换时执行上下文卸载：

1. 对刚完成 stage 写 `frozen/stage-{stage-id}-summary.md` 和 `stage.completed` evidence。
2. 冻结该 stage 的 artifact/evidence/hash/ref，避免后续上下文包继续加载完整中间材料。
3. 清空或覆盖 `current-stage.md`、`current-step.md`、`injection-package.md`。
4. 根据下一 stage 的 sources 重新生成 `current-context.json`。
5. 默认只加载上一 stage summary、必要 artifact refs、必要 evidence refs，不加载全部历史对话或全部中间文件。
6. 对探索、代码检索、大规模 review 优先使用 subagent，主 Agent 只接收 subagent summary 和关键 refs。

上下文记录必须带 `scope`、`ttl`、`hash`、`loaded_reason`。默认 TTL：

```text
step     当前 step 结束后卸载
stage    当前 stage 结束后卸载
run      run 结束后只保留索引和 summary
project  只有 .harness/rules/specs 中的稳定材料可以跨 run 复用
```

### 7.6 方案比较

| 方案 | 优点 | 缺点 | 推荐 |
|---|---|---|---|
| 写 `current-stage.md/current-step.md` | 可审计、简单、低污染 | Agent 可能忽略 | MVP 必做 |
| 生成 `coding-context.md` | 对 Agent 友好 | 易膨胀、易过期 | 可选，需 hash/freeze |
| hook 返回 context ref | 自动进入当前回合 | 受 hook 输出长度限制 | 推荐 |
| 注册 `rules/code/**` 为 context source | 可治理、可复用 | 需要 ContextResolver | 推荐 |
| 生成阶段上下文包 `injection-package.md` | 注入目标清晰、可审计 | 需要 Runtime 在阶段切换时重建 | MVP 必做 |

推荐组合：

```text
current-context.json 作为权威索引；
current-stage.md/current-step.md 作为 Agent 可读入口；
injection-package.md 作为当前回合上下文注入包；
hook additional context 只返回引用和短指令，不塞长文；
stage 结束后冻结 summary 并卸载 step/stage scoped context。
```

## 8. Guidance / Rule 初始化策略

### 8.1 是否需要 `/harness init`（看起来是材料的重点 - 待讨论）

需要。原因：

- 当前 `ensureHarness()` 只创建空目录，不生成规则模板。
- Context Governance 需要可索引的 project-scoped rules。
- Archive 需要 changes/runs/evidence 的约定目录，长期知识沉淀需要 specs/evo 的约定目录。

### 8.2 MVP 初始化目录

```text
.harness/
  index.md
  rules/
    index.md
    design/index.md
    code/index.md
    test/index.md
    review/index.md
    archive/index.md
    preference/index.md
  changes/
    archive/
  specs/
    spec.md
    design.md
    references/
  runs/
  evo/
    patterns/
    pitfalls/
    lessons/
```

### 8.3 默认规则来源

优先级：

```text
用户已有规则 > 项目规则 > workflow package rules > Harness 内置模板
```

默认不覆盖已有规则。若规则已存在，`/harness init` 只补缺失文件，并在 `rules/index.md` 记录来源和时间。

### 8.4 组件边界

- `RuleInitializer`：负责 init、模板落盘、已有规则检测。
- `GuidanceManager`：负责规则版本、required rules、evo candidate。
- `ContextResolver`：负责运行时解析当前 stage 应加载哪些 context。

长期方案允许从 `evo/patterns|pitfalls|lessons` 生成 rule candidate，但默认只生成 proposal，不自动改规则主文档。

## 9. CodeAgentCLI 能力复用设计

### 9.1 插件能力边界

当前 CodeAgent 插件机制支持：

- `commands/`
- `skills/`
- `agents/`
- `hooks/`
- plugin manifest 中额外声明 commands/skills/agents/hooks

当前 Harness MVP 只实际使用 commands + Stop hook。下一阶段应让 workflow step 能声明底层能力，但流程推进仍由 Runtime 控制。

### 9.2 Subagent

Workflow schema：

```yaml
steps:
  - id: review-design
    stage: review
    type: subagent
    subagent: design-reviewer
    outputs:
      - design-review.md
```

设计：

1. workflow step 声明 `type: subagent` 和 `subagent`。
2. Plugin Builder 生成或引用 `agents/design-reviewer.md`。
3. Runtime 写 `next-action.type=subagent_task`。
4. Stop hook 阻断主 Agent，要求其调用指定 subagent。
5. `SubagentStart` 注入当前 step context。
6. `SubagentStop` 记录 status、artifact refs、trace refs，并尽量记录 summary。
7. subagent 输出写入 `artifacts/subagents/{step_id}/{agent}/`。
8. summary 转成 `subagent_summary` evidence。

Subagent hook 的目的不是依赖完整 LLM token trace 来证明任务完成，而是提供生命周期观测点：

```text
SubagentStart -> 注入 scoped context、记录 agent/task/run 关联
SubagentStop  -> 记录完成状态、产物引用、summary 或 summary 缺失原因
```

如果底层不能直接提供结构化 summary，Runtime 可以从 subagent 产物、日志或最终响应中派生摘要，但 evidence 中必须标记为 `summary_source=derived`，置信度低于 subagent 显式输出。

### 9.3 Multi-subagent

Workflow schema：

```yaml
steps:
  - id: parallel-review
    type: multi_subagent
    agents:
      - security-reviewer
      - test-reviewer
      - architecture-reviewer
    merge:
      strategy: summary
      require_all: true
    outputs:
      - review-summary.md
```

设计：

- 默认由 Agent/CodeAgent 并发能力执行，Runtime 只定义任务边界和验收。
- 输出目录按 agent 隔离：

```text
artifacts/subagents/parallel-review/security-reviewer/
artifacts/subagents/parallel-review/test-reviewer/
artifacts/subagents/parallel-review/architecture-reviewer/
```

- summary merge 生成 `artifacts/review-summary.md`。
- 部分失败按 `merge.require_all` 和 policy 决定是否 failed、blocked 或 partial success。
- MVP 可先做 schema + next-action，不直接实现并发调度器。

### 9.4 Dynamic Workflow

Workflow schema：

```yaml
steps:
  - id: coarse-implementation
    stage: coding
    type: dynamic_workflow
    input:
      prefix: "workflow"
      request: "根据设计文档完成实现，并生成测试建议"
    outputs:
      - dynamic-workflow-summary.md
      - subagent-results/
    timeout_minutes: 30
```

设计：

1. Runtime 生成 `dynamic_workflow_task` next-action。
2. Hook 提示 Agent 使用底层 Dynamic Workflow 能力；必要时 Runtime 自动加 `workflow` 前缀。
3. 生成的 JS 脚本若可捕获，保存为 trace ref；实际路径由底层返回值、workflow 配置或 repo 配置解析，不在 Harness 中写死。
4. 子 agent 输出保存到当前 run 的 dynamic workflow artifact 目录；目录模板由 workflow 或 runtime config 决定。
5. 汇总结果保存为 `dynamic-workflow-summary.md` 并生成 evidence；summary 不可直接获取时，可先记录底层日志引用并派生低置信度摘要。
6. 适合 coding、大规模 review、批量分析。
7. 不适合强审批、protected specs 主文档修改、需要用户明确判断的长期知识沉淀。

## 10. Event / Log / Trace 体系（可以让知识组的同事参与设计一下）

### 10.1 目录

```text
.harness/runs/{run-id}/
  events.jsonl
  logs/
    runtime.log
    hooks.log
    agent.log
  traces/
    trace-index.json
    hooks/
    subagents/
    tools/
    dynamic-workflow/
```

三类记录的目的不同：

```text
Event  记录 Runtime 认可的事实，用于状态重建、审计、看板摘要生成。
Log    记录人类可读诊断信息，用于排查问题，不反向驱动 Runtime。
Trace  记录 hook/tool/subagent/dynamic workflow 的外部过程引用，用于定位细节，不直接作为 gate 通过依据。
```

### 10.2 EventRecord schema

```json
{
  "schema_version": 1,
  "event_id": "evt-000042",
  "seq": 42,
  "run_id": "R20260616-001",
  "type": "step.completed",
  "actor": "runtime",
  "timestamp": "2026-06-16T10:20:00Z",
  "scope": {
    "stage_id": "coding",
    "step_id": "implement-code"
  },
  "correlation_id": "step-implement-code-attempt-1",
  "payload": {},
  "refs": {
    "artifacts": ["artifacts/implementation-summary.md"],
    "evidence": ["evidence/ev-0003.json"],
    "trace": []
  },
  "payload_hash": "sha256:...",
  "prev_event_hash": "sha256:...",
  "event_hash": "sha256:..."
}
```

### 10.3 事件类型

至少包括：

```text
run.started
run.completed
run.failed
run.closed
run.cancelled
run.paused
run.resumed

stage.started
stage.completed
stage.failed
stage.blocked

step.started
step.completed
step.failed
step.blocked
step.waiting_confirm
step.waiting_artifact

hook.invoked
hook.completed
hook.failed
hook.blocked

context.loaded
context.injected
context.frozen
context.unloaded

artifact.created
artifact.updated
artifact.missing
evidence.recorded

checkpoint.created
checkpoint.restored

policy.evaluated
policy.denied
policy.warned

approval.requested
approval.decided

recovery.planned
recovery.applied

archive.requested
archive.available
archive.planned
archive.approved
archive.applied
archive.failed
archive.skipped

resource_lock.requested
resource_lock.acquired
resource_lock.released
resource_lock.denied

subagent.started
subagent.completed
subagent.failed

dynamic_workflow.started
dynamic_workflow.script_generated
dynamic_workflow.subagents_dispatched
dynamic_workflow.summary_created
dynamic_workflow.completed
```

### 10.4 日志原则

- `events.jsonl` 是权威事实账本。
- `runtime.log` 是人类可读镜像，不反向驱动 Runtime。
- Hook 输入输出记录摘要、hash 和必要字段；默认不落完整敏感 payload。
- 原始 prompt/response 默认不保存，除非开启 debug/trace。
- trace 用于诊断，不作为 gate 直接通过依据。
- 中间文件通过 index 控制增长：events 使用 JSONL 追加，artifacts/evidence/traces 使用 index 引用，reports 只保存当前摘要。
- 默认保留高价值 summary、evidence 和 artifact refs；debug trace 可配置 TTL、最大文件数和按 run 清理策略。

## 11. 可视化看板摘要视图设计

看板摘要视图是 `reports/*.json` 中面向 UI 的派生数据。它不是新的事实源，也不替代 `events.jsonl`、`state.json`、artifact/evidence index。所有看板数据都应能从 Runtime 的权威事实和索引重新生成。

### 11.1 目录

```text
.harness/runs/{run-id}/reports/
  run-summary.json
  stage-summary.json
  step-summary.json
  artifact-summary.json
  evidence-summary.json
  hook-summary.json
  trace-summary.json
  checkpoint-summary.json
  recovery-summary.json
  archive-summary.json
```

### 11.2 生成来源

| Summary | 来源 |
|---|---|
| `run-summary.json` | `state.json` + `events.jsonl` |
| `stage-summary.json` | stage events + state view |
| `step-summary.json` | step events + evidence index |
| `artifact-summary.json` | artifact-index + `artifact.*` events |
| `evidence-summary.json` | `evidence/evidence-index.json` |
| `hook-summary.json` | `hook.*` events + `logs/hooks.log` |
| `trace-summary.json` | `traces/trace-index.json` |
| `checkpoint-summary.json` | state checkpoints + checkpoint events |
| `recovery-summary.json` | recovery plan/history |
| `archive-summary.json` | archive plan/report/evidence |

### 11.3 更新时机

- Runtime 每次状态迁移后刷新对应 summary report。
- Hook 不直接写 summary report，只写 event。
- 看板只读取 `reports/*.json` 和全局 `runs/index.json`，不直接扫描所有底层日志。

### 11.4 看板读取方式

MVP 推荐由本地 Web/API route 读取 `.harness/runs/{run-id}/reports/*.json` 和 `.harness/runs/index.json`，避免前端直接理解底层 event/log/trace 结构。

长期可以补充两种适配层：

```text
runtime status --json     供 CLI、自动化和测试读取
local API adapter         供看板按 run-id / session-id / resource 查询
```

API adapter 仍然只读 summary report 和 index，不直接扫描全部日志。需要重建摘要时，由 Runtime 执行 `report rebuild --run-id <run-id>`。

## 12. Policy 规则设计

### 12.1 Schema 草案

```yaml
policy:
  stages:
    coding:
      allowed_paths:
        - src/**
        - tests/**
      forbidden_paths:
        - .git/**
        - secrets/**
      shell:
        allow:
          - npm test
          - npm run build
        deny:
          - rm -rf
          - git push --force
      approval:
        required_for:
          - git.commit
          - modify:package.json
      retry:
        max_attempts: 2
      timeout:
        minutes: 30

    archive:
      approval:
        required: true
      targets:
        allow:
          - .harness/changes/archive/**
          - .harness/runs/*/archive/**
        protect:
          - .harness/specs/spec.md
          - .harness/specs/design.md
```

### 12.2 执行点

| Policy 类型 | Hook / Runtime 点 |
|---|---|
| allowed_paths / forbidden_paths | `PreToolUse(Write|Edit)`、Runtime before_file_write |
| allowed_tools / forbidden_tools | `PreToolUse` |
| shell allow/deny | `PreToolUse(Bash)`、Runtime before_shell |
| approval_required | `PreToolUse`、before_archive |
| max_retry / timeout | Runtime step execution |
| stage_required_outputs | after_step / before_stage completion |
| protected_files / sensitive_paths | before_file_write |
| archive_requires_approval | before_archive |

项目级 policy 与 workflow policy 合并时，推荐：

```text
deny/protect 取并集；
allow 取交集或更严格者；
workflow 可收紧项目 policy，不可放宽项目 policy；
用户显式 approval 可以放行单次操作，但必须写 evidence。
```

## 13. Checkpoint 设计

### 13.1 触发点

```text
run_start
before_stage
after_stage
before_step
after_step
on_error
on_pause
before_recovery
after_recovery
before_archive
after_archive
```

### 13.2 内容

```text
state.json
current-context.json
artifact-index.json
evidence-index.json
event offset / last event id
policy snapshot
workflow snapshot reference
archive-plan.json
```

Checkpoint 保存的是 Harness 逻辑状态快照，不等价于完整工作区回滚。

它可以可靠恢复：

```text
state.json
current-context.json
artifact/evidence index
event offset / last event id
policy snapshot
workflow snapshot reference
archive plan
```

它不能单独保证恢复：

```text
repo 工作区文件内容
外部命令副作用
用户手动编辑过的非 Harness 文件
底层 Agent 会话内部状态
```

需要工作区级回滚时，应组合 git/worktree/snapshot 机制，并在 recovery plan 中记录对应 refs。MVP 下一阶段建议先做 checkpoint create/list 和逻辑 restore 预案；真正 restore 作为后续能力，默认需要人工确认，并生成 `checkpoint.restored` event 与 recovery evidence。archive 前建议 checkpoint。

## 14. Evidence 设计

### 14.1 Artifact 与 Evidence

```text
Artifact = 产物文件
Evidence = 可以证明某个 gate / stage / archive 完成的结构化记录
```

### 14.2 目录

```text
.harness/runs/{run-id}/evidence/
  evidence-index.json
  ev-0001.json
  ev-0002.json
```

### 14.3 Evidence 类型

```text
file_artifact
test_result
review_result
manual_approval
subagent_summary
dynamic_workflow_summary
policy_violation
archive_result
```

### 14.4 Schema 草案

```json
{
  "schema_version": 1,
  "id": "ev-0003",
  "type": "file_artifact",
  "run_id": "R20260616-001",
  "stage_id": "coding",
  "step_id": "implement-code",
  "subject": "implementation-summary",
  "artifact_refs": ["artifacts/implementation-summary.md"],
  "gate_refs": ["coding.required_outputs"],
  "producer": "agent",
  "producer_event_id": "evt-000041",
  "hash": "sha256:...",
  "created_at": "2026-06-16T10:20:00Z"
}
```

Stage completion 应依赖 evidence/gate。Trace 只能作为辅助 evidence ref，不能独立证明 gate 通过。Archive 必须生成 evidence。

## 15. Recovery 机制

### 15.1 触发场景

```text
step failed
required artifact missing
shell command failed
policy violation
subagent failed
dynamic workflow partial failure
context missing
checkpoint restore requested
archive failed
```

### 15.2 策略

```text
retry_step
skip_step
restore_checkpoint
request_manual_input
mark_blocked
abort_run
skip_archive
manual_archive
```

### 15.3 目录

```text
.harness/runs/{run-id}/recovery/
  recovery-plan.json
  recovery-history.jsonl
```

自动执行：

- retry step，受 `max_retry` 限制。
- context rebuild。
- artifact rescan。
- summary report rebuild。

需要人工确认：

- restore checkpoint。
- skip step。
- abort run。
- manual archive。
- protected file override。

Recovery 后是否重新 validation 由 workflow/policy 决定。默认：影响代码、归档内容或项目规则的 recovery 必须重新 validation。

Recovery 的目标是把 run 恢复到可继续推进、可人工判断或可安全终止的状态，不承诺仅凭 Harness checkpoint 完美还原所有外部副作用。Runtime 应在 `recovery-plan.json` 中明确每个动作的恢复范围：

```text
logical_state_only      只恢复 Harness state/context/index
workspace_snapshot      需要 git/worktree/snapshot ref
manual_required         需要用户判断或手动清理
not_recoverable         只能记录失败并终止/跳过
```

## 16. Archive 设计

### 16.1 概念

```text
changes/ = 当前需求增量工作区
runs/    = 执行事实、事件、证据和看板摘要
archive/ = 对本次 change/run 的冻结归档
specs/   = 项目长期全量知识，当前阶段不由 archive 自动修改
evo/     = 经验沉淀候选，当前阶段只保留候选引用
```

Archive 的职责是把本次 run/change 中已经评审、验证、确认的材料冻结成可追溯归档。它不默认修改 `.harness/specs/spec.md` 或 `.harness/specs/design.md`。

### 16.2 默认策略

用户手动执行归档指令，也可以在 XXX 阶段后配置。


### 16.3 Archive 配置

```yaml
archive:
  enabled: true
  mode: manual
  require_approval: true

  sources:
    - .harness/changes/{change_id}/spec.md
    - .harness/changes/{change_id}/design.md
    - .harness/changes/{change_id}/test.md
    - .harness/changes/{change_id}/proposal.md
    - .harness/changes/{change_id}/tasks.md
    - .harness/runs/{run_id}/evidence/**
    - .harness/runs/{run_id}/reports/**

  targets:
    changes_archive:
      path: .harness/changes/archive/{date}-{change_name}/

  include:
    artifacts: selected
    evidence: required
    reports: summary
    traces: index_only
```

### 16.4 归档内容策略

MVP 只做冻结归档，不做长期主文档合并：

```text
copy_required_sources     复制 workflow 配置中声明的必需材料
copy_selected_artifacts   复制关键产物，跳过临时/大文件
copy_evidence_index       复制 evidence 索引与必要 evidence 文件
copy_report_summary       复制 run/stage/step/archive summary report
trace_index_only          默认只复制 trace index 和必要引用，不复制完整 debug trace
```

归档计划由 Runtime 生成，用户可以在执行 archive 前查看：

```text
/harness archive --run-id R20260616-001 --plan
/harness archive --run-id R20260616-001 --apply
```

### 16.5 Archive 目录

```text
.harness/runs/{run-id}/archive/
  archive-plan.json
  archive-report.json

.harness/changes/archive/{date}-{change-name}/
  spec.md
  design.md
  test.md
  proposal.md
  tasks.md
  evidence/
  reports/
  artifacts/
  archive-meta.json
```

### 16.6 Archive evidence

```json
{
  "id": "ev-archive-001",
  "type": "archive_result",
  "run_id": "R20260616-001",
  "change_id": "US-123-login-captcha",
  "sources": [
    ".harness/changes/US-123-login-captcha/spec.md",
    ".harness/changes/US-123-login-captcha/design.md",
    ".harness/runs/R20260616-001/evidence/evidence-index.json"
  ],
  "targets": [
    ".harness/changes/archive/2026-06-16-login-captcha/"
  ],
  "mode": "manual",
  "approved_by": "user",
  "archive_status": "archived",
  "created_at": "2026-06-16T10:20:00Z"
}
```

## 17. 多 Workflow 并发与隔离

### 17.1 推荐默认

```text
默认允许多个 active run；
每个 run 使用独立 .harness/runs/{run-id}/ 目录；
共享资源通过 resource lock 管理；
latest 只表示最近操作的 run，不代表唯一 active run；
pause/resume/cancel/archive/status 支持 --run-id；
status 默认展示所有 active/paused/completed 且未 closed 的 run。
```

### 17.2 lock / session / latest

```text
.harness/
  locks/
    resources/
      {resource-lock-id}.json
  sessions/
    {session-id}.json
  runs/
    latest.json
    index.json
```

资源锁用于保护共享资源，而不是阻止所有并发 run。典型共享资源：

```text
.harness/specs/**
.harness/changes/archive/**
同一个 change_id
同一个 workflow 输出目录
用户配置的 protected files
```

`locks/resources/{resource-lock-id}.json`：

```json
{
  "resource_id": "change:US-123-login-captcha",
  "resource_type": "change",
  "owner_run_id": "R20260616-001",
  "session_id": "S20260616-abc",
  "mode": "exclusive",
  "acquired_at": "2026-06-16T10:00:00Z",
  "expires_at": null
}
```

`latest.json`：

```json
{
  "latest_run_id": "R20260616-002",
  "latest_by_command": {
    "run": "R20260616-002",
    "status": "R20260616-002",
    "archive": "R20260616-001"
  },
  "updated_at": "2026-06-16T10:30:00Z"
}
```

`runs/index.json` 应记录所有未清理 run 的摘要：

```json
{
  "runs": [
    {
      "run_id": "R20260616-001",
      "workflow_id": "feature-dev",
      "change_id": "US-123-login-captcha",
      "status": "completed",
      "archive_status": "available",
      "session_id": "S20260616-abc",
      "resource_locks": ["change:US-123-login-captcha"],
      "updated_at": "2026-06-16T10:30:00Z"
    }
  ]
}
```

archive 不占用 executing lock，但执行 archive 时需要申请目标 archive path 和 change_id 的资源锁，避免多个 run 同时写同一归档目录。

## 18. 旧方案报告可复用内容

| 分类 | 内容 | 原因 |
|---|---|---|
| A 可直接复用 | 端到端目标：流程连接、AI 能力复用、SDD 可控、经验演进 | 与当前 Hook-driven 方向一致。 |
| A 可直接复用 | `.harness/rules/changes/specs/runs/evo` 目录 | 当前 MVP 已创建这些目录，可直接深化治理。 |
| B 改造后复用 | 运行锁模型 | 从单实例运行锁改为 resource lock，只保护共享资源。 |
| B 改造后复用 | changes/archive 到长期沉淀链路 | 当前阶段先复用 archive 冻结链路，长期知识沉淀只保留候选引用。 |
| B 改造后复用 | Workflow YAML 的 Stage/Task/Command/Dependency/Constraint 模型 | 当前先保留顺序 steps，后续再扩展 DAG/constraints。 |
| B 改造后复用 | Plugin 发布组件中的 workflow 收集、依赖解析、目录生成、command 注册 | 当前已有最小 builder，可逐步扩展 agents/skills/hooks。 |
| B 改造后复用 | Agent 客户端执行引擎、实例管理器、日志模块、运行时资产目录 | 需要降级为本地 Runtime 模块，不引入完整客户端平台。 |
| B 改造后复用 | Checkpoint 与恢复流程 | 当前只做 create，restore/recovery 后置。 |
| B 改造后复用 | state.json / config.yaml 字段设计 | 需要适配当前 state 结构，避免一次性大迁移。 |
| B 改造后复用 | 数据湖和运营分析指标 | 先通过 events/reports 保留可同步数据，不做数据湖。 |
| C 暂不建议当前复用 | Web 编排服务完整 Editor/Validator/Publisher/Registry/Ops | 当前 MVP 只是本地看板与打包，不宜引入企业级平台。 |
| C 暂不建议当前复用 | AgentCenter 全量集成 | 可保留插件/资产引用字段，暂不对接中心化资产系统。 |
| C 暂不建议当前复用 | 云端沙箱验证 | 当前先依赖本地 shell/validation evidence。 |
