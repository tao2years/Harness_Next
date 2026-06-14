# Harness_Next 成品系统缺口矩阵

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`  
依据：原始需求、成品系统架构、工程实施计划、当前代码、当前测试、两个只读审视代理结论。

## 1. 成品目标

Harness_Next 的目标是一套面向软件工程生命周期的 Agentic Runtime 控制平面。

主链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

产品边界：

```text
Workbench 是入口
Assembler 是编译器
Package / Instance 是冻结契约
Runtime Kernel 是事实生产者
Event Ledger 是运行事实权威
Evidence 是 gate 判定依据
Trace 是观测材料
Recovery 是失败恢复控制面
Evolution 是经审查的经验提升机制
```

## 2. 当前真实能力

| 能力域 | 当前状态 | 当前证据 |
|---|---|---|
| 产品定位与对象模型 | 已满足 | `docs/design/harness-next-product-architecture.md` |
| 中文文档入口 | 已满足 | `docs/INDEX.md`、`docs/READING_ORDER.md`、`docs/PROGRESS.md` |
| Spec / Package / Instance 文件协议 | 已满足首批 | package compile、publish、install、run start 测试 |
| Assembler | 已满足首批 | 多阶段 spec 编译、transition 校验、adapter binding 校验 |
| Runtime Kernel 主链 | 已满足首批 | run、validate、advance、recover、evidence、trace、evolution 测试 |
| Event Ledger | 已满足首批 | hash chain、tamper detection、concurrent append 测试 |
| Evidence Gate | 已满足首批 | command、file artifact、artifact snapshot、drift validation 测试 |
| Policy / Approval | 已满足首批 | deny、unsupported、require_approval、decision validation 测试 |
| Stage Transition | 已满足首批 | gate、condition、all/any/not/always 测试 |
| Checkpoint | 已满足首批 | event、package、instance、state hash 锚定测试 |
| Recovery | 已满足首批 | plan、execute、checkpoint replay、artifact snapshot restore、rerun validation、恢复事件和 artifact restore approval 保护已有；工作区级恢复策略仍需扩展 |
| Trace | 已满足首批 | ccrt import/pull、Workbench Trace Center、Evidence Detail、Trace Detail、Event Detail、record 级 correlation、Trace 图谱、节点联动、recovery execution、recovery action 节点、节点筛选、边关系折叠、节点摘要展开、缩放和同名 trace record 身份保护已有 |
| Workbench | 已满足首批 | 中文主文案、Design Studio、Contract Editor、Run、Stage Graph、Evidence、Evidence / Trace 点击详情、Event Detail、Recovery、Recovery action detail、Recovery approval decision、Evolution、Trace Center、Trace 图谱节点联动和 Trace 图谱视图控制已有；跨 run 对比、审计查询和更多治理视图仍需增强 |
| Package Registry | 已满足首批 | publish/install/rollback/promote/pin/multi-scope/compatibility/signature/dependency graph/policy validation/audit anchor 已有 |
| CodeAgentCLI Adapter | 已满足首批 | plugin validate、hook bridge、真实宿主验证 |
| 多 Adapter Runtime | 已满足首批 | CodeAgentCLI、Git、CI、MCP、Human Approval manifest 和 Runtime executor 已接入 |
| Context Lifecycle | 部分满足 | `context_plan`、context.loaded、context.injected、context.frozen 和 frozen context hash 已进入运行事实；distill、unload、promote API 与 Workbench 展示仍需深化 |
| Governance / Audit | 部分满足 | 事件链、hash、文档边界已有；组织策略、审计、留存、外部锚点待补 |

## 3. 成品系统缺口

| 缺口 | 影响 | 下一步可验证动作 |
|---|---|---|
| Adapter Runtime 仍需外部 provider 深化 | GitHub、远端 CI、长期 MCP session 尚未形成 provider 生命周期治理 | 增加远端 provider adapter、session lifecycle 和 provider policy |
| Package Registry 仍需远端锚点 provider | 当前签名、ledger 和 audit anchor 是本地文件型治理，组织级不可抵赖仍需远端 append-only provider | 增加 remote audit anchor provider 和外部签名 provider |
| Workbench Contract Editor 需深化 | 首批结构化 stage、transition、gate、capability binding 和 package preview 已完成；图形化编排、策略编辑和 PackageLock diff 仍需增强 | 增加流程图编辑、policy editor 和 PackageLock diff preview |
| Trace Explorer 仍需跨 run 与审计联动 | API 关联详情、evidence / trace 页面内点击加载、Trace 图谱、evidence / trace / trace_record / event 节点联动、recovery action 节点、筛选、边关系折叠、节点摘要展开和缩放已完成；跨 run 对比、按 correlation 聚焦和审计查询联动仍需增强 | 增加跨 run trace 对比、correlation 聚焦视图和 audit report 联动 |
| Workbench 详情交互仍需增强 | Runtime 与 Workbench 已有 stage graph、replay / rollback 事实、动作详情、evidence / trace 点击详情、adapter result 归一化详情、recovery approval 联动和首批 Trace 图谱；recovery graph 与图谱节点详情编排仍需补齐 | 增加 recovery graph view 和图谱节点详情联动 |
| Context Lifecycle 仍需后续动作产品化 | context plan、load、inject 和 freeze 已进入运行事实；distill、unload、promote、drift validation 和 Workbench 展示仍需补齐 | 增加 context distill/unload/promote API、drift validation 和 Workbench Context 面板 |
| Human Approval Adapter 仍需审批生命周期深化 | request / decision 已有，expiry 和责任链还需加强 | 增加 decision source、expiry、scope validation |
| Git / CI Adapter 仍需 provider 扩展 | 本地 git commit 和本地 ci check 已有，远端 review / CI provider 还需补齐 | 增加 Git diff evidence、远端 CI check evidence 和 policy coverage |
| Governance Console 缺失 | 组织策略、审计和留存无法产品化查看 | 增加 governance policy snapshot、audit report API |
| Tamper-proof 远端存储缺失 | 当前本地 hash chain 和 audit anchor 可验篡改，但不是不可篡改存储 | 增加远端 append-only store adapter |

## 4. 下一步优先级

优先级按“推动完整控制平面”排序：

1. Instance 冻结范围深化：覆盖 repo set、workspace、权限、审批、adapter、secret 和 policy overrides。
2. Governance / Audit：展示 registry audit anchor、package promote/install、策略快照和审计报告。
3. Context Lifecycle：补齐 distill、unload、promote API、drift validation 和 Workbench Context 面板。
4. Workbench Contract Editor 深化：流程图编辑、policy editor 和 PackageLock diff preview。
5. 远端 provider：remote audit anchor provider、远端 Git / CI provider 和长期 MCP session lifecycle。

## 5. 当前选择

当前已推进完成：

```text
Context Lifecycle 运行事实
```

原因：

- Context 是 Runtime 构建 scoped context、Policy、Evidence、Trace、Recovery 和 Evolution 的共同输入。
- `context_plan` 进入 PackageLock 后，用户流程意图中的上下文边界不再停留在设计文档。
- Run 启动时记录 context.loaded、context.injected 和 context.frozen，让上下文成为可追溯运行事实。
- frozen context hash 给后续 drift validation、Recovery 和 Evolution promotion 提供锚点。

已落地点：

```text
context_plan package lock output
context plan runtime materialization
context.loaded event
context.injected event
context.frozen event
frozen context hash
```

验收命令：

```powershell
node --test test\assembler.test.mjs --test-name-pattern "context lifecycle"
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
```
