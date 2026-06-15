# Harness_Next 进度总表

更新时间：2026-06-15

当前分支：`wt/runtime-kernel-dev`

远端目标分支：`codex/auto-drive-cloud-run-requests`

最新已推送提交：`bea2cf2 feat: schedule parallel ready tasks`

当前工作区状态：有未提交改动，主要是 `Workbench Task DAG Readiness`，已通过目标测试、全量测试、`codeagentcli plugin validate .` 和 `git diff --check`。

## 总体判断

| 维度 | 当前状态 | 说明 |
| --- | --- | --- |
| 完整目标 | 未完成 | 目标是完整 Agentic Runtime 控制平面，不是普通 MVP；当前核心 Runtime 主链已成形，但云端对接、真实项目 dogfood、Workbench 操作闭环仍未完整。 |
| 可运行性 | 部分完成 | 本地 plugin、CLI、Runtime、Workbench、测试链路可运行；还不是完整生产级系统。 |
| 代码验证 | 持续通过 | 最近全量 `npm test` 为 234 个测试通过；`codeagentcli plugin validate .` 通过。 |
| 文档语言 | 已纠正为中文 | 进度、审计、trace、记忆文档已按中文维护。 |
| 可追溯性 | 部分完成 | trace 文档和 git checkpoint 持续增加；还需要把 dogfood trace、云端请求、失败恢复过程纳入统一索引。 |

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
| Evidence / Checkpoint / Recovery | 已提交 | 75% | evidence、checkpoint replay、recovery execute 测试 | Recovery 操作模板化、Workbench 一键补证据 / 恢复入口 | 8-16 小时 |
| Trace / ccrt 导入 | 已提交 | 65% | JSONL、SQLite、REST trace import 测试 | 与 codeagentcli dogfood run 自动关联、trace graph 节点联动 | 8-16 小时 |
| Evolution 沉淀 | 已提交基础版 | 55% | candidates、review、promote、governance extraction 测试 | 自动 Lessons -> 规则/模板/策略闭环需要继续强化 | 12-24 小时 |
| Task DAG Runtime | 已提交 | 80% | task DAG projection、constraints、confirmation、acceptance 测试 | 更细并发预算、失败恢复动作、task 级重试策略 | 8-16 小时 |
| Task Queue / Worker / Lease | 已提交 | 85% | lease guard、heartbeat、stale retry、duplicate skip 测试 | 多 worker 压测、持久化锁强度、租约清理策略 | 6-12 小时 |
| Task Scheduler / Daemon | 已提交 | 80% | same tick drain、parallel ready budget、daemon config 测试 | per-stage / per-capability budget、优先级、资源池 | 8-16 小时 |
| Governance Audit | 已提交 | 75% | cloud config、provider trust、task scheduler、lifecycle recovery audit 测试 | 审计报告 UX、风险分级策略、云端归档 | 8-16 小时 |
| Workbench 总览 | 已提交 | 65% | packages、runs、context、trace、audit、scheduler 等页面测试 | 信息架构压缩、真实操作路径打磨 | 12-24 小时 |
| Workbench Task Runtime Detail | 已提交 | 80% | `681a3ca`，Lifecycle Detail 展示 queue / lease | 与 trace/evidence/event detail 节点联动 | 4-8 小时 |
| Workbench Task DAG Readiness | 已实现待提交 | 75% | 当前未提交改动，目标测试和全量测试已通过 | 提交 checkpoint；增加节点点击联动和恢复入口 | 4-8 小时 |
| codeagentcli plugin 装配 | 已提交 | 80% | `codeagentcli plugin validate .` 通过 | 在真实项目中持续 dogfood，补真实 adapter 执行报告 | 6-12 小时 |
| MOCO / 外部项目 dogfood | 未完成 | 10% | 目前主要是单元/集成测试，未形成完整 MOCO 验收报告 | clone / run / trace / recovery / evidence 全链路验收 | 8-16 小时 |
| ccrt / LLM Router 联调 | 部分完成 | 35% | trace pull / REST import 有测试 | 用 `CCRT_TARGET=codeagentcli` 跑真实 Harness 任务并归档 query trace | 8-16 小时 |
| 云端对接 | 未完成 | 20% | 本地 Cloud Config schema 和 Workbench 草稿已成形 | 云端 API contract、鉴权、同步、冲突处理、审计回传 | 24-40 小时 |
| 成品级验收包 | 未完成 | 15% | 已有测试和 trace 文档 | 需要一套固定验收脚本、样例项目、验收报告、失败恢复演示 | 12-24 小时 |

## 已推送 checkpoint

| 提交 | 内容 | 验证 |
| --- | --- | --- |
| `bea2cf2` | Task Scheduler 支持并行 ready task 预算化续队 | `npm test` 233 通过，plugin validate 通过 |
| `681a3ca` | Workbench Lifecycle Detail 展示 task queue / lease 明细 | `npm test` 232 通过，plugin validate 通过 |
| `552c7f0` | Workbench 展示 Task Scheduler Governance | `npm test` 231 通过，plugin validate 通过 |
| `4c46542` | Governance Audit 覆盖 task scheduler / worker failures | kernel 目标测试通过 |
| `4cf1187` | Task Scheduler 同 tick 连续消费自动续队 task | kernel 目标测试通过 |
| `0e643ed` | Task Worker lease 并发保护 | kernel 目标测试通过 |

## 当前未提交改动

| 改动 | 状态 | 验证 |
| --- | --- | --- |
| `runs[].task_graph` | 已实现待提交 | `node --check src/workbench/model.mjs` 通过 |
| Lifecycle Detail `Task DAG Readiness` | 已实现待提交 | `node --check src/workbench/server.mjs` 通过 |
| acceptance 失败与下游依赖阻塞回归测试 | 已实现待提交 | `node --test test/workbench.test.mjs --test-name-pattern "Task DAG|task DAG|task runtime detail|server serves the app shell|lifecycle detail"` 通过 |
| 中文 trace / progress / memory / audit 更新 | 已实现待提交 | `git diff --check` 通过 |
| 全量验证 | 已完成 | `npm test` 234 通过；`codeagentcli plugin validate .` 通过 |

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
| 1 | 提交当前 Workbench Task DAG Readiness checkpoint | 保住当前已验证结果 | 0.5 小时 |
| 2 | 补 Task graph 与 trace / evidence / event detail 节点联动 | 让 Workbench 可排障而不是只展示 | 4-8 小时 |
| 3 | 做 MOCO 真实项目 dogfood | 证明 codeagentcli plugin 在真实仓库可跑 | 8-16 小时 |
| 4 | 产出 dogfood 验收报告 | 记录 query、trace、evidence、recovery、失败与修复 | 4-8 小时 |
| 5 | 云端 API contract 对接设计与第一版实现 | 让用户配置从云端进入本地 Runtime | 24-40 小时 |

