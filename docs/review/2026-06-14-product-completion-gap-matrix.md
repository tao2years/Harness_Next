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
| Recovery | 部分满足 | plan、execute、rerun validation 已有；replay/rollback 待补 |
| Trace | 部分满足 | ccrt import/pull、Workbench Trace Center 已有；detail/correlation 待补 |
| Workbench | 部分满足 | Design Studio、Run、Evidence、Recovery、Evolution、Trace Center 已有；stage graph/detail 待补 |
| Package Registry | 部分满足 | publish/install/rollback/pin/compatibility 已有；签名、依赖、promote、多级 scope 待补 |
| CodeAgentCLI Adapter | 已满足首批 | plugin validate、hook bridge、真实宿主验证 |
| 多 Adapter Runtime | 未满足 | MCP、Git/GitHub、CI、Human Approval 尚未形成统一 adapter registry |
| Context Lifecycle | 部分满足 | 设计已定义；Load/Inject/Distill/Unload/Freeze/Promote 未完整产品化 |
| Governance / Audit | 部分满足 | 事件链、hash、文档边界已有；组织策略、审计、留存、外部锚点待补 |

## 3. 成品系统缺口

| 缺口 | 影响 | 下一步可验证动作 |
|---|---|---|
| Adapter Runtime 没有统一 registry | MCP、Git、CI、Human Approval 无法以同一协议接入 | 增加 adapter manifest registry、coverage level、capability invocation schema |
| Package Registry 缺签名与依赖解析 | Package 仍偏本地治理，跨包复用和组织发布不足 | 增加 package signature、dependencies、promote、多级 scope resolution |
| Workbench 缺 stage graph 与 detail 页面 | 用户无法完整配置和审查业务流程图 | 增加 stage graph snapshot 和 stage contract editor |
| Trace Explorer 只有摘要 | 排障时无法关联 event、evidence、checkpoint | 增加 trace detail API 和 correlation view |
| Recovery 仍偏计划与重验 | 失败恢复没有形成 replay / rollback 控制面 | 增加 checkpoint replay、artifact rollback、workspace recovery approval |
| Context Lifecycle 未产品化 | 长任务上下文治理仍主要停留在设计层 | 增加 context plan、freeze/promote event 和 validation |
| Human Approval Adapter 未实现 | 内部 approval 模型已有，但外部人工审批接入不足 | 增加 human adapter manifest、decision source、expiry、scope validation |
| Git / CI Adapter 未实现 | delivery、test、review 证据缺真实外部系统来源 | 增加 Git diff evidence、CI check evidence 和 policy coverage |
| Governance Console 缺失 | 组织策略、审计和留存无法产品化查看 | 增加 governance policy snapshot、audit report API |
| Tamper-proof 外部锚点缺失 | 当前本地 hash chain 可验篡改，但不是不可篡改存储 | 增加 signed audit anchor 或远端 append-only store adapter |

## 4. 下一步优先级

优先级按“推动完整控制平面”排序：

1. Package Registry 治理深化：签名、依赖兼容、promote、多级 scope、install event ledger。
2. Adapter Runtime：统一 adapter manifest、coverage level、capability invocation、adapter event。
3. Workbench Stage Graph / Contract Editor：让用户真正配置完整工程流程意图。
4. Trace Explorer Detail：让 trace 与 run event、evidence、checkpoint 关联。
5. Recovery Replay / Rollback：让 checkpoint 从记录变成可恢复控制面。
6. Context Lifecycle：把 Load/Inject/Distill/Unload/Freeze/Promote 变成事件和验证规则。
7. Governance / Audit：组织策略、审计报告、外部锚点。

## 5. 当前选择

下一块实现选择：

```text
Package Registry 治理深化
```

原因：

- Package 是 Design / Spec 到 Runtime 的冻结契约。
- Registry 是成品系统复用、版本、组织治理和安装安全的关键边界。
- 当前已有基础 Registry，适合在现有测试上继续 TDD。
- 依赖、签名、promote、多级 scope 和 install event ledger 能直接加强完整控制平面。

首批落地点：

```text
package dependencies
package signature
install event ledger
```

验收命令：

```powershell
node --test test\package-registry.test.mjs
npm test
codeagentcli plugin validate D:\harness_repos\Harness_Next
```
