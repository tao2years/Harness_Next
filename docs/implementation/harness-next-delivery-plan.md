# Harness_Next 工程实施计划

日期：2026-06-13

## 1. 实施原则

成品架构一次定义，工程能力分批激活。

实施批次不改变以下边界：

- Design / Spec / Package / Instance / Runtime / Run / Evidence / Evolution 主链路。
- PackageLock 与 InstanceLock 的不可变语义。
- Event Ledger 作为运行事实权威。
- Evidence 作为 gate 判定依据。
- Trace 作为观测材料。
- Evolution candidate 需要审查后提升。
- Adapter 只提供能力接入，不拥有流程语义。

## 2. 批次 A：可信运行主链

目标：在真实项目中跑出一次可信 Run，使 Runtime 能阻断缺证据完成、记录事实、生成 checkpoint 和 validation report。

交付：

- `.harness/` 项目目录协议。
- Spec、Package、Instance 的文件协议。
- Run 目录协议。
- `events.jsonl` hash-chained event ledger。
- `state.json` projection。
- Policy decision。
- Evidence record。
- Checkpoint record。
- Validation report。
- CodeAgentCLI Runtime Host Adapter。
- ccrt trace ref 接入。
- 基础 failure code 与 recovery next action。

验收：

- Run 必须有 PackageLock、InstanceLock、event ledger、state projection。
- 缺少 required evidence 时不能 complete。
- agent summary 不能单独满足 gate。
- lock drift、event hash drift、evidence hash drift 能被 validation 发现。
- CodeAgentCLI hook 能生成 normalized event。
- ccrt 不可用时 Run 仍可执行。
- MOCO dogfood 能生成可信 Run 记录。

## 3. 批次 B：协议产品化

目标：把批次 A 中的运行协议固化为可复用、可校验、可编译的产品协议。

交付：

- 完整 Spec schema。
- Template 文件协议。
- Assembler。
- Package manifest。
- PackageLock 标准格式。
- Instance schema。
- InstanceLock 标准格式。
- Evidence schema。
- Checkpoint schema。
- RecoveryPlan schema。
- Adapter manifest schema。

验收：

- Spec 可编辑、可审查、可 diff。
- Package 可复现编译。
- Package hash 与 generated plan hash 稳定。
- Instance 可绑定不同 repo、environment、actor、adapter。
- 修改 PackageLock 或 InstanceLock 会触发 validation fail。
- Adapter 必须声明 enforced、observed、unsupported 覆盖等级。

## 4. 批次 C：Workbench 与 Registry

目标：让用户通过工作台配置工程流程意图，并通过 Registry 管理可复用 Package。

交付：

- Design Studio。
- Template list。
- Stage graph editor。
- Stage contract editor。
- Capability binding UI。
- Evidence contract UI。
- Package Registry。
- Instance Console。
- Run Console。
- Evidence timeline。
- Checkpoint / Recovery view。

验收：

- Workbench 只写 Design、Spec、Template、Instance draft。
- Runtime 只读取 PackageLock 与 InstanceLock。
- Registry 支持版本、安装、回滚、deprecate、compatibility check。
- Run Console 所见状态能从 event ledger 重建。

## 5. 批次 D：多 Adapter Runtime

目标：扩展能力接入，同时保持统一事件、策略、证据和 checkpoint 模型。

交付：

- MCP Adapter。
- Git / GitHub Adapter。
- CI Adapter。
- Human Approval Adapter。
- Artifact Storage Adapter。
- Notification Adapter。
- 多 agent lease。
- command wrapper 或 sandbox integration。

验收：

- 每个 Adapter 都提供 manifest。
- 每次受控 mutation 都有 policy decision。
- observed action 必须有后置校验。
- unsupported action 默认不能满足 required gate。
- Human approval 必须结构化、限域、可审计。
- 多 agent 并发通过 lease 或 stage scope 仲裁。

## 6. 批次 E：Recovery、Evolution 与 Governance

目标：形成完整的失败恢复、经验提升和组织治理闭环。

交付：

- Checkpoint graph。
- Replay recovery。
- Logical recovery。
- Workspace recovery。
- Recovery approval。
- Trace Explorer。
- LessonCandidate。
- Evolution review。
- Rule / Template / Package promotion。
- Organization policy。
- Audit console。
- Retention policy。

验收：

- 失败可定位到 event、stage、actor、adapter、evidence、checkpoint。
- 恢复计划能说明风险、影响产物、所需审批和恢复后验证。
- Recovery 不绕过 validation。
- LessonCandidate 有 supporting evidence。
- Evolution promotion 必须生成新 Rule、Template、Package 或 Policy 版本。
- 组织级审计能追溯 Package 编译、Instance 创建、Run 事实、Evidence、Approval、Recovery、Evolution。

## 7. Dogfood 场景

MOCO dogfood 用于验证真实 brownfield 项目中的控制能力。

验证命令形态：

```powershell
codeagentcli --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness run --request '/harness 重构本项目'"
```

带 trace provider 的验证形态：

```powershell
$env:CCRT_TARGET="codeagentcli"
ccrt --dangerously-skip-permissions --plugin-dir D:\harness_repos\Harness_Next -p "/harness run --request '/harness 重构本项目'"
```

Dogfood 判定重点：

- 是否生成完整 Run 事实。
- 是否正确捕获 CodeAgentCLI host event。
- 是否把 ccrt 保存为 trace ref。
- 是否区分 command result、diff、test、review 等 Evidence。
- 是否在缺证据时阻断完成。
- 是否生成可执行 recovery next action。

## 8. 实施风险

- 把 CodeAgentCLI 写成架构中心。
- 把 trace 当 evidence。
- 把 state projection 当事实源。
- 把 agent summary 当 gate。
- 把旧流程固化进 Runtime Kernel。
- Adapter 不声明覆盖等级。
- Recovery 绕过 validation。
- Evolution 自动修改正式规则。

这些风险必须通过对象模型、验证器和文档入口同时约束。
