# Harness_Next 项目进度总览

最后更新：2026-06-14 00:12:00 +08:00
当前分支：`wt/runtime-kernel-dev`
当前状态：核心 Runtime、治理事实链、Workbench 主操作面、Evolution 尾链和 ccrt Trace Provider 已形成可运行产品主链；Workbench Trace Center 已完成代码、TDD 和浏览器验证，正在进入全量验证与 checkpoint。

## 1. 当前结论

Harness_Next 的产品定位已经稳定：

```text
Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。
```

核心链路已经按成品系统目标推进：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

当前代码已经跑通到：

```text
Design Studio / Design / Spec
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
-> Approval
-> Evidence
-> Checkpoint
-> Stage Advance
-> Conditioned Transition
-> Trace Ref
-> Trace Import
-> Trace Provider Pull
-> Validation
-> Recovery Plan
-> Recovery Execute
-> Lessons
-> Evolution
```

最重要的进展是：Harness_Next 已经不是单个 CLI 原型，而是具备 Runtime Kernel、Package/Instance 治理、Workbench 操作入口、Evidence/Trace/Recovery/Evolution 事实闭环的产品骨架。

## 2. 最近 checkpoint

最近已提交 checkpoint：

```text
a2b93db feat: pull ccrt trace providers
9d43e69 feat: add workbench evolution inbox
aea49d6 feat: add workbench design studio
d280d49 feat: add workbench recovery center
91a841c feat: publish packages and file evidence from workbench
4d7679e feat: submit evidence from workbench
a78cb96 feat: operate runs from workbench
550efb2 feat: start runs from workbench
d072d5a feat: install packages from workbench
edcd287 feat: add workbench snapshot surface
```

这些 checkpoint 已经形成一条可回退、可追溯的工程主线：从 Workbench 创建变更工作区、生成 Package Spec、发布 Package、安装 Instance、启动 Run、提交 command/file evidence、执行 validate/advance/recover，再进入 Recovery Center 和 Evolution Inbox。

## 3. 当前工作区

当前工作区有一组待提交改动，主题是：

```text
Workbench Trace Center
```

涉及文件：

```text
src/workbench/model.mjs
src/workbench/server.mjs
test/workbench.test.mjs
docs/PROGRESS.md
docs/INDEX.md
docs/READING_ORDER.md
docs/context/project-memory.md
docs/trace/2026-06-13-session-log.md
docs/trace/2026-06-14-workbench-trace-center.md
```

已经完成的代码行为：

- Workbench snapshot 新增 `traces[]`，从 `.harness/runs/{run-id}/traces/*.json` 读取 trace bundle 摘要。
- Run 摘要新增 `trace_count`，便于工作台判断某个 run 是否已有 trace 事实。
- Workbench 新增 `POST /api/traces/pull`，调用 Runtime `pullTraceProvider`。
- Workbench 页面新增 Trace Center 面板，可提交 `run_id`、`provider`、`from`、`base_url`、`db_path`、`session_id`、`trace_id`、`limit`、`label`。
- Trace Center 只展示摘要字段和 hash / token / call metadata，不把 raw prompt、raw response、provider URL 或本地数据库路径暴露到 snapshot。

当前局部验证状态：

```text
node --test test\workbench.test.mjs
tests 17
pass 17
fail 0
```

当前接口级验证状态：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-trace-center-20260613-233215
workbench: http://127.0.0.1:4862/
trace_id: trace-60b2a0632cd3cb6c
source: ccrt_rest
record_count: 2
tokens: 15/6
raw prompt in snapshot: false
```

浏览器验证状态：

```text
title: Harness_Next Workbench
has Trace Center: true
has trace id: true
has ccrt_rest: true
has records 2: true
has tokens 15/6: true
console_errors: []
raw prompt in UI: false
```

待收尾动作：

1. 运行全量验证。
2. 提交 checkpoint：`feat: add workbench trace center`。

## 4. 模块进度

| 模块 | 状态 | 当前结论 |
|---|---|---|
| 产品系统设计 | 已完成主设计 | 主设计文档是 `docs/design/harness-next-product-architecture.md`，定位、对象模型、Runtime、Adapter、治理面和目录结构已统一。 |
| 中文文档体系 | 已建立并持续维护 | `docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/context/project-memory.md` 和本文件作为阅读入口。 |
| 参考研究 | 已完成首轮 | 已分析 OpenSpec、本地旧 Harness、CodeAgentCLI、ccrt、MOCO 和参考材料。 |
| Runtime Kernel | 已完成首批可运行主链 | 支持 run、hash-chained event ledger、checkpoint、evidence、trace、validation、policy、approval、recovery。 |
| Event Ledger | 已完成并加固 | 支持 `seq`、`prev_event_hash`、`event_hash`，并对并发追加做文件锁保护。 |
| Evidence Gate | 已完成首批规则 | command evidence、file artifact evidence、artifact snapshot、drift validation 已接入。 |
| Policy | 已完成首批执行规则 | PackageLock `policy_bundle` 已进入 command evidence 链路，deny 和 approval 均有事实记录。 |
| Approval Broker | 已完成首批结构化闭环 | 支持 approval request、decision、CLI 决策和 validation 引用校验。 |
| Stage Transition | 已完成首批条件语义 | 支持 gate、validation、evidence、all/any/not、always 等条件。 |
| Checkpoint | 已完成首批记录能力 | checkpoint 绑定 event、package、instance、state hash。 |
| Recovery | 已完成首批执行链路 | 支持 recovery plan、execute、rerun validation、execution 文件和恢复事件。 |
| Trace | 已完成 ccrt 导入、provider 拉取和 Workbench 摘要入口 | 支持 trace attach、ccrt JSON/JSONL hash-only import、ccrt SQLite provider pull、ccrt REST provider pull；Workbench Trace Center 已通过局部测试和浏览器验证。 |
| CodeAgentCLI Adapter | 已完成首批真实宿主验证 | manifest、slash command、hook bridge、host event append、state projection 已验证。 |
| MOCO Dogfood | 已完成首批多阶段验证 | 已在 MOCO 副本完成 design evidence、stage advance、`mvn test` evidence、validation pass、run completed。 |
| Assembler | 已完成首批产品化实现 | 可将多阶段 Spec 编译为稳定 PackageLock。 |
| Package Registry | 正在深化成品治理 | 支持 publish、resolve、list、deprecate、rollback、pin、unpin、compatibility check、install；新增 package record signature、dependencies 和 install event ledger。 |
| Workbench UI | 已进入可操作阶段 | 支持 snapshot、Design Studio、Package publish/install、Run start/actions、Evidence、Recovery Center、Evolution Inbox、Trace Center。 |
| Evolution Governance | 已完成首批闭环 | Runtime candidate/review/promotion 与 Workbench Evolution Inbox 已通过局部测试、浏览器验证和全量自动化验证。 |
| 多 Adapter Runtime | 已进入 manifest registry 阶段 | CodeAgentCLI adapter manifest 已接入 Assembler coverage 校验；MCP、Git、CI、Human Approval manifest 和 runtime invocation 仍待建设。 |

## 5. 当前可用入口

CLI：

```powershell
node scripts/harness-next.mjs init --root <repo>
node scripts/harness-next.mjs compile --root <repo> --spec-file <harness.spec.json>
node scripts/harness-next.mjs package publish --root <repo> --package-lock <package.lock.json> --channel latest --source workbench
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --scope project --runtime-schema-version 1 --request <text>
node scripts/harness-next.mjs run start --root <repo> --request <text> --instance-lock <instance.lock.json>
node scripts/harness-next.mjs evidence command-result --root <repo> --run-id latest --subject "npm test" --exit-code 0
node scripts/harness-next.mjs evidence file-artifact --root <repo> --run-id latest --subject design.md --path <repo>\design.md
node scripts/harness-next.mjs run validate --root <repo> --run-id latest
node scripts/harness-next.mjs run advance --root <repo> --run-id latest
node scripts/harness-next.mjs run recover --root <repo> --run-id latest --execute
node scripts/harness-next.mjs trace import --root <repo> --run-id latest --provider ccrt --path <trace.jsonl> --label <label>
node scripts/harness-next.mjs trace pull --root <repo> --run-id latest --provider ccrt --from sqlite --db-path <traces.db> --session-id <session-id> --label <label>
node scripts/harness-next.mjs trace pull --root <repo> --run-id latest --provider ccrt --from rest --base-url http://127.0.0.1:3001 --session-id <session-id> --label <label>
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

注意：本机命令使用 `codeagentcli`。

## 6. 最近完整验证记录

最近一次完整主链验证：

```text
npm test
tests 100
pass 100
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed
```

真实外部目录 CodeAgentCLI 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\codeagentcli-e2e-20260613-190933
command: codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness-next:harness run start --root . --request 'external isolated codeagentcli verification'"
exit: 0
run_id: run-2026-06-13T11-09-43-300Z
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

Workbench 浏览器验证已覆盖：

```text
Workbench Evidence Browser
Workbench Package Publish
Workbench File Artifact Evidence
Workbench Recovery Center
Workbench Design Studio
Workbench Evolution Inbox
Workbench Trace Center
```

Evolution Inbox 验证结果：

```text
candidate_id: lc-9106cf01cc67594b
promotion_target: patterns
console_errors: []
```

## 7. 已关闭的关键问题

1. CodeAgentCLI manifest 不接收 Harness 内部 `capabilities` 字段，已移入 `adapters/codeagentcli.manifest.json`。
2. hook command 在真实宿主中找不到插件根目录，已兼容 CodeAgentCLI 和 Claude 风格环境变量。
3. hook append 后 `state.json` 未刷新导致 projection hash mismatch，已在 hook bridge 中同步刷新。
4. `compilePackage` 曾只能生成单阶段 package，已新增 Assembler 支持多阶段协议对象。
5. Windows UTF-8 BOM Spec 会导致 JSON 解析失败，已在 CLI 读取时处理。
6. validation 曾按全包 gate 判断，已改为优先按当前 stage contract 判断。
7. Runtime 曾没有 stage advance，已新增 `advanceRun` 和 CLI `run advance`。
8. Runtime 曾没有 file artifact evidence，已新增 `recordFileArtifactEvidence` 和 artifact snapshot。
9. Package policy 曾未进入 command evidence 链路，已接入 `recordCommandEvidence`。
10. `require_approval` 曾只能阻断，已形成结构化 approval request/decision 链路。
11. recovery 曾只能生成 plan，已新增机器可执行恢复链路。
12. trace 曾只能 attach 引用，已新增 ccrt JSON/JSONL hash-only import。
13. Package 曾无法发布、解析、安装，已新增本地 Registry 和 InstanceLock 链路。
14. Workbench 曾只能查看状态，已补齐首批写入动作和 Design Studio。
15. Workbench 曾缺少恢复事实面板，已新增 Recovery Center。
16. Workbench 曾缺少演进入口，已新增 Evolution Inbox。
17. ccrt trace 曾只能靠文件导入，已新增 SQLite / REST provider 拉取。

## 8. 下一批执行顺序

1. 完成 Package Registry 签名、依赖和 install ledger 的全量验证与 checkpoint。
2. 深化 Package promote、多级 scope 解析和依赖图校验。
3. 建设多 Adapter Runtime，包括 MCP、Git、CI、Human Approval manifest 与 runtime invocation。
4. 深化 Recovery checkpoint replay 与 artifact rollback。
5. 增强 Workbench 的 stage graph、Evidence 详情页、Trace 详情页和 Recovery replay/rollback 操作。

## 9. 阅读顺序

建议按以下顺序阅读：

1. `docs/PROGRESS.md`
2. `docs/INDEX.md`
3. `docs/READING_ORDER.md`
4. `docs/design/harness-next-product-architecture.md`
5. `docs/implementation/harness-next-delivery-plan.md`
6. `docs/context/project-memory.md`
7. `docs/trace/2026-06-13-workbench-design-studio.md`
8. `docs/trace/2026-06-13-workbench-recovery-center.md`
9. `docs/trace/2026-06-13-workbench-package-publish.md`
10. `docs/trace/2026-06-13-workbench-file-artifact-evidence.md`
11. `docs/trace/2026-06-13-workbench-evolution-inbox.md`
12. `docs/trace/2026-06-13-ccrt-trace-provider.md`
13. `docs/trace/2026-06-14-workbench-trace-center.md`
14. `docs/review/2026-06-14-product-completion-gap-matrix.md`
15. `docs/trace/2026-06-14-package-registry-signature-dependencies.md`
16. `docs/trace/2026-06-14-adapter-manifest-registry.md`

## 10. 当前主要风险

- Workbench 已进入可操作阶段，但 stage graph、Evidence 详情页、Trace 详情页和 Recovery replay/rollback 操作还需要继续补齐。
- Trace 已支持 ccrt JSON/JSONL 导入和 SQLite / REST API 直接拉取；Trace Center 当前只做摘要展示，后续要补 trace detail 和定位能力。
- Package Registry 已补首批签名、直接依赖解析和 install event ledger；仍缺 promote、多级 scope 解析、递归依赖图和外部签名锚点。
- Runtime 当前基于本地文件系统，具备 tamper-evident 事实链，但不是 tamper-proof 存储。
- 多 Adapter Runtime 已有 manifest registry 和 CodeAgentCLI coverage 校验；后续需要接入 MCP、Git、CI、Human Approval manifest、统一调用事件和结果归一化。
