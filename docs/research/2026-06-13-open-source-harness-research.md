# 开源 Harness / SDD / Agent Runtime 调研

日期：2026-06-13

## 1. 调研目的

本调研用于回答：Harness_Next 应该从已有开源系统借鉴什么，又必须避免什么。

结论先行：

- 借鉴 artifact-first、spec-first、run trace、sandbox/adapter、trajectory replay。
- 不照搬任何一个系统。
- Harness_Next 的核心差异是 Runtime 控制平面：Context、Policy、Hook、Checkpoint、Evidence、Recovery、Trace、Evolution。

## 2. 调研对象

本地保留了 README 快照，路径在：

`D:\harness_repos\Harness_Next\ref_material\open_source_research_docs`

调研项目：

- GitHub Spec Kit
- OpenSpec
- BMAD Method
- Agent OS
- HKUDS OpenHarness
- Open SWE
- OpenHands Software Agent SDK
- mini-swe-agent

## 3. GitHub Spec Kit

可借鉴：

- spec-first / artifact-first 的工程习惯。
- constitution、spec、plan、tasks、implement 的分层。
- 把 spec 当作可执行协作资产，而不是一次性文档。

不照搬：

- 它更偏 SDD 文档流，不是 Runtime 控制内核。

对 Harness_Next 的启发：

- Spec 是用户意图，Package 是编译后的控制资产，Run 是执行事实。三者不能混。

## 4. OpenSpec

可借鉴：

- `.harness/changes/{change-id}/proposal/spec/design/tasks/archive` 这类 brownfield-friendly 变更目录。
- 轻量提案、规格、任务拆分。

不照搬：

- OpenSpec 的治理强度不够，缺少 Runtime policy/evidence/checkpoint/recovery。

对 Harness_Next 的启发：

- 保留 `changes/`，但 completion 必须由 Runtime evidence gate 决定。

## 5. BMAD Method

可借鉴：

- scale-adaptive workflow。
- 根据任务复杂度选择 Lite / Standard / Full。
- 角色和能力描述有助于 agent 协作。

不照搬：

- 不把 persona 表演当成 Runtime 权威。

对 Harness_Next 的启发：

- 模板可以有强度等级，但 Assembler 不能偷偷发明用户意图。

## 6. Agent OS

可借鉴：

- standards / instructions / product context 的长期沉淀。
- 面向项目的 rules/context discovery。

不照搬：

- 不把规则目录等同于 Runtime 控制。

对 Harness_Next 的启发：

- `.harness/rules/` 是 Context/Policy 的输入，不是执行事实。

## 7. HKUDS OpenHarness

可借鉴：

- tools、skills、memory、permissions、hooks、MCP、tasks、coordinator、config、UI 等能力地图。
- dry-run readiness 和 JSON/stream-json 输出思想。

不照搬：

- OpenHarness 更像 agent framework / harness infra；Harness_Next 是软件工程生命周期控制平面。

对 Harness_Next 的启发：

- 首批工程实施可以做 readiness、event feed、trace link，但不做完整 agent framework。

## 8. Open SWE

可借鉴：

- sandbox、tool adapter、middleware、GitHub/Slack/Linear 触发、subagent、PR 流程。

不照搬：

- 首批工程实施不做云 sandbox、不做自动 PR、不做外部触发平台。

对 Harness_Next 的启发：

- Adapter 边界要清晰。CodeAgentCLI 是首个 Runtime Host Adapter，其他 adapter 进入后续批次。

## 9. OpenHands Software Agent SDK

可借鉴：

- Agent / Conversation / Tool / Workspace 抽象。
- SDK 化边界。

不照搬：

- Harness_Next 不直接做通用 agent SDK。

对 Harness_Next 的启发：

- Runtime Kernel 与 Adapter 要解耦，后续可支持不同 agent host。

## 10. mini-swe-agent

可借鉴：

- 简单可审计 loop。
- trajectory replay。
- subprocess action 透明记录。

不照搬：

- Harness_Next 不只是一条 agent loop，而要有 Spec/Package/Instance/Run 的治理结构。

对 Harness_Next 的启发：

- 首批工程实施要聚焦可信运行主链，保持可重放、可检查。

## 11. 横向结论

1. 文档和 artifact 是工程协作资产，但不能替代 Runtime truth。
2. Run 事实必须是 append-only event + evidence，而不是 agent 总结。
3. Evidence 要机器可验，Markdown 只能辅助解释。
4. Recovery 不能靠重新 prompt，要有 checkpoint 和 failure classification。
5. Evolution 只能先产出 candidate，不能自动改规则。
6. UI 和 marketplace 都应在 Runtime Kernel 可信后再做。

## 12. 对 Harness_Next 的落地影响

首批工程实施必须做：

- CodeAgentCLI 插件骨架
- `.harness/` 文件协议
- run-local PackageLock / InstanceLock
- hash-chained `events.jsonl`
- machine evidence
- metadata checkpoint
- deterministic validate
- MOCO blocked-but-trustworthy dogfood

后续批次处理：

- full UI
- marketplace
- custom hook SDK
- multi-agent orchestration
- cloud sandbox
- automatic delivery
- automatic Evo promotion
