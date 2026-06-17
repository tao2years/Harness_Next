# 01. 开发范围与模块落点

本文定义 Harness Full Design 的开发范围、现有代码落点、目标模块和分层边界。

## 1. 当前代码落点

当前仓库已有最小可运行链路：

| 模块 | 文件 | 现状 |
|---|---|---|
| 前端看板 | `app/page.js` | 编辑基础 workflow、校验、生成 plugin |
| Workflow 序列化 | `src/dashboard/workflow-config.js` | 将前端 workflow state 转 YAML |
| Workflow 校验 | `src/workflow/validate.js` | 校验 `workflow.id/stages/steps/command` |
| Plugin Builder | `src/builder/build-plugin.js` | 生成 CodeAgentCLI/Claude plugin |
| Plugin Stop Hook | `src/plugin-hooks/harness-stop-hook.js` | 读取 `next-action.json` 并 block |
| Plugin Runtime 入口 | `src/plugin-runtime/harness-launcher.js` | 插件内 CLI 包装 |
| Runtime Runner | `src/runtime/runner.js` | 创建 run、顺序执行 step、submit/resume/cancel |
| Runtime State | `src/runtime/state.js` | 读写 `state.json`、解析 latest run |
| Runtime Checkpoint | `src/runtime/checkpoint.js` | 创建基础 checkpoint |
| Runtime Log | `src/runtime/logs.js` | 写 `logs/runtime.log` |
| Runtime 文件工具 | `src/runtime/files.js`、`src/runtime/run-dir.js` | 文件读写和 run 目录 |

## 2. 目标模块

Full Design 不应把所有逻辑继续塞进 `runner.js`。建议按职责新增模块。

```text
src/runtime/
  runner.js                    # 保持 run/submit/resume/cancel 主流程
  hook-dispatcher.js           # 统一处理 hook gateway 事件
  event-log.js                 # events.jsonl 追加和 hash chain
  next-action.js               # next-action 生成和清理
  lifecycle.js                 # run/stage/step 状态迁移
  artifact-manager.js          # artifact metadata/index/scan
  evidence-manager.js          # evidence index 和 gate 判断
  report-writer.js             # reports/*.json 派生摘要
  context-resolver.js          # context package 生成、冻结、卸载
  policy-evaluator.js          # policy 合并、评估、decision
  lock-manager.js              # resource lock
  recovery-manager.js          # recovery plan/history
  archive-manager.js           # archive plan/apply/report/evidence
```

Plugin 侧建议新增：

```text
src/plugin-hooks/
  harness-hook-gateway.js      # 统一 hook 薄壳
  harness-stop-hook.js         # 可保留兼容层，内部转发 gateway
```

Plugin Builder 生成结构建议：

```text
<plugin>/
  commands/
    <workflow-command>.md
    harness-status.md
    harness-pause.md
    harness-resume.md
    harness-cancel.md
    harness-submit.md
    harness-archive.md
  hooks/
    hooks.json
    harness-hook-gateway.js
  workflows/
    <workflow-id>.yaml
  runtime/
    harness-launcher.js
    harness-runner.js
    lib/
      runtime/
      workflow/
```

## 3. 分层边界

### 3.1 Frontend

前端负责：

- 编辑用户配置。
- 生成 Workflow YAML / Cloud Config payload / RunRequest。
- 调用 validate/build/download/run API。
- 读取 run index 和 reports。
- 展示 state、next-action、artifact、evidence、trace、checkpoint、archive。

前端不负责：

- 修改 `state.json`。
- 追加 `events.jsonl`。
- 生成 Runtime evidence。
- 修改 checkpoint。
- 直接释放 lock。

### 3.2 Plugin Hook

Hook 脚本负责：

- 接收 CodeAgentCLI / Claude Code hook stdin。
- 补充 hook name、plugin root、project root 等最小上下文。
- 调用 Runtime `dispatch-hook`。
- 将 Runtime decision 原样返回给 CodeAgentCLI。

Hook 脚本不负责：

- 读取复杂 workflow。
- 判断 stage/step 是否完成。
- 修改 state。
- 生成 evidence。

### 3.3 Runtime

Runtime 负责：

- 解释 workflow。
- 管理 run/stage/step 状态。
- 写 `events.jsonl`。
- 写 `state.json`。
- 写 `next-action.json`。
- 管理 artifact/evidence/report/checkpoint/context/recovery/archive。
- 执行 policy decision。
- 返回 hook decision。

### 3.4 Agent / Subagent / Dynamic Workflow

Agent 负责执行具体任务并写产物。

Runtime 不相信 Agent 自述完成，只接受：

```text
expected artifacts 存在
artifact metadata 可索引
required evidence 可生成
gate 可通过
policy 未阻断
```

## 4. Full Design 开发范围

### P0 范围

P0 目标是把现有 MVP 改造成可观测、可扩展的 Runtime 基础层。

必须完成：

- `event-log.js`：追加 `events.jsonl`。
- `hook-dispatcher.js`：统一 hook dispatch。
- `harness-hook-gateway.js`：替代 Stop hook 直读状态。
- 标准化 `next-action.json`。
- 标准化 `state.json` version / updated_at。
- Stop hook 行为保持兼容。
- `status` 输出不退化。

不做：

- 完整 Policy Engine。
- 完整 Evidence Gate。
- Archive apply。
- Subagent 并发调度。
- Dynamic Workflow 自动调度。

### P1 范围

P1 目标是让流程完成从“文件存在”升级为“有产物元数据和证据”。

必须完成：

- `artifact-index.json`。
- `evidence/evidence-index.json`。
- `artifact.created`、`evidence.recorded` events。
- `reports/run-summary.json`、`stage-summary.json`、`step-summary.json`。
- `PostToolUse` / Runtime artifact scan。
- shell result -> evidence。

### P2 范围

P2 目标是治理上下文、策略和并发。

必须完成：

- `context/current-context.json`。
- `current-stage.md`、`current-step.md`、`injection-package.md`。
- `policy-evaluator.js` 基础 allow/deny/approval。
- `PreToolUse` policy decision。
- `resource lock`。
- `runs/index.json` 支持多 active run。

### P3 范围

P3 目标是高级能力和完整生命周期。

包括：

- SubagentStart/SubagentStop。
- dynamic workflow task。
- archive plan/apply。
- recovery plan/history。
- checkpoint restore。
- reports 全量补齐。

## 5. 非目标

以下内容不进入 Runtime 开发主路径：

- 前端直接写 Runtime 事实。
- 自动修改长期 specs 主文档。
- 依赖完整 LLM token trace 判定 gate 通过。
- 仅通过 Agent 自述标记 step completed。
- 一次性实现企业级云端编排平台。

## 6. 开发验收基线

每个 Runtime 能力至少满足：

```text
有输入 schema
有输出 schema
有 event 记录
有失败事件或错误码
有状态迁移说明
有最小测试
能被 status 或 report 观察到
```

