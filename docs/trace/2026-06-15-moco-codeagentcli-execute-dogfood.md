# MOCO CodeAgentCLI Execute 外部项目验证

日期：2026-06-15

## 1. 目标

验证 `codeagentcli.execute` 不只在单元测试 wrapper 中可用，也能在真实外部项目中通过当前 Harness_Next 插件调用本机 `codeagentcli`，并把结果沉淀为可通过 Gate 的 `adapter_result` Evidence。

## 2. 测试项目

```text
repo: git@github.com:tao2years/MOCO.git
local: D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO
plugin_dir: D:\harness_repos\Harness_Next
command: codeagentcli
```

## 3. 执行过程

### 3.1 真实宿主初始化

裸命令：

```text
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness init --root ." --output-format json
```

结果：

```text
Unknown skill: harness
```

结论：当前 CodeAgentCLI 对插件命令采用带插件名前缀的路由。

有效命令：

```text
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness-next:harness init --root ." --output-format json
```

结果：

```text
Harness_Next 初始化完成：`.harness`
session_id: e09f18c0-4daa-4761-970d-bcca734c2eae
```

### 3.2 HarnessSpec

在 MOCO 根目录创建：

```text
harness-codeagentcli-execute.spec.json
```

核心契约：

```text
package_id: moco-codeagentcli-execute-dogfood
stage: runtime-host
capability: codeagentcli.execute
gate required_evidence: adapter_result / codeagentcli external status
policy: codeagentcli.execute allow enforced
```

编译结果：

```text
package_hash: 606e74930d0ed9dc61ce5c7eb5ee15330d8ac2a651c7d3645a656ddd9398c8b6
package_lock_path: .harness\packages\moco-codeagentcli-execute-dogfood\1.0.0\package.lock.json
```

### 3.3 InstanceLock

实例化结果：

```text
instance_id: inst-c8d37e5da657
instance_hash: c8d37e5da6576049bb4f3f0f6be86b157a788f53d590fd29515c8a9899cf955c
adapter_binding: codeagentcli / runtime_host / execute
permission: codeagentcli.execute allow enforced
```

### 3.4 真实 adapter invocation

驱动脚本：

```text
run-codeagentcli-execute-dogfood.mjs
```

该脚本直接调用 Runtime API：

```text
recordAdapterInvocation({
  adapterId: "codeagentcli",
  operation: "execute",
  capability: "codeagentcli.execute",
  subject: "codeagentcli external status",
  executeAdapter: true,
  input: {
    command: "codeagentcli",
    plugin_dir: "D:/harness_repos/Harness_Next",
    prompt: "/harness-next:harness run status --root . --run-id latest",
    output_format: "json"
  }
})
```

## 4. Dogfood 发现的问题

首次真实执行时，内层 `codeagentcli` 的宿主 hooks 会通过 `scripts/hook-bridge.mjs` 写回外层 latest run。由于测试 Spec 没有声明 `host_event` policy，这些 hook 被治理层记录为 `hook.gateway.blocked`，导致 Run 先进入 blocked，再被后续 adapter evidence 校验为 pass。

这说明嵌套 Runtime Host 调用存在 side-effect 风险：

```text
outer Runtime adapter invoke
-> inner codeagentcli executes /harness-next:harness run status
-> inner CodeAgentCLI hooks append to outer latest run
-> host_event policy unsupported_block
```

该风险不是测试转义问题，而是真实宿主集成中会出现的治理边界问题。

## 5. 修复

### 5.1 Hook Bridge 禁用开关

`scripts/hook-bridge.mjs` 新增：

```text
HARNESS_HOOK_BRIDGE_DISABLED=1
```

当该环境变量为 `1`、`true` 或 `yes` 时，hook bridge 返回：

```json
{
  "ok": true,
  "appended": false,
  "reason": "hook_bridge_disabled"
}
```

不会解析、追加或污染 latest run。

### 5.2 codeagentcli.execute 默认隔离

`src/runtime/adapter-executor.mjs` 的 `codeagentcli.execute` 默认向子进程注入：

```text
HARNESS_HOOK_BRIDGE_DISABLED=1
```

显式传入：

```json
{
  "capture_hooks": true
}
```

时可保留内层 hook 采集。

## 6. 最终验证结果

干净 Run：

```text
run_id: run-codeagentcli-isolated
state: validated
event_count: 8
hook.gateway.blocked count: 0
```

Evidence：

```text
evidence_id: ev-b52d22b3f26ebc96
kind: adapter_result
subject: codeagentcli external status
normalized_result.kind: codeagentcli_execute
normalized_result.summary: codeagentcli success
exit_code: 0
```

Validation：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

## 7. 本轮本地验证命令

```text
node --check scripts\hook-bridge.mjs
node --check src\runtime\adapter-executor.mjs
node --test test\codeagentcli.test.mjs --test-name-pattern "HookBridge|hook"
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"
```

## 8. 结论

`codeagentcli.execute` 已通过真实外部项目 MOCO dogfood。Runtime 能在 MOCO 中调用本机 `codeagentcli` 加载当前 Harness_Next 插件，生成 `codeagentcli_execute` 归一化 Evidence，并让 Gate validation pass。

同时，本轮关闭了嵌套 Runtime Host 调用的 hook side-effect 风险：默认不让内层 CodeAgentCLI hooks 污染外层 Run；需要采集时可显式开启 `capture_hooks`。

## 9. 后续沉淀

本次真实 dogfood 已在后续增量中沉淀为可重复执行的 smoke 脚本：

```text
scripts/dogfood-codeagentcli-execute.mjs
npm run dogfood:codeagentcli -- --root <external-repo>
docs/trace/2026-06-15-codeagentcli-execute-dogfood-smoke.md
```

自动化测试使用 fake runtime host 覆盖主链，不依赖真实模型调用；真实外部项目验证可由调用方显式传入 `--root` 执行。
