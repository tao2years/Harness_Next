# Harness_Next 进度总表

更新时间：2026-06-16

当前分支：`wt/runtime-kernel-dev`

远端目标分支：`codex/auto-drive-cloud-run-requests`

本轮新增状态：基础主链路已经打通并验证，路径为“用户配置 / Workflow 意图 -> HarnessSpec -> PackageLock -> InstanceLock -> Run -> codeagentcli plugin 加载 -> Evidence -> Validation”。新增内置模板 `software-delivery-standard@1.0.0`，覆盖“需求分析 -> 方案设计 -> 代码开发 -> 测试验证”；新增 `readme_init.md` 作为使用入口；新增 `npm run workflow:standard:smoke`，已跑通标准流程并生成 `docs/review/standard-workflow-smoke.md` / `.json`，Run 最终状态为 `completed`。同时补充用户自定义 Workflow 示例 `examples/workflows/custom-workflow.spec.json` 和参数文件，已验证可通过 `template create` / `template instantiate` 生成自定义 PackageLock，标准流程不是写死路径。

产品方向重置：当前 Workbench 仍偏 Runtime 调试台，下一步应优先改成“Workflow Studio + Package/Plugin 发布 + codeagentcli 使用闭环”。新 session 接入请先阅读 `docs/handoff/2026-06-16-workbench-product-reset.md`。

最新提交以 `git log -1 origin/codex/auto-drive-cloud-run-requests` 为准；本表不再固化提交号，避免文档提交后立刻过期。

当前工作区状态：本轮不执行碎片化 dogfood 或全量测试；已修正成品级验收报告汇总口径，补齐本地 Cloud API 项目级 token 签发/撤销/审计链，并新增 Trace Correlation 严格校验报告。`npm run cloud-api:smoke -- --root D:\harness_repos\Harness_Next --project-id demo --run-id latest` 通过；`npm run trace-correlation:check -- --root D:\harness_repos\Harness_Next --run-id all` 生成 partial 报告；随后 `npm run acceptance:report -- --root D:\harness_repos\Harness_Next --run-id latest` 已重新生成报告，Dogfood 报告数为 3，Dogfood Trace Correlation 为 6，Cloud API Smoke 为 3，Cloud API Audit Events 为 8。

## 总体判断

| 维度 | 当前状态 | 说明 |
| --- | --- | --- |
| 完整目标 | 未完成 | 目标是完整 Agentic Runtime 控制平面，不是普通 MVP；当前核心 Runtime 主链已成形，codeagentcli.execute 已做过真实 MOCO dogfood；本地 mock 云端同步已进入统一验收并通过；真实云端服务端、完整成品验收包、Workbench 操作闭环仍未完整。 |
| 可运行性 | 部分完成 | 本地 plugin、CLI、Runtime、Workbench、测试链路可运行；还不是完整生产级系统。 |
| 代码验证 | 持续通过 | 本轮全量 `npm test` 为 234 个测试通过；`codeagentcli plugin validate .` 通过；MOCO dogfood 复跑通过。 |
| 文档语言 | 已纠正为中文 | 进度、审计、trace、记忆文档已按中文维护。 |
| 可追溯性 | 部分完成 | trace 文档和 git checkpoint 持续增加；dogfood 报告、cloud sync 摘要和 trace correlation 已纳入成品级验收报告索引；真实云端请求和新 ccrt 会话仍需进一步归档。 |

## 关键文档入口

| 文档 | 用途 |
| --- | --- |
| `progress_table.md` | 唯一进度入口，查看模块状态、完成度、证据、剩余时间。 |
| `docs/review/2026-06-15-harness-next-requirement-implementation-matrix.md` | 完整需求-实现对照表，查看成品需求、当前证据、缺口和验收方式。 |
| `docs/review/2026-06-15-moco-dogfood-acceptance-report.md` | MOCO 外部项目 dogfood 复跑验收报告，记录 run、evidence、trace correlation 和剩余缺口。 |
| `docs/review/2026-06-15-harness-next-acceptance-plan.md` | 成品级验收计划，固化统一验证步骤、命令和产物位置。 |
| `docs/review/2026-06-15-harness-next-acceptance-report.md` | 成品级验收报告基线，汇总已有 run、cloud sync、cloud pull、dogfood 产物和剩余缺口。 |
| `docs/review/2026-06-15-harness-next-acceptance-run.md` | 统一验收执行记录；当前 execute 模式已通过 7 个步骤。 |
| `docs/review/2026-06-15-workbench-demo-report.md` | Workbench 演示报告基线，汇总当前工作台可见状态和操作入口。 |
| `docs/design/harness-next-product-architecture.md` | 产品与架构设计主文档。 |
| `docs/review/2026-06-15-full-requirements-current-audit.md` | 历史完整需求审计与增量记录。 |

## 模块进度

| 模块 | 状态 | 完成度 | 当前证据 | 剩余工作 | 预估剩余 |
| --- | --- | ---: | --- | --- | --- |
| 完整需求理解与目标架构 | 已完成，持续校准 | 85% | `docs/design/harness-next-product-architecture.md`、`docs/review/2026-06-15-full-requirements-current-audit.md` | 继续随实现修正过期缺口 | 2-4 小时维护 |
| `.harness/` 运行时目录结构 | 已完成基础版 | 80% | Runtime 已生成 runs、registry、context、evidence、trace、evo、scheduler 等目录 | 与用户最初目录草案逐项做最终对照表 | 2-3 小时 |
| HarnessSpec -> PackageLock 编译 | 已提交 | 85% | `compilePackage`、assembler 测试、schema 测试 | 更强 schema 兼容策略、版本迁移策略 | 4-8 小时 |
| Package Registry / Install / Dependency | 已提交 | 80% | package registry、template registry、dependency graph 测试 | 企业级 registry 远端同步、权限模型细化 | 8-16 小时 |
| Instance / RunRequest / Cloud Config 本地配置中心 | 已提交 | 75% | `cloud-config` schema、Workbench cloud config、默认派生测试 | 真正云端 API 对接、配置版本同步、租户隔离 | 12-24 小时 |
| Runtime Kernel 主链 | 已提交 | 75% | startRun、validate、advance、checkpoint、evidence、recovery 测试 | 长事务恢复、跨进程恢复、失败注入矩阵 | 12-24 小时 |
| Policy / Hook Gateway | 已提交 | 70% | Hook bridge、policy decision、blocked hook 测试 | 更细 capability scope、团队策略包、云端策略下发 | 8-16 小时 |
| Evidence / Checkpoint / Recovery | 已提交 | 82% | evidence、checkpoint replay、recovery execute 测试；Workbench 已从 validation failure 预填 command/file/adapter evidence 表单，并支持提交后自动校验 | Recovery 操作模板化、task 级恢复动作、真实演示报告 | 4-8 小时 |
| Trace / ccrt 导入 | 已提交 | 82% | JSONL、SQLite、REST trace import 测试；`codeagentcli.execute` 已注入 Harness / CCRT correlation；MOCO run 已从真实 ccrt REST provider 拉取 `trace-e7e7a168053d8c3c`；本轮新增 `npm run trace-correlation:check` 只读严格校验报告，当前外部 dogfood 明确标记为 `correlation_only` | 继续补真实 ccrt 新会话，并把外部 dogfood 从 `correlation_only` 推进到同 correlation trace record 严格匹配 | 2-4 小时 |
| Evolution 沉淀 | 已提交基础版 | 55% | candidates、review、promote、governance extraction 测试 | 自动 Lessons -> 规则/模板/策略闭环需要继续强化 | 12-24 小时 |
| Task DAG Runtime | 已提交 | 80% | task DAG projection、constraints、confirmation、acceptance 测试 | 更细并发预算、失败恢复动作、task 级重试策略 | 8-16 小时 |
| Task Queue / Worker / Lease | 已提交 | 85% | lease guard、heartbeat、stale retry、duplicate skip 测试 | 多 worker 压测、持久化锁强度、租约清理策略 | 6-12 小时 |
| Task Scheduler / Daemon | 已提交 | 80% | same tick drain、parallel ready budget、daemon config 测试 | per-stage / per-capability budget、优先级、资源池 | 8-16 小时 |
| Governance Audit | 已提交 | 75% | cloud config、provider trust、task scheduler、lifecycle recovery audit 测试 | 审计报告 UX、风险分级策略、云端归档 | 8-16 小时 |
| Workbench 总览 | 已提交 | 97% | packages、runs、context、trace、audit、scheduler 等页面；Run 行内已补 validate / recover / execute recovery 操作条，并能从缺失 evidence 预填 command/file/adapter 表单；补证据可勾选提交后自动校验；Run 行展示最新 Cloud Sync 回执状态并可展开详情；页面可触发 Cloud Config Pull / Release 和 Run Cloud Sync，并展示 Pull / Release 回执；Trace Graph 节点可跳转 Evidence / Trace / Event 详情面板；`npm run workbench:report` 已纳入统一验收并通过；已新增浏览器截图验收记录，Run 行显示 `Cloud Sync synced/202` | 完整点击链路视频和 MOCO trace correlation 屏幕联动仍缺 | 1-2 小时 |
| Workbench Task Runtime Detail | 已提交 | 80% | `681a3ca`，Lifecycle Detail 展示 queue / lease | 与 trace/evidence/event detail 节点联动 | 4-8 小时 |
| Workbench Task DAG Readiness | 已提交 | 80% | `e8396ad`，Lifecycle Detail 展示 Task DAG readiness 和 constraint / acceptance 失败原因 | 增加节点点击联动和恢复入口 | 4-8 小时 |
| codeagentcli plugin 装配 | 已提交 | 90% | `codeagentcli plugin validate .` 通过；MOCO 中已执行真实 `codeagentcli --plugin-dir D:\harness_repos\Harness_Next` dogfood | 长任务、失败恢复和验收报告继续补齐 | 4-8 小时 |
| MOCO / 外部项目 dogfood | 部分完成 | 90% | `docs/trace/2026-06-15-moco-codeagentcli-execute-dogfood.md`；`docs/review/2026-06-15-moco-dogfood-acceptance-report.md`；真实复跑 `run-codeagentcli-acceptance-pack-20260615` 与 `run-codeagentcli-screen-pack-20260615` 均通过；验收报告、recovery demo、ccrt REST trace pull、cloud sync JSON、Workbench Run action strip 已生成；成品级验收报告已统一索引 3 份 dogfood 报告、1 份 dogfood cloud sync 摘要和 6 个 trace correlation | 成品级全链路验收仍缺严格 ccrt correlation 新会话对齐和 MOCO Workbench 联动截图 | 2-4 小时 |
| ccrt / LLM Router 联调 | 部分完成 | 65% | trace pull / REST import 有测试；`codeagentcli.execute` 已注入 CCRT correlation；已从真实 ccrt REST provider 拉取 session trace 到 MOCO run；本轮复查 `http://127.0.0.1:3001` 不可连接，因此未新建 ccrt 会话 | 用 `CCRT_TARGET=codeagentcli` 新发起长任务并按同一 correlation 精确归档 | 4-8 小时 |
| 云端对接 | 未完成 | 92% | 本地 Cloud Config schema、Workbench 草稿、dogfood cloud sync JSON 首版契约、`npm run cloud-sync:run` 回传客户端、`npm run cloud-sync:mock` 本地 config/sync receiver、mock bearer token 鉴权、`npm run cloud-config:pull` 配置拉取客户端和 hash 冲突保护、`npm run cloud-config:release` 本地 release 发布已成形；Workbench 可触发 Cloud Config Pull / Release / Run Cloud Sync 并展示回执状态；统一验收已启动本地 mock cloud 并真实 POST 回传 run 摘要；`npm run cloud-api:server` 和 `npm run cloud-api:smoke` 覆盖配置读取、云端 release、run sync、audit 事件链；本轮新增项目级 token 签发、token registry、撤销和撤销后 401 验证，审计事件进入 Cloud API audit ledger | 真实部署的多租户云端服务、组织级鉴权策略细化、审批流和密钥轮换运营面仍未完成 | 4-8 小时 |
| 成品级验收包 | 部分完成 | 90% | `scripts/dogfood-codeagentcli-execute.mjs` 已支持 Markdown 报告、cloud sync JSON、recovery demo；`npm run acceptance:plan` 可生成中文验收计划；`npm run acceptance:report` 可汇总现有验收产物并覆盖 Cloud Config Release / Cloud Sync / Mock Cloud / Cloud API / Dogfood evidence / Trace Correlation；`npm run workbench:report` 可汇总 Workbench 演示面并覆盖 Pull / Release / Sync；`npm run acceptance:run -- --execute` 已执行并通过 9 个步骤，其中 Cloud Sync 已真实 POST 到本地 mock cloud，Cloud API smoke 已覆盖配置、release、run sync、token issue/revoke 和 audit；MOCO 已生成成品验收摘要 | 仍缺严格 trace correlation 新会话对齐、MOCO Workbench 联动截图和真实部署云端验收 | 2-4 小时 |

## 已推送 checkpoint

| 提交 | 内容 | 验证 |
| --- | --- | --- |
| `7b0bebf` | 新增 Trace Correlation 严格校验报告，区分 `strict_match` 与 `correlation_only`，并纳入成品级验收报告 | `node --check` 相关脚本通过；`npm run trace-correlation:check -- --root D:\harness_repos\Harness_Next --run-id all` 生成 partial 报告 |
| `abb60c4` | Cloud API 新增项目级 token 签发/撤销/审计链，并修正成品级验收报告 dogfood 汇总口径 | `node --check` 相关脚本通过；`npm run cloud-api:smoke -- --root D:\harness_repos\Harness_Next --project-id demo --run-id latest` 通过 |
| `e8396ad` | Workbench 展示 Task DAG Readiness，并新增本进度总表 | `npm test` 234 通过，plugin validate 通过 |
| `bea2cf2` | Task Scheduler 支持并行 ready task 预算化续队 | `npm test` 233 通过，plugin validate 通过 |
| `681a3ca` | Workbench Lifecycle Detail 展示 task queue / lease 明细 | `npm test` 232 通过，plugin validate 通过 |
| `552c7f0` | Workbench 展示 Task Scheduler Governance | `npm test` 231 通过，plugin validate 通过 |
| `4c46542` | Governance Audit 覆盖 task scheduler / worker failures | kernel 目标测试通过 |
| `4cf1187` | Task Scheduler 同 tick 连续消费自动续队 task | kernel 目标测试通过 |
| `0e643ed` | Task Worker lease 并发保护 | kernel 目标测试通过 |

## 当前未提交改动

无。

## 为什么跑了很久还没有“最终结果”

| 原因 | 说明 | 处理方式 |
| --- | --- | --- |
| 目标本身不是单点功能 | 目标是完整 Agentic Runtime 控制平面，覆盖 Design、Spec、Package、Instance、Runtime、Run、Evidence、Lessons、Evolution。 | 后续按模块 checkpoint 推进，不再只给零散 trace。 |
| 之前缺少总表 | 已有 `docs/PROGRESS.md` 和 trace，但没有一眼可验收的完成度表。 | 新增本文件作为验收入口。 |
| 一直在补核心执行链 | 最近 22 小时主要集中在 Task Runtime、scheduler、lease、governance、Workbench 下钻和验证。 | 已推送多个 checkpoint，当前继续补 dogfood 和云端对接。 |
| “完成”标准很高 | 当前不是宣布成品完成，而是在把核心链路逐步做实。 | 本文件明确未完成项和剩余时间，不再用模糊进度。 |

## 下一步执行顺序

| 顺序 | 任务 | 目标 | 预估 |
| --- | --- | --- | --- |
| 1 | 完整需求-实现对照表 | 把所有成品诉求、当前证据、缺口、验收方式收束到一份中文文档 | 2-4 小时 |
| 2 | 补 Task graph 与 trace / evidence / event detail 节点联动 | 让 Workbench 可排障而不是只展示 | 4-8 小时 |
| 3 | 补齐 MOCO 成品级 dogfood | 已补报告生成、recovery demo、真实 ccrt REST trace pull、cloud sync JSON、Workbench Run action strip，并已进入成品级验收报告索引；继续补 MOCO Workbench 联动截图和严格 correlation 新会话对齐 | 2-4 小时 |
| 4 | 产出 dogfood 验收报告 | 已可由脚本生成 Markdown 报告、云端 JSON 摘要，并已被 acceptance report 汇总；继续做多场景汇总和严格 trace 校验 | 2-4 小时 |
| 5 | 云端 API contract 对接设计与第一版实现 | 已补 Runtime -> Cloud run sync、mock receiver、Cloud -> Runtime config pull、hash 冲突保护、本地 Cloud API server/smoke/audit；继续做真实部署形态、组织级鉴权和密钥轮换 | 8-16 小时 |
