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
| Trace | 已满足首批 | ccrt import/pull、Workbench Trace Center、Evidence Detail、Trace Detail、record 级 correlation、Trace 图谱和节点联动已有 |
| Workbench | 已满足首批 | 中文主文案、Design Studio、Contract Editor、Run、Stage Graph、Evidence、Evidence / Trace 点击详情、Recovery、Recovery action detail、Recovery approval decision、Evolution、Trace Center、Trace 图谱节点联动已有；更完整的图谱式 detail 编排仍需增强 |
| Package Registry | 已满足首批 | publish/install/rollback/promote/pin/multi-scope/compatibility/signature/dependency graph/policy validation 已有 |
| CodeAgentCLI Adapter | 已满足首批 | plugin validate、hook bridge、真实宿主验证 |
| 多 Adapter Runtime | 已满足首批 | CodeAgentCLI、Git、CI、MCP、Human Approval manifest 和 Runtime executor 已接入 |
| Context Lifecycle | 部分满足 | 设计已定义；Load/Inject/Distill/Unload/Freeze/Promote 未完整产品化 |
| Governance / Audit | 部分满足 | 事件链、hash、文档边界已有；组织策略、审计、留存、外部锚点待补 |

## 3. 成品系统缺口

| 缺口 | 影响 | 下一步可验证动作 |
|---|---|---|
| Adapter Runtime 仍需外部 provider 深化 | GitHub、远端 CI、长期 MCP session 尚未形成 provider 生命周期治理 | 增加远端 provider adapter、session lifecycle 和 provider policy |
| Package Registry 仍需外部锚点 | 当前签名和 ledger 是本地治理，组织级不可抵赖不足 | 增加 external signature provider、remote audit anchor |
| Workbench Contract Editor 需深化 | 首批结构化 stage、transition、gate、capability binding 和 package preview 已完成；图形化编排、策略编辑和 PackageLock diff 仍需增强 | 增加流程图编辑、policy editor 和 PackageLock diff preview |
| Trace Explorer 仍需交互深化 | API 关联详情、evidence / trace 页面内点击加载、Trace 图谱和 evidence / trace / trace_record 节点联动已完成；event detail、recovery action 节点、缩放、筛选和展开折叠仍需补齐 | 增加 event detail、recovery action 节点和 trace graph 视图操作 |
| Workbench 详情交互仍需增强 | Runtime 与 Workbench 已有 stage graph、replay / rollback 事实、动作详情、evidence / trace 点击详情、adapter result 归一化详情、recovery approval 联动和首批 Trace 图谱；recovery graph 与图谱节点详情编排仍需补齐 | 增加 recovery graph view 和图谱节点详情联动 |
| Context Lifecycle 未产品化 | 长任务上下文治理仍主要停留在设计层 | 增加 context plan、freeze/promote event 和 validation |
| Human Approval Adapter 仍需审批生命周期深化 | request / decision 已有，expiry 和责任链还需加强 | 增加 decision source、expiry、scope validation |
| Git / CI Adapter 仍需 provider 扩展 | 本地 git commit 和本地 ci check 已有，远端 review / CI provider 还需补齐 | 增加 Git diff evidence、远端 CI check evidence 和 policy coverage |
| Governance Console 缺失 | 组织策略、审计和留存无法产品化查看 | 增加 governance policy snapshot、audit report API |
| Tamper-proof 外部锚点缺失 | 当前本地 hash chain 可验篡改，但不是不可篡改存储 | 增加 signed audit anchor 或远端 append-only store adapter |

## 4. 下一步优先级

优先级按“推动完整控制平面”排序：

1. Trace Explorer Interaction：补齐 event detail、recovery action 节点、筛选和展开折叠。
2. Package Registry 外部签名和远端审计锚点。
3. Workbench Contract Editor 深化：流程图编辑、policy editor 和 PackageLock diff preview。
4. Context Lifecycle：把 Load/Inject/Distill/Unload/Freeze/Promote 变成事件和验证规则。
5. Governance / Audit：组织策略、审计报告、外部锚点。

## 5. 当前选择

当前已推进完成：

```text
Workbench Contract Editor 首批结构化契约编辑
```

原因：

- Workbench 是成品系统入口。
- Contract Editor 让用户能把工程流程意图落成可编译 Spec。
- 保存后立即调用 Assembler 校验，避免 Workbench 生成 Runtime 不承认的契约。
- `contract.preview.json` 给后续审计、diff 和发布提供持久化锚点。

已落地点：

```text
stage contract editor
transition editor
gate contract editor
capability binding editor
trace / evolution editor
package spec writeback
package contract preview
workbench snapshot contract summary
```

验收命令：

```powershell
node --test test\workbench.test.mjs --test-name-pattern "contract editor"
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
```
