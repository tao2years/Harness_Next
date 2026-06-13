# Harness_Next 项目进度总览

最后更新：2026-06-14 04:25:00 +08:00
当前分支：`wt/runtime-kernel-dev`
当前状态：核心 Runtime、Package/Instance 治理、Workbench 主操作面、Trace、Recovery、Evolution、Adapter Manifest Registry、Runtime Adapter invocation、Adapter result 归一化、Git / CI / MCP / Human Approval Adapter 真实执行器、Workbench Adapter 真实执行输入、Adapter 与 Trace Record 级关联和 Workbench Evidence / Trace 详情关联已形成可运行产品主链；本轮新增 Workbench stage graph 与 Recovery replay/rollback 操作层。

## 1. 当前结论

Harness_Next 的产品定位保持不变：

```text
Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。
```

核心链路继续按成品系统目标推进：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

当前代码已经跑通到：

```text
Design Studio / Design / Spec
-> Change Workspace
-> Assembler
-> Package Registry
-> Package Promote
-> Multi-scope Resolution
-> Registry Install
-> Package Dependency Graph
-> Dependency Graph Policy Validation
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
-> Adapter Manifest Registry
-> Runtime Adapter Invocation
-> Adapter Result 归一化
-> Git Adapter 真实执行器
-> CI Adapter 真实执行器
-> MCP Adapter 真实执行器
-> MCP Resource 真实执行器
-> Human Approval Adapter 真实执行器
-> Human Approval Request 真实执行器
-> Workbench Adapter 真实执行输入
-> Adapter Trace Record Correlation
-> Workbench Evidence / Trace 详情关联
-> Workbench Control Plane
```

最重要的进展：Package install 会在冻结 InstanceLock 前校验 root package 的 dependency graph policy，可阻断 forbidden dependency 和超过最大深度的依赖图。

## 2. 最近 checkpoint

最近已提交 checkpoint：

```text
e10c27b feat: add workbench trace center
3d85ac2 feat: harden package registry governance
9f1c9a0 feat: add adapter manifest registry
ab82aba feat: surface adapter registry in workbench
d558a42 feat: add runtime adapter invocation
da363b3 feat: normalize adapter results
21db6d8 feat: execute git adapter commits
33b471a feat: correlate workbench evidence and trace details
7d60008 feat: execute ci adapter checks
a230bed feat: execute mcp adapter tools
6c0faf2 feat: execute mcp resource reads
82e3f00 feat: execute human approval decisions
56a43fc feat: execute human approval requests
c2f8b32 feat: execute adapters from workbench
057f57a feat: correlate adapter traces by record
6da080e docs: sync harness progress checkpoint
14734ee feat: resolve package dependency graphs
e7cb73d docs: sync package registry progress
725dc3e feat: promote packages across scopes
94a33f4 docs: sync package promote progress
81b86bc feat: validate package dependency graph policies
1ed7f50 docs: sync dependency policy progress
f98b4c6 feat: replay recovery checkpoints and restore artifacts
```

当前待提交主题：

```text
Workbench stage graph 与 Recovery replay/rollback 操作层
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
docs/review/2026-06-14-product-completion-gap-matrix.md
docs/trace/2026-06-13-session-log.md
docs/trace/2026-06-14-workbench-stage-graph-recovery-ops.md
```

## 3. 本轮新增能力

- Workbench snapshot 的 `runs[]` 新增 `stage_graph`。
- `stage_graph` 汇总 Runtime PackageLock 的 stage、transition、gate、checkpoint 和 recovery route。
- Workbench 页面新增 `Stage Graph` 面板，展示 current/completed/pending stage。
- Recovery Center 展示 checkpoint replay、affected artifact 和 execution action 明细。
- Workbench server 对 `/favicon.ico` 返回 204，浏览器验证 console 保持干净。

## 4. 模块进度

| 模块 | 状态 | 当前结论 |
|---|---|---|
| 产品系统设计 | 已完成主设计 | 主设计文档是 `docs/design/harness-next-product-architecture.md`。 |
| 中文文档体系 | 持续维护 | `docs/PROGRESS.md`、`docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/context/project-memory.md` 作为入口。 |
| Runtime Kernel | 已形成可运行主链 | 支持 run、hash-chained event ledger、checkpoint、evidence、trace、validation、policy、approval、recovery、adapter invocation 和 Adapter executor。 |
| Event Ledger | 已加固 | 支持 `seq`、`prev_event_hash`、`event_hash` 和文件锁保护。 |
| Evidence Gate | 已接入主链 | command evidence、file artifact evidence、adapter result evidence、artifact snapshot、drift validation 已接入；adapter result 已使用归一化结果契约。 |
| Policy | 已接入执行链路 | PackageLock `policy_bundle` 已进入 command evidence 和 adapter invocation 链路。 |
| Approval Broker | 已闭环 | 支持 command 和 adapter invocation 的 approval request、decision、validation 引用校验。 |
| Stage Transition | 已实现条件语义 | 支持 gate、validation、evidence、all/any/not/always。 |
| Checkpoint | 已记录恢复锚点 | checkpoint 绑定 event、package、instance、state hash。 |
| Recovery | 已具备执行链路 | 支持 recovery plan、checkpoint replay、artifact snapshot restore、execute、rerun validation、execution 文件和恢复事件。 |
| Trace | 已支持 ccrt 导入、拉取、详情关联和 record 级 correlation | 支持 JSON/JSONL、SQLite、REST，Workbench Trace Center 与 Trace Detail 已接入。 |
| CodeAgentCLI Adapter | 已真实宿主验证 | 本机命令使用 `codeagentcli`，manifest 和 hook bridge 已验证。 |
| MOCO Dogfood | 已完成首轮真实项目验证 | 在 MOCO 副本完成多阶段 run、evidence、validation、completion。 |
| Assembler | 已产品化 | 可将多阶段 Spec 编译为稳定 PackageLock，并校验 Adapter coverage。 |
| Package Registry | 已具备治理能力 | 支持 publish、resolve、list、deprecate、rollback、promote、pin、unpin、多级 scope resolution、compatibility check、install、签名、直接依赖、递归依赖图、循环依赖检测、dependency graph policy validation 和安装事件账本。 |
| Workbench UI | 已进入可操作阶段 | 支持 Design Studio、Package publish/install、Run actions、Stage Graph、Evidence、Evidence Detail、Recovery、Recovery action detail、Evolution、Trace、Trace Detail、Adapter Registry、Adapter invoke、真实 Adapter execute 输入和 record 级 detail correlation。 |
| Evolution Governance | 已闭环 | candidate/review/promotion 已接入 Runtime 和 Workbench。 |
| 多 Adapter Runtime | 已进入执行链路 | CodeAgentCLI、MCP、Git、CI、Human Approval manifest 已进入 registry；Runtime 已有统一 invocation 入口、结果归一化契约、Git commit、CI run_check、MCP invoke、MCP read_resource、Human Approval record_decision 和 request_decision 执行器。 |

## 5. 当前可用入口

CLI：

```powershell
node scripts/harness-next.mjs init --root <repo>
node scripts/harness-next.mjs compile --root <repo> --spec-file <harness.spec.json>
node scripts/harness-next.mjs package publish --root <repo> --package-lock <package.lock.json> --channel latest --source workbench
node scripts/harness-next.mjs package install --root <repo> --package-id <package-id> --version latest --scope project --runtime-schema-version 1 --request <text>
node scripts/harness-next.mjs run start --root <repo> --request <text> --instance-lock <instance.lock.json>
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id ci --operation run_check --capability ci.run_check --subject "ci check" --status success --output-json "{}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id ci --operation run_check --capability ci.run_check --subject "ci check" --execute-adapter --input-json "{`"check`":`"unit`",`"command`":`"node`",`"args`":[`"-e`",`"console.log('ci-ok')`"]}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id git --operation commit --capability git.commit --subject "git commit" --execute-adapter --input-json "{`"message`":`"harness managed commit`"}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id mcp --operation invoke --capability mcp.invoke --subject "mcp tool" --execute-adapter --input-json "{`"tool`":`"repo.inspect`",`"command`":`"node`",`"args`":[`"-e`",`"console.log('mcp-ok')`"]}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id mcp --operation read_resource --capability mcp.read_resource --subject "mcp resource" --execute-adapter --input-json "{`"resource`":`"context/design.md`",`"path`":`"context/design.md`"}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id human_approval --operation record_decision --capability human_approval.record_decision --subject "human decision" --execute-adapter --input-json "{`"decision`":`"approved`",`"approver`":`"architect`",`"reason`":`"design accepted`",`"scope`":`"implementation`"}"
node scripts/harness-next.mjs adapter invoke --root <repo> --run-id latest --adapter-id human_approval --operation request_decision --capability human_approval.request_decision --subject "approval request" --execute-adapter --input-json "{`"request`":`"Review implementation plan`",`"approver_group`":`"architecture`",`"scope`":`"implementation`"}"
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

## 6. 当前验证记录

当前局部验证：

```text
node --test test\kernel.test.mjs
tests 33
pass 33
fail 0

node --test test\workbench.test.mjs
tests 21
pass 21
fail 0

node --test test\package-registry.test.mjs
tests 16
pass 16
fail 0

node --test test\kernel.test.mjs test\workbench.test.mjs
tests 54
pass 54
fail 0
```

本轮提交前已刷新：

```text
npm test
tests 126
pass 126
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed

docs keyword scan
matches: 0

git diff --check
exit: 0

Workbench browser verification
title: Harness_Next Workbench
has Evidence Detail: true
has Trace Detail: true
has evidence-detail container: true
has trace-detail container: true
console_errors: []
```

## 7. 已关闭的关键问题

1. 本机命令统一为 `codeagentcli`，不再使用旧别名作为命令示例。
2. CodeAgentCLI manifest 不接收 Harness 内部 `capabilities` 字段，已移入 `adapters/codeagentcli.manifest.json`。
3. hook command 在真实宿主中找不到插件根目录，已兼容 CodeAgentCLI 和 Claude 风格环境变量。
4. hook append 后 `state.json` 未刷新导致 projection hash mismatch，已在 hook bridge 中同步刷新。
5. `compilePackage` 曾只支持单阶段 package，已支持多阶段协议对象。
6. Windows UTF-8 BOM Spec 会导致 JSON 解析失败，已在 CLI 读取时处理。
7. validation 曾按全包 gate 判断，已改为优先按当前 stage contract 判断。
8. Runtime 曾没有 stage advance，已新增 `advanceRun` 和 CLI `run advance`。
9. Runtime 曾没有 file artifact evidence，已新增 `recordFileArtifactEvidence` 和 artifact snapshot。
10. Package policy 曾未进入 command evidence 链路，已接入 `recordCommandEvidence`。
11. `require_approval` 曾只能阻断，已形成结构化 approval request/decision 链路。
12. recovery 曾只能生成 plan，已新增可执行恢复链路。
13. trace 曾只能 attach 引用，已新增 ccrt JSON/JSONL 导入和 provider pull。
14. Package 曾无法发布、解析、安装，已新增本地 Registry 和 InstanceLock 链路。
15. Workbench 曾只能查看状态，已补齐首批写入动作和 Design Studio。
16. Adapter 曾只停留在文档概念，已进入 manifest registry、编译期校验、Workbench 审视入口和 Runtime invocation。
17. `adapter_result` 曾依赖 Adapter 私有输出字段，已改为保存 `normalized_result` 和 `output_hash`。
18. Adapter invocation 曾只能由调用方提供结果，已接入首个本地真实执行器 `git.commit`。
19. Workbench 曾只能展示 evidence / trace 摘要，已新增 Evidence Detail 与 Trace Detail 关联查询。
20. CI result 曾只能手填，已接入本地命令型 `ci.run_check` 执行器。
21. MCP call 曾只能手填，已接入本地工具型 `mcp.invoke` 执行器。
22. MCP resource 曾只能停留在 manifest 覆盖，已接入 root 内本地资源读取执行器和越界路径保护。
23. Human decision 曾只能停留在 manifest 覆盖，已接入 `human_approval.record_decision` 执行器和非法 decision 保护。
24. Human approval request 曾只能停留在 manifest 覆盖，已接入 `human_approval.request_decision` 执行器和缺少审批责任方保护。
25. Workbench Adapter invoke 曾只能手填输出，已接入真实执行开关和 Input JSON。
26. Adapter invocation 曾只能与 trace bundle 粗粒度关联，已接入 `correlation_id` 并支持 trace record 级定位。
27. Package install 曾只能冻结直接依赖，已新增递归依赖图和循环依赖检测。
28. Package Registry 曾没有 promote 和父级 scope pin 继承，已新增 `package promote` 和多级 scope resolution。
29. Package install 曾只生成依赖图但不校验 root package 的 graph policy，已新增 denied package 和 max depth validation。
30. Recovery 曾只记录 checkpoint id 和 artifact drift，已新增 checkpoint replay 校验、artifact snapshot restore 和对应恢复事件。
31. Workbench 曾缺少 stage graph 和 Recovery action detail，已新增 Stage Graph 面板与 replay/restore 动作展示。

## 8. 下一批执行顺序

1. 页面内点击 evidence / trace 后自动加载详情。
2. 深化外部签名锚点和组织级 audit anchor。
3. 推进 Context Lifecycle 的事件化和验证规则。

## 9. 阅读顺序

建议按以下顺序阅读：

1. `docs/PROGRESS.md`
2. `docs/INDEX.md`
3. `docs/READING_ORDER.md`
4. `docs/design/harness-next-product-architecture.md`
5. `docs/implementation/harness-next-delivery-plan.md`
6. `docs/context/project-memory.md`
7. `docs/trace/2026-06-14-recovery-checkpoint-artifact-rollback.md`
8. `docs/trace/2026-06-14-adapter-manifest-registry.md`
9. `docs/trace/2026-06-14-workbench-adapter-registry.md`
10. `docs/trace/2026-06-14-runtime-adapter-invocation.md`
11. `docs/trace/2026-06-14-adapter-result-normalization.md`
12. `docs/trace/2026-06-14-git-adapter-executor.md`
13. `docs/trace/2026-06-14-ci-adapter-executor.md`
14. `docs/trace/2026-06-14-mcp-adapter-executor.md`
15. `docs/trace/2026-06-14-mcp-resource-executor.md`
16. `docs/trace/2026-06-14-human-approval-adapter-executor.md`
17. `docs/trace/2026-06-14-human-approval-request-executor.md`
18. `docs/trace/2026-06-14-workbench-adapter-execute-input.md`
19. `docs/trace/2026-06-14-adapter-trace-correlation.md`
20. `docs/trace/2026-06-14-workbench-evidence-trace-detail.md`
21. `docs/trace/2026-06-14-package-registry-signature-dependencies.md`
22. `docs/trace/2026-06-14-package-registry-dependency-graph.md`
23. `docs/trace/2026-06-14-package-registry-dependency-graph-policy.md`
24. `docs/trace/2026-06-14-package-registry-promote-scope.md`
25. `docs/trace/2026-06-14-workbench-trace-center.md`
26. `docs/trace/2026-06-14-workbench-stage-graph-recovery-ops.md`
27. `docs/review/2026-06-14-product-completion-gap-matrix.md`

## 10. 当前主要风险

- Runtime Adapter invocation、结果归一、Git / CI / MCP / Human Approval 真实执行器、Workbench 真实执行输入和 record 级 trace correlation 已形成统一事实链。
- Workbench 已进入可操作阶段，Stage Graph 和 Recovery replay/rollback 动作详情已接入；后续重点是页面内 evidence / trace 点击加载与更细的交互编排。
- Trace 已支持 ccrt JSON/JSONL 导入、SQLite / REST 拉取、Workbench 详情关联和 record 级调用定位。
- Package Registry 已补签名、直接依赖解析、递归依赖图、循环依赖检测、dependency graph policy validation、promote、多级 scope resolution 和 install event ledger；仍需外部签名锚点。
- 当前本地文件事实链具备 tamper-evident 能力，不等同于 tamper-proof 存储。
