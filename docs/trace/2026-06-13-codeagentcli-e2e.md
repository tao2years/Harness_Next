# CodeAgentCLI 真实宿主 E2E 记录

日期：2026-06-13

## 1. 目标

验证本机 `codeagentcli` 能以真实宿主方式加载 Harness_Next 插件，并在目标项目目录中完成：

- 插件 manifest 校验。
- slash command 执行。
- `.harness/` 工作区生成。
- run / package lock / instance lock 生成。
- hook bridge 写入 host event。
- `events.jsonl` hash chain 保持有效。
- `state.json` 投影与事件链保持一致。
- validation 能正确区分缺失 evidence 与链路错误。

## 2. 本机命令

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

本机可执行文件：

```text
C:\Program Files\CodeAgentCLI\codeagentcli.exe
```

## 3. 发现的问题与修复

### 3.1 manifest 字段不兼容

现象：

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
root: Unrecognized key: "capabilities"
```

处理：

- 从 `.cac-plugin/plugin.json` 移除 Harness 内部 `capabilities`。
- 新增 `adapters/codeagentcli.manifest.json` 保存 Adapter 能力清单。

### 3.2 hook 插件根目录不稳定

现象：

真实 hook 执行时曾解析到错误路径：

```text
D:\scripts\hook-bridge.mjs
```

处理：

- `hooks/hooks.json` 改为兼容 `${CODEAGENT3_PLUGIN_ROOT}`、`${CLAUDE_PLUGIN_ROOT}`、`$env:CODEAGENT3_PLUGIN_ROOT`、`$env:CLAUDE_PLUGIN_ROOT`。
- 新增测试覆盖 current / legacy 两种替换路径。

### 3.3 slash command 插件根目录不稳定

现象：

`commands/harness.md` 中的 `${CODEAGENT3_PLUGIN_ROOT}` 在本机 build 中没有稳定替换，Git Bash 曾解析到：

```text
D:\git\Git\scripts\harness-next.mjs
```

处理：

- `commands/harness.md` 的 `!` 入口改为 Bash 内部双变量解析和环境回退。
- 新增测试直接执行 command 文件中的 shell entry，验证 current / legacy 两种替换路径都能创建 run。

### 3.4 hook append 后 state 投影过期

现象：

真实 hook event 写入后，`validate` 曾出现：

```text
state_projection_hash_mismatch
```

处理：

- `scripts/hook-bridge.mjs` 在 append host event 后刷新 `state.json`。
- 新增测试断言 hook append 后 `state.event_count` 与 `events.jsonl` 一致。

## 4. 自动化验证

```text
npm test
tests 42
pass 42
fail 0
```

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

## 5. 真实外部目录 E2E

测试目录：

```text
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933
```

执行命令：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next --max-budget-usd 1.00 --debug-file D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\debug.log -p "/harness-next:harness run start --root . --request 'external isolated codeagentcli verification'" --output-format json
```

结果：

```text
exit: 0
cost: 0.051502 USD
run_id: run-2026-06-13T11-09-43-300Z
```

生成文件：

```text
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\.harness\latest-run.json
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\.harness\runs\run-2026-06-13T11-09-43-300Z\events.jsonl
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\.harness\runs\run-2026-06-13T11-09-43-300Z\state.json
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\debug.log
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\codeagentcli-output.json
```

事件链包含真实宿主事件：

```text
seq 5: tool.completed
seq 7: host.session_stopped
```

validation 结果：

```json
{
  "status": "fail",
  "event_chain": "pass",
  "gates": "fail",
  "projection": "pass",
  "failures": [
    {
      "gate_id": "tests",
      "reason": "missing_required_evidence",
      "required": {
        "kind": "command_result",
        "subject": "npm test"
      }
    }
  ]
}
```

说明：该 fail 是预期结果。外部空项目只启动 run，没有提供 `npm test` command evidence；`event_chain` 和 `projection` 均已通过。

## 6. 后续验证入口

下一步应在 MOCO 项目中执行同类流程，并额外验证真实构建/测试 evidence：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness-next:harness run start --root . --request 'MOCO dogfood verification'"
```

