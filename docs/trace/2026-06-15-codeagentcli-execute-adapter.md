# CodeAgentCLI Execute Adapter

日期：2026-06-15

## 1. 背景

`codeagentcli` 是当前本机 Runtime Host Adapter。云端 `ProjectProfile.default_runtime.command` 已固定为 `codeagentcli`，`HarnessSpec.capability_bindings[]` 可以把业务能力绑定到：

```text
adapter_id = codeagentcli
operation = execute
capability = codeagentcli.execute
```

此前 Adapter manifest 已声明 `codeagentcli.execute`，但 Runtime executor 层尚未真正接入该 operation。结果是 `recordAdapterInvocation({ executeAdapter: true })` 到 `codeagentcli.execute` 时无法形成真实主链。

## 2. 本轮实现

本轮补齐以下内容：

1. `src/runtime/adapter-executor.mjs`
   - 增加 `codeagentcli.execute` 分支。
   - 支持输入字段 `prompt` / `request` / `query`。
   - 默认命令为 `codeagentcli`。
   - 默认插件目录为当前 Harness_Next 仓库根目录。
   - 拼装 `--dangerously-skip-permissions`、`--plugin-dir`、`-p`、`--output-format`。
   - 支持 `max_budget_usd`、`debug_file`、`timeout_ms`、`passthrough_args` 和受控 env 合并。
   - 对 `cwd` 做 root 内约束，避免执行目录逃逸。
   - 输出 `prompt_hash`，不输出原始 prompt。

2. `src/runtime/adapter-result.mjs`
   - 增加 `codeagentcli_execute` 归一化结果。
   - refs 包含 `host_conclusion`、`prompt_hash`、`runtime_command`、`output_format`、`plugin_dir_hash`。
   - metrics 包含 `duration_ms` 和 `exit_code`。
   - 不把原始 prompt 或插件目录明文写入 normalized result。

3. `test/kernel.test.mjs`
   - 增加 `adapter invoke CLI can execute a codeagentcli runtime host adapter`。
   - 使用临时 Node wrapper 模拟 Runtime Host 可执行文件。
   - 验证 Runtime 会追加 `--plugin-dir`、`-p`、`--output-format`。
   - 验证 Evidence 生成 `adapter_result`，`normalized_result.kind = codeagentcli_execute`。
   - 验证 gate validation pass。

## 3. 当前输入契约

`codeagentcli.execute` 当前支持：

```json
{
  "command": "codeagentcli",
  "args": [],
  "plugin_dir": "D:/harness_repos/Harness_Next",
  "prompt": "/harness-next:harness run start --root . --request \"...\"",
  "output_format": "json",
  "max_budget_usd": "0.05",
  "debug_file": ".harness/runs/debug.log",
  "timeout_ms": 1800000,
  "dangerously_skip_permissions": true,
  "passthrough_args": [],
  "env": {}
}
```

必填字段：

```text
prompt
```

可替代字段：

```text
request
query
```

执行目录：

- 默认是 Harness root。
- `cwd` 可以指定 root 内相对路径。
- `cwd` 不能越过 Harness root。

## 4. 运行事实链

执行链路：

```text
adapter invoke CLI
-> recordAdapterInvocation()
-> policy decision
-> instance boundary check
-> approval gate
-> executeAdapterOperation()
-> executeCodeAgentCliExecute()
-> adapter.invocation.requested
-> adapter.invocation.completed
-> adapter_result evidence
-> validation
```

Evidence payload 继续遵守现有收敛规则：

- 保存 `normalized_result`。
- 保存 `output_hash`。
- 不保存完整原始 output。
- 不保存原始 prompt。

## 5. 验证记录

已执行：

```powershell
node --test test/kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"
npm test
codeagentcli plugin validate .
git diff --check
```

结果：

```text
npm test:
tests 210
pass 210
fail 0

codeagentcli plugin validate .:
Validation passed

git diff --check:
exit 0
```

说明：目标新增用例已执行并通过。`codeagentcli plugin validate .` 在当前沙箱下需要写入本机 `C:\Users\taos\.cac\debug`，已在放行后完成验证。

## 6. 当前边界

初始验证使用临时 Node wrapper 模拟 `codeagentcli` 可执行文件，证明 Runtime 参数拼装、Adapter invocation、Evidence 和 gate validation 主链成立。

后续已完成真实外部项目 dogfood：

```text
docs/trace/2026-06-15-moco-codeagentcli-execute-dogfood.md
```

结论：

- 已在 MOCO 外部项目中运行真实 `codeagentcli --plugin-dir D:\harness_repos\Harness_Next -p ...`。
- 已生成 `adapter_result` Evidence。
- 已生成 `codeagentcli_execute` 归一化结果。
- 干净 Run `run-codeagentcli-isolated` 的 validation 结果为 pass。
- Dogfood 暴露并修复了嵌套 Runtime Host hook side-effect：`codeagentcli.execute` 默认注入 `HARNESS_HOOK_BRIDGE_DISABLED=1`，需要采集内层 hooks 时可显式传入 `capture_hooks: true`。

仍需继续：

- 未与 ccrt trace provider 做真实 query 级关联。
- 未验证长任务超时、真实模型调用失败和恢复链路。
- 未把该能力接入 Workbench manifest-driven 输入表单。

## 7. 后续顺序

1. 与 ccrt trace provider 做真实 query 级关联。
2. 验证长任务超时、真实模型调用失败和恢复链路。
3. 将 Workbench Adapter invoke 表单按 manifest 自动生成 `codeagentcli.execute` 输入字段。
4. 将 `codeagentcli.execute` 纳入 Auto Driver 外部项目长任务恢复验证。
