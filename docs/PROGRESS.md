# Harness_Next 项目进度总览

最后更新：2026-06-13
当前分支：`wt/runtime-kernel-dev`
当前阶段：核心链路已进入可运行产品系统建设期，`Lessons -> Evolution` 尾链已完成首批 API、Runtime、Workbench、浏览器和全量自动化验证；ccrt SQLite / REST Trace Provider Pull 已完成代码、TDD、文档和全量验证。

## 1. 项目定位

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

用户配置工程流程意图：模板、阶段、转移、输入输出、验收标准、能力绑定和策略选择。平台把这些意图编译为 Harness Package，并补齐治理能力：Context、Policy、Hook Gateway、Checkpoint、Evidence、Recovery、Trace、Evolution。

核心链路：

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
```

上一轮新增并已通过验证：

```text
Run / Validation / Evidence
-> Lesson Candidate
-> Review
-> Promotion
-> .harness/evo/patterns 或 .harness/evo/pitfalls
-> Workbench Evolution Inbox
```

## 2. 最近已提交 checkpoint

```text
feat: pull ccrt trace providers
feat: add workbench evolution inbox
aea49d6 feat: add workbench design studio
d280d49 feat: add workbench recovery center
91a841c feat: publish packages and file evidence from workbench
4d7679e feat: submit evidence from workbench
a78cb96 feat: operate runs from workbench
550efb2 feat: start runs from workbench
d072d5a feat: install packages from workbench
edcd287 feat: add workbench snapshot surface
```

这些提交已经形成一条可运行的产品主链：从 Workbench 创建变更工作区、生成 Package Spec、发布 Package、安装 Instance、启动 Run、提交 command/file evidence、触发 validate/advance/recover，并在 Recovery Center 查看恢复事实。

## 3. 当前工作区状态

最新 checkpoint 主题是 `ccrt Trace Provider Pull`。

涉及文件：

```text
src/runtime/trace-provider.mjs
src/runtime/kernel.mjs
scripts/harness-next.mjs
test/trace-provider.test.mjs
docs/trace/2026-06-13-ccrt-trace-provider.md
```

已经实现的行为：

- Runtime 新增 `pullTraceProvider`。
- CLI 新增 `trace pull`。
- 支持 `--from sqlite` 从 ccrt SQLite `traces.db` 拉取。
- 支持 `--from rest` 从 ccrt REST API 拉取。
- 拉取后写入 `.harness/runs/{run-id}/traces/{trace-id}.json`。
- run event ledger 会记录 `trace.pulled`。
- trace bundle 继续执行 hash-only 隐私策略，不保存 raw prompt 或 raw response。

当前局部验证：

```text
node --test test\trace-provider.test.mjs
tests 2
pass 2
fail 0
```

这一组变更已完成全量验证，形成 checkpoint 后可从这里继续推进下一批能力。

## 4. 模块进度

| 模块 | 状态 | 当前结论 |
|---|---|---|
| 产品系统设计 | 已完成主设计 | 主设计文档是 `docs/design/harness-next-product-architecture.md`。 |
| 中文文档体系 | 已建立 | `docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/context/project-memory.md` 已作为入口维护。 |
| 参考研究 | 已完成首轮 | 已分析 OpenSpec、本地旧 Harness、CodeAgentCLI、ccrt、MOCO 和参考材料。 |
| Runtime Kernel | 已完成首批可运行主链 | 支持 run、hash-chained event ledger、checkpoint、evidence、trace、validation、policy、approval、recovery。 |
| Event Ledger | 已完成并加固 | 支持 `seq`、`prev_event_hash`、`event_hash`，并发追加已有文件锁保护。 |
| Evidence Gate | 已完成首批规则 | command evidence、file artifact evidence、artifact snapshot、drift validation 已接入。 |
| Policy | 已完成首批执行规则 | PackageLock `policy_bundle` 已进入 command evidence 链路，deny 和 approval 均有事实记录。 |
| Approval Broker | 已完成首批结构化闭环 | 支持 approval request、decision、CLI 决策和 validation 引用校验。 |
| Stage Transition | 已完成首批条件语义 | 支持 gate、validation、evidence、all/any/not、always 等条件。 |
| Checkpoint | 已完成首批记录能力 | checkpoint 绑定 event、package、instance、state hash。 |
| Recovery | 已完成首批执行链路 | 支持 recovery plan、execute、rerun validation、execution 文件和恢复事件。 |
| Trace | 已完成首批 ccrt provider 拉取 | 支持 trace attach、ccrt JSON/JSONL hash-only import、ccrt SQLite provider pull、ccrt REST provider pull，并保持 hash-only raw payload 策略。 |
| CodeAgentCLI Adapter | 已完成首批真实宿主验证 | manifest、slash command、hook bridge、host event append、state projection 已验证。 |
| MOCO Dogfood | 已完成首批多阶段验证 | 已在 MOCO 副本完成 design evidence、stage advance、`mvn test` evidence、validation pass、run completed。 |
| Assembler | 已完成首批产品化实现 | 可将多阶段 Spec 编译为稳定 PackageLock。 |
| Package Registry | 已完成首批本地治理与安装链路 | 支持 publish、resolve、list、deprecate、rollback、pin、unpin、compatibility check、install。 |
| Workbench UI | 已完成首批读写界面 | 支持 snapshot、Design Studio、Package publish/install、Run start/actions、Evidence、Recovery Center。 |
| Evolution Governance | 已完成首批实现并提交 | Runtime candidate/review/promotion 与 Workbench Evolution Inbox 已通过局部测试、浏览器验证和全量自动化验证。 |
| 多 Adapter Runtime | 未开始 | MCP、Git、CI、Human Approval 等 Adapter 仍待实现。 |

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

文档与 diff 检查：

```text
阶段称谓与文档污染词扫描：无命中
diff 空白检查：通过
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

## 8. 下一批执行顺序

1. 深化 Package 签名、依赖兼容、promote、多级 scope 解析。
2. 建设多 Adapter Runtime，包括 MCP、Git、CI、Human Approval。
3. 深化 Recovery checkpoint replay 与 artifact rollback。
4. 为 Workbench 增加 Trace Provider Pull 面板和 trace detail 浏览。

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

## 10. 当前主要风险

- Workbench 已进入可操作阶段，但仍需要更完整的可视化 stage graph、Evidence 详情页和 Recovery replay/rollback 操作。
- Evolution 已有 candidate/review/promotion 的首批代码，并已完成浏览器验证、全量自动化验证和 checkpoint 提交。
- Trace 已支持 ccrt JSON/JSONL 导入和 SQLite / REST API 直接拉取；Workbench 还没有 trace provider 操作面板。
- Package Registry 还缺签名、依赖兼容、promote、多级 scope 解析和 install event ledger。
- Runtime 当前基于本地文件系统，具备 tamper-evident 事实链，但不是 tamper-proof 存储。
- 多 Adapter Runtime 还没有开始，后续需要接入 MCP、Git、CI、Human Approval 等能力边界。
