# Hook Gateway Runtime

更新时间：2026-06-15 09:45:00 +08:00

后续更新：Runtime Stage Executor 的 `before_stage`、`before_capability`、`after_capability`、`after_stage` 已接入 Hook Gateway，详见：

```text
docs/trace/2026-06-15-stage-executor-hook-gateway-slots.md
```

## 本轮目标

本轮把 CodeAgentCLI hook bridge 从“脚本直接写 run event”推进为 Runtime Kernel 内的一等 Hook Gateway。外部 host hook 不再直接承担 Harness 生命周期语义，而是进入统一 gateway contract，由 Runtime 标准化为 internal hook slot，并经过 policy、event、evidence、correlation 和 Workbench audit surface。

目标链路：

```text
Host Hook -> Hook Gateway -> Internal Slot -> Policy -> Event -> Evidence -> Audit View
```

## 已完成实现

- Runtime Kernel 新增 `recordHookGatewayEvent()`。
- `scripts/hook-bridge.mjs` 改为调用 Runtime Hook Gateway，不再自行拼接 policy / event / state。
- Hook Gateway 生成 `.harness/runs/{run_id}/hooks/gateway/{hook_event_id}.json`。
- Hook Gateway 写入 `hook.gateway.received` 事件。
- Hook Gateway 复用 Runtime policy decision。
- policy deny 时写入 `hook.gateway.blocked` 和 `run.blocked`。
- Hook Gateway 继续写入 normalized host event，例如 `action.requested`、`tool.completed`、`tool.failed`。
- Hook Gateway 生成 `hook_gateway` evidence。
- Hook Gateway evidence payload 包含 `correlation`、`policy_decision_id`、`policy_effect`、`internal_slot`、`host_hook`、`raw_input_hash`。
- Workbench run snapshot 新增 `hook_gateway` 摘要。
- Workbench governance coverage 新增 `hook_gateway_record_count` 与 `hook_gateway_blocked_count`。
- Workbench Run 列表展示 Hook Gateway 总数 / blocked 数。
- Workbench Governance Audit 区新增 Hook Gateway 卡片。

## Host Hook 到 Internal Slot 的映射

| CodeAgentCLI host hook | Harness event | Internal slot |
|---|---|---|
| `SessionStart` | `host.session_started` | `before_run` |
| `UserPromptSubmit` | `host.prompt_submitted` | `before_task` |
| `PreToolUse` | `action.requested` | `before_tool` |
| `PostToolUse` | `tool.completed` | `after_tool` |
| `PostToolUseFailure` | `tool.failed` | `on_failure` |
| `Stop` | `host.session_stopped` | `after_run` |

## 运行时事实

新增文件：

```text
.harness/runs/{run_id}/hooks/gateway/{hook_event_id}.json
```

新增事件：

```text
hook.gateway.received
hook.gateway.blocked
```

新增 evidence kind：

```text
hook_gateway
```

## 策略行为

- `PreToolUse` 且 `tool_name = Bash` 时，Gateway 使用 capability `bash_command`。
- `PostToolUse` / `PostToolUseFailure` 使用 capability `tool_result`。
- 其他 host lifecycle event 使用 capability `host_event`。
- 如果 package / formalized policy 对 capability 返回 deny，Gateway 会记录 blocked，并把 Run 状态投影为 blocked。

## 验证结果

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/hook-bridge.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --check test/codeagentcli.test.mjs
node --check test/workbench.test.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "runHookBridge|hook-bridge|hook command"
node --test test/workbench.test.mjs --test-name-pattern "Hook Gateway audit coverage"
```

## 当前边界

- 本轮完成的是 CodeAgentCLI host hook 到 Runtime Gateway 的首层统一入口。
- before_stage / after_stage / before_capability / after_capability 等 Runtime 内部 slot 已在后续增量接入 stage executor。
- Gateway blocked 已进入 Run 状态，但 CodeAgentCLI host 的同步阻断回传仍需继续深化。
- Hook Gateway 与 trace provider 的跨系统 trace ref 关联仍需继续增强。

## 后续优先级

1. 将 `codeagentcli.execute` adapter 通过 Hook Gateway 与 policy 形成真实宿主闭环。
2. 增强 Hook Gateway blocked 对 host 的同步返回协议。
3. 在 Governance Audit Report 正式报告体中加入 Hook Gateway coverage 与 finding。
