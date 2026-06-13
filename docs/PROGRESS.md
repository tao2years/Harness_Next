# Harness_Next 项目进度总览

最后更新：2026-06-13

当前分支：`wt/runtime-kernel-dev`

最近关键 checkpoint：

```text
feat: add workbench design studio
feat: add workbench recovery center
feat: publish packages and file evidence from workbench
feat: submit evidence from workbench
feat: operate runs from workbench
feat: start runs from workbench
feat: install packages from workbench
feat: add workbench snapshot surface
feat: install packages from registry
feat: govern package registry versions
feat: add local package registry
feat: import ccrt trace exports
feat: execute recovery plans
feat: evaluate transition conditions
feat: validate approval references
ebb46b7 feat: add approval broker flow
e625aea feat: enforce package command policy
b873191 feat: snapshot file artifact evidence
2d00366 feat: add stage advance dogfood flow
2899308 feat: add spec package assembler
```

## 1. 当前阶段判断

Harness_Next 的目标系统已经按“成品系统”思路完成中文架构设计。当前已经落地的是首批可信 Runtime 主链、CodeAgentCLI 真实宿主链路、Spec -> Package Assembler 第一轮产品化实现、本地 Package Registry 发布/解析/治理/安装链路、Registry-owned PackageLock、Workbench 首批读写界面与 Run Console 操作链路、Workbench Design Studio 变更工作区与 Package 发布链路、Workbench command / file artifact evidence 链路、Workbench Recovery Center 恢复事实面板、MOCO 真实 brownfield 项目的多阶段 dogfood run、Package policy 对命令证据链路的运行时阻断、`require_approval` 的结构化审批请求/决定闭环、按 evidence / gate 条件选择阶段转移的 Runtime 语义、Recovery plan 的首批机器执行闭环，以及 ccrt trace 导出的 hash-only 导入链路。

已经跑通的核心链路：

```text
Design Studio / Design / Spec 文件
-> Change Workspace
-> Assembler
-> Package Registry
-> Registry Install
-> Package / Instance 文件锁
-> Runtime Run
-> CodeAgentCLI Host Adapter
-> Hook Gateway
-> Event Ledger
-> Policy
-> Evidence
-> Checkpoint
-> Stage Advance
-> Conditioned Transition
-> Trace Ref
-> Trace Import
-> Validation
-> 基础 Recovery Plan
-> Recovery Execute
```

尚未完成的成品化能力：

```text
Workbench UI 编辑与详情面深化
Package Registry 签名 / 依赖兼容 / promote / 多级 scope 深化
多 Adapter Runtime
ccrt SQLite / REST Trace 拉取
Assembler 完整 schema / manifest / registry 化
Recovery checkpoint replay / artifact rollback
Evolution 沉淀与晋升治理
组织级 Policy 引擎
```

## 2. 模块完成度

| 模块 | 状态 | 当前结论 |
|---|---|---|
| 成品系统架构 | 已完成 | `docs/design/harness-next-product-architecture.md` 是当前主设计文档。 |
| 阅读路径与项目记忆 | 已完成 | `docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/context/project-memory.md` 已维护。 |
| 开源与本地参考分析 | 已完成 | 已分析 OpenSpec、旧 Harness、CodeAgentCLI、ccrt、MOCO 等参考材料。 |
| 对抗审视 | 已完成 | 已形成完整系统设计审视文档，主要风险已沉淀到设计和交付计划。 |
| Runtime Kernel 主链 | 已完成首批可用版本 | 可创建 run、写入 hash-chained event ledger、生成 checkpoint/evidence/trace、执行 validation。 |
| Event Ledger | 已完成并持续加固 | 支持 `seq`、`prev_event_hash`、`event_hash`；并发追加已有文件锁保护，Windows 锁竞争已加固。 |
| Evidence Gate | 已完成首批规则 | required command gate 只能由成功命令 evidence 满足，失败命令和 agent summary 不能绕过；已支持 `file_artifact` 证据入口、artifact snapshot 和 drift validation。 |
| Policy 链路 | 已完成首批执行规则 | 受控命令和 CodeAgentCLI hook event 会记录 `policy_decision_id`；`command_result` evidence 已读取 PackageLock `policy_bundle`，deny / unsupported 会阻断并避免生成 command evidence；`require_approval` 已进入结构化审批链路。 |
| Approval Broker | 已完成首批结构化链路 | 支持 `approval.requested`、`approval.decided`、审批文件、CLI `approval decide`，批准后 command evidence 可继续写入；validation 会校验 command 引用的 approval 文件存在且 approved。 |
| Stage Transition | 已完成首批条件语义 | `advanceRun` 会按 transition condition 选择目标阶段；支持 `gate-id.pass`、`validation.pass`、`always`、结构化 evidence 条件和 all/any/not 组合；有 outgoing transition 但无条件匹配时会阻断并记录 `transition.blocked`。 |
| Checkpoint | 已完成首批记录能力 | checkpoint 绑定 event、package、instance、state hash。 |
| Recovery | 已完成首批执行链路 | 当前能生成 recovery plan，并通过 `run recover --execute` 执行补证据后的 rerun validation，写入 recovery execution 文件、`recovery.started`、`recovery.executed` 和 `run.recovered`；checkpoint replay / artifact rollback 尚未完成。 |
| Trace | 已完成首批导入链路 | 支持 `trace attach` 和 `trace import`；可导入 ccrt JSON / JSONL / export object，生成 run 内 trace bundle、source hash、record hash、token stats 和 `trace.imported` event；默认不保存 raw prompt / raw response。直接读取 ccrt SQLite / REST API 尚未完成。 |
| CodeAgentCLI Adapter | 已完成首批真实宿主验证 | 插件 manifest、slash command、hook bridge、host event append、state projection、外部目录 E2E 已验证。 |
| MOCO Dogfood | 已完成首批多阶段验证 | 已在 MOCO 副本生成真实 `.harness/`，完成 design evidence、stage advance、`mvn test` command evidence、validation pass 和 run completed。 |
| Assembler | 已完成首批产品化实现 | 新增 `src/runtime/assembler.mjs`，可将多阶段 Spec 编译为稳定 PackageLock，输出 runtime plan、stage contracts、capability plan、policy bundle、evidence contract、checkpoint/recovery/trace/evolution plan。 |
| Workbench UI | 已完成首批读写界面并接入 Design Studio | 新增 Workbench snapshot model、本地 HTTP server、`/api/snapshot`、Design Studio、change workspace、Package Publish 表单、Package Install 表单、Start Run 表单、Run Actions 表单、Submit Evidence 表单、Submit File Evidence 表单、Evidence Browser、Recovery Center、`POST /api/changes/create`、`POST /api/changes/publish`、`POST /api/packages/publish`、`POST /api/packages/install`、`POST /api/runs/start`、`POST /api/runs/validate`、`POST /api/runs/advance`、`POST /api/runs/recover`、`POST /api/evidence/command-result`、`POST /api/evidence/file-artifact` 和浏览器验证；当前可从变更意图生成 `.harness/changes/{change_id}/`、写入 `package.spec.json`、发布 Package、从 Registry 安装 Package 生成 Instance、从 Instance 启动 Run、触发 validate/advance/recover，向 run 写入 command evidence 与 file artifact evidence，并查看 recovery plan / execution 恢复事实。可视化 stage graph 编辑、Evidence 详情页、Recovery Center 的 replay / rollback 操作、Evolution Inbox 尚未完成。 |
| Package Registry | 已完成首批本地治理与安装链路 | 支持 `package publish`、`package resolve`、`package list`、`package deprecate`、`package rollback`、`package pin/unpin`、`package check-compatibility`、`package install`；生成 version record、channel record、pin record、Registry-owned PackageLock 和带 `registry_ref` 的 InstanceLock；同一 package id/version 不允许被不同 package hash 覆盖；deprecated 默认不可解析/不可安装；publish 不能暗中回拨 channel；resolve 会校验 Registry-owned PackageLock 漂移；源 PackageLock 后续漂移不会污染已发布版本；`run start --instance-lock` 可从 InstanceLock 找回冻结 PackageLock。签名、依赖兼容、promote、多级 scope 和 install event ledger 尚未完成。 |
| 多 Adapter Runtime | 未开始 | MCP/Git/CI/Human Approval 等 Adapter 尚未实现。 |
| Evolution Governance | 未开始 | lessons candidate、review、promotion 尚未实现。 |

## 3. 最新工作范围

- `src/runtime/assembler.mjs`：新增 Spec -> Package Assembler，负责规范化、校验和编译 PackageLock。
- `src/runtime/kernel.mjs`：新增 `publishPackage`、`resolvePackage`、`listPackages`，形成本地 Package Registry 发布、解析和列表能力；发布时生成 Registry-owned PackageLock，避免源 PackageLock 后续漂移污染已发布版本。
- `src/runtime/kernel.mjs`：新增 `deprecatePackage`、`rollbackPackage`、`pinPackage`、`unpinPackage`、`checkPackageCompatibility`，补齐 Registry 首批治理链路。
- `src/runtime/kernel.mjs`：新增 `installPackage`，让 Registry 解析结果通过兼容性检查后冻结为 InstanceLock；`startRun --instance-lock` 可从 InstanceLock 读取 PackageLock。
- `src/runtime/kernel.mjs`：`compilePackage` 委托 Assembler；`startRun` 从 `runtime_plan.entry_stage` 启动；`validateRunById` 按当前 stage contract 选择 gate，并兼容 `evidence_contract.gates`。
- `src/runtime/kernel.mjs`：新增 `recordFileArtifactEvidence` 与 `advanceRun`，支持当前 stage gate 通过后推进或完成 run。
- `src/runtime/kernel.mjs`：新增 transition condition evaluator，按 Package `runtime_plan.transitions[].condition` 选择目标阶段；无匹配条件时写入 `transition.blocked` 和 `run.blocked`。
- `src/runtime/kernel.mjs`：新增 `executeRecovery`，执行 recovery plan 中的可机器动作，重新 validation，并写入 recovery execution 记录和恢复事件。
- `src/runtime/kernel.mjs`：新增 `importTraceFile`，导入 ccrt/trace JSON、JSONL 或 export object，生成 hash-only trace bundle 并写入 `trace.imported`。
- `src/runtime/kernel.mjs`：`recordCommandEvidence` 接入 PackageLock `policy_bundle.rules`，非 allow policy 写入 `action.blocked` / `run.blocked`，不生成 `command.completed` / `evidence.created`。
- `src/runtime/kernel.mjs`：新增 `recordApprovalDecision`，支持 `require_approval` 的结构化审批请求、审批决定和批准后的 command evidence。
- `src/runtime/validation.mjs`：新增 approval 引用校验，防止 `command.completed` 绑定的审批文件缺失、损坏或状态漂移。
- `scripts/harness-next.mjs`：新增 `approval decide` CLI。
- `scripts/harness-next.mjs`：`compile --spec-file` 支持 JSON Spec 文件和 UTF-8 BOM；`run start` 支持 `--package-lock` 与 `--instance-lock`；新增 `package publish/resolve/list/deprecate/rollback/pin/unpin/check-compatibility/install`、`run advance`、`run recover --execute`、`trace import`、`evidence file-artifact`、`--stdout-file`、`--stderr-file`。
- `test/assembler.test.mjs`：新增 Assembler TDD 覆盖，包含多阶段编译、非法 transition、缺失 capability binding、package path 安全、当前 stage gate、CLI spec 文件和 lock 驱动 run。
- `test/stage-transition.test.mjs`：新增 stage transition、transition condition、file artifact evidence 和命令日志文件证据测试。
- `test/kernel.test.mjs`：新增 approval drift validation 和 recovery execution 测试，覆盖审批文件漂移、补证据后恢复验证和恢复事件记录。
- `test/trace-import.test.mjs`：新增 ccrt JSONL trace import 测试，覆盖 hash-only raw payload 策略、token stats 和 `trace.imported`。
- `test/package-registry.test.mjs`：新增 Package Registry 测试，覆盖发布、latest 解析、列表、同版本 hash 漂移拒绝、deprecate 默认拒绝解析、rollback、scope pin/unpin、compatibility check、禁止 publish 暗中回拨 channel、Registry-owned PackageLock、源 PackageLock 漂移隔离、resolve 时 Registry lock 漂移拒绝、package install 创建 registry-backed Instance、deprecated/incompatible package 安装拒绝。
- `src/workbench/model.mjs`：新增 Workbench snapshot 聚合，读取 changes、packages、instances、runs、latest run、evidence、recovery 和每个 run 的 `evidence_count`。
- `src/workbench/server.mjs`：新增本地 Workbench server、`/api/snapshot`、`POST /api/changes/create`、`POST /api/changes/publish`、`POST /api/packages/publish`、`POST /api/packages/install`、`POST /api/runs/start`、`POST /api/runs/validate`、`POST /api/runs/advance`、`POST /api/runs/recover`、`POST /api/evidence/command-result`、`POST /api/evidence/file-artifact`、首批界面、Design Studio、Package Publish 表单、Package Install 表单、Start Run 表单、Run Actions 表单、Submit Evidence 表单、Submit File Evidence 表单、Evidence Browser 和 Recovery Center。
- `scripts/workbench-server.mjs`：新增 Workbench 启动脚本。
- `test/workbench.test.mjs`：新增 Workbench snapshot、server、Design Studio、change workspace 安全边界、Design Studio 产物贯穿 Instance/Run/Evidence gate、package publish API、package publish 失败原子性、package install API、run start API、run validate API、command evidence API、file artifact evidence API、Recovery Center、Evidence Browser 和 package script 测试。

## 4. 已落地代码入口

Runtime：

- `src/runtime/assembler.mjs`
- `src/runtime/kernel.mjs`
- `src/runtime/events.mjs`
- `src/runtime/evidence.mjs`
- `src/runtime/checkpoint.mjs`
- `src/runtime/policy.mjs`
- `src/runtime/state.mjs`
- `src/runtime/validation.mjs`

Adapter 与宿主集成：

- `src/adapter/codeagentcli.mjs`
- `adapters/codeagentcli.manifest.json`
- `.cac-plugin/plugin.json`
- `commands/harness.md`
- `hooks/hooks.json`
- `scripts/hook-bridge.mjs`

CLI：

- `scripts/harness-next.mjs`

测试：

- `test/assembler.test.mjs`
- `test/stage-transition.test.mjs`
- `test/kernel.test.mjs`
- `test/events.test.mjs`
- `test/validation.test.mjs`
- `test/codeagentcli.test.mjs`
- `test/hash.test.mjs`
- `test/package-registry.test.mjs`

## 5. 当前可用命令

Harness_Next 本地 CLI：

```powershell
node scripts/harness-next.mjs init --root <repo>
node scripts/harness-next.mjs compile --root <repo> --spec-file <harness.spec.json>
node scripts/harness-next.mjs package publish --root <repo> --package-lock <package.lock.json> --channel latest --source workbench
node scripts/harness-next.mjs package resolve --root <repo> --package-id <package-id> --version latest --scope project --allow-deprecated
node scripts/harness-next.mjs package list --root <repo>
node scripts/harness-next.mjs package deprecate --root <repo> --package-id <package-id> --version <version> --reason <reason>
node scripts/harness-next.mjs package rollback --root <repo> --package-id <package-id> --version <version> --channel latest --reason <reason>
node scripts/harness-next.mjs package pin --root <repo> --package-id <package-id> --version <version> --scope project --reason <reason>
node scripts/harness-next.mjs package unpin --root <repo> --package-id <package-id> --scope project
node scripts/harness-next.mjs package check-compatibility --root <repo> --package-id <package-id> --version latest --runtime-schema-version 1
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --scope project --runtime-schema-version 1 --request <text>
node scripts/harness-next.mjs instance create --root <repo> --package-lock <package.lock.json> --request <text>
node scripts/harness-next.mjs run start --root <repo> --request <text> --package-lock <package.lock.json> --instance-lock <instance.lock.json>
node scripts/harness-next.mjs evidence file-artifact --root <repo> --run-id latest --subject design.md --path <repo>\design.md
node scripts/harness-next.mjs run status --root <repo> --run-id latest
node scripts/harness-next.mjs run validate --root <repo> --run-id latest
node scripts/harness-next.mjs run advance --root <repo> --run-id latest
node scripts/harness-next.mjs run recover --root <repo> --run-id latest
node scripts/harness-next.mjs run recover --root <repo> --run-id latest --execute
node scripts/harness-next.mjs evidence command-result --root <repo> --run-id latest --subject "npm test" --exit-code 0
node scripts/harness-next.mjs evidence command-result --root <repo> --run-id latest --subject "mvn test" --exit-code 0 --stdout-file stdout.log --stderr-file stderr.log
node scripts/harness-next.mjs evidence list --root <repo> --run-id latest
node scripts/harness-next.mjs trace attach --root <repo> --run-id latest --uri <trace-uri>
node scripts/harness-next.mjs trace import --root <repo> --run-id latest --provider ccrt --path <trace.jsonl> --label <label>
npm run workbench -- --root <repo> --host 127.0.0.1 --port 4788
```

本机 CodeAgentCLI：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

已确认本机路径：

```text
C:\Program Files\CodeAgentCLI\codeagentcli.exe
```

注意：本机命令使用 `codeagentcli`，不是 `cac`。

## 6. 当前验证结果

自动化测试：

```text
npm test
tests 95
pass 95
fail 0
```

CodeAgentCLI 插件 manifest 校验：

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

真实外部目录 E2E：

```text
root: D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933
command: codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness-next:harness run start --root . --request 'external isolated codeagentcli verification'"
exit: 0
cost: 0.051502 USD
run_id: run-2026-06-13T11-09-43-300Z
```

外部 E2E 文件事实：

```text
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\.harness\latest-run.json
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\.harness\runs\run-2026-06-13T11-09-43-300Z\events.jsonl
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\debug.log
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933\codeagentcli-output.json
```

外部 E2E validation：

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

这个 validation fail 是预期结果：外部空项目只启动 run，没有提供 `npm test` command evidence；关键链路 `event_chain` 和 `projection` 均为 pass。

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

MOCO dogfood：

```text
root: D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow
run_id: moco-dogfood-stage-flow
events: 19
evidence: 2
checkpoints: 2
status: completed
validation: pass
```

MOCO artifact evidence dogfood：

```text
root: D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow
run_id: moco-dogfood-artifact-evidence
status: completed
validation: pass
file_artifact snapshot: artifacts/ev-c6381c4a735461f1/design.md
```

Workbench Evidence Browser 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-evidence-browser-20260613-215337
url: http://127.0.0.1:4790/
run_id: run-browser-evidence
subject: npm test
validation_status: valid
evidence_count_visible: true
console_errors: []
```

Workbench Package Publish 与 File Artifact Evidence 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-publish-file-evidence-20260613-221543
url: http://127.0.0.1:4791/
package_id: browser-publish-file
registry_package_lock_path: .harness/registry/packages/browser-publish-file/locks/1.0.0-cd0d28da7b01c3c0ff4ccf36a64be0ea9df1476184d065b873375e42c60fe0e0.package.lock.json
run_id: run-browser-file
evidence_id: ev-32284bd7f2abd2a3
validation: pass
advance: advanced
current_stage: implementation
console_errors: []
```

Workbench Recovery Center 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-recovery-center-20260613-222544
url: http://127.0.0.1:4792/
run_id: run-browser-recovery
validation: fail
recovery_id: recovery-run-browser-recovery
execution_id: rex-02cfcfaafaa6b1b3
execution_status: blocked
failure_code: missing_required_evidence
console_errors: []
```

Workbench Design Studio 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-design-studio-20260613-224221
url: http://127.0.0.1:4793/
change_id: us-browser-design-studio
package_id: browser-design-studio-flow
package_hash: 2da460c572334b39c1bc8feded5cf198762bcdb0187493a341afc641752440ce
instance_id: inst-2ccaa4d81556
run_id: run-browser-design-studio
design_evidence_id: ev-6974ec72161a1212
test_evidence_id: ev-74ac5536cd53e03d
design_validation: pass
design_advance_to: implementation
implementation_validation: pass
implementation_advance_to: validation
current_stage: validation
evidence_count: 2
console_errors: []
```

## 7. 已关闭的真实问题

1. CodeAgentCLI manifest 不接受 Harness 内部 `capabilities` 字段。
   处理：移入 `adapters/codeagentcli.manifest.json`。

2. hook command 在真实宿主中找不到插件根目录。
   处理：兼容 `${CODEAGENT3_PLUGIN_ROOT}`、`${CLAUDE_PLUGIN_ROOT}`、`$env:CODEAGENT3_PLUGIN_ROOT`、`$env:CLAUDE_PLUGIN_ROOT`。

3. slash command 中 `${CODEAGENT3_PLUGIN_ROOT}` 在本机 build 中没有稳定替换。
   处理：`commands/harness.md` 改为双变量解析和环境回退。

4. hook append 后 `state.json` 未刷新，导致 validation 出现 `state_projection_hash_mismatch`。
   处理：`scripts/hook-bridge.mjs` 在 append host event 后同步刷新状态投影。

5. `compilePackage` 只能生成硬编码 `implementation` 单阶段 package。
   处理：新增 `src/runtime/assembler.mjs`，将多阶段 Spec 编译为 `runtime_plan`、`stage_contracts`、`capability_plan`、`evidence_contract` 等产品协议对象。

6. Windows 工具写出的 UTF-8 BOM Spec 文件会导致 `JSON.parse` 失败。
   处理：`compile --spec-file` 读取后剥离 BOM。

7. `run start` CLI 忽略 `--package-lock`，真实命令会退回默认 package。
   处理：新增 `--instance-lock`，并把两类 lock 显式传入 `startRun`。

8. validation 曾按全包 gate 判断，容易在多阶段流程里提前校验未来阶段。
   处理：优先按当前 `stage_contracts[current_stage].gates` 选择 gate。

9. Runtime 没有 stage advance 能力，真实项目只能停留在首阶段。
   处理：新增 `advanceRun` 和 CLI `run advance`。

10. Runtime 没有 `file_artifact` evidence 入口，design gate 无法机器验证。
    处理：新增 `recordFileArtifactEvidence` 和 CLI `evidence file-artifact`。

11. 真实命令输出不适合塞进 `--stdout` / `--stderr` 参数。
    处理：新增 `--stdout-file` 与 `--stderr-file`。

12. `file_artifact` evidence 只记录原文件路径，不能抵抗原文件漂移。
    处理：记录时复制 run 内 artifact snapshot，并在 validation 中校验 artifact hash。

13. PackageLock 中的 `policy_bundle` 未进入 runtime command evidence 链路。
    处理：`recordCommandEvidence` 使用 package policy；`deny` / `unsupported_block` 只写阻断事实，不写命令完成和 evidence。

14. `require_approval` 策略只能阻断，不能形成结构化审批事实。
    处理：新增 approval request / decision 文件和事件；CLI 支持 `approval decide`；批准后命令证据可继续写入。

15. `command.completed` 引用的 `approval_id` 未被 validation 独立校验。
    处理：validation 新增 approval 文件存在性、JSON 有效性和 approved 状态校验。

16. `advanceRun` 对同一阶段多条 transition 只选择第一条，无法表达成品流程中的分支转移语义。
    处理：新增 transition condition evaluator；支持 evidence / gate / validation 条件；无匹配条件时阻断并留下 `transition.blocked` 事实。

17. recovery 只能生成 plan，不能把补证据后的恢复过程执行成事实链。
    处理：新增 `executeRecovery` 和 CLI `run recover --execute`；执行后会重新 validation，写入 recovery execution 文件、`recovery.started`、`recovery.executed` 和 `run.recovered`。

18. trace 只能 attach 外部引用，不能把 ccrt / LLM Router 运行数据导入 run。
    处理：新增 `importTraceFile` 和 CLI `trace import`；支持 ccrt JSON / JSONL / export object；默认 hash-only，不保存 raw prompt / raw response。

19. Package 编译后没有 Registry 发布和解析语义，无法表达可复用、可追溯、不可覆盖的成品 Package。
    处理：新增本地 Package Registry；支持 publish / resolve / list；生成 version record 和 latest channel；拒绝同版本不同 hash 覆盖。

20. Package Registry 缺少治理动作，latest 可以被重新 publish 暗中回拨，resolve 也没有校验 PackageLock 漂移。
    处理：新增 deprecate / rollback / pin / unpin / compatibility check；deprecated 默认不可解析；rollback 只能显式移动 channel；publish 不能暗中回拨 channel；resolve 会重新校验 PackageLock。

21. Registry 解析结果无法直接安装为 Instance，Workbench 后续只能绕过 Registry 传 package lock path。
    处理：新增 `package install` 和 `installPackage`；安装前执行兼容性检查；InstanceLock 记录 `registry_ref` 和 `compatibility`；`run start --instance-lock` 可从 InstanceLock 找回冻结 PackageLock。

22. Workbench UI 完全缺失，用户只能通过 CLI、JSON 和 Markdown 观察系统。
    处理：新增 Workbench snapshot model、本地 HTTP server、`/api/snapshot`、首批只读界面和浏览器验证；当前可查看 Package Registry、Instances、Runs、Latest Run。

23. Workbench 首批界面只能看状态，不能触发 Runtime 写入动作。
    处理：新增 `POST /api/packages/install` 和 Package Install 表单；提交后调用 `installPackage`，写入 InstanceLock，并刷新 snapshot；已通过浏览器操作验证。

24. Workbench 还不能从已安装 Instance 启动 Runtime Run。
    处理：新增 `POST /api/runs/start` 和 Start Run 表单；server 根据 `instance_id` 定位 InstanceLock 并调用 `startRun`；启动后刷新 snapshot，Runs 面板显示新 run。

25. Workbench Run Console 只能启动 run，不能驱动 validate / advance / recover。
    处理：新增 `POST /api/runs/validate`、`POST /api/runs/advance`、`POST /api/runs/recover` 和 Run Actions 表单；validate 后 snapshot 会刷新 blocked 状态。

26. Workbench 不能提交 command evidence，也无法从界面观察 run 证据。
    处理：新增 `POST /api/evidence/command-result`、Submit Evidence 表单、snapshot evidence 聚合、run evidence count 和 Evidence Browser；提交成功后刷新 snapshot。

27. Workbench 只能消费 Registry，不能从 Spec 产生 Package。
    处理：新增 `POST /api/packages/publish` 和 Package Publish 表单；提交 Spec JSON 后调用 `compilePackage` 与 `publishPackage`，生成 PackageLock、Registry version record、channel record，并刷新 snapshot。

28. Package Registry 发布失败可能污染已发布版本指向的源 PackageLock。
    处理：`publishPackage` 生成 Registry-owned PackageLock；version record 和 channel record 指向 Registry-owned copy，source path 只作为来源事实保存；源 PackageLock 后续漂移不会污染 resolve。

29. Workbench 不能提交文件产物证据，design / spec / report 等生命周期产物无法从 UI 进入 gate。
    处理：新增 `POST /api/evidence/file-artifact` 和 Submit File Evidence 表单；Workbench 限制 artifact path 位于 workspace 内，Runtime 负责 artifact snapshot、content hash、evidence record、validation 和 advance。

30. Workbench 只有 recover 操作按钮，缺少独立的恢复事实观察面板。
    处理：snapshot 新增 `recovery[]` 聚合，读取 `recovery/plan.json` 与 `recovery/executions/*.json`；Workbench 新增 Recovery Center 展示 run、failure code、next actions、execution status 和 validation status。

31. Workbench 缺少从工程意图生成变更工作区和 Package Spec 的入口，主链路前段仍依赖手写 JSON。
    处理：新增 Design Studio、`POST /api/changes/create`、`.harness/changes/{change_id}/`、`package.spec.json` 和 `POST /api/changes/publish`，并验证其产物可进入 Instance、Run、Evidence gate 与阶段推进。

32. change workspace 缺少安全边界，`archive` 保留目录可能被误写，重复创建也可能覆盖已有设计文件。
    处理：`archive` 作为 reserved change id 拒绝；已存在 change workspace 拒绝重复创建并保留已有文件事实。

## 8. 下一批交付优先级

1. CodeAgentCLI + ccrt MOCO Dogfood：让真实宿主和 trace provider 参与 MOCO run。
2. 协议产品化：冻结 Spec、PackageLock、InstanceLock、Event、Evidence、Adapter Manifest schema。
3. Assembler 深化：补齐 manifest、template/rule/policy resolution、adapter manifest coverage、input/output/artifact 数据流校验。
4. Recovery 深化：从补证据后 rerun validation 扩展到 checkpoint replay、artifact rollback 和审批保护。
5. ccrt Trace Adapter 深化：从 JSON/JSONL 导入扩展到 SQLite / REST API session 拉取，并接入真实 MOCO dogfood。
6. Workbench UI：从首批读写界面深化到可视化 stage graph 编辑、Evidence 详情页、Recovery Center replay / rollback 操作、Evolution Inbox。
7. Package Registry 深化：建设签名、依赖兼容、promote、多级 scope 解析和 install event ledger。

## 9. 阅读顺序

当前建议按这个顺序阅读：

1. `docs/PROGRESS.md`
2. `docs/trace/2026-06-13-codeagentcli-e2e.md`
3. `docs/trace/2026-06-13-assembler-spec-package.md`
4. `docs/trace/2026-06-13-moco-dogfood-stage-flow.md`
5. `docs/trace/2026-06-13-policy-runtime-enforcement.md`
6. `docs/trace/2026-06-13-approval-broker.md`
7. `docs/trace/2026-06-13-transition-condition-runtime.md`
8. `docs/trace/2026-06-13-recovery-executor.md`
9. `docs/trace/2026-06-13-ccrt-trace-import.md`
10. `docs/trace/2026-06-13-package-registry.md`
11. `docs/trace/2026-06-13-package-registry-governance.md`
12. `docs/trace/2026-06-13-package-registry-install.md`
13. `docs/trace/2026-06-13-workbench-first-surface.md`
14. `docs/trace/2026-06-13-workbench-design-studio.md`
15. `docs/trace/2026-06-13-workbench-package-install.md`
16. `docs/trace/2026-06-13-workbench-run-start.md`
17. `docs/trace/2026-06-13-workbench-run-actions.md`
18. `docs/trace/2026-06-13-workbench-evidence.md`
19. `docs/trace/2026-06-13-workbench-package-publish.md`
20. `docs/trace/2026-06-13-workbench-file-artifact-evidence.md`
21. `docs/trace/2026-06-13-workbench-recovery-center.md`
22. `docs/design/harness-next-product-architecture.md`
23. `docs/implementation/harness-next-delivery-plan.md`
24. `docs/implementation/codeagentcli-first-runtime-slice-contract.md`
25. `docs/context/project-memory.md`
26. `.harness/runs/dev-20260613/artifacts/validation.md`
27. `.harness/runs/dev-20260613/reports/validation.json`
28. `.harness/runs/dev-20260613/events.jsonl`

## 10. 当前主要风险

- MOCO 首批 dogfood 已通过 Harness CLI 完成，但尚未接入真实 CodeAgentCLI + ccrt trace provider session。
- 当前 Runtime 是本地文件系统实现，属于 tamper-evident，不是 tamper-proof。
- 当前 policy 仍是基础 allow / unsupported decision，不是完整组织级策略引擎。
- 当前 recovery 已有补证据后 rerun validation 执行器，但还没有 checkpoint replay / artifact rollback。
- 当前 trace 已支持 ccrt JSON/JSONL 导入，但尚未直接读取 ccrt SQLite / REST API。
- 当前 package / instance schema 尚未冻结，Assembler 还缺 manifest、签名、template/rule/policy resolution。
- 当前 Workbench 是首批读写界面；Design Studio 已能生成 change workspace 和 Package Spec，但尚缺可视化 stage graph 编辑、Evidence 详情页、Recovery Center replay / rollback 操作、Evolution Inbox。
- Package Registry 仍缺签名、依赖兼容、promote、多级 scope 解析和 install event ledger。
