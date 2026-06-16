# Harness MVP 当前设计与实现方案

本文记录当前 Harness MVP 的真实设计状态，重点说明 Web 配置看板、Workflow Schema、Plugin Builder、CodeAgentCLI 插件结构、hook-driven Runtime 执行闭环，以及当前边界。

## 目标闭环

当前 MVP 要跑通的是一条最小但完整的工程闭环：

```text
Web 看板配置 Workflow
  -> 生成 Workflow YAML
  -> 生成并下载 CodeAgentCLI Plugin
  -> CodeAgentCLI 加载 Plugin
  -> slash command 启动 Harness Run
  -> Runtime 写入 .harness/runs 状态
  -> Stop Hook 驱动 Agent 执行 next-action
  -> Agent 写入 artifact 并 submit
  -> Runtime 推进后续 step
  -> status / pause / resume / cancel 管理 run
```

核心原则是：Workflow 内容由用户配置，Runtime 只解释通用结构；生成的插件复用同一套 Runtime 和 Hook，不为每个 Workflow 定制执行引擎。

## 总体架构

```mermaid
flowchart TD
  A["Next.js 配置看板"] --> B["Workflow YAML"]
  B --> C["Plugin Builder"]
  C --> D["Generated CodeAgentCLI Plugin"]
  D --> E["Slash Command"]
  E --> F["Harness Runtime"]
  F --> G[".harness/runs/<run-id>"]
  G --> H["next-action.json"]
  H --> I["Stop Hook"]
  I --> J["Agent 执行当前 step"]
  J --> K["artifacts/*"]
  K --> L["runtime submit"]
  L --> F
```

主要模块：

- `app/`：Next.js 配置看板和 API。
- `src/dashboard/`：看板默认配置、YAML 序列化、插件 zip 打包。
- `src/workflow/`：Workflow 加载、解析和校验。
- `src/builder/`：CodeAgentCLI 插件生成器。
- `src/runtime/`：通用 Harness Runtime，负责 run 目录、状态、checkpoint、日志、step 执行和控制命令。
- `src/plugin-runtime/`：被复制到生成插件内的 CLI 包装入口。
- `src/plugin-hooks/`：被复制到生成插件内的 Stop Hook。
- `examples/`：示例 Workflow。
- `tests/`：MVP 自测。

## Workflow 模型

Workflow 是 Runtime 的唯一执行输入，结构是：

```text
Workflow
  -> Stage[]
    -> Step[]
      -> Command
```

当前支持字段：

- `workflow.id`
- `workflow.name`
- `workflow.version`
- `workflow.description`
- `workflow.stages[]`
- `workflow.steps[]`
- `stage.id`
- `stage.name`
- `stage.description`
- `stage.steps[]`
- `step.id`
- `step.stage`
- `step.name`
- `step.description`
- `step.command`
- `step.outputs[]`
- `step.need_confirm`

当前支持 command 类型：

- `prompt`
- `shell`
- `manual`

预留但未实现的类型：

- `skill`
- `subagent`
- `mcp`
- `ci`
- `git`

## Workflow 校验

校验逻辑位于 `src/workflow/validate.js`，当前覆盖：

- `workflow.id` 必须存在。
- `workflow.stages` 必须非空。
- `workflow.steps` 必须非空。
- stage id 不能重复。
- step id 不能重复。
- `stage.steps[]` 引用的 step 必须存在。
- `step.stage` 必须引用已有 stage。
- `step.command.type` 必须是合法类型。
- `prompt` command 的 `prompt` 不能为空。
- `shell` command 的 `command` 不能为空。

本地使用：

```bash
node src/cli/index.js validate examples/simple-dev-flow.yaml
```

## Web 配置看板

看板基于 Next.js：

```bash
npm run dev
```

默认访问：

```text
http://127.0.0.1:3000
```

看板提供：

- Workflow 基本信息配置。
- Stage 增删改。
- Step 增删改。
- command 类型选择。
- outputs 配置。
- YAML 实时预览。
- Workflow 校验。
- Plugin 生成。
- Plugin zip 下载。

相关 API：

- `POST /api/workflow/validate`
- `POST /api/plugin/build`
- `GET /api/plugin/download?file=<zip-name>`

生成结果默认写入：

```text
generated/dashboard/
generated/downloads/
```

## Plugin Builder 设计

Builder 位于 `src/builder/build-plugin.js`，输入为：

```text
workflow.yaml
plugin name
output directory
```

输出结构：

```text
<plugin>/
  plugin.json
  .claude-plugin/
    plugin.json
  package.json
  commands/
    <plugin-name>.md
    harness-status.md
    harness-pause.md
    harness-resume.md
    harness-cancel.md
  hooks/
    hooks.json
    harness-stop-hook.js
  workflows/
    <workflow-id>.yaml
  runtime/
    harness-launcher.js
    harness-runner.js
    harness-status.js
    harness-common.js
    lib/
      runtime/
      workflow/
  README.md
```

Builder 只复制通用 Runtime 和 Hook，不生成定制 Runtime。Workflow 作为 YAML 快照放入 `workflows/`。

## CodeAgentCLI 插件入口

生成的主 slash command 位于：

```text
commands/<plugin-name>.md
```

主命令负责启动 Runtime：

```bash
node "<plugin-root>/runtime/harness-launcher.js" run --workflow-name <workflow>.yaml --project-root . --prompt-mode agent --input "$ARGUMENTS"
```

控制命令：

```text
/harness-status
/harness-pause
/harness-resume
/harness-cancel
```

插件路径定位策略：

- command markdown 里保留 `CODEAGENT3_PLUGIN_ROOT`，并兼容 `CLAUDE_PLUGIN_ROOT` 和生成时 fallback 路径。
- hook manifest 使用 Node bridge 读取 `process.env.CODEAGENT3_PLUGIN_ROOT || process.env.CLAUDE_PLUGIN_ROOT || fallbackRoot`。
- runtime 脚本也能从自身目录推导 plugin root。

这样避免了之前环境变量为空时变成 `D:\git\Git\runtime\...` 的路径错误，也减少对 Bash 的依赖。

## Hook-Driven 执行模型

当前关键设计是 hook-driven，而不是 prompt-driven。

旧问题：

- Runtime 曾把 `prompt` step 的 prompt 文本直接写成 artifact。
- 中间产物看起来存在，但不是 Agent 真实分析/设计/实现结果。
- Workflow 很快推进到 shell 验证，导致被测项目还没真正按步骤工作。

当前模型：

1. Runtime 遇到 `prompt` step 时，不生成伪 artifact。
2. Runtime 将 run 暂停，并写入：

```json
{
  "next_action": {
    "type": "agent_task",
    "stage": "requirement",
    "step": "analyze-requirement",
    "message": "...",
    "expected_outputs": ["artifacts/requirement.md"]
  }
}
```

3. Stop Hook 读取 `next-action.json`。
4. 如果存在 `agent_task`，Hook 返回：

```json
{
  "decision": "block",
  "reason": "...",
  "systemMessage": "Harness next action required ..."
}
```

5. CodeAgentCLI 根据 hook block 消息继续让 Agent 工作。
6. Agent 按要求修改目标项目或分析上下文，写入 expected artifacts。
7. Agent 执行 Runtime submit：

```bash
node "<plugin-root>/runtime/harness-launcher.js" submit --project-root . --summary "completed <step>"
```

8. Runtime 校验 expected artifacts 是否存在，标记当前 step completed，然后推进到下一 step。
9. 如果下一 step 仍是 `prompt`，Runtime 再次暂停并写入新的 `agent_task`。
10. Stop Hook 继续驱动下一轮。

这条链路让 `.harness/runs` 中的产物变成 Agent 真实执行后的输出，而不是 workflow prompt 的回显。

## Runtime 状态管理

Runtime 负责在目标项目根目录创建：

```text
.harness/
  index.md
  rules/
  changes/
  specs/
  evo/
  runs/
    latest.json
    RYYYYMMDD-001/
      workflow.yaml
      state.json
      next-action.json
      artifacts/
      logs/
        runtime.log
      checkpoints/
```

`latest.json` 记录：

- `latest_run_id`
- `active_run_id`
- `updated_at`

`state.json` 记录：

- run id
- workflow id/version
- workflow status
- current stage/step
- user input
- stage 状态
- step 状态
- outputs
- errors
- checkpoints

Harness 判断“当前 Agent 处于什么阶段”时，以三类状态共同作为权威信息：

- `state.status`：整个 run 的状态，例如 `running`、`paused`、`completed`、`failed`。
- `state.current_stage` / `state.current_step`：当前 Runtime 正在推进或等待的阶段和 step。
- `state.steps[stepId].status`：当前 step 是否 `running`、`blocked`、`waiting_confirm`、`completed` 或 `failed`。

在 hook-driven 模式下，Agent 正在执行某个 prompt step 时，状态应表现为：

```json
{
  "status": "paused",
  "current_stage": "implementation",
  "current_step": "implement-code",
  "stages": {
    "implementation": { "status": "running" }
  },
  "steps": {
    "implement-code": { "status": "blocked", "outputs": [] }
  }
}
```

这里 `paused` 表示 Runtime 暂停等待 Agent；`blocked` 表示当前 step 需要 Agent 写入产物并 submit；stage 保持 `running`，表示整体流程仍处于该阶段。

状态枚举：

- Workflow：`created`、`running`、`paused`、`completed`、`failed`、`cancelled`
- Stage：`pending`、`running`、`completed`、`failed`、`skipped`
- Step：`pending`、`running`、`completed`、`failed`、`blocked`、`waiting_confirm`、`skipped`

`status` 命令除 completed 列表外，也会派生输出：

- `running_steps`
- `blocked_steps`
- `waiting_steps`
- `pending_steps`
- `failed_steps`

这样看板或命令行不必自己遍历 `state.json` 才能判断当前是否卡在某个 step。

## next-action 计算方式

`next-action.json` 不是单独的调度器状态，而是 Runtime 在状态迁移时写出的“下一步动作快照”。

当前写入时机：

- step 开始时：写入 `running_step`，用于表示当前正在执行哪个 step。
- prompt step 在 agent 模式暂停时：写入 `agent_task`。
- manual step 或 `need_confirm` 时：写入 `manual_confirm`。
- shell/runtime 失败时：写入 `failure`。
- 用户 pause 时：写入 `pause`。
- 用户 cancel 时：写入 `cancelled`。
- workflow 完成时：写入 `continue`，message 为 `Workflow completed.`。

Stop Hook 主要消费以下类型：

- `agent_task`：阻止停止，要求 Agent 执行当前 step、写 artifacts、调用 `submit`。
- `manual_confirm`：阻止停止，要求 Agent 向用户要确认，确认后执行 `resume --confirm`。
- `failure`：阻止停止，提示 Agent 查看日志并选择修复、`resume` 或 `cancel`。

`running_step` 主要给 `status` 和调试用，Stop Hook 不会因为它强行阻塞。

## Step 执行规则

### prompt

插件模式下使用 `--prompt-mode agent`：

- Runtime 不直接调用模型。
- Runtime 写入 `agent_task` next action。
- Stop Hook 负责把下一步任务反馈给 Agent。
- Agent 写入 artifacts 后调用 `submit`。
- `submit` 会检查 `step.outputs[]` 对应的文件是否真实存在；缺失时 submit 失败，state 仍保持 `paused` + `blocked`，Stop Hook 会继续提示必须补齐 expected artifacts。

本地开发默认模式仍保留简单执行能力，主要用于自测，不代表插件真实执行路径。

### shell

shell step 使用 Node.js `child_process.spawn`，并设置：

- `cwd = projectRoot`
- `shell = true`
- stdout/stderr 写入 `logs/runtime.log`
- exit code 非 0 时标记 step failed
- shell step 成功后 Runtime 会为 `outputs[]` 生成对应报告文件；命令失败则不会标记 completed。

示例 workflow 使用特殊命令：

```text
harness:auto-validate
```

Runtime 会按目标项目自动选择：

- `package.json` -> `npm test`
- `pom.xml` -> `mvn test`
- `go.mod` -> `go test ./...`
- `pyproject.toml` / `requirements.txt` -> `python -m pytest`

### manual

manual step 行为：

- step 状态为 `waiting_confirm`
- workflow 状态为 `paused`
- 写入 `next-action.json`
- 用户确认后通过 `resume --confirm` 继续

## Checkpoint 与日志

Checkpoint 创建时机：

- run start
- before each step
- after each step
- pause
- failure
- cancel

日志文件：

```text
.harness/runs/<run-id>/logs/runtime.log
```

日志采用 JSON Lines，记录 workflow started、step started、shell stdout/stderr、step completed、step failed、workflow completed 等事件。

## 失败恢复

当 shell step 或 runtime 执行失败时：

- workflow 状态变为 `failed`
- 当前 step 状态变为 `failed`
- 写入 `errors[]`
- 写入 `next-action.json`
- 创建 failure checkpoint
- Stop Hook 会返回 block 消息，提示 Agent 查看日志、定位问题，并选择：

```bash
harness-status
harness-resume
harness-cancel
```

当前 MVP 没有实现复杂 rollback 或 checkpoint restore，恢复默认基于当前 state 继续。

## 产物检查边界

当前 MVP 已实现的检查：

- prompt step submit 前，必须存在 `outputs[]` 中声明的 artifact 文件。
- manual step confirm 后，Runtime 会写入对应输出文件。
- shell step 成功后，Runtime 会写入对应输出文件。
- shell exit code 非 0 会让 step failed。
- workflow 只有所有 step 标记 completed 后才会进入 completed。

当前 MVP 尚未实现的检查：

- 不校验 artifact 内容质量，例如 requirement 是否完整、design 是否合理。
- 不校验 artifact 是否真的覆盖了所有代码变更。
- 不做跨 artifact 的语义一致性检查。
- 不做 Evidence Gate 或 Policy Engine 级别的验收。

因此，最终 `completed` 的含义是：“所有 step 已按 Runtime 规则完成，必要文件存在，验证命令通过”。它还不是企业级“语义验收全部通过”。

## 测试覆盖

测试入口：

```bash
npm test
```

当前覆盖：

- Workflow 校验通过。
- Workflow 校验失败。
- Plugin Builder 生成完整结构。
- Dashboard 配置序列化和 zip 打包。
- `harness:auto-validate` 在 Maven 项目中选择 `mvn test`。
- Runtime 初始化 `.harness`。
- Runtime 创建 run。
- Runtime 更新 `state.json`。
- Checkpoint 创建。
- status/pause/resume/cancel。
- agent-mode prompt step 暂停并等待真实 artifact。
- 生成插件的 Stop Hook 能驱动 `agent_task`。
- Runtime 失败时 Stop Hook 能提示恢复动作。

构建验证：

```bash
npm run build
```

## 当前限制

- 只支持顺序执行 Stage/Step。
- 不支持复杂 DAG 和并行 step。
- 不支持完整 Hook Gateway。
- 不支持完整 Policy Engine。
- 不支持复杂 Evidence Gate。
- 不支持数据湖同步。
- 不支持多 Agent 租约和复杂恢复。
- prompt step 依赖 CodeAgentCLI hook 机制继续驱动。
- shell command 能否跨平台，取决于用户写入的具体命令。

## 后续建议

- 增加 `confirm` 命令，避免 manual step 复用 `resume --confirm`。
- 增加 `next` 命令，让 Runtime 能显式输出当前 next-action。
- 为 artifacts 增加结构化元数据，例如 owner、created_at、source_step。
- 增加 checkpoint restore。
- 为 hook command 增加更多 CodeAgentCLI 版本兼容测试。
- 看板增加导入已有 workflow、编辑已生成 workflow、重新打包已生成 plugin。
