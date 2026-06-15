# Harness_Next 完整需求-实现对照表

更新时间：2026-06-15

进度入口：`progress_table.md`

最新提交以 `git log -1 origin/codex/auto-drive-cloud-run-requests` 为准；本文档不固化提交号，避免文档提交后立刻过期。

## 一句话定位

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

它不是普通 workflow builder，也不是普通 agent orchestrator。用户配置工程流程意图：模板、阶段、转移、输入输出、验收标准、能力绑定和少量策略选择。平台把这些意图编译成 Harness Package，并补齐治理能力：Context、Policy、Hook Gateway、Checkpoint、Evidence、Recovery、Trace、Evolution。

核心链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 当前总体状态

| 项目 | 状态 | 说明 |
| --- | --- | --- |
| 成品系统 | 未完成 | 核心 Runtime 主链已经成形，codeagentcli.execute 已完成真实 MOCO dogfood；统一验收 runner 已在 execute 模式通过，并覆盖本地 mock 云端真实接收；真实云端服务端、Workbench 屏幕级操作闭环、多场景 dogfood 汇总仍未完成。 |
| 本地可运行 Runtime | 部分完成 | CLI、plugin、Runtime、Workbench、测试链路可运行。 |
| 可验证证据 | 部分完成 | 单元与集成测试覆盖较多，已有 codeagentcli.execute 外部项目 dogfood；完整成品级端到端验收还不足。 |
| 文档体系 | 部分完成 | 已有中文设计、trace、progress、审计文档；需要收敛为稳定阅读结构。 |

## 需求-实现对照

| 编号 | 成品需求 | 当前状态 | 当前证据 | 缺口 | 验收方式 | 预计补齐 |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | 用户可以用 HarnessSpec 描述工程流程意图 | 部分完成 | `src/runtime/assembler.mjs`、`compilePackage`、schema 测试 | 云端字段、版本迁移、复杂 schema 兼容还不足 | 用云端下发 HarnessSpec 编译并生成 PackageLock | 4-8 小时 |
| R2 | Spec 编译成确定性 Harness Package | 已完成基础版 | package lock hash、compile tests | 企业级包签名、远端 registry 策略还需强化 | 同 spec 多次编译 hash 一致，非法引用失败 | 2-4 小时维护 |
| R3 | Package 可发布、安装、依赖解析 | 部分完成 | package registry、dependency graph、template registry 测试 | 远端 registry、组织级权限、回滚审计还未完整 | 发布、安装、依赖循环、兼容性、回滚全链路测试 | 8-16 小时 |
| R4 | Instance 固化运行环境、权限、adapter 绑定 | 部分完成 | `createInstance`、instance wizard 测试 | 云端实例配置同步、租户隔离、密钥策略未完整 | 云端 InstanceConfig 下发后可启动 run | 8-16 小时 |
| R5 | RunRequest 表达单次运行输入与执行策略 | 部分完成 | Cloud Config defaults、run request tests | 云端 run request lifecycle、冲突处理、审批策略未完整 | 云端 RunRequest 驱动本地 run，并有审计记录 | 8-16 小时 |
| R6 | Runtime Kernel 驱动 stage / task / gate / transition | 部分完成 | startRun、executeCurrentStage、validate、advance 测试 | 长事务恢复、失败注入矩阵、真实项目验证不足 | 样例项目从 start 到 completed，全程生成事实 | 12-24 小时 |
| R7 | Task DAG 支持约束、验收、确认、并行 ready set | 部分完成偏高 | task DAG、constraint、acceptance、parallel ready tests | task 级重试、优先级、资源池、恢复动作未完整 | 分叉 DAG、失败 DAG、恢复 DAG 都能稳定通过 | 8-16 小时 |
| R8 | Task Queue / Worker / Lease 支持并发安全 | 部分完成偏高 | lease guard、heartbeat、stale retry、duplicate skip tests | 多 worker 压测、进程崩溃恢复、lease 清理策略 | 多 worker 同时跑不重复执行同一 task | 6-12 小时 |
| R9 | Scheduler / Daemon 可托管推进任务 | 部分完成 | task scheduler daemon、same tick、parallel ready tests | per-stage / per-capability 预算、优先级、资源池 | 配置不同预算后 scheduler 行为符合预期 | 8-16 小时 |
| R10 | Policy 决策控制能力调用 | 部分完成 | policy decision、command deny、adapter deny tests | 团队策略包、细粒度资源 scope、云端策略下发 | 云端策略变更能影响本地执行并生成 evidence | 8-16 小时 |
| R11 | Hook Gateway 统一接入 Agent 客户端事件 | 部分完成 | hook bridge、CodeAgentCLI hook tests；真实 dogfood 已发现并修复嵌套 hook side-effect | 更多 hook 类型、长任务 hook 策略和 UI 展示 | codeagentcli 执行期间 hook 按策略进入事件链，默认隔离不会污染外层 Run | 4-8 小时 |
| R12 | Evidence 记录可验证事实 | 部分完成 | command/file/adapter evidence tests；Workbench 已从 validation failure 预填 command/file/adapter evidence 表单，并支持提交后自动校验 | 证据 schema 收敛、真实演示报告、远端归档 | Workbench 能定位缺失证据、预填补证据表单并完成重校验 | 4-8 小时 |
| R13 | Checkpoint 支持可恢复运行 | 部分完成 | checkpoint、artifact restore、recovery tests | 复杂 checkpoint replay、跨进程恢复、恢复策略模板 | 人为破坏 artifact 后可恢复并继续 run | 8-16 小时 |
| R14 | Recovery 从诊断到计划到执行 | 部分完成 | recoverRun、recoverLifecycleRun tests | Workbench 一键恢复、task 级恢复动作、审批联动 | UI 上触发恢复并产生完整证据链 | 8-16 小时 |
| R15 | Trace 接入 ccrt / LLM Router / codeagentcli | 部分完成 | trace import JSONL / SQLite / REST tests；codeagentcli.execute 已注入 Harness / CCRT correlation；MOCO run 已从真实 ccrt REST provider 拉取 `trace-e7e7a168053d8c3c` | trace graph 节点联动、与本次 adapter correlation 的严格匹配仍不足 | 用 `CCRT_TARGET=codeagentcli` 运行真实任务并按同一 correlation 导入 trace | 4-8 小时 |
| R16 | Evolution 从运行经验沉淀规则、模板、策略 | 部分完成 | evolution candidates、review、promote、governance extraction tests | 自动化 lesson pipeline、人工 review UX 未完整 | 失败 run 产出 lesson，经 review 后变为规则/模板 | 12-24 小时 |
| R17 | Governance Audit 汇总治理事实 | 部分完成 | cloud config、provider trust、task scheduler、lifecycle recovery audit tests | 审计报告 UX、归档、风险等级策略未完整 | 一键生成审计报告并可追溯到所有证据 | 8-16 小时 |
| R18 | Workbench 展示运行态与治理态 | 部分完成 | Run、Lifecycle、Task Runtime、Task DAG、Audit、Trace Graph UI tests；Run 行内已补 validate / recover / execute recovery 操作条，并能从缺失 evidence 预填 command/file/adapter 表单；Trace Graph 可跳转 Evidence / Trace / Event 详情；Cloud Config Pull / Release 和 Cloud Sync 可操作可查看回执；补证据后可自动校验；`npm run workbench:report` 已纳入统一验收并通过；浏览器截图已记录 Workbench 首屏和 Run 行 `Cloud Sync synced/202` | 完整点击链路视频和 MOCO trace correlation 屏幕联动仍不足 | 从一个失败 run 点击到证据、trace、event、恢复动作 | 1-2 小时 |
| R19 | codeagentcli plugin 可装配运行 | 部分完成偏高 | `codeagentcli plugin validate .`，plugin tests，MOCO 中已执行真实 `codeagentcli --plugin-dir` dogfood | 长任务、失败恢复和验收报告不足 | 在 MOCO 中用 plugin 跑包含 recovery / trace / report 的完整 Harness 任务 | 4-8 小时 |
| R20 | 云端对接配置、鉴权、同步、审计回传 | 部分完成 | 本地 Cloud Config schema、Workbench 草稿、dogfood cloud sync JSON 首版契约、`npm run cloud-sync:run` Runtime -> Cloud 回传客户端、`npm run cloud-sync:mock` 本地 config/sync receiver 和 bearer token 校验、`npm run cloud-config:pull` Cloud -> Runtime 配置拉取客户端和 hash 冲突保护、`npm run cloud-config:release` 本地 release 发布；Workbench 可触发 Pull / Release / Sync 并查看回执；统一验收 execute 模式已启动本地 mock cloud 并真实接收 run sync；新增 `cloud-api:server` / `cloud-api:smoke`，覆盖配置读取、云端 release、run sync 和 audit | 真实部署的多租户云端服务、组织级鉴权、审批流和密钥轮换仍未完成 | 模拟云端 API 下发配置，本地执行后回传状态 | 4-8 小时 |
| R21 | 真实项目 dogfood 验收 | 部分完成 | `docs/trace/2026-06-15-moco-codeagentcli-execute-dogfood.md`、`docs/review/2026-06-15-moco-dogfood-acceptance-report.md`、`scripts/dogfood-codeagentcli-execute.mjs`、真实复跑 `run-codeagentcli-acceptance-pack-20260615` 与 `run-codeagentcli-screen-pack-20260615` 均通过并生成报告、recovery demo、ccrt REST trace pull、cloud sync JSON 契约和 Workbench Run action strip / evidence prefill | 已证明 codeagentcli.execute 外部项目主链，并补 recovery demo、trace pull、云端摘要和 Workbench 失败处理入口；仍缺严格 ccrt correlation 对齐和 MOCO Workbench 联动截图 | MOCO run 产生 Package、Run、Evidence、Trace、Recovery、Report | 2-4 小时 |
| R22 | 成品级验收包 | 部分完成 | `scripts/dogfood-codeagentcli-execute.mjs` 支持 Markdown 报告、cloud sync JSON、recovery demo；`npm run acceptance:plan` 可生成中文验收计划；`npm run acceptance:report` 可汇总现有验收产物；`npm run workbench:report` 可汇总 Workbench 演示面；`npm run acceptance:run -- --execute` 已通过 9 个步骤，并真实写入 Cloud Sync 回执、Mock Cloud 接收记录、Cloud API smoke、Cloud API release/sync/audit 记录；Workbench blocked run 已具备行内恢复和补证据预填入口 | 多场景汇总、真实 Workbench 操作录制、严格 trace correlation 报告仍缺 | 一条命令生成完整验收包并产出报告 | 2-4 小时 |

## 已完成能力清单

- HarnessSpec / PackageLock 编译基础链路。
- Package Registry / Template Registry / Instance / Run 基础运行链路。
- Cloud Config 本地配置中心雏形：ProjectProfile、HarnessSpec、InstanceConfig、RunRequest。
- Runtime Kernel：startRun、validate、advance、checkpoint、evidence、recovery。
- Policy / Hook Gateway 基础治理。
- Evidence、Trace、Checkpoint、Recovery、Evolution 基础事实链。
- Task DAG Runtime：constraints、acceptance、confirmation。
- Task Queue / Worker / Lease / Heartbeat / stale retry。
- Task Scheduler / Daemon / 同 tick 消费 / 并行 ready task 预算。
- Governance Audit：cloud config、provider trust、task scheduler、lifecycle recovery。
- Workbench：Run、Lifecycle、Task Runtime、Task DAG Readiness、Audit、Trace Graph 等基础可视化。
- `codeagentcli plugin validate .` 通过。
- MOCO 外部项目 `codeagentcli.execute` dogfood 复跑通过，Run `run-codeagentcli-execute-refresh-20260615` validated。
- dogfood 脚本已支持生成 Markdown 验收报告和缺失 evidence 的 recovery demo。
- 最近全量测试：`npm test` 234 通过。

## 核心未完成能力清单

- 云端真实对接：Runtime -> Cloud run sync 客户端、本地 mock receiver、Cloud -> Runtime 配置拉取客户端和 hash 冲突保护已补；鉴权、配置版本发布、真实服务端审计回传仍未完成。
- 真实项目 dogfood 的成品级验收包：在已完成 codeagentcli.execute 主链、报告生成、recovery demo、真实 trace pull 和 cloud sync JSON 基础上补 Workbench 操作闭环。
- ccrt / LLM Router 与 codeagentcli 的真实长任务同 correlation 精确归档。
- Workbench 操作闭环：Run 行内恢复入口和缺失 evidence 预填已补；补证据后重校验、跳转 trace / evidence / event 仍需继续。
- 成品级验收包：中文验收计划、基线验收报告生成器、Workbench 演示报告生成器和统一验收 runner 已固化；`--execute` 统一执行已通过，并覆盖本地 mock cloud 真实接收；多场景汇总、Workbench 操作录制和严格 trace correlation 报告仍需完成。
- 更完整的权限、策略、多租户、远端 registry 设计。
- 文档需要收敛成稳定阅读结构。

## 后续展开方式

### 第一阶段：收敛验收视图

目标：让项目状态一眼可验收。

- `progress_table.md` 作为唯一进度入口。
- 本文档作为完整需求对照入口。
- 补一个固定验收命令列表。
- 每次提交后同步最新 commit、测试结果、未完成项。

预计：2-4 小时。

### 第二阶段：真实 dogfood 验收

目标：证明 Harness_Next 不是只在测试里可用。

- 复用已有 MOCO dogfood 根目录或重新 clone 固定样例仓库。
- 使用 `scripts/dogfood-codeagentcli-execute.mjs` 和真实 `codeagentcli --plugin-dir ...` 复跑主链。
- 设置 `CCRT_TARGET=codeagentcli`，把真实 query trace 导入 Run。
- 增加失败恢复场景，产出 dogfood 验收报告。
- 继续把同 correlation trace 归档和 Workbench 操作闭环纳入报告。

预计：10-20 小时。

### 第三阶段：Workbench 操作闭环

目标：用户看到失败后能直接处理。

- Task graph 节点联动 trace / evidence / event detail。
- validation failure 缺失 evidence 预填已补；继续补 acceptance / constraint 失败处理入口。
- recovery / retry 操作入口。
- 操作结果写回 Evidence、Recovery、Trace。

预计：12-24 小时。

### 第四阶段：云端对接

目标：让云端配置成为 Harness_Next 的真实入口。

- Cloud API contract。
- 鉴权与租户模型。
- 配置版本、冲突、草稿、发布。
- 本地 Runtime 拉取配置。
- 本地执行状态、审计报告、证据摘要回传。

预计：24-40 小时。

## 当前建议

不要继续无限追加零散功能。下一步应优先做真实 dogfood 验收，因为它能暴露当前系统是否真的能服务一个外部项目；同时把 Workbench 操作闭环作为演示可用性的第二优先级。
