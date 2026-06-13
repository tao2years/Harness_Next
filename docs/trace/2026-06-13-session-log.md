# Harness_Next 会话溯源记录

日期：2026-06-13

## 1. 工作范围

本轮工作围绕 Harness_Next 成品系统设计展开，覆盖：

- 原始需求材料整理。
- 本地参考材料检查。
- CodeAgentCLI、ccrt、旧 Harness、MOCO 的集成边界分析。
- 开源方案调研。
- 多 agent 对抗审视。
- 成品系统主设计沉淀。
- `.harness/` 工作区入口与规则更新。

## 2. 当前主入口

- `docs/INDEX.md`
- `docs/design/harness-next-product-architecture.md`
- `docs/implementation/harness-next-delivery-plan.md`
- `docs/implementation/codeagentcli-first-runtime-slice-contract.md`
- `docs/review/2026-06-13-complete-system-design-adversarial-review.md`
- `docs/context/project-memory.md`

## 3. 关键结论

- Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。
- 主链路为 `Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution`。
- Workbench 负责意图建模，不是运行事实源。
- Assembler 负责确定性编译，不执行任务。
- Package 与 Instance 进入 Runtime 前必须锁定。
- Event Ledger 是 Run 事实权威。
- Evidence 是 gate 判定依据。
- Trace 是 observability。
- Evolution 必须经审查后提升规则、模板、包或策略。

## 4. 本地路径

- 原始需求材料：`C:\Users\taos\.codex\attachments\cd98324c-487e-46d1-834f-ab5ba95ab9ef\pasted-text.txt`
- 旧 Harness plugin：`D:\harness_repos\Harness_Next\ref_material\harness`
- CodeAgentCLI：`D:\harness_repos\Harness_Next\ref_material\CodeAgent`
- LLM Router / ccrt：`D:\harness_repos\Harness_Next\ref_material\llm_router`
- MOCO：`D:\harness_repos\Harness_Next\ref_material\MOCO`

## 5. 集成命令

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

```powershell
$env:CCRT_TARGET="codeagentcli"
ccrt --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next
```

## 6. 文档状态

旧阶段化文档已从主阅读路径移出。当前主设计直接定义成品系统。

## 7. CodeAgentCLI 真实宿主验证

已完成本机 `codeagentcli` 真实宿主首批 E2E 验证。

关键修复：

- CodeAgentCLI manifest 不接受 Harness 内部 `capabilities` 字段，已移入 `adapters/codeagentcli.manifest.json`。
- hook command 兼容 `${CODEAGENT3_PLUGIN_ROOT}`、`${CLAUDE_PLUGIN_ROOT}` 和两类环境变量回退。
- slash command 入口兼容新旧插件根变量，避免 Git Bash 将空插件根解析到安装目录。
- hook bridge append host event 后同步刷新 `state.json`。

验证记录：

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

真实外部目录：

```text
D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933
```

真实外部 E2E 结果：

```json
{
  "status": "fail",
  "event_chain": "pass",
  "gates": "fail",
  "projection": "pass"
}
```

说明：该 fail 是预期结果，因为外部空项目尚未提供 `npm test` command evidence。

详细记录：

```text
docs/trace/2026-06-13-codeagentcli-e2e.md
```

## 8. Spec -> Package Assembler 第一轮产品化

本轮继续推进成品主链路中的 Assembler：

```text
Design / Spec -> Assembler -> PackageLock -> InstanceLock -> Runtime Run -> Evidence Validation
```

新增能力：

- `src/runtime/assembler.mjs`：将结构化 Spec 编译为 PackageLock。
- `test/assembler.test.mjs`：以 TDD 固化 Assembler 行为。
- CLI `compile --spec-file`：从 JSON Spec 文件编译 package，兼容 Windows UTF-8 BOM。
- CLI `run start --package-lock --instance-lock`：使用显式 lock 启动 run。
- Runtime `startRun`：从 `runtime_plan.entry_stage` 进入首个 stage。
- Runtime `validateRunById`：按当前 `stage_contracts[current_stage].gates` 执行 gate validation。

本轮 subagent 审查：

- 协议完整性审查：指出当前 Assembler 仍缺独立 manifest、template/rule/policy resolution、adapter manifest coverage、input/output/artifact 数据流校验。
- 运行时风险审查：指出 package id/version 路径安全、`evidence_contract.gates` 兼容、CLI lock 参数、Windows BOM 和当前 stage gate 的风险。

已采纳修复：

- package id / version 拒绝路径穿越。
- `validateRunById` 优先使用 `evidence_contract.gates`。
- validation 只校验当前 stage contract 的 gate。
- `run start` CLI 传入 package / instance lock。
- `compile --spec-file` 支持 UTF-8 BOM。

验证记录：

```text
npm test
tests 52
pass 52
fail 0
```

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

真实 CLI 验证目录：

```text
D:\harness_repos\Harness_Next\.tmp\assembler-run-verify
```

验证结论：

- CLI 使用 `brownfield-refactor` package。
- run 从 `design` entry stage 启动。
- validation 只报告当前 `design-reviewed` gate 缺证据。
- event chain 与 projection 均通过。

详细记录：

```text
docs/trace/2026-06-13-assembler-spec-package.md
```

## 9. Stage Transition 与 MOCO Dogfood

本轮继续补齐多阶段 Runtime 能力，并在 MOCO 副本上完成首批真实 dogfood。

新增能力：

- `recordFileArtifactEvidence`：记录 `file_artifact` evidence。
- `advanceRun`：当前 stage gate 通过后推进到下一 stage；无下一 stage 时完成 run。
- CLI `evidence file-artifact`。
- CLI `run advance`。
- CLI `evidence command-result --stdout-file --stderr-file`。

TDD 覆盖：

- 文件证据满足 design gate 后推进到 implementation。
- 当前 stage 缺证据时 advance 阻断。
- CLI 记录文件证据并推进 run。
- CLI 从 stdout/stderr 日志文件记录 command evidence。

自动化验证：

```text
npm test
tests 59
pass 59
fail 0
```

MOCO dogfood 副本：

```text
D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow
```

MOCO run：

```text
run_id: moco-dogfood-stage-flow
status: completed
events: 19
evidence: 2
checkpoints: 2
validation: pass
```

Artifact snapshot 复验：

```text
run_id: moco-dogfood-artifact-evidence
status: completed
validation: pass
file_artifact snapshot: artifacts/ev-c6381c4a735461f1/design.md
```

## 10. Package Policy Runtime Enforcement

本轮把 PackageLock 的 `policy_bundle` 接入 Runtime command evidence 链路。

新增行为：

- `recordCommandEvidence` 读取当前 run 的 `package.lock.json`。
- `policy.evaluated` 使用 `packageLock.policy_bundle.rules`。
- `deny` / `unsupported_block` 会写入：
  - `action.blocked`
  - `run.blocked`
- 被策略阻断时不会写入：
  - `command.completed`
  - `evidence.created`

TDD 覆盖：

- package policy `deny` 会阻断 command evidence。
- package policy 缺少 `bash_command` 覆盖会返回 `unsupported_block`。
- 默认 allow 行为仍保持可用。

CLI 验证：

```json
{
  "status": "blocked",
  "run_id": "run-policy-deny",
  "policy": {
    "effect": "deny",
    "enforceability": "enforced",
    "reason": "cli_policy_deny_verification"
  }
}
```

验证记录：

```text
npm test
tests 61
pass 61
fail 0
```

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

详细记录：

```text
docs/trace/2026-06-13-policy-runtime-enforcement.md
```

## 11. Approval Broker 首批结构化链路

本轮补齐 `require_approval` 策略的审批闭环。

新增能力：

- `recordApprovalDecision` Runtime API。
- `approval.requested` event。
- `approval.decided` event。
- `.harness/runs/{run-id}/approvals/{approval-id}.json` 审批文件。
- CLI `approval decide`。
- 批准后再次记录 command evidence，可生成 `command.completed` 和 `evidence.created`。

TDD 覆盖：

- 首次 `require_approval` command evidence 返回 `approval_required`。
- 未批准前不写 `command.completed` 和 `evidence.created`。
- 批准后 command evidence 绑定 `approval_id` 并通过 validation。
- CLI `approval decide` 能写入结构化审批决定。
- validation 会发现 approval 文件损坏或状态漂移。

CLI 验证：

```text
run start
-> evidence command-result
-> approval_required
-> approval decide approve
-> evidence command-result
-> validation pass
```

验证记录：

```text
npm test
tests 66
pass 66
fail 0
```

```text
codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

详细记录：

```text
docs/trace/2026-06-13-approval-broker.md
```

最终 validation：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

详细记录：

```text
docs/trace/2026-06-13-moco-dogfood-stage-flow.md
```

## 12. Transition Condition Runtime

本轮补齐 Runtime Kernel 的阶段转移条件语义。

新增行为：

- `advanceRun` 不再简单选择当前阶段第一条 outgoing transition。
- Runtime 会读取 `runtime_plan.transitions[].condition`。
- 支持 `always`、`validation.pass`、`gate-id.pass`。
- 支持结构化 evidence condition。
- 支持 `all` / `any` / `not` 组合条件。
- 当前阶段存在 outgoing transition 但没有任何条件匹配时，写入 `transition.blocked` 和 `run.blocked`，不再误判为 run completed。

TDD 覆盖：

- evidence condition 匹配第二条 transition 时，Runtime 会进入正确目标阶段。
- 当前阶段 gate 已通过但没有 transition condition 匹配时，Runtime 会阻断并保持当前阶段。
- 原有单路径 stage advance、CLI `run advance`、file artifact evidence 行为保持可用。

验证记录：

```text
node --test test/stage-transition.test.mjs
tests 8
pass 8
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-transition-condition-runtime.md
```

## 13. Recovery Executor

本轮补齐 Recovery plan 的首批机器执行闭环。

新增行为：

- `executeRecovery` Runtime API。
- CLI `run recover --execute`。
- `recovery.started` event。
- `recovery.executed` event。
- validation pass 后的 `run.recovered` event。
- `.harness/runs/{run-id}/recovery/executions/{execution-id}.json`。

执行语义：

```text
recovery plan
-> recovery.started
-> collect_required_evidence 观测
-> rerun_validation
-> recovery execution 文件
-> recovery.executed
-> run.recovered
```

TDD 覆盖：

- 缺证据时 validation blocked。
- `run recover` 生成 plan。
- 补齐 command evidence 后，`run recover --execute` 重新 validation。
- validation pass 后写入恢复事件和 execution 文件。

验证记录：

```text
node --test test/kernel.test.mjs
tests 20
pass 20
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-recovery-executor.md
```

## 14. ccrt Trace Import

本轮补齐 Trace Plane 的首批导入能力。

新增行为：

- `importTraceFile` Runtime API。
- CLI `trace import`。
- 支持 JSON、JSONL、`{ traces: [...] }`、`{ records: [...] }`。
- 导入后生成 `.harness/runs/{run-id}/traces/{trace-id}.json`。
- 导入后写入 `trace.imported` event。
- 默认不保存 raw prompt / raw response。
- raw request / response 只保存 hash。

数据边界：

- ccrt 是 Trace Provider，不是 Runtime truth。
- Trace 不能替代 Evidence gate。
- 本轮不引入 SQLite 原生依赖。
- 直接读取 ccrt SQLite / REST API 留作后续深化。

TDD 覆盖：

- ccrt JSONL 导入。
- provider / label / source hash / stats 写入。
- session、agent、protocol、model、request path、response status、tokens 归一化。
- raw body 不进入 trace bundle。
- `trace.imported` 事件写入。

验证记录：

```text
node --test test/trace-import.test.mjs
tests 1
pass 1
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-ccrt-trace-import.md
```

## 15. Package Registry

本轮补齐 Package Registry 的首批本地能力。

新增行为：

- `publishPackage` Runtime API。
- `resolvePackage` Runtime API。
- `listPackages` Runtime API。
- CLI `package publish`。
- CLI `package resolve`。
- CLI `package list`。
- `.harness/registry/packages/{package-id}/versions/{version}.json`。
- `.harness/registry/packages/{package-id}/channels/latest.json`。

Registry 语义：

- PackageLock 发布后形成 version record。
- `latest` 是 channel 指针。
- 同一个 package id / version 不能被不同 package hash 覆盖。
- 当前 signature 状态为 `unsigned`。
- 当前 compatibility 只记录 schema version。

TDD 覆盖：

- 发布 package version。
- 解析 latest 到确定版本。
- 列出已发布 package。
- 拒绝同版本不同 package hash 覆盖。

验证记录：

```text
node --test test/package-registry.test.mjs
tests 2
pass 2
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-package-registry.md
```

## 16. Package Registry 治理深化

本轮补齐 Package Registry 的首批治理动作。

新增行为：

- `deprecatePackage` Runtime API。
- `rollbackPackage` Runtime API。
- `pinPackage` Runtime API。
- `unpinPackage` Runtime API。
- `checkPackageCompatibility` Runtime API。
- CLI `package deprecate`。
- CLI `package rollback`。
- CLI `package pin`。
- CLI `package unpin`。
- CLI `package check-compatibility`。
- `package resolve --scope`。
- `package resolve --allow-deprecated`。
- `.harness/registry/pins/{scope}/{package-id}.json`。

治理语义：

- deprecated 版本保留历史记录，但默认 resolve 拒绝。
- rollback 只移动 channel 指针，不改写 version record。
- rollback 不能指向 deprecated 版本。
- scope pin 优先于 channel latest。
- unpin 后回到当前 channel。
- publish 不能把已存在旧版本暗中重新指到 channel。
- resolve 会重新读取 PackageLock 并校验 hash、package id、version。

TDD 覆盖：

- deprecated 默认不可解析。
- rollback 成功和 rollback 到 deprecated 失败。
- scope pin/unpin。
- schema compatibility check。
- publish 暗中回拨 channel 拒绝。
- PackageLock 漂移拒绝。

验证记录：

```text
node --test test/package-registry.test.mjs
tests 8
pass 8
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-package-registry-governance.md
```

## 17. Package Registry 安装链路

本轮补齐 Registry -> Instance 的安装链路。

新增行为：

- `installPackage` Runtime API。
- CLI `package install`。
- InstanceLock 新增 `package_lock_path`。
- InstanceLock 新增 `registry_ref`。
- InstanceLock 新增 `compatibility`。
- `run start --instance-lock` 可从 InstanceLock 找回 PackageLock。

安装语义：

- 安装前先 resolve Registry package。
- 安装前执行 schema compatibility check。
- deprecated package 默认不能安装。
- InstanceLock 绑定 resolved package version 和 package hash。
- 已创建 Instance 不会被后续 Registry rollback / pin / deprecate 静默改变。

TDD 覆盖：

- `package install` 创建 registry-backed Instance。
- `run start --instance-lock` 使用安装时冻结的 package。
- incompatible package 安装拒绝。
- deprecated package 安装拒绝。

验证记录：

```text
node --test test/package-registry.test.mjs
tests 10
pass 10
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-package-registry-install.md
```

## 18. Workbench 首批只读界面

本轮补齐 Workbench 的第一条浏览器可用链路。

新增行为：

- `buildWorkbenchSnapshot`。
- `createWorkbenchServer`。
- `scripts/workbench-server.mjs`。
- `npm run workbench`。
- `/api/snapshot`。
- 浏览器首屏展示 packages / instances / runs / latest run。

Workbench 数据边界：

- 只读取 `.harness/` 事实。
- 不创建新的事实源。
- Package 数据来自 Registry。
- Instance 数据来自 InstanceLock。
- Run 数据来自 run.json、state.json、package.lock.json、instance.lock.json。

TDD 覆盖：

- Workbench snapshot 聚合 packages / instances / runs。
- Workbench server 提供 app shell 和 snapshot API。
- package script 暴露 Workbench server 命令。

验证记录：

```text
node --test test/workbench.test.mjs
tests 3
pass 3
fail 0
```

浏览器验证：

```text
url: http://127.0.0.1:4788/
title: Harness_Next Workbench
workspace: D:\harness_repos\Harness_Next
packages: 0
instances: 1
runs: 3
latest_run: dev-20260613
console_errors: []
```

完整记录：

```text
docs/trace/2026-06-13-workbench-first-surface.md
```

## 19. Workbench Package Install 操作

本轮把 Workbench 从只读状态推进到首批 Runtime 写入操作。

新增行为：

- `POST /api/packages/install`。
- Workbench `Install Package` 表单。
- 表单提交后调用 `installPackage`。
- 安装成功后刷新 `/api/snapshot`。
- Instances 面板显示新生成的 registry-backed Instance。

TDD 覆盖：

- Workbench server 通过 Runtime API 安装 package。
- app shell 包含 Install Package 表单和 `package_id` 输入。

验证记录：

```text
node --test test/workbench.test.mjs
tests 4
pass 4
fail 0
```

浏览器验证：

```text
url: http://127.0.0.1:4789/
package_id: refactor-standard
request: install from browser verification
result: Installed refactor-standard@1.0.0
instance_count: 1
console_errors: []
```

完整记录：

```text
docs/trace/2026-06-13-workbench-package-install.md
```

## 20. Workbench Run Start 操作

本轮补齐 Workbench Run Console 的首批写入链路。

新增行为：

- `POST /api/runs/start`。
- Workbench `Start Run` 表单。
- server 根据 `instance_id` 定位 InstanceLock。
- server 调用 Runtime `startRun`。
- 启动成功后刷新 `/api/snapshot`。
- Runs 面板展示新 run。

TDD 覆盖：

- app shell 包含 Start Run 表单和 `instance_id` 输入。
- Workbench server 可从已安装 Instance 启动 run。

验证记录：

```text
node --test test/workbench.test.mjs
tests 5
pass 5
fail 0
```

API 写入验证：

```json
{
  "status": 201,
  "run": "run-browser-start",
  "snapshotRunCount": 1,
  "latest": "run-browser-start"
}
```

浏览器渲染验证：

```json
{
  "hasStartRun": true,
  "runCount": "1",
  "latestRun": "run-browser-start",
  "runsText": "run-browser-startrunningimplementationrefactor-standard@1.0.0"
}
```

完整记录：

```text
docs/trace/2026-06-13-workbench-run-start.md
```

## 21. Workbench Run Actions 操作

本轮补齐 Workbench Run Console 的 validate / advance / recover 操作入口。

新增行为：

- `POST /api/runs/validate`。
- `POST /api/runs/advance`。
- `POST /api/runs/recover`。
- Workbench `Run Actions` 表单。
- 操作成功后刷新 `/api/snapshot`。

TDD 覆盖：

- app shell 包含 Run Actions 表单。
- Workbench server 可 validate run，并让 snapshot 中 run 状态变成 blocked。

验证记录：

```text
node --test test/workbench.test.mjs
tests 6
pass 6
fail 0
```

API validate 验证：

```json
{
  "validateStatus": 200,
  "reportStatus": "fail",
  "runStatus": "blocked",
  "blockedReason": "missing_required_evidence"
}
```

浏览器渲染验证：

```json
{
  "hasRunActions": true,
  "runCount": "1",
  "latestRun": "run-actions-browser",
  "runsText": "run-actions-browserblockedimplementationrefactor-standard@1.0.0"
}
```

完整记录：

```text
docs/trace/2026-06-13-workbench-run-actions.md
```

## 22. Workbench Evidence 提交与观察

本轮补齐 Workbench 对 Runtime Evidence Plane 的首批写入和观察能力。

新增行为：

- `POST /api/evidence/command-result`。
- Workbench `Submit Evidence` 表单。
- Workbench `Evidence Browser`。
- Snapshot 聚合 `evidence`。
- Runs 面板展示 `evidence_count`。

TDD 覆盖：

- app shell 包含 Submit Evidence 和 Evidence Browser。
- Workbench server 可记录 command evidence。
- Snapshot 中 run evidence count 和 evidence records 正确刷新。

验证记录：

```text
node --test test/workbench.test.mjs
tests 7
pass 7
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-workbench-evidence.md
```

## 23. Workbench Package Publish 与 Registry-owned PackageLock

本轮补齐 Workbench 从 Spec JSON 编译并发布 Registry Package 的链路。

新增行为：

- `POST /api/packages/publish`。
- Workbench `Publish Package` 表单。
- server 调用 `compilePackage`。
- server 调用 `publishPackage`。
- publish 成功后 snapshot 显示新 package。

协议加固：

- `publishPackage` 生成 Registry-owned PackageLock。
- version record 和 channel record 指向 Registry-owned copy。
- source path 只作为来源事实保存。
- 同版本异 hash 发布失败后，旧 package resolve 仍保持可用。

TDD 覆盖：

- Workbench 可从 Spec JSON 发布 package。
- 同版本异 hash 发布失败不会污染已发布版本。
- Registry resolve 使用 Registry-owned PackageLock。
- 源 PackageLock 漂移不会影响已发布版本。
- Registry-owned PackageLock 漂移会被 resolve 校验拦截。

验证记录：

```text
node --test test/workbench.test.mjs
tests 10
pass 10
fail 0
```

```text
node --test test/package-registry.test.mjs
tests 10
pass 10
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-workbench-package-publish.md
```

## 24. Workbench File Artifact Evidence

本轮补齐 Workbench 对文件产物证据的提交入口。

新增行为：

- `POST /api/evidence/file-artifact`。
- Workbench `Submit File Evidence` 表单。
- Workbench artifact path 限制在当前 workspace 内。
- Evidence Browser 展示 artifact refs。

Runtime 事实：

- `artifact.changed`。
- run 内 artifact snapshot。
- `file_artifact` evidence record。
- `evidence.created`。
- validation pass。
- stage advance。

TDD 覆盖：

- app shell 包含 Submit File Evidence 和 artifact path 输入。
- Workbench API 可记录 `file_artifact` evidence。
- 文件证据满足 design gate。
- `advance` 推进到 implementation。
- snapshot 中 `evidence_count`、`current_stage` 和 artifact refs 正确刷新。

验证记录：

```text
node --test test/workbench.test.mjs
tests 10
pass 10
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-workbench-file-artifact-evidence.md
```

## 25. Workbench Recovery Center

本轮补齐 Workbench 对 Recovery Plane 的首批独立观察面板。

新增行为：

- Workbench snapshot 新增 `recovery[]`。
- `src/workbench/model.mjs` 读取 `recovery/plan.json`。
- `src/workbench/model.mjs` 读取 `recovery/executions/*.json`。
- Workbench 新增 `Recovery Center` 面板。

Runtime 边界：

- recovery plan 仍由 `recoverRun` 生成。
- recovery execution 仍由 `executeRecovery` 生成。
- Workbench 只读取恢复事实，不直接写 recovery 文件。

TDD 覆盖：

- app shell 包含 Recovery Center。
- blocked run 执行 recover 后 snapshot 暴露 plan。
- recover execute 后 snapshot 暴露 execution。
- plan failure code、execution id、execution status 和 validation status 正确。

验证记录：

```text
node --test test/workbench.test.mjs
tests 11
pass 11
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-workbench-recovery-center.md
```

## 26. Workbench Design Studio

本轮补齐 Workbench 对主链路前段的首批产品入口。

新增行为：

- Workbench snapshot 新增 `changes[]`。
- Workbench 新增 `Design Studio` 面板。
- `POST /api/changes/create` 创建 `.harness/changes/{change_id}/`。
- change workspace 固定生成 `change.json`、`spec.md`、`design.md`、`test.md`、`proposal.md`、`tasks.md`、`package.spec.json`。
- `POST /api/changes/publish` 从 change workspace 编译并发布 Package。
- UI 操作文案使用 `Publish Change Package`。

安全边界：

- `archive` 是保留 change id，不能被创建为普通变更工作区。
- 已存在的 change workspace 不能重复创建覆盖。

TDD 覆盖：

- app shell 包含 Design Studio。
- create change API 写入所有约定文件。
- snapshot 暴露 `changes[]`。
- publish change API 生成 Registry package。
- Design Studio 产物可继续安装 Instance、启动 Run、提交 design file evidence、推进 implementation、提交 `npm test` command evidence，并推进 validation。

验证记录：

```text
node --test test/workbench.test.mjs
tests 15
pass 15
fail 0
```

浏览器验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-design-studio-20260613-224221
url: http://127.0.0.1:4793/
run_id: run-browser-design-studio
current_stage: validation
evidence_count: 2
console_errors: []
```

完整记录：

```text
docs/trace/2026-06-13-workbench-design-studio.md
```

## 27. Workbench Evolution Inbox

本轮补齐 Runtime 与 Workbench 对 `Lessons -> Evolution` 尾链的首批实现。

新增行为：

- Runtime 新增 `extractEvolutionCandidates`。
- Runtime 新增 `reviewEvolutionCandidate`。
- Runtime 新增 `promoteEvolutionCandidate`。
- `.harness/evo/candidates/` 保存 lesson candidate。
- `.harness/evo/reviewed/` 保存审核事实。
- `.harness/evo/promoted/` 保存晋升事实。
- `.harness/evo/patterns/` 和 `.harness/evo/pitfalls/` 保存晋升后的 markdown 沉淀。
- Workbench snapshot 新增 `evolution` 聚合。
- Workbench 新增 Evolution Inbox 面板。
- Workbench 新增 `/api/evolution/extract`、`/api/evolution/review`、`/api/evolution/promote`。

TDD 覆盖：

- completed run 提取 `pattern` candidate。
- blocked run 提取 `pitfall` candidate。
- candidate 审核前不能晋升。
- accepted candidate 可以晋升。
- Workbench API 可完成 extract / review / promote。
- snapshot 暴露 candidates、reviewed、promoted、patterns。

验证记录：

```text
node --test test\evolution.test.mjs
tests 2
pass 2
fail 0

node --test test\workbench.test.mjs
tests 16
pass 16
fail 0
```

浏览器验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-evolution-inbox-20260613-230644
url: http://127.0.0.1:4794/
run_id: run-browser-evolution
candidate_id: lc-9106cf01cc67594b
promotion_target: patterns
console_errors: []
```

完整记录：

```text
docs/trace/2026-06-13-workbench-evolution-inbox.md
```

## 28. ccrt Trace Provider Pull

本轮补齐 Trace Plane 对 ccrt / LLM Router provider 的首批直接拉取能力。

新增行为：

- 新增 `src/runtime/trace-provider.mjs`。
- Runtime 新增 `pullTraceProvider`。
- CLI 新增 `trace pull`。
- 支持 `--from sqlite` 从 ccrt `traces.db` 拉取。
- 支持 `--from rest` 从 ccrt REST API 拉取。
- 拉取后生成标准 trace bundle。
- 写入 `trace.pulled` event。
- 保持 hash-only 隐私策略，不保存 raw request body 或 raw response body。

TDD 覆盖：

- ccrt SQLite schema session 拉取。
- ccrt REST session list 和 trace detail 拉取。
- token 统计。
- source kind 记录。
- raw body 不落盘。
- `trace.pulled` event 写入。

RED 记录：

```text
node --test test\trace-provider.test.mjs
fail: Unknown argument: --from
```

GREEN 记录：

```text
node --test test\trace-provider.test.mjs
tests 2
pass 2
fail 0
```

完整记录：

```text
docs/trace/2026-06-13-ccrt-trace-provider.md
```

## 29. Workbench Trace Center

本轮把 ccrt Trace Provider Pull 接入 Workbench。

新增行为：

- Workbench snapshot 新增 `traces[]`。
- Run 摘要新增 `trace_count`。
- Workbench 新增 `POST /api/traces/pull`。
- 页面新增 `Trace Center` 面板。
- Trace Center 展示 trace bundle 摘要，不展示 raw prompt 或 raw response。

TDD 覆盖：

- app shell 包含 Trace Center。
- snapshot 默认包含空 `traces[]`。
- Workbench API 可以从 ccrt REST provider 拉取 session traces。
- snapshot 中保留 source、record count、token 统计。
- raw prompt 和 raw answer 不进入 snapshot。

验证记录：

```text
node --test test\workbench.test.mjs
tests 17
pass 17
fail 0
```

浏览器验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-trace-center-20260613-233215
url: http://127.0.0.1:4862/
trace_id: trace-60b2a0632cd3cb6c
source: ccrt_rest
records: 2
tokens: 15/6
console_errors: []
raw prompt in UI: false
raw response in UI: false
```

完整记录：

```text
docs/trace/2026-06-14-workbench-trace-center.md
```

## 30. Package Registry 签名、依赖与安装账本

本轮把 Package Registry 从基础版本管理推进到首批成品治理能力。

新增行为：

- Assembler 保留并校验 `dependencies[]`。
- Package version record 写入本地签名。
- resolve 时校验 registry record signature。
- install 时解析直接依赖。
- install 时把 resolved dependencies 写入 InstanceLock。
- install 时写入 `.harness/registry/events.jsonl`。

TDD 记录：

```text
node --test test\package-registry.test.mjs
RED:
fail: expected signature.status signed, got unsigned
fail: .harness\registry\events.jsonl not found

GREEN:
tests 11
pass 11
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-package-registry-signature-dependencies.md
```

## 31. Adapter Manifest Registry

本轮把 Adapter 从文档概念推进到 Assembler 可校验的 manifest registry。

新增行为：

- 新增 `src/runtime/adapter-registry.mjs`。
- `compilePackage` 加载 adapter manifest registry。
- Assembler 校验 capability binding 的 adapter 是否存在。
- Assembler 校验 capability binding 的 operation 是否被 adapter manifest 覆盖。
- binding 要求 `enforced` 时，adapter capability 也必须是 `enforced`。
- CodeAgentCLI manifest 更新为 `execute / agent_delegate / file_edit / mcp_call`。

TDD 记录：

```text
node --test test\assembler.test.mjs
RED:
fail: Missing expected rejection

GREEN:
tests 11
pass 11
fail 0
```

集成修复：

```text
node --test test\codeagentcli.test.mjs
tests 16
pass 16
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-adapter-manifest-registry.md
```
## 32. Workbench Adapter Registry

本轮把 Adapter Registry 从编译期校验推进到 Workbench 可审视入口。

新增行为：

- Workbench snapshot 新增 `adapters[]`。
- Workbench 页面新增 `Adapter Registry` 面板。
- 新增 `mcp`、`git`、`ci`、`human_approval` 四类 Adapter manifest。
- 当前 registry 覆盖 `codeagentcli`、`mcp`、`git`、`ci`、`human_approval` 五类 Adapter。

TDD 记录：

```text
node --test test\workbench.test.mjs
RED:
fail: app shell 缺少 Adapter Registry
fail: snapshot.adapters 缺少 ci / git / human_approval / mcp

GREEN:
tests 17
pass 17
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-workbench-adapter-registry.md
```

## 33. Runtime Adapter Invocation

本轮把 Adapter 从 manifest registry 推进到 Runtime 可执行事实链。

新增行为：

- Runtime 新增 `recordAdapterInvocation()`。
- CLI 新增 `adapter invoke`。
- Workbench 新增 `POST /api/adapters/invoke`。
- Workbench `Adapter Registry` 面板新增 `Invoke Adapter` 表单。
- Runtime 调用前校验 package capability binding 和 adapter manifest coverage。
- Runtime 写入 `adapter.invocation.requested` 和 `adapter.invocation.completed`。
- Runtime 生成 `adapter_result` evidence。
- Validation 审计 `adapter.invocation.completed` 上的 approval 引用。

TDD 记录：

```text
node --test test\kernel.test.mjs
RED:
fail: kernel.mjs 不导出 recordAdapterInvocation
fail: Unknown argument: invoke
fail: adapter invocation approval drift 未被 validation 发现

GREEN:
tests 24
pass 24
fail 0

node --test test\workbench.test.mjs
RED:
fail: Workbench 缺少 adapter invoke 表单和 API

GREEN:
tests 18
pass 18
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-runtime-adapter-invocation.md
```

## 34. Adapter Result 归一化

本轮把 `adapter_result` 从保存 Adapter 私有输出推进到统一结果契约。

新增行为：

- 新增 `src/runtime/adapter-result.mjs`。
- Runtime 创建 `adapter_result` evidence 前生成 `normalized_result`。
- Evidence payload 保存 `output_hash`，不保存原始 `output`。
- Evidence 校验改为读取 `payload.normalized_result.status`。
- Workbench adapter invoke 返回归一化结果，避免控制面依赖 Adapter 私有字段。
- 首批归一化覆盖 `git_commit`、`ci_check`、`mcp_call`、`human_decision`。

TDD 记录：

```text
node --test test\kernel.test.mjs test\workbench.test.mjs
红灯:
fail: normalized_result 未生成
fail: Workbench adapter invoke 返回仍依赖 payload.output

绿灯:
tests 42
pass 42
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-adapter-result-normalization.md
```

## 35. Git Adapter 真实执行器

本轮把 Adapter invocation 从“调用方提供结果”推进到“Runtime 真实执行 Adapter 并生成 evidence”。

新增行为：

- 新增 `src/runtime/adapter-executor.mjs`。
- CLI `adapter invoke` 新增 `--execute-adapter`。
- CLI `adapter invoke` 新增 `--input-json`。
- Runtime `recordAdapterInvocation()` 支持执行 Adapter 后再写 `adapter.invocation.completed` 和 `adapter_result`。
- 首批真实执行器覆盖 `git.commit`。
- `git.commit` evidence 中写入真实 `commit_sha` 和 `branch`。

TDD 记录：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a real git commit adapter"
红灯:
fail: Unknown argument: --execute-adapter

绿灯:
tests 25
pass 25
fail 0

node --test test\kernel.test.mjs
tests 25
pass 25
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-git-adapter-executor.md
```

## 36. Workbench Evidence / Trace 详情关联

本轮把 Workbench 从 evidence / trace 摘要展示推进到单个 Run 内的详情关联查询。

新增行为：

- `src/workbench/model.mjs` 新增 `buildEvidenceDetail()`。
- `src/workbench/model.mjs` 新增 `buildTraceDetail()`。
- `src/workbench/server.mjs` 新增 `GET /api/evidence/detail`。
- `src/workbench/server.mjs` 新增 `GET /api/traces/detail`。
- Workbench 页面新增 `Evidence Detail` 和 `Trace Detail` 入口。
- Evidence detail 返回 producer event、created event 和 related traces。
- Trace detail 返回 trace records 和 related events。
- 详情结果不暴露 raw prompt / raw response。

TDD 记录：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench exposes evidence and trace detail correlation for a run"
红灯:
fail: app shell 缺少 Evidence Detail

绿灯:
tests 19
pass 19
fail 0

node --test test\workbench.test.mjs
tests 19
pass 19
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-workbench-evidence-trace-detail.md
```

## 37. CI Adapter 真实执行器

本轮把 Adapter executor 从 Git operation 扩展到 CI 检查执行链路。

新增行为：

- `src/runtime/adapter-executor.mjs` 覆盖 `ci.run_check`。
- CLI `adapter invoke --execute-adapter --input-json <json>` 可以触发本地 CI 检查命令。
- CI executor 使用 `execFile` 执行 `input.command` 和 `input.args`。
- 执行输出包含 `check`、`conclusion`、`exit_code`、`duration_ms`、`stdout`、`stderr`。
- Runtime 继续通过 `adapter_result` evidence 保存归一化后的 `ci_check`。
- `adapter_result: ci check` gate 可以基于真实 CI 执行结果通过。

TDD 记录：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local ci run_check adapter"
红灯:
fail: expected valid, got invalid

绿灯:
tests 26
pass 26
fail 0

node --test test\kernel.test.mjs
tests 26
pass 26
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-ci-adapter-executor.md
```

## 38. MCP Adapter 真实执行器

本轮把 Adapter executor 从 Git / CI 执行链路扩展到 MCP tool 调用链路。

新增行为：

- `src/runtime/adapter-executor.mjs` 覆盖 `mcp.invoke`。
- CLI `adapter invoke --execute-adapter --input-json <json>` 可以触发本地 MCP tool 命令。
- MCP executor 使用 `execFile` 执行 `input.command` 和 `input.args`。
- 执行输出包含 `tool`、`exit_code`、`duration_ms`、`stdout`、`stderr`。
- `src/runtime/adapter-result.mjs` 为 `mcp_call` 归一化结果补充 `duration_ms`。
- Runtime 继续通过 `adapter_result` evidence 保存归一化后的 `mcp_call`。
- `adapter_result: mcp tool` gate 可以基于真实 MCP tool 执行结果通过。

TDD 记录：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local mcp invoke adapter"
红灯:
fail: expected valid, got invalid

绿灯:
tests 27
pass 27
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-mcp-adapter-executor.md
```

## 39. MCP Resource 真实执行器

本轮把 MCP resource 读取纳入 Runtime Adapter executor。

新增行为：

- `src/runtime/adapter-executor.mjs` 覆盖 `mcp.read_resource`。
- CLI `adapter invoke --execute-adapter --input-json <json>` 可以读取 Harness root 内本地资源。
- 资源读取输出包含 `resource`、`path`、`bytes`、`duration_ms`、`content`。
- `src/runtime/adapter-result.mjs` 为 `mcp_call` 归一化结果补充 `bytes`。
- Runtime 继续通过 `adapter_result` evidence 保存归一化后的 `mcp_call`。
- `adapter_result: mcp resource` gate 可以基于真实资源读取结果通过。
- 越界路径会生成 failed adapter result evidence，不读取 root 外文件。

TDD 记录：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a local mcp read_resource adapter"
红灯:
fail: expected valid, got invalid

绿灯:
tests 28
pass 28
fail 0

node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI blocks mcp read_resource paths outside the harness root"
边界验证:
tests 29
pass 29
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-mcp-resource-executor.md
```

## 40. Human Approval Adapter 真实执行器

本轮把人工决策接入 Runtime Adapter executor。

新增行为：

- `src/runtime/adapter-executor.mjs` 覆盖 `human_approval.record_decision`。
- CLI `adapter invoke --execute-adapter --input-json <json>` 可以记录结构化人工决策。
- 执行输出包含 `decision`、`approver`、`reason`、`scope`、`decided_at`。
- Runtime 继续通过 `adapter_result` evidence 保存归一化后的 `human_decision`。
- `adapter_result: human decision` gate 可以基于真实人工决策结果通过。
- 非法 decision 会生成 failed adapter result evidence。

TDD 记录：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a human approval record_decision adapter"
红灯:
fail: expected valid, got invalid

绿灯:
tests 30
pass 30
fail 0

node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI rejects invalid human approval decisions"
边界验证:
tests 31
pass 31
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-human-approval-adapter-executor.md
```

## 41. Human Approval Request 真实执行器

本轮把人工审批请求接入 Runtime Adapter executor。

新增行为：

- `src/runtime/adapter-executor.mjs` 覆盖 `human_approval.request_decision`。
- CLI `adapter invoke --execute-adapter --input-json <json>` 可以记录结构化人工审批请求。
- 执行输出包含 `decision = pending`、`approval_id`、`approver_group`、`request`、`scope`、`requested_at`。
- `src/runtime/adapter-result.mjs` 将 `approver_group` 归一化为 `approver` 引用，并保留 `approval_id` 引用。
- Runtime 继续通过 `adapter_result` evidence 保存归一化后的 `human_decision`。
- `adapter_result: approval request` gate 可以基于真实人工审批请求通过。
- 缺少审批责任方会生成 failed adapter result evidence。

TDD 记录：

```text
node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI can execute a human approval request_decision adapter"
红灯:
fail: expected valid, got invalid

绿灯:
tests 32
pass 32
fail 0

node --test test\kernel.test.mjs --test-name-pattern "adapter invoke CLI rejects human approval requests without an approver group"
边界验证:
tests 33
pass 33
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-human-approval-request-executor.md
```

## 42. Workbench Adapter 真实执行输入

本轮把 Workbench Adapter Registry 从手填结果推进到可触发真实 Runtime executor。

新增行为：

- `src/workbench/server.mjs` 的 `POST /api/adapters/invoke` 支持 `execute_adapter`。
- `src/workbench/server.mjs` 的 `POST /api/adapters/invoke` 支持 `input`。
- Adapter Registry 表单新增 `Execute Adapter` 复选框。
- Adapter Registry 表单新增 `Input JSON`。
- 表单提交时同时解析 `input_json` 和 `output_json`。
- 真实执行模式会把 Input JSON 传入 `recordAdapterInvocation()`。
- 手填结果模式继续保留。

TDD 记录：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench adapter registry can execute adapters with input json"
红灯:
fail: app shell 缺少 name="execute_adapter"

绿灯:
tests 20
pass 20
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-workbench-adapter-execute-input.md
```

## 43. Adapter 与 Trace Record 级关联

本轮把 Adapter invocation、`adapter_result` evidence 和 ccrt trace record 接入稳定 correlation 链路。

新增行为：

- Runtime 为 Adapter invocation 生成 `correlation_id`。
- `adapter.invocation.requested` 写入 `result.correlation`。
- `adapter.invocation.completed` 写入 `result.correlation`。
- `adapter_result` evidence 写入 `payload.correlation`。
- Trace import / pull 会提取 trace row 顶层、`metadata`、request body 或 response body 中的 correlation 字段。
- Workbench Evidence Detail 返回 `related_trace_records[]`。
- Workbench Trace Detail 返回 `related_evidence[]`。
- Workbench Trace Detail 会按 `correlation_id` 关联 Adapter invocation events。

TDD 记录：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench correlates adapter evidence with trace records by correlation id"
红灯:
TypeError: Cannot read properties of undefined (reading 'correlation_id')

绿灯:
tests 21
pass 21
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-adapter-trace-correlation.md
```

## 44. Package Registry 递归依赖图

本轮把 Package install 的依赖治理从直接依赖解析推进到递归依赖图。

新增行为：

- `installPackage()` 生成 `registry_ref.dependency_graph`。
- `instance.lock.json` 保存递归依赖图。
- `.harness/registry/events.jsonl` 的 `package.installed` 事件保存递归依赖图。
- `registry_ref.dependencies[]` 保留直接依赖，兼容现有读取方式。
- 依赖链回到当前解析路径时阻断安装。

TDD 记录：

```text
node --test test\package-registry.test.mjs --test-name-pattern "package install writes recursive dependency graph and rejects dependency cycles"
红灯:
TypeError: Cannot read properties of undefined (reading 'root')

绿灯:
tests 12
pass 12
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-package-registry-dependency-graph.md
```

## 45. Package Registry Promote 与多级 Scope Resolution

本轮把 Package Registry 治理从 rollback / pin 继续推进到显式 promote 和父级 scope pin 继承。

新增行为：

- `src/runtime/kernel.mjs` 新增 `promotePackage()`。
- CLI 新增 `package promote`。
- Promote 会校验目标版本存在、未 deprecated。
- Promote 会校验 source channel 指向目标版本。
- Promote 会写入 target channel。
- Promote 会写入 `package.promoted` registry event。
- `resolvePackage()` 支持多级 scope pin 继承。
- Resolve 返回 `scope_resolution_chain[]` 和命中的 `pin_scope`。

TDD 记录：

```text
node --test test\package-registry.test.mjs --test-name-pattern "package registry promotes|package registry resolves pins through parent scopes"
红灯:
Error: Unknown argument: --from-channel
Error: Invalid package pin scope: org/team/project

绿灯:
tests 14
pass 14
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-package-registry-promote-scope.md
```

## 46. Package Registry Dependency Graph Policy Validation

本轮把 Package install 的递归依赖图接入 root package policy。

新增行为：

- Registry version record 保存 root PackageLock 的 `policy_bundle`。
- `installPackage()` 在生成 `dependency_graph` 后执行 policy validation。
- `policy_bundle.dependency_graph.denied_packages[]` 可以阻断指定依赖包。
- `policy_bundle.dependency_graph.max_depth` 可以限制递归依赖深度。

TDD 记录：

```text
node --test test\package-registry.test.mjs --test-name-pattern "package install rejects dependencies denied by graph policy"
红灯:
AssertionError: Missing expected rejection

绿灯:
tests 15
pass 15
fail 0

node --test test\package-registry.test.mjs --test-name-pattern "package install rejects dependency graphs deeper than policy allows"
红灯:
AssertionError: Missing expected rejection

绿灯:
tests 16
pass 16
fail 0
```

完整记录：

```text
docs/trace/2026-06-14-package-registry-dependency-graph-policy.md
```

## 47. Recovery Checkpoint Replay 与 Artifact Rollback

本轮补齐 Recovery 控制面的 checkpoint replay 和 artifact snapshot restore。

新增 Runtime 行为：
- `recoverRun()` 从 validation failure 提取 `affected_artifacts`。
- `recoverRun()` 读取 checkpoint 文件并用事件前缀重建 state hash。
- recovery plan 新增 `checkpoint_replay.candidates[]`。
- `executeRecovery()` 执行 `replay_checkpoint_state` 并写入 `recovery.checkpoint_replayed`。
- `executeRecovery()` 执行 `restore_artifact_snapshots` 并写入 `recovery.artifacts_restored`。
- artifact restore 只在 source hash 匹配 evidence hash 时恢复 run 内 artifact snapshot。

新增 Workbench 行为：
- recovery snapshot 摘要透出 `checkpoint_replay`。
- recovery snapshot 摘要透出 `affected_artifacts`。

TDD 记录：
```text
node --test test\kernel.test.mjs --test-name-pattern "recover|recovery"
node --test test\stage-transition.test.mjs --test-name-pattern "executeRecovery restores drifted file artifact snapshots before revalidation"
node --test test\workbench.test.mjs --test-name-pattern "workbench snapshot exposes recovery plans and executions"
```

完整记录：
```text
docs/trace/2026-06-14-recovery-checkpoint-artifact-rollback.md
```

## 48. Workbench Stage Graph 与 Recovery 操作层

本轮把 Runtime 的 stage contract 与 Recovery action facts 带入 Workbench 页面层。

新增行为：
- `buildWorkbenchSnapshot()` 的 `runs[]` 新增 `stage_graph`。
- `stage_graph` 汇总 stage、transition、gate、checkpoint 和 recovery route。
- Workbench 页面新增 `Stage Graph` 面板。
- Recovery Center 展示 checkpoint replay、affected artifact 和 execution action。
- Workbench server 对 `/favicon.ico` 返回 204，浏览器验证不再出现无关 404。

TDD 记录：
```text
node --test test\workbench.test.mjs --test-name-pattern "workbench snapshot summarizes registry packages instances and runs from harness facts"
node --test test\workbench.test.mjs --test-name-pattern "workbench server serves the app shell and snapshot api"
node --test test\workbench.test.mjs
```

浏览器验证：
```json
{
  "title": "Harness_Next Workbench",
  "hasStageGraph": 1,
  "hasStageGraphsNode": 1,
  "hasRecoveryCenter": 1,
  "recoveryActions": "replay_checkpoint_state restore_artifact_snapshots",
  "bodyTextIncludesNoStageGraphRecorded": false,
  "consoleErrors": []
}
```

完整记录：
```text
docs/trace/2026-06-14-workbench-stage-graph-recovery-ops.md
```
