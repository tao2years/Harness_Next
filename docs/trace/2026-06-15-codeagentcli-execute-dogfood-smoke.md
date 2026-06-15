# CodeAgentCLI Execute Dogfood Smoke

日期：2026-06-15

## 1. 背景

真实 MOCO dogfood 已经证明 `codeagentcli.execute` 可以在外部项目中调用本机 `codeagentcli`、生成 `codeagentcli_execute` Evidence，并通过 Runtime Gate validation。

为了避免该验证只停留在一次人工过程，本轮把 dogfood 流程沉淀为可重复执行的 smoke 脚本，并提供不依赖真实模型调用的自动化测试。

## 2. 新增入口

脚本：

```text
scripts/dogfood-codeagentcli-execute.mjs
```

Package script：

```text
npm run dogfood:codeagentcli -- --root <external-repo>
```

常用真实外部项目命令：

```powershell
npm run dogfood:codeagentcli -- `
  --root D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO `
  --plugin-dir D:\harness_repos\Harness_Next `
  --command codeagentcli `
  --run-id run-codeagentcli-execute-dogfood `
  --write-inputs
```

脚本默认 prompt：

```text
/harness-next:harness run status --root . --run-id latest
```

## 3. 脚本行为

脚本会在传入的外部项目根目录中执行完整 Runtime dogfood：

```text
initWorkspace()
-> compilePackage()
-> createInstance()
-> startRun()
-> recordAdapterInvocation({ adapterId: codeagentcli, operation: execute, executeAdapter: true })
-> validateRunById()
-> statusRun()
-> listEvidence()
-> readEvents()
```

通过条件：

- Adapter invocation status 为 `valid`。
- Validation status 为 `pass`。
- Run state 为 `validated`。
- 存在 `adapter_result` Evidence。
- Evidence `normalized_result.kind = codeagentcli_execute`。
- `hook.gateway.blocked` 计数为 `0`。

## 4. 自动化测试

测试使用临时外部项目根目录和 fake runtime host：

```text
command: process.execPath
commandArgs: [fake-codeagentcli-host.mjs]
```

fake host 会输出收到的 CodeAgentCLI 参数和环境变量，测试断言：

- dogfood result status 为 `pass`。
- `normalized_result.kind = codeagentcli_execute`。
- `normalized_result.summary = codeagentcli success`。
- `exit_code = 0`。
- `hook_gateway_blocked_count = 0`。
- `.harness/dogfood/codeagentcli-execute/spec.json` 被写入。

## 5. 当前验证

已通过：

```text
node --check scripts\dogfood-codeagentcli-execute.mjs
node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood|package scripts"
```

## 6. 边界

- 自动化测试不调用真实模型，避免 `npm test` 依赖外部账号、网络和成本。
- 真实外部项目验证仍通过 `npm run dogfood:codeagentcli -- --root <external-repo>` 手动或流水线触发。
- 脚本不负责 clone 项目；外部项目准备由调用方完成。
- 默认隔离内层 CodeAgentCLI hooks；需要采集时传入 `--capture-hooks`。
