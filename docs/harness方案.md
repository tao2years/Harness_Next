# Harness 平台方案

## 1. 摘要

Harness 平台的目标是把 Agent 从一次性对话执行，升级为可编排、可观测、可治理、可验收的工程流程执行系统。

核心主张是：

```text
引擎解耦 + Workflow 可编排
```

这里需要区分两个概念：

```text
Harness 平台 = 沉淀和复用流程编排、插件生成、Hook 控制、Runtime 状态、门禁治理、可观测等核心能力的平台。
Harness 实例 = 某条用户定义的 workflow 被打包成插件，并在某个项目里运行起来的一次具体流程。
```

平台要解决的是“如何让不同产线都能按自己的流程定制 Agent 执行方式，同时复用同一套底层控制能力”。因此流程能力不能写死在某段 prompt、某个插件脚本或某个业务系统里，而是拆成四层：

| 层级 | 职责 | 对外能感知到什么 |
|---|---|---|
| Workflow Contract | 定义流程、阶段、步骤、产物、门禁和策略 | 用户能看到流程怎么被拆解 |
| Plugin Assembly | 把 workflow 组装成 CodeAgentCLI 可加载插件 | 用户能通过 slash command 启动流程 |
| Runtime State Machine | 推进状态、记录事实、判断是否能进入下一步 | 用户能看到当前 stage、step、next action |
| Governance & Observability | 管理上下文、门禁、证据、日志、恢复和看板 | 用户能看到为什么通过、为什么被打回、如何恢复 |

当前已经跑通的主链路是：

```text
配置 Workflow
  -> 生成插件
  -> CodeAgentCLI 加载插件
  -> slash command 启动流程
  -> Runtime 写入 next-action
  -> Stop hook 把任务打回给 Agent
  -> Agent 完成当前 step 并写 artifact
  -> Agent 调用 submit
  -> Runtime 校验产物和门禁
  -> 通过则推进下一步，不通过则继续打回
```

这套机制的价值在于：Agent 可以继续发挥理解和生成能力，但流程控制权、状态事实和验收判断收回到 Harness。

## 2. 问题背景与 Motivation

Agent 已经具备较强的代码理解、生成、修改和总结能力，但工程交付不是“Agent 能不能做一次任务”这么简单。团队真正关心的是：

```text
它是否按既定流程做？
当前做到哪一步？
它为什么卡住？
交付件在哪里？
验证是否真的通过？
风险动作是否可控？
失败后是否能恢复？
过程是否可以复盘？
```

仅靠 prompt 驱动存在五类问题：

| 问题 | 表现 | 对团队的影响 |
|---|---|---|
| 流程不可控 | 每次靠 Agent 自行拆解任务 | 流程难复用，产线差异难沉淀 |
| 上下文不可控 | 会话越跑越长，历史和当前任务混在一起 | Agent 容易偏离当前阶段目标 |
| 完成不可验收 | Agent 说完成了，但缺少结构化交付件和证据 | 难判断是否能进入下一步 |
| 状态不可观测 | 用户不知道当前 stage、step、next action | 卡住后只能翻对话或日志 |
| 风险不可治理 | 缺少工具阻断、路径保护、审批、恢复和归档 | 难进入生产级流程 |

Harness 的动机是给 Agent 增加一层工程流程外壳。Agent 仍然负责理解、生成和执行，Harness 负责告诉它当前只做哪一步、需要产出什么、何时可以推进、如何记录事实、如何向用户展示状态。

## 3. 核心思想：平台沉淀能力，流程按产线实例化

Harness 平台要沉淀的是一套通用的 Agent 工程化能力，而不是沉淀某一条固定流程。平台把“流程怎么定义”和“流程怎么执行”拆开：

```text
产线差异放在 Workflow 配置里
通用执行能力沉淀在 Runtime / Hook / Builder / Report 里
```

这样每条产线可以定义自己的 stage、step、output、gate、policy，但不需要重新实现 Hook、Runtime、状态机、日志、看板和插件组装。

### 3.1 解耦什么

| 被解耦的内容 | 不解耦时的问题 | 解耦后的方式 |
|---|---|---|
| 流程定义和执行引擎 | 每条流程都要写定制脚本或定制 prompt | Workflow 只描述流程，引擎统一解释 |
| Agent 执行和流程判断 | Agent 自己说完成就进入下一步 | Runtime 根据 artifact、gate、policy 判断 |
| Hook 脚本和业务逻辑 | Hook 里堆满业务判断，难复用 | Hook 只捕捉事件，复杂判断交给 Runtime |
| 前端配置和运行事实 | 前端容易直接改状态，事实源混乱 | 前端编辑配置，Runtime 写运行事实 |
| 产线配置和平台能力 | 产线扩展要复制一套系统 | 平台能力复用，产线只定制 workflow |

### 3.2 解耦后引擎负责什么

通用引擎负责稳定、可复用的部分：

| 能力 | 引擎职责 |
|---|---|
| 流程解释 | 读取 workflow，确定当前 stage / step / command |
| 状态推进 | 写入 run 状态、当前 step、下一步动作 |
| 任务注入 | 通过 hook 把当前 step 的任务交给 Agent |
| 门禁判断 | 根据 artifact、script gate、policy、approval 判断是否可推进 |
| 失败控制 | 记录失败原因，生成 retry、manual review、cancel 等下一步动作 |
| 可观测 | 输出状态摘要、事件、日志、产物和证据，供看板读取 |
| 插件分发 | 把 workflow 和通用运行能力打包成 CodeAgentCLI plugin |

产线负责定义可变的部分：

```text
Workflow
  -> Stage
    -> Step
      -> Command
      -> Outputs
      -> Gates
      -> Context
      -> Policy
```

当前支持顺序 stage / step、`prompt`、`shell`、`manual`、`outputs` 和 `need_confirm`。后续可以在同一模型上扩展 `subagent`、`dynamic_workflow`、`skill`、`mcp`、`ci`、`git` 等 command 类型。

## 4. Approach 总图

```mermaid
flowchart TB
  subgraph D1["设计期"]
    A["用户定义流程<br/>stage / step / output / gate"]
    A --> B["Workflow Contract<br/>把产线流程结构化"]
    B --> C["平台自动组装 Plugin<br/>command + hook + runtime + workflow snapshot"]
  end

  subgraph D2["运行期"]
    C --> D["用户加载插件<br/>通过 slash command 发起需求"]
    D --> E["Runtime 创建 Run<br/>读取用户整体需求 + workflow 第一步"]
    E --> F["写 next-action<br/>当前 step 任务快照"]
    F --> G["Stop Hook 注入任务<br/>当前 step prompt + output 要求"]
    G --> H["Agent 执行当前 Step"]
  end

  subgraph D3["验收与推进"]
    H --> I["Agent 主动调用 submit<br/>Runtime 命令被拉起"]
    I --> J{"Runtime 验收<br/>内置 evaluator + 配置脚本 + 人工确认"}
    J -->|通过| K["写 next-action<br/>进入下一 Step"]
    K --> G
    J -->|未通过且未超限| L["写 gate feedback<br/>继续打回 Agent"]
    L --> G
    J -->|达到上限| M["人工确认 / 失败恢复"]
  end
```

这张图要表达的是：

1. Workflow 是流程契约，不是一次性 prompt。
2. Runtime 是状态事实写入者，Hook 和 Agent 不直接修改 `state.json`。
3. `next-action` 是 Runtime 写出的“下一次该做什么”的动作快照，通常包含当前 step、任务说明、输出要求和失败反馈。
4. Stop hook 不直接做最终验收，它负责在 Agent 尝试结束时读取 `next-action`，把未完成或未过门禁的任务持续打回。
5. `submit` 不是后台监听事件，而是 Agent 按 Hook 指令主动调用 Runtime 命令。
6. 真正的验收发生在 Agent `submit` 后，由 Runtime 根据内置 evaluator、workflow 配置的 gate script、policy、approval 等条件判断是否推进。

## 5. 从配置到运行的完整链路

### 5.1 设计期链路

用户在前端或本地文件中定义 workflow：

```text
Workflow 基本信息
Stage 列表
Step 列表
Step command
Expected outputs
Manual confirm
Gate / Context / Policy / Archive
```

前端可以生成 Runtime 使用的 `workflow.yaml`，也可以触发 Plugin Builder 生成可下载插件。

示例流程 `simple-dev-flow`：

| Stage | Step | Command | Output |
|---|---|---|---|
| `requirement` | `analyze-requirement` | `prompt` | `requirement.md` |
| `implementation` | `design-solution` | `prompt` | `design.md` |
| `implementation` | `implement-code` | `prompt` | `implementation-summary.md` |
| `validation` | `run-validation` | `shell: harness:auto-validate` | `validation-report.md` |

### 5.2 插件生成链路与内置模板

Plugin Builder 读取 workflow 后生成一个可加载插件：

```text
<plugin>/
  plugin.json
  commands/
    <plugin-name>.md
    harness-status.md
    harness-pause.md
    harness-resume.md
    harness-cancel.md
  hooks/
    hooks.json
    harness-stop-hook.js
  runtime/
  workflows/
    <workflow-id>.yaml
```

插件生成不是只复制文件，而是使用几类内置模板。

主命令模板负责启动流程：

```md
---
name: harness-simple-dev-flow
description: Start the generated Harness workflow.
argument-hint: "[request]"
---

node "<plugin-root>/runtime/harness-launcher.js" run \
  --workflow-name simple-dev-flow.yaml \
  --project-root . \
  --input "$ARGUMENTS"
```

控制命令模板负责查看和控制流程：

```text
/harness-status
/harness-pause
/harness-resume
/harness-cancel
```

Hook 注册模板负责把 Stop hook 接入 CodeAgentCLI：

```json
{
  "description": "Harness hooks - Stop hook drives workflow next actions.",
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node <plugin-root>/hooks/harness-stop-hook.js",
            "timeout": 30
          }
        ]
      }
    ]
  }
}
```

最重要的是 Stop hook 模板。它的逻辑可以简化理解为：

```text
读取 .harness/runs/latest.json 找到 active run
读取 state.json 和 next-action.json
如果没有 active run：放行
如果 run 已完成或取消：放行
如果 next-action 是 agent_task：返回 decision=block
如果 next-action 是 manual_confirm：返回 decision=block
如果 next-action 是 failure：返回 decision=block
否则放行
```

`agent_task` 被打回时，Stop hook 注入给 Agent 的内容包括：

```text
Run / Stage / Step
当前 step 的任务说明
用户原始需求
必须写入的 expected artifact
submit 命令
禁止手改 .harness 状态文件
```

Builder 的关键原则是：复制通用 Runtime 和 Hook，把 workflow 作为 snapshot 放进 `workflows/`。插件运行时解释这个 snapshot，而不是把 workflow 编译成一份定制执行代码。

### 5.3 启动链路与任务注入

生成的主 slash command 会启动 Runtime：

```bash
node "<plugin-root>/runtime/harness-launcher.js" run --workflow-name <workflow>.yaml --project-root . --input "$ARGUMENTS"
```

平台生成的插件默认采用 Agent 执行策略：遇到 `prompt` step 时，Runtime 只生成任务快照，不替 Agent 产出业务结果。

这条命令会把用户输入的整体需求传给 Runtime，例如：

```text
/harness-simple-dev-flow 帮我重构这个项目
```

Runtime 启动后会做三件事：

```text
1. 读取 workflow，找到第一个需要执行的 step。
2. 读取用户整体需求，作为本轮 run 的全局输入。
3. 组合“用户整体需求 + 当前 step prompt + expected outputs”，写成 next-action。
```

`next-action` 不是简单等于当前 step，而是 Runtime 给下一次交互准备的动作快照。它可以表示：

| `next-action` 类型 | 含义 |
|---|---|
| `agent_task` | 当前 step 需要 Agent 执行 |
| `manual_confirm` | 当前 step 需要用户确认 |
| `failure` | 当前 step 或 run 出错，需要恢复或取消 |
| `continue` | 当前没有阻塞动作，可以放行或流程已完成 |

对 `prompt` step 来说，Runtime 不直接替 Agent 生成业务结果，而是把 run 置为等待 Agent 的状态，并写出 `agent_task`。这样做的目的有两个：

```text
让 Stop hook 能读到同一个 next-action，并把当前 step 任务注入给 Agent。
让看板和命令行能读到同一个 next-action，知道当前卡在哪里、下一步要做什么。
```

### 5.4 运行时核心 Loop

真实运行的核心 loop 是：

```text
Runtime 执行 step
  -> prompt step 需要 Agent 执行
  -> Runtime 写 next-action.type=agent_task
  -> Agent 尝试结束时触发 Stop hook
  -> Stop hook 返回 decision=block
  -> Agent 被要求完成当前 step
  -> Agent 写 expected artifact
  -> Agent 主动调用 runtime submit
  -> Runtime 被 submit 命令拉起
  -> Runtime 校验 artifact / gate / policy / approval
  -> 通过则推进下一步
  -> 不通过则写新的 next-action，Stop hook 再次打回 Agent
```

这保证 `.harness/runs/{run-id}/artifacts` 中的文件来自 Agent 真实执行，而不是 Runtime 把 prompt 文本伪造成 artifact。

## 6. Stop Hook 打回与门禁控制

Stop hook 的价值不是“在 Agent 结束时提示一下”，而是作为流程控制点，阻止 Agent 在当前 step 未完成时结束。

当 Runtime 判断当前 step 还没满足条件时，会写入：

```json
{
  "next_action": {
    "type": "agent_task",
    "stage": "implementation",
    "step": "implement-code",
    "message": "根据 requirement.md 和 design.md 完成实现并总结修改。",
    "expected_outputs": ["artifacts/implementation-summary.md"],
    "gate_feedback": []
  }
}
```

Stop hook 看到这个 `next_action` 后返回 block。Agent 会收到当前 step 的任务、产物要求和 submit 命令。这里的 submit 不是 Harness 后台自动监听到的事件，而是 Agent 按指令主动执行 Runtime 命令：

```bash
node "<plugin-root>/runtime/harness-launcher.js" submit --project-root . --summary "completed <step-id>"
```

这条命令会重新拉起 Runtime。Runtime 读取当前 `workflow.yaml`、`state.json`、`next-action.json`、产物目录和门禁配置，然后做验收判断：

```text
expected artifact 是否存在？
artifact 是否被登记？
required evidence 是否满足？
shell/test gate 是否通过？
manual approval 是否完成？
policy 是否允许推进？
```

这里的判断不应该依赖 Agent 自己说“我完成了”。Agent 可以提交总结，也可以给出自评，但自评只能作为辅助 evidence，不能单独作为关键门禁的放行依据。

Runtime 验收由三类能力组成：

| 验收来源 | 谁提供 | 例子 | 是否可作为关键门禁 |
|---|---|---|---|
| 平台内置 evaluator | Harness 平台内置 | expected artifact 是否存在、路径是否合法、文件 hash、文件大小、attempt 是否超限、policy 是否允许 | 可以 |
| Workflow 配置的 gate script / validation command | 产线或用户配置，平台负责执行和记录结果 | `mvn test`、`npm test`、`npm run lint`、`python scripts/check_arch.py`、自定义产物格式检查 | 可以 |
| Agent summary / self-check | Agent 产出 | implementation summary、review note、自评结论 | 只能辅助 |
| Manual approval | 用户确认 | `need_confirm`、approval gate、人工 review | 可以 |

所以“Runtime 调用脚本”不是指所有脚本都由平台提前内置。更准确地说：

```text
平台内置通用 evaluator；
产线或用户在 workflow/gate 中配置业务相关脚本；
Runtime 统一负责执行脚本、记录结果、生成 evidence、决定是否推进。
```

有些 step 的真实工作不是一个天然可观测的单文件输出，例如大量代码实现、跨目录重构、依赖调整。这类场景需要把“不可观测工作”转换成可观测证据：

| 场景 | 可观测证据 |
|---|---|
| 大量代码实现 | changed file list、git diff summary、implementation summary |
| 重构质量 | lint/test/build 脚本结果、关键路径测试、人工 review |
| 文档或配置变更 | expected artifact、文件 hash、路径范围检查 |
| 无明确文件产物的分析任务 | 结构化 report、review finding、manual approval |
| 风险动作 | policy decision、approval evidence |

原则是：prompt step 可以由 Agent 执行，但 step 是否满足要求，应尽量由脚本和门禁判断。用户如果配置了 `need_confirm` 或 approval gate，则机器判断通过后还要进入用户确认，由用户决定是否继续。

如果不满足，Runtime 不会进入下一步，而是更新 `next-action`：

```json
{
  "next_action": {
    "type": "agent_task",
    "stage": "implementation",
    "step": "implement-code",
    "message": "当前 step 未通过门禁，请补齐以下问题后重新 submit。",
    "expected_outputs": ["artifacts/implementation-summary.md"],
    "gate_feedback": [
      "缺少 implementation-summary.md",
      "validation-report.md 中测试未通过"
    ]
  }
}
```

下一次 Agent 尝试停止时，Stop hook 会再次打回。

### 6.1 最大重试次数

需要为每个 step 配置最大重试次数，避免 Agent 在同一个 step 上无限循环。

建议 workflow 配置：

```yaml
steps:
  - id: implement-code
    stage: implementation
    command:
      type: prompt
      prompt: Based on requirement.md and design.md, implement the requested change.
    outputs:
      - implementation-summary.md
    controls:
      max_attempts: 3
      timeout_minutes: null
      on_exhausted: manual_review
```

语义：

| 字段 | 含义 |
|---|---|
| `max_attempts` | 当前 step 最多允许几次“submit 后未过门禁再打回”的循环 |
| `timeout_minutes` | 当前 step 从进入 blocked/running 开始的最长耗时；默认不设置 |
| `on_exhausted` | 达到上限后的处理方式，建议默认 `manual_review` |

重试次数不应该按 Stop hook 触发次数计算。Agent 可能多次尝试结束同一轮响应，如果每次 Stop 都计数，会误伤正常执行。更合理的计数点是：

```text
Agent submit
  -> Runtime 评估 gate
  -> gate 未通过
  -> attempt_count + 1
  -> 未超过 max_attempts：写 gate_feedback，继续打回
  -> 超过 max_attempts：进入 manual_review 或 failed
```

最长运行时间可以作为可选控制项保留，但默认先不设置。只有产线明确要求限制单 step 耗时时，再配置 `timeout_minutes`。超时后不再盲目打回 Agent，而是进入人工确认、重试或失败恢复。

## 7. Agent 每一轮看到什么

Agent 看到的是当前 step 的任务视图，而不是完整流程所有细节。

典型注入内容：

```text
Harness has an active workflow step that must be completed before stopping.

Run: <run-id>
Stage: <stage-id>
Step: <step-id>

Task:
<当前 step.command.prompt>

User input:
<用户原始需求>

Required behavior:
1. Inspect the target project and existing artifacts before editing.
2. Perform the requested work for this step.
3. Write the expected artifact file(s): <artifact paths>.
4. Submit the step through Harness Runtime.

Submit command:
node "<plugin-root>/runtime/harness-launcher.js" submit --project-root . --summary "completed <step-id>"

Do not hand-edit .harness state files.
```

后续上下文治理会把长内容转成引用，而不是塞进 hook 输出：

```text
请读取 .harness/runs/{run-id}/context/current-step.md
请参考 artifacts/requirement.md 和 artifacts/design.md
本 step 必须产出 artifacts/implementation-summary.md
```

这样可以让主 Agent 会话保持干净：当前 step 只看到必要上下文，阶段结束后冻结摘要并卸载临时内容。

## 8. Workflow Contract

Workflow 是流程契约。它需要表达：

| 内容 | 说明 |
|---|---|
| `workflow.id` / `version` | 流程身份和版本 |
| `stages[]` | 流程阶段 |
| `steps[]` | 可执行步骤 |
| `command` | step 由 Agent、Runtime、人工还是外部能力执行 |
| `outputs[]` | step 必须产出的 artifact |
| `gates` | step 或 stage 完成前必须满足的门禁 |
| `context_refs` | step 需要读取的上下文引用 |
| `policy_refs` | step 需要遵守的策略 |
| `controls` | 最大重试、最长运行时间、失败处理 |

当前可执行 command：

| 类型 | 执行方式 |
|---|---|
| `prompt` | 交给 Agent 执行，Stop hook 驱动 |
| `shell` | Runtime 在项目目录执行命令 |
| `manual` | Runtime 暂停并等待用户确认 |

后续扩展 command：

| 类型 | 作用 |
|---|---|
| `subagent` | 调用指定 subagent 完成局部任务 |
| `dynamic_workflow` | 调用底层动态任务编排能力 |
| `skill` / `mcp` / `ci` / `git` | 绑定外部能力 |

Workflow 的开发价值在于把工程流程固化成可审阅、可版本化、可打包、可复制的契约。

## 9. Plugin Assembly 与 plugin-id 管理

插件是 workflow 的分发载体。一个插件至少包含：

| 内容 | 作用 |
|---|---|
| `commands/<plugin-name>.md` | 主入口，启动指定 workflow |
| `commands/harness-status.md` | 查看 run 状态 |
| `commands/harness-pause.md` | 暂停 run |
| `commands/harness-resume.md` | 恢复 run |
| `commands/harness-cancel.md` | 取消 run |
| `hooks/hooks.json` | 注册 hook |
| `hooks/harness-stop-hook.js` | 拦截未完成 step 并打回 Agent |
| `runtime/` | 随插件分发的通用执行引擎 |
| `workflows/<workflow-id>.yaml` | workflow snapshot |

plugin-id 必须唯一，否则多个插件加载到同一个 CodeAgentCLI 环境时会出现 command 冲突和资产定位冲突。推荐规则：

```text
plugin_id = <org-or-team>-<workflow-package-id>
command_name = <plugin_id>
workflow.id = <package_id>
```

例如：

```text
plugin_id: harness-simple-dev-flow
command: /harness-simple-dev-flow
workflow.id: simple-dev-flow
```

workflow 实例管理命令应统一支持 `--run` 或 `--run-id`：

```text
/harness-status --run R20260617-001
/harness-pause --run R20260617-001
/harness-resume --run R20260617-001
/harness-cancel --run R20260617-001
/harness-archive --run R20260617-001 --plan
```

## 10. Hook 机制：只保留能感知作用的点

Hook 不需要在汇报中展开成大表。需要讲清楚的是每类 hook 给用户带来什么可感知能力。

| Hook / 事件 | 用户能感知到的作用 |
|---|---|
| `Stop` | 当前 step 没完成时，Agent 不能直接结束，会被打回继续完成任务 |
| `PreToolUse` | 危险命令、越权路径、高风险写入可以被阻断或要求审批 |
| `PostToolUse` | 工具执行后，产物、测试结果、文件变更可以被登记为 artifact/evidence |
| `UserPromptSubmit` | 用户发起流程时可以做参数校验、资源锁检查、短上下文注入 |
| `SubagentStart` / `SubagentStop` | 子任务的开始、结束、摘要和失败可以被记录和追踪 |
| Runtime stage/step event | 阶段切换、step 完成、门禁失败可以刷新状态和看板 |

其中 `PreToolUse` 的治理含义最明确：

| 能力 | 用途 | 示例 |
|---|---|---|
| 阻断 | 禁止危险动作或越权路径 | 拦截 `rm -rf`、`git reset --hard`、写 protected file |
| 审批 | 对高风险操作要求用户确认 | 修改 `.harness/specs/**`、执行发布命令 |
| 安全改写 tool input | 给工具参数补充受控元信息 | 注入 `HARNESS_RUN_ID`、规范化路径、加安全 wrapper |

输入改写必须谨慎。Harness 不应静默改变用户或 Agent 的业务意图，只能做元信息注入、路径规范化和受 policy 约束的安全包装。每次改写都应写事件，并只记录摘要和 hash，避免把敏感 payload 全量落盘。

## 11. Runtime 职责边界

Runtime 可以简单理解为随插件分发的本地执行引擎。它不是常驻服务，也不是一直跑着的后台脚本；它是被 slash command、submit 命令或 hook 拉起的短生命周期 Node.js 进程。

它负责四件事：

```text
读 workflow
读写 .harness 运行事实
判断当前 step 是否满足条件
决定下一步 action
```

它不负责：

```text
替 Agent 写业务代码
替前端保存用户配置
替用户做最终业务判断
静默修改用户意图
仅凭 checkpoint 完整回滚工作区
```

因此，Harness 的状态连续性来自 `.harness/` 文件事实层，而不是来自常驻内存。

## 12. 状态判断与业务校验

当前完成判断分三层：

| 层级 | 判断方式 | 含义 |
|---|---|---|
| Step 完成 | submit 触发 Runtime 验收，expected artifact / gate / policy / approval 满足 | 流程可以进入下一步 |
| Gate 通过 | required evidence、测试结果、审批、policy 均满足 | 交付件满足当前阶段规则 |
| Workflow 完成 | 所有 step 按规则完成 | 本轮流程结束，可进入归档或总结 |

Gate 可以分为三类：

| Gate 类型 | 来源 | 例子 |
|---|---|---|
| 内置 Gate | 平台提供 | 文件存在、路径范围、hash、attempt 上限、policy allow/deny |
| 脚本 Gate | workflow 或产线配置 | `mvn test`、`npm test`、lint、build、自定义检查脚本 |
| 人工 Gate | 用户或审批人 | `need_confirm`、manual review、风险动作审批 |

平台不需要预置所有业务脚本。平台需要提供统一执行和治理能力：

```text
读取 gate 配置
执行脚本或内置 evaluator
收集 exit code / stdout / stderr / artifact refs
生成 evidence
写入 gate result
决定推进、打回、人工确认或失败恢复
```

`harness:auto-validate` 会按项目类型选择验证命令：

| 项目标识 | 执行命令 |
|---|---|
| `package.json` | `npm test` |
| `pom.xml` | `mvn test` |
| `go.mod` | `go test ./...` |
| `pyproject.toml` / `requirements.txt` | `python -m pytest` |

对 MOCO 这类 Maven 项目，`harness:auto-validate` 会解析为：

```text
mvn test
```

业务校验的落地路径是：

```text
Artifact
  -> Artifact Index
  -> Evidence
  -> Gate
  -> 通过则推进
  -> 不通过则 Stop hook 打回 Agent
```

示例：

| 业务校验 | Harness 表达方式 |
|---|---|
| 必须有需求分析文档 | `required_evidence.kind=file_artifact` |
| 必须跑通单元测试 | `required_evidence.kind=test_result` |
| 高风险文件需审批 | `policy.effect=require_approval` |
| 禁止修改保护路径 | `policy.effect=deny` |
| 发布前必须人工确认 | `manual` step 或 approval gate |

## 13. 日志、Trace、Checkpoint 与可观测

用户侧可观测目标是：

```text
我能看到当前 run 的整体状态
我能看到当前 stage / step
我能看到下一步需要谁做什么
我能看到每个 step 的产物和证据
我能看到失败原因和恢复建议
我能看到归档是否可执行
```

内部记录分三层：

| 类型 | 目的 | 是否驱动状态 |
|---|---|---|
| Event | Runtime 认可的事实，用于状态重建、审计、看板摘要 | 是 |
| Log | 人类可读诊断信息，用于排查问题 | 否 |
| Trace | hook/tool/subagent/dynamic workflow 的外部过程引用 | 否 |

Checkpoint 的边界必须明确：

```text
Checkpoint 保存的是 Harness 逻辑状态快照，不等价于完整工作区回滚。
```

它可以恢复 Harness 逻辑状态、上下文索引、artifact/evidence index、workflow snapshot reference。它不能单独恢复 repo 工作区文件、外部命令副作用、用户手动编辑过的非 Harness 文件或底层 Agent 会话内部状态。

需要工作区级恢复时，应组合 git、worktree 或 snapshot 机制，并在 recovery plan 中记录对应 refs。

## 14. 前端配置与看板边界

前端部分保持和刘妃侧已经对齐的配置口径兼容，不在这份汇报稿中展开字段细节。

汇报中只强调四个边界：

| 边界 | 说明 |
|---|---|
| 前端编辑配置 | 用户在前端表达项目、流程、运行实例、归档策略等配置 |
| Runtime 写运行事实 | `state`、`next-action`、`event`、`artifact`、`evidence`、`checkpoint` 由 Runtime 写入 |
| 看板读摘要 | 看板优先读 run index 和 summary report，不直接理解所有底层日志 |
| 控制走命令/API | pause、resume、cancel、archive、report rebuild 通过 Runtime command 或 API adapter 执行 |

换句话说：前端负责“配置和展示”，Runtime 负责“执行和事实”。

## 15. 当前能力与边界

已经跑通的能力：

| 能力 | 状态 |
|---|---|
| Workflow YAML 基础 schema | 已跑通 |
| Workflow 校验 | 已跑通 |
| Web 配置看板生成 YAML 和 plugin zip | 已跑通 |
| Plugin Builder 生成 CodeAgentCLI plugin 结构 | 已跑通 |
| 主 slash command 启动 Runtime | 已跑通 |
| Stop hook 驱动 prompt step | 已跑通 |
| Runtime 顺序推进 stage / step | 已跑通 |
| `.harness/runs` 状态落盘 | 已跑通 |
| status / pause / resume / cancel / submit | 已跑通 |
| prompt step 等待真实 Agent artifact | 已跑通 |
| submit 检查 expected artifact 存在 | 已跑通 |
| `harness:auto-validate` | 已跑通 |
| checkpoint create | 已跑通 |

仍需补齐的能力：

| 能力 | 需要补齐什么 |
|---|---|
| Hook Gateway | Stop hook 统一进入 Runtime dispatch |
| Event Ledger | 形成权威 `events.jsonl` |
| Artifact Index | 记录产物 metadata、hash、producer |
| Evidence Gate | 用结构化证据判断 stage / step 是否可推进 |
| Context Manager | 生成 stage / step scoped context package |
| Policy Evaluator | 支持 `PreToolUse` 阻断、路径保护和审批 |
| Report Writer | 给看板提供稳定 summary report |
| Recovery Manager | 失败后生成恢复计划 |
| Archive Manager | 用户显式归档本轮运行材料 |
| Subagent / Dynamic Workflow | 纳入观测和证据体系 |

## 16. 下一阶段架构路线

建议按事实层到治理层推进：

| 阶段 | 目标 | 交付 |
|---|---|---|
| Phase 1 | Event Ledger + Hook Gateway | Stop hook 走统一 Runtime dispatch，写 `events.jsonl` |
| Phase 2 | Artifact / Evidence / Report | 产物有索引，完成有证据，看板读 summary |
| Phase 3 | Context / Policy | 上下文按阶段注入，危险工具可阻断 |
| Phase 4 | Run Management | 多 run 可展示、控制和隔离 |
| Phase 5 | Archive / Recovery | 完成后可归档，失败后有恢复计划 |
| Phase 6 | Subagent / Dynamic Workflow | 高级执行器进入观测和证据体系 |

最小可交付路线：

```text
1. Event Ledger + Stop Hook Gateway
2. Artifact Index + Run/Step Summary Report
3. Context Package + PreToolUse deny policy
4. Run Detail API
5. Recovery Plan + Archive Plan
```

完成这条路线后，Harness 可以做到：

```text
Agent 被 hook 驱动继续执行
Runtime 有权威事件账本
产物和证据可追踪
看板读取稳定摘要
上下文注入路径清晰
危险工具调用可阻断
失败有恢复计划
完成后可用户显式归档
```

## 17. Plugin 引擎语言与 Java 后端打包方案

插件内 Runtime、Hook 和 Builder 使用 JavaScript / Node.js。这个选择和 CodeAgentCLI plugin 生态匹配。

| 部分 | 建议语言 | 原因 |
|---|---|---|
| Hook 脚本 | JavaScript | 原生 hook command 易调用 Node 脚本，跨平台处理路径方便 |
| Plugin Runtime | JavaScript | 随插件分发，和当前执行链路一致 |
| Workflow Builder | JavaScript 或 Java 调用 JS 打包资产 | 已有 Builder 可复用 |
| Cloud / 管理后端 | Java | 负责配置管理、版本、审批、存储、构建编排和分发 |

推荐边界：

```text
Java 后端
  -> 管理配置、版本、权限、构建任务和分发
  -> 选择 runtime engine 版本
  -> 调用或复用 plugin packaging service
  -> 输出 plugin zip

JS Engine
  -> 作为版本化 runtime asset
  -> 被复制进 plugin/runtime
  -> 在用户本地由 node 执行
```

Java 后端不建议重写 Runtime 执行引擎。它应管理配置、版本、权限和构建流程，把 JS Runtime 作为可版本化资产打进插件。这样可以保持本地执行链路简单，也能避免 Java 后端和本地插件 Runtime 出现两套状态机。

## 18. 一句话总结

Harness 要做的是 Agent 工程化执行底座：用 Workflow 定义流程，用 Plugin 分发能力，用 Hook 把未完成任务打回 Agent，用 Runtime 管状态和事实，用 Artifact/Evidence/Gate 验收交付，用 UI 和 Report 让过程可观测，最终支撑可编排、可治理、可恢复的 Agent 研发流程。
