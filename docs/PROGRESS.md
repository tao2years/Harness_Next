# Harness_Next 项目进度

最后更新：2026-06-13

## 1. 当前状态

当前开发分支：`wt/runtime-kernel-dev`

最新提交：

```text
14a6047 docs: refresh CodeAgentCLI command memory
78c7e92 feat: harden runtime validation control loop
7b8a427 docs: add Harness_Next product architecture
```

当前项目处于“成品架构已定义，首批可信 Runtime 主链已落地”的阶段。

已经完成的主线是：

```text
Design / Spec 文档
-> Package / Instance 文件锁
-> Runtime Run
-> Event Ledger
-> Policy
-> Evidence
-> Checkpoint
-> Trace
-> Validation
```

尚未进入完整产品阶段的是 Workbench UI、Assembler 产品化、Package Registry、多 Adapter、Recovery/Evolution/Governance 完整闭环。

## 2. 总体完成度

| 模块 | 状态 | 当前结论 |
|---|---|---|
| 成品系统架构 | 已完成 | 中文主设计已定义完整目标系统，不再以 MVP/P0 叙事组织。 |
| 阅读路径与项目记忆 | 已完成 | `docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/context/project-memory.md` 已维护。 |
| 开源与本地参考分析 | 已完成 | 已分析 OpenSpec、旧 Harness、CodeAgentCLI、ccrt、MOCO。 |
| 对抗审视 | 已完成 | 已形成成品系统设计对抗审视结论。 |
| Runtime Kernel 首批主链 | 已完成 | 可创建 run、写事件链、生成 checkpoint/evidence/trace、执行 validation。 |
| Event Ledger | 已完成 | `events.jsonl` 支持 `seq + prev_event_hash + event_hash`，并发追加已有锁保护。 |
| Evidence Gate | 已完成 | 失败命令不能满足 gate，agent summary 不能单独满足 required gate。 |
| Policy 链路 | 已完成 | 受控命令和 CodeAgentCLI hook 事件会写入并引用 `policy_decision_id`。 |
| Checkpoint / Recovery | 部分完成 | 已有 checkpoint record 和基础 recovery plan；还不是完整回放/回滚系统。 |
| Trace | 部分完成 | 已支持 trace ref attach；尚未接入真实 ccrt trace 数据闭环。 |
| CodeAgentCLI Adapter | 部分完成 | 插件文件、命令、hook bridge、本地契约测试已完成；真实 `codeagentcli` 端到端 dogfood 待跑。 |
| MOCO Dogfood | 未完成 | 真实 brownfield 项目验证尚未执行。 |
| Assembler | 未完成 | 当前 `compilePackage` 是最小工程实现，还不是完整 Spec -> Package 编译器。 |
| Workbench UI | 未开始 | 还没有产品界面。 |
| Package Registry | 未开始 | 还没有版本、签名、发布、回滚、兼容性管理。 |
| 多 Adapter Runtime | 未开始 | MCP/Git/CI/Human Approval 等 Adapter 尚未实现。 |
| Evolution Governance | 未开始 | lessons candidate、review、promotion 还未实现。 |

## 3. 已落地代码能力

代码入口：

- `src/runtime/events.mjs`
- `src/runtime/evidence.mjs`
- `src/runtime/checkpoint.mjs`
- `src/runtime/policy.mjs`
- `src/runtime/validation.mjs`
- `src/runtime/kernel.mjs`
- `src/adapter/codeagentcli.mjs`
- `scripts/harness-next.mjs`
- `scripts/hook-bridge.mjs`

已实现能力：

- 初始化 `.harness/` 工作区。
- 编译基础 package lock。
- 创建 instance lock。
- 启动 run 并生成 `run.json`、`config.yaml`、`package.lock.json`、`instance.lock.json`。
- 生成 hash-chained `events.jsonl`。
- 从事件投影 `state.json`。
- 创建 checkpoint。
- 记录 command result evidence。
- 执行 gate validation。
- 生成基础 recovery plan。
- 绑定 trace ref。
- 通过 CodeAgentCLI hook bridge 记录 host event。
- 校验 package / instance lock drift。
- 校验 evidence payload hash 和 producer event。
- 防止 run id 路径穿透。
- 防止 `initWorkspace` 覆盖已有 `.harness/index.md`。

CLI 已支持：

```powershell
node scripts/harness-next.mjs init --root <repo>
node scripts/harness-next.mjs compile --root <repo>
node scripts/harness-next.mjs instance create --root <repo>
node scripts/harness-next.mjs run start --root <repo> --request <text>
node scripts/harness-next.mjs run status --root <repo> --run-id latest
node scripts/harness-next.mjs run validate --root <repo> --run-id latest
node scripts/harness-next.mjs run recover --root <repo> --run-id latest
node scripts/harness-next.mjs evidence command-result --root <repo> --run-id latest --subject "npm test" --exit-code 0
node scripts/harness-next.mjs evidence list --root <repo> --run-id latest
node scripts/harness-next.mjs trace attach --root <repo> --run-id latest --uri <trace-uri>
```

本机 CodeAgentCLI 入口：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

已确认路径：

```text
C:\Program Files\CodeAgentCLI\codeagentcli.exe
```

## 4. 当前验证记录

最近一次自动化测试记录：

```text
npm test
tests 36
pass 36
fail 0
```

开发 run：

```text
.harness/runs/dev-20260613
```

开发 run validation：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

开发 run 状态：

```json
{
  "run_id": "dev-20260613",
  "status": "validated",
  "current_stage": "implementation",
  "event_count": 11
}
```

## 5. 重要文档入口

优先阅读：

1. `docs/PROGRESS.md`
2. `docs/design/harness-next-product-architecture.md`
3. `docs/implementation/harness-next-delivery-plan.md`
4. `docs/implementation/codeagentcli-first-runtime-slice-contract.md`
5. `docs/context/project-memory.md`

运行事实入口：

1. `.harness/runs/dev-20260613/events.jsonl`
2. `.harness/runs/dev-20260613/state.json`
3. `.harness/runs/dev-20260613/reports/validation.json`
4. `.harness/runs/dev-20260613/artifacts/validation.md`

## 6. 下一步优先级

### 6.1 真实 CodeAgentCLI 端到端验证

目标：用本机 `codeagentcli` 真正加载当前插件，并在测试项目中执行 `/harness` 命令。

建议命令：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

验证点：

- 插件能被 CodeAgentCLI 加载。
- `/harness` 命令可用。
- hook bridge 能在真实 host event 中写入目标项目 `.harness/runs/{run-id}/events.jsonl`。
- 失败 evidence 不能让 validation pass。

### 6.2 MOCO Dogfood

目标：在 MOCO 真实项目上跑一条可信 run。

验证点：

- 生成完整 `.harness/` 目录。
- 记录真实 request、run、events、evidence、checkpoint、validation。
- 区分 `mvn compile`、测试、agent summary、trace ref。
- 缺 evidence 时阻断完成。

### 6.3 协议产品化

目标：把当前工程实现整理成稳定协议。

工作项：

- 明确 JSON/YAML 文件协议选择。
- 固化 Spec schema。
- 固化 PackageLock schema。
- 固化 InstanceLock schema。
- 固化 Evidence schema。
- 固化 Event schema。
- 固化 Adapter capability manifest schema。

### 6.4 Assembler

目标：把当前 `compilePackage` 从固定默认 spec 升级为真实 Spec -> Package 编译器。

工作项：

- 读取 spec/rules/template。
- 校验 stage graph。
- 合并 policy/evidence/checkpoint/recovery plan。
- 输出可复现 package lock。

### 6.5 Workbench 与 Registry

目标：进入成品产品形态。

工作项：

- Workbench Design Studio。
- Package Registry。
- Instance Console。
- Run Console。
- Evidence Browser。
- Recovery Center。
- Evolution Inbox。

## 7. 当前风险

- 真实 `codeagentcli` 端到端尚未跑通并记录证据。
- 当前 Runtime 是文件系统本地实现，属于 tamper-evident，不是 tamper-proof。
- 当前 policy 还是基础 allow decision，还不是完整组织策略引擎。
- 当前 recovery 只生成 plan，还没有 replay / rollback 执行器。
- 当前 trace 只挂 ref，还没有 ccrt trace adapter 完整导入。
- 当前 package / instance 协议是工程实现版本，尚未冻结成产品 schema。
- 当前没有 UI，Workbench 还停留在架构设计阶段。
