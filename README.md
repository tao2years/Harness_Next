# Harness MVP

设计与实现方案见 [docs/harness-mvp-design.md](D:/harness_repos/Harness_Pro/docs/harness-mvp-design.md)。

Harness MVP 用来把一个可配置的 Workflow YAML 生成为 CodeAgentCLI 插件，并用通用 Runtime 在目标项目中记录运行状态、产物、日志和 checkpoint。

当前闭环是：

```text
Web 看板配置 Workflow -> 生成/下载 Plugin -> CodeAgentCLI 安装插件
-> slash command 启动 run -> Stop Hook 驱动 Agent 执行 next-action
-> Runtime 写入 .harness/runs -> status/pause/resume/cancel
```

## Web 看板

启动本地 Next.js 配置看板：

```bash
npm run dev
```

访问：

```text
http://127.0.0.1:3000
```

看板能力：

- 配置 workflow 基本信息、stage、step、输出文件和插件名。
- 支持 `prompt`、`shell`、`manual` 三种 step command。
- 实时预览生成的 Workflow YAML。
- 点击“校验”调用 `/api/workflow/validate`。
- 点击“生成 Plugin”调用 `/api/plugin/build`，生成插件目录并打包 zip。
- 下载链接由 `/api/plugin/download?file=<plugin-zip-name>` 提供。

生成结果默认写入：

```text
generated/dashboard/
generated/downloads/
```

如果用 `http://127.0.0.1:3000` 访问 dev server，`next.config.js` 已配置 `allowedDevOrigins: ['127.0.0.1']`。修改该配置后需要重启 `npm run dev`。

## Workflow YAML

示例见 [examples/simple-dev-flow.yaml](D:/harness_repos/Harness_Pro/examples/simple-dev-flow.yaml)，它定义了三阶段流程：

```text
需求分析 -> 设计实现 -> 验证
```

MVP 支持字段：

- `workflow.id/name/version/description`
- `workflow.stages[]`
- `workflow.steps[]`
- `stage.id/name/description/steps[]`
- `step.id/stage/name/description/command/outputs/need_confirm`

Command 类型：

- `prompt`：在插件运行时不会由 runtime 伪造模型输出。Runtime 会写入 `next-action.json`，Stop hook 会拦截并要求 Agent 完成该 step、写入 expected artifacts，然后调用 `submit`。
- `shell`：通过 Node.js `child_process` 跨平台执行，工作目录为目标项目根目录。
- `manual`：暂停 workflow，写入 `next-action.json`，等待用户确认后 `resume --confirm`。

校验会检查必填字段、重复 stage/step id、stage 与 step 引用关系、command 类型，以及 prompt/shell 内容是否为空。

## 本地 CLI

```bash
node src/cli/index.js validate examples/simple-dev-flow.yaml
node src/cli/index.js build-plugin examples/simple-dev-flow.yaml --out generated/harness-simple-dev-flow --name harness-simple-dev-flow
node src/cli/index.js run examples/simple-dev-flow.yaml --input "实现登录页验证码"
node src/cli/index.js status
node src/cli/index.js pause
node src/cli/index.js resume --confirm
node src/cli/index.js cancel
```

本地 CLI 的 `run` 主要用于开发自测。生成的插件会使用 `--prompt-mode agent`，由 hook 驱动真实 Agent 工作。

## 生成 Plugin

命令行生成：

```bash
node src/cli/index.js build-plugin examples/simple-dev-flow.yaml --out generated/harness-simple-dev-flow --name harness-simple-dev-flow
```

生成目录包含：

```text
plugin.json
.claude-plugin/plugin.json
commands/
hooks/
workflows/
runtime/
README.md
package.json
```

关键文件：

- `commands/<plugin-name>.md`：slash command 入口。
- `hooks/hooks.json`：注册 Stop hook。
- `hooks/harness-stop-hook.js`：读取 `.harness/runs/<run-id>/next-action.json` 并驱动下一步。
- `runtime/harness-launcher.js`：跨平台定位 workflow 与 runtime。
- `runtime/harness-runner.js`：run/status/pause/resume/cancel/submit 入口。

## 安装和使用插件

本地开发可让 CodeAgentCLI 加载生成插件目录：

```bash
codeagentcli --plugin-dir <absolute-path-to-generated-plugin>
```

安装后使用：

```text
/harness-simple-dev-flow "新增一个设备类，智能空调"
/harness-status
/harness-pause
/harness-resume
/harness-cancel
```

主命令启动后，runtime 会创建 `.harness/runs/<run-id>` 并在第一个 `prompt` step 写入 `next-action.json`。Agent 准备停止时，Stop hook 会返回 block 消息，要求 Agent：

1. 查看目标项目和已有 artifacts。
2. 完成当前 step 要求的真实工作。
3. 写入 `next_action.expected_outputs` 指定的 artifact。
4. 执行 `runtime submit`。
5. 继续由 Stop hook 路由下一步。

这意味着 Harness MVP 的插件执行路径是 hook-driven，不是把 workflow prompt 当作普通聊天提示直接塞给模型。

## Runtime 状态

每次 run 会写入：

```text
.harness/
  index.md
  runs/
    latest.json
    RYYYYMMDD-001/
      workflow.yaml
      state.json
      next-action.json
      artifacts/
      logs/runtime.log
      checkpoints/
```

Checkpoint 创建时机：

- run start
- before each step
- after each completed step
- pause
- failure
- cancel

`status` 会输出 latest run、active run、workflow、当前 stage/step、已完成 stages/steps、错误和 next action。

## 验证命令

示例 workflow 的验证 step 使用：

```text
harness:auto-validate
```

Runtime 会根据目标项目自动选择：

- `package.json` -> `npm test`
- `pom.xml` -> `mvn test`
- `go.mod` -> `go test ./...`
- `pyproject.toml` / `requirements.txt` -> `python -m pytest`

如果 workflow 手写了具体 shell 命令，跨平台行为取决于该命令本身是否跨平台。

## 测试

```bash
npm test
npm run build
```

测试覆盖 workflow 校验、plugin builder、dashboard 打包、runtime 状态、checkpoint、status/pause/resume/cancel、agent-mode prompt step 暂停、Stop hook 驱动和失败态 hook 恢复提示。

## 当前限制

- MVP 只支持 Stage/Step 顺序执行。
- 暂不支持复杂 DAG 或并行执行。
- 暂不支持完整 Hook Gateway。
- 暂不支持完整 Policy Engine。
- 暂不支持复杂 Evidence Gate。
- 暂不支持数据湖同步。
- prompt step 的真实执行依赖 CodeAgentCLI 插件 hook 机制。
- shell command 的跨平台行为取决于用户命令本身。
