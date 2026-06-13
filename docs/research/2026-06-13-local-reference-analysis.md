# 本地参考材料分析

日期：2026-06-13

## 1. 参考范围

本次本地分析覆盖：

- 旧 Harness plugin：`ref_material/harness`
- CodeAgentCLI：`ref_material/CodeAgent`
- ccrt / llm_router：`ref_material/llm_router`
- MOCO dogfood 项目：`ref_material/MOCO`

## 2. 旧 Harness 可继承内容

旧 Harness 的价值不在固定流程，而在工程治理模式：

- runtime-owned state
- gates
- evidence-first completion
- artifact ownership
- task lease / file scope
- reviewer identity separation
- trace event
- validation
- checkpoint
- pitfalls / patterns / evo candidate

这些应该下沉为 Harness_Next Kernel primitive。

## 3. 旧 Harness 必须改造内容

必须避免把旧流程原封不动变成新 Kernel：

- `proposal -> tdd-align -> decompose -> sprint -> evaluate -> verify -> archive` 只能作为 template。
- `lifecycle.json/tasks.json` 只能作为 legacy importer input，不能是 vNext authority。
- bash/jq-heavy hooks 不能作为首批 Runtime 集成依赖。
- 自动 archive / delivery / knowledge promotion 进入后续批次。
- prompt-only skill 不能直接写 gate/state，必须走 runtime command。

## 4. CodeAgentCLI 约束

### 4.1 插件目录加载

用户提供的测试方式：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

关键事实：

- 本机主执行入口是 `codeagentcli`，路径为 `C:\Program Files\CodeAgentCLI\codeagentcli.exe`。
- `--plugin-dir` 加载 session-only inline plugin。
- inline source 可能显示为 `{plugin.name}@inline`。
- inline plugin 可覆盖同名 marketplace plugin，但 managed settings 可能阻止。
- `/harness status` 必须显示实际 plugin root 和 manifest source。

### 4.2 Manifest

- `.cac-plugin/plugin.json` 是主入口。
- `.claude-plugin/plugin.json` 只做兼容。
- 不要把 `.harness/` 当 plugin metadata。

### 4.3 Plugin Root

脚本必须自己处理 fallback：

```text
CODEAGENT3_PLUGIN_ROOT
-> CLAUDE_PLUGIN_ROOT
-> script dirname
```

### 4.4 Hook 边界

CodeAgent native hook key 才能写进 `hooks/hooks.json`：

- `SessionStart`
- `UserPromptSubmit`
- `PreToolUse`
- `PostToolUse`
- `PostToolUseFailure`
- `Stop`

Harness internal hook slot，例如 `before_stage`、`before_step`、`before_tool`、`before_complete`，只能在 Runtime Kernel 内部分发，不能注册成 CodeAgent host hook。

## 5. ccrt 角色

ccrt 通过类似 CodeAgentCLI 的命令透传，并在本地记录 LLM trace。

推荐命令：

```powershell
$env:CCRT_TARGET = "codeagentcli"
ccrt --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

Harness_Next 应把 ccrt 当成 optional trace provider：

- 可以记录 session id、trace id、db hint、UI/API URL、summary path。
- 默认不复制 raw prompt / raw response。
- ccrt trace 不能替代 Harness evidence gate。
- ccrt 不可用时 Runtime 仍应能运行。

## 6. MOCO 发现

MOCO 是 brownfield Java/Maven 项目。

关键约束：

- 有 `pom.xml`。
- 有 `src/main`。
- 缺少 `src/test`。
- `mvn compile` 可作为 compile evidence，但不能代表 tests passed。
- `mvn -version` 应作为 readiness evidence。
- `mvn compile` 会写 `target/`，policy 不应误判为源码越权。
- 中文 request 建议走 `--request-file`。

## 7. 推荐 `.harness/` 运行时形状

```text
.harness/
  rules/
  specs/
  changes/
  templates/      # 首批工程实施保留协议目录
  packages/       # 首批工程实施可使用 run-local package.lock.yaml
  instances/      # 首批工程实施可使用 run-local instance.lock.yaml
  runs/
    {run-id}/
      package.lock.yaml
      instance.lock.yaml
      events.jsonl
      state.json
      evidence/
      checkpoints/
      traces/
      recovery/
  evo/            # 首批工程实施保留协议目录
  legacy/         # 首批工程实施保留协议目录
```
