# Harness_Next 文档索引

## 当前进度

1. `docs/PROGRESS.md`
   项目整体进度、已完成能力、验证状态、后续优先级和当前风险。
2. `docs/trace/2026-06-15-auto-driver-daemon-cloud-config.md`
   Auto Driver Daemon 云端配置来源，记录 ProjectProfile 与 RunRequest 如何驱动 daemon interval、lock TTL、max runs、stale job 和 retry limit。
2. `docs/trace/2026-06-15-lifecycle-recovery-governance-audit.md`
   Lifecycle Recovery Governance Audit，记录 lifecycle recovery phase 如何进入 Governance Audit coverage、finding 和 Workbench 治理面板。
2. `docs/trace/2026-06-15-workbench-approval-signal-autofill.md`
   Workbench Approval Signal Autofill，记录 Stage Execution、Auto Driver 和 Recovery approval signal 如何进入 snapshot 待审批队列并自动带入审批表单。
2. `docs/trace/2026-06-15-auto-driver-scheduler-daemon.md`
   Auto Driver Scheduler Daemon，记录 scheduler tick 从一次性调用进入部署级 lock、循环托管、daemon session 和 Workbench 可观测面的实现。
2. `docs/trace/2026-06-15-lifecycle-recover-runtime-api.md`
   Lifecycle Recover Runtime API，记录生命周期恢复从 phase 建议动作进入 Runtime API、CLI、Workbench 和恢复事实目录的实现。
2. `docs/design/cloud-user-config-fields.md`
   云端用户配置项清单，面向产品/API 对接梳理用户需要填写的字段、系统生成对象和字段进入运行链路的位置。
2. `docs/design/cloud-config-contract.md`
   云端用户配置契约，定义 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest 与锁定产物边界。
2. `docs/trace/2026-06-15-cloud-project-profile-defaults.md`
   云端 ProjectProfile 默认值推导，记录项目级 runtime、trace、target path、owner 如何进入 HarnessSpec、InstanceConfig 和 RunRequest 默认草稿。
2. `docs/trace/2026-06-15-cloud-config-governance-findings.md`
   云端配置校验进入治理审查，记录 schema validation 如何进入 Governance Audit Report 和发布前审查阻断。
2. `docs/trace/2026-06-15-project-profile-default-policy-sets.md`
   ProjectProfile 默认策略集治理审查，记录 `default_policy_set_ids` 如何解析到正式治理事实并生成发布门禁 finding。
2. `docs/trace/2026-06-15-cloud-config-governance-linkage.md`
   Cloud Config Center 与治理审计联动，记录配置中心如何展示默认策略集解析结果并跳转 Governance finding。
2. `docs/trace/2026-06-15-workbench-cloud-config-governance-panel.md`
   Workbench 云端配置治理面板，记录 Cloud Config coverage 和 finding 如何进入 Governance Audit 可视化面。
2. `docs/trace/2026-06-15-cloud-run-request-to-run.md`
   云端 RunRequest 草稿进入 Run 启动链路的实现和验证记录。
2. `docs/trace/2026-06-15-cloud-instance-config-to-instance.md`
   云端 InstanceConfig 草稿进入 Instance Wizard、生成 InstanceLock 和字段映射的实现记录。
2. `docs/trace/2026-06-15-cloud-harness-spec-to-runtime.md`
   云端 HarnessSpec 草稿直接进入 Package 发布与 Lifecycle 启动主链路的实现和验证记录。
2. `docs/trace/2026-06-15-workbench-cloud-config-center.md`
   Workbench 云端配置契约中心，覆盖四类用户配置草稿、schema 校验、保存 API、事件账本和 UI 入口。
2. `docs/trace/2026-06-15-cloud-config-json-schema.md`
   云端配置 JSON Schema，覆盖 ProjectProfile、HarnessSpec、InstanceConfig 与 RunRequest 的机器校验。
2. `docs/trace/2026-06-15-stage-executor-hook-gateway-slots.md`
   Runtime Stage Executor 内部 before_stage / after_stage / before_capability / after_capability 接入 Hook Gateway 的实现和验证记录。
2. `docs/trace/2026-06-15-hook-gateway-runtime.md`
   Hook Gateway Runtime、host hook 到 internal slot、policy decision、hook_gateway evidence 和 Workbench audit surface。
2. `docs/trace/2026-06-15-runtime-stage-executor.md`
   Runtime Stage Executor、当前 stage capability 自动执行、adapter_result evidence、validation / advance 和执行记录。
2. `docs/trace/2026-06-15-stage-executor-resume.md`
   Stage Executor Resume、stage execution 最新指针、blocked validation 恢复、CLI / Workbench resume 入口和验证记录。
2. `docs/trace/2026-06-15-hook-gateway-approval-wait-resume.md`
   Hook Gateway Approval Wait / Resume、Runtime 内部 require_approval 信号、adapter approval request 和 stage resume 闭环。
2. `docs/trace/2026-06-15-auto-driver-lease-resume.md`
   Auto Driver Lease / Resume、自动驱动租约、暂停、恢复、CLI / Workbench 入口和 snapshot 可观察性。
2. `docs/trace/2026-06-15-auto-driver-worker-lease-renewal.md`
   Auto Driver Queue / Worker / Lease Renewal、自动驱动队列、worker 领取、lease 续约、过期和抢占保护。
2. `docs/trace/2026-06-15-auto-driver-scheduler-heartbeat.md`
   Auto Driver Scheduler / Heartbeat / Stale Retry、跨 run 调度 tick、worker 心跳、stale job retry 和失败事实。
2. `docs/trace/2026-06-15-lifecycle-recovery-view.md`
   Lifecycle Recovery Phase View、生命周期恢复 phase 汇总、Auto Driver queue / scheduler / recovery plan 状态和建议动作。
2. `docs/review/2026-06-15-full-requirements-current-audit.md`
   完整需求当前审计、已完成能力、剩余核心缺口和最高优先级。
2. `docs/trace/2026-06-15-lifecycle-detail.md`
   Lifecycle Detail 聚合 lifecycle event、run event、evidence、trace、context、recovery、evolution 和 audit finding。
2. `docs/trace/2026-06-15-lifecycle-orchestrator.md`
   Lifecycle Orchestrator 成品主链路入口、Runtime / CLI / Workbench API、`.harness/lifecycle/` 事实目录和验证记录。
2. `docs/trace/2026-06-15-formalized-evolution-governance-runtime.md`
   Formalized Evolution governance 纳入 Governance Audit coverage、Workbench Trace Graph 和 Runtime policy decision。
2. `docs/trace/2026-06-15-evolution-draft-formalization.md`
   Evolution draft formalization review / apply、正式治理落点、事件与 Workbench API。
2. `docs/trace/2026-06-15-evolution-promotion-drafts.md`
   Evolution promotion 到 rule / template / policy 草案、formalization gate 和 Workbench draft 摘要。
2. `docs/trace/2026-06-15-governance-evolution-candidates.md`
   Governance Audit 连续治理失败进入 Evolution candidate、review / promotion 边界和 Workbench 提取入口。
2. `docs/trace/2026-06-15-governance-trace-graph.md`
   Governance Trace Graph、provider / receipt / audit 治理节点、图谱边关系和 Workbench 过滤器。
2. `docs/trace/2026-06-15-receipt-online-verification.md`
   Receipt 在线重验、透明日志 inclusion proof、verification ledger、Governance Audit coverage 和 Workbench 在线重验入口。
2. `docs/trace/2026-06-15-provider-x509-certificate-chain.md`
   Provider X.509 Certificate Chain、证书链校验、X.509 verification ledger、Governance Audit coverage 和 Workbench X.509 展示。
2. `docs/trace/2026-06-15-provider-jwks-pin-policy-rules.md`
   Provider JWKS Pin Policy Rules、团队安全规则、pin policy ledger、Governance Audit coverage 和 Workbench Provider Pin Policy 入口。
2. `docs/trace/2026-06-15-provider-jwks-refresh-recovery-policy.md`
   Provider JWKS Refresh Failure Recovery Policy、恢复计划、自动/人工动作、Governance Audit coverage 和 Workbench 恢复入口。
2. `docs/trace/2026-06-15-provider-jwks-stale-auto-refresh.md`
   Provider JWKS Stale Auto Refresh、stale key 扫描、脱敏 endpoint path、自动刷新和 refresh ledger 记录。
2. `docs/trace/2026-06-15-provider-key-status-ledger.md`
   Provider Key Status Ledger、key lifecycle 状态变更账本、Governance Audit coverage 和 Workbench Provider Key Status 记录。
2. `docs/trace/2026-06-15-workbench-provider-management.md`
   Workbench Provider 管理视图、Provider Trust Summary、key refresh ledger、remote JWKS source 和脱敏展示记录。
2. `docs/trace/2026-06-15-provider-jwks-stale-cache-policy.md`
   Provider JWKS Stale Cache Policy、max-age、stale_after、jwks_cache_stale finding 和 stale coverage 记录。
2. `docs/trace/2026-06-15-provider-jwks-refresh-findings.md`
   Provider JWKS Refresh Findings、refresh ledger、missing kid / pin mismatch finding 和 coverage 记录。
2. `docs/trace/2026-06-15-provider-jwks-pinning.md`
   Provider JWKS Pinning、远程 JWKS selected key hash pin、错误 pin 阻断和 source pin metadata 记录。
2. `docs/trace/2026-06-15-provider-remote-jwks-refresh.md`
   Provider Remote JWKS Refresh、远程 JWKS URL 拉取、刷新、source metadata 和 URL secret 不落盘记录。
2. `docs/trace/2026-06-15-provider-jwk-trust-material.md`
   Provider JWK Trust Material、JWK / JWKS 输入、canonical JWK 持久化和 Ed25519 JWK 验签记录。
2. `docs/trace/2026-06-15-provider-key-status-governance.md`
   Provider Key Status Governance、单 key revoked / suspended / trusted 状态治理、active key 切换和审计分层记录。
2. `docs/trace/2026-06-14-provider-key-rotation.md`
   Provider Key Rotation、多 key trust bundle、按 key_id 验签和历史 receipt 复核记录。
2. `docs/trace/2026-06-14-provider-ed25519-verification.md`
   Provider Ed25519 真实验签、public key trust material、cryptographic receipt count 和签名篡改 finding 记录。
2. `docs/trace/2026-06-14-template-registry-governance.md`
   Template Registry 治理操作、promote、rollback、deprecate、channel history、ledger 事件和 Workbench 治理入口记录。
2. `docs/trace/2026-06-14-template-registry-channel.md`
   Template Registry、模板发布通道、版本签名、channel 解析和 requested/resolved 实例化记录。
3. `docs/trace/2026-06-14-template-parameters-versioning.md`
   Template Parameters、模板版本、参数 schema、变量替换、参数 hash 和 Workbench/CLI 参数入口记录。
4. `docs/trace/2026-06-14-instance-wizard.md`
   Instance Wizard、change workspace 到 InstanceLock、`source_ref`、`wizard.json` 和 Workbench 实例向导记录。
5. `docs/trace/2026-06-14-template-center-instantiation.md`
   Template Center、工作区模板、模板实例化、`template.instantiation.json` 和 Workbench 模板中心记录。
4. `docs/trace/2026-06-14-provider-trust-bundle.md`
   Provider Trust Bundle、`.harness/governance/anchor-providers.json`、`trust provider-add`、provider trusted / untrusted finding 和 coverage 记录。
3. `docs/trace/2026-06-14-anchor-receipt-verification.md`
   Anchor Receipt Verification、receipt hash / signature 验证、失败 finding、coverage 计数和 Workbench 展示记录。
4. `docs/trace/2026-06-14-remote-anchor-provider.md`
   Remote Anchor Provider、registry/report anchor 远端 receipt、Workbench Provider URL 和发布前审查 receipt 记录。
5. `docs/trace/2026-06-14-governance-report-anchor.md`
   Governance Audit Report Hash 锁定、report anchor chain、Workbench 锁定入口和发布前审查门记录。
6. `docs/trace/2026-06-14-workbench-context-detail-linkage.md`
   Workbench Context 详情联动、Context 到 Event / Evidence / Trace / Recovery / Audit finding 的追溯链路记录。
7. `docs/trace/2026-06-14-contract-review-explainability.md`
   Contract Review Explainability、字段级 PackageLock diff、review / audit finding 展示和从 change 卡片跳到 Governance Audit Report Detail 的记录。
7. `docs/trace/2026-06-14-contract-publication-governance-review.md`
   Contract Editor 发布前治理审查门、`publish.review.json`、PackageLock diff / Policy / Context / Governance Audit Report 合并审查和发布阻断记录。
8. `docs/trace/2026-06-14-governance-audit-drilldown.md`
   Governance Audit Report 详情、finding_id、typed refs、Workbench drilldown 和发布前审查证据层记录。
7. `docs/trace/2026-06-14-promoted-context-governance.md`
   Promoted Context Governance、结构化评审、规则库晋升、drift 门禁和审计报告联动记录。
8. `docs/trace/2026-06-14-governance-audit-report.md`
   Governance Audit Report、Runtime 报告生成、CLI、Workbench API、Context Drift 和 Policy Violation 审计联动记录。
7. `docs/trace/2026-06-14-context-drift-validation.md`
   Context Drift Validation、source / frozen / distilled / promoted target 漂移校验和 Workbench 展示记录。
8. `docs/trace/2026-06-14-context-lifecycle-actions.md`
   Context distill / unload / promote Runtime API、CLI、Workbench API、操作面和运行事实记录。
9. `docs/trace/2026-06-14-workbench-contract-policy-diff.md`
   Workbench Contract Editor 显式 Policy JSON、编译后锁定契约预览和 section-level PackageLock diff 记录。
10. `docs/trace/2026-06-14-instance-aware-policy-violation.md`
   Instance-aware policy validation、运行时边界拒绝、`policy_violation` evidence 和 Governance / Audit 汇总记录。
11. `docs/trace/2026-06-14-workbench-context-lifecycle.md`
   Workbench Context 生命周期控制面、context plan、loaded / injected / frozen 事件和 frozen hash 记录。
12. `docs/trace/2026-06-14-workbench-governance-audit.md`
   Workbench 治理审计控制面、registry ledger、audit anchor、policy snapshot 和 Instance / Run scope 记录。
13. `docs/trace/2026-06-13-codeagentcli-e2e.md`
   本机 `codeagentcli` 真实宿主端到端验证记录。
5. `docs/trace/2026-06-13-assembler-spec-package.md`
   Spec 到 Package Assembler 的产品化记录。
6. `docs/trace/2026-06-13-moco-dogfood-stage-flow.md`
   MOCO 真实项目副本上的多阶段 Harness run 记录。
7. `docs/trace/2026-06-13-policy-runtime-enforcement.md`
   Package policy 进入 Runtime command evidence 链路的执行记录。
8. `docs/trace/2026-06-13-approval-broker.md`
   `require_approval` 的结构化审批闭环记录。
9. `docs/trace/2026-06-13-transition-condition-runtime.md`
   Runtime 阶段转移条件执行记录。
10. `docs/trace/2026-06-13-recovery-executor.md`
   Recovery plan 执行器记录。
11. `docs/trace/2026-06-14-recovery-checkpoint-artifact-rollback.md`
   Recovery checkpoint replay 与 artifact rollback 记录。
10. `docs/trace/2026-06-13-ccrt-trace-import.md`
   ccrt trace 文件导入记录。
11. `docs/trace/2026-06-13-ccrt-trace-provider.md`
    ccrt SQLite / REST provider 拉取记录。
12. `docs/trace/2026-06-14-workbench-trace-center.md`
    Workbench Trace Center provider 拉取、trace 摘要展示和浏览器验证记录。
13. `docs/trace/2026-06-14-workbench-evidence-trace-detail.md`
    Workbench Evidence / Trace 详情关联、producer event 和 trace event 查询记录。
14. `docs/trace/2026-06-14-workbench-evidence-trace-click-detail.md`
    Workbench Evidence / Trace 卡片点击和键盘加载详情记录。
15. `docs/trace/2026-06-14-workbench-trace-graph.md`
    Workbench Trace 图谱、节点边投影和 correlation 关系展示记录。
16. `docs/trace/2026-06-14-workbench-recovery-approval.md`
    Workbench Recovery 审批联动、审批决策入口和中文主文案记录。
17. `docs/trace/2026-06-14-workbench-contract-editor.md`
    Workbench Contract Editor、结构化契约编辑和 Package 编译预览记录。
18. `docs/trace/2026-06-14-workbench-trace-graph-node-detail.md`
    Workbench Trace 图谱节点联动 Evidence Detail 与 Trace Detail 记录。
19. `docs/trace/2026-06-14-workbench-event-recovery-graph-detail.md`
    Workbench Event Detail、recovery execution 和 recovery action 图谱节点记录。
20. `docs/trace/2026-06-14-workbench-trace-graph-view-controls.md`
    Workbench Trace 图谱筛选、边关系折叠、节点摘要展开和缩放视图记录。
21. `docs/trace/2026-06-14-package-registry-audit-anchor.md`
    Package Registry 审计锚点和 registry event ledger head 固化记录。
22. `docs/trace/2026-06-14-context-lifecycle-runtime-facts.md`
    Context Lifecycle 的 PackageLock 契约、运行事件和 frozen context hash 记录。
23. `docs/trace/2026-06-14-instance-scope-freeze.md`
    InstanceLock repo、workspace、target、permission、adapter、secret 和 delivery 冻结记录。
24. `docs/trace/2026-06-13-package-registry.md`
    Package Registry 本地发布和解析记录。
25. `docs/trace/2026-06-13-package-registry-governance.md`
    Package Registry 治理能力深化记录。
26. `docs/trace/2026-06-14-package-registry-signature-dependencies.md`
    Package Registry 签名、依赖解析和安装事件账本记录。
27. `docs/trace/2026-06-14-package-registry-dependency-graph.md`
    Package Registry 递归依赖图和循环依赖检测记录。
28. `docs/trace/2026-06-14-package-registry-dependency-graph-policy.md`
    Package Registry dependency graph policy validation 记录。
29. `docs/trace/2026-06-14-package-registry-promote-scope.md`
    Package Registry promote 和多级 scope resolution 记录。
30. `docs/trace/2026-06-14-adapter-manifest-registry.md`
    Adapter Manifest Registry、编译期 coverage 校验和 CodeAgentCLI manifest 更新记录。
31. `docs/trace/2026-06-14-workbench-adapter-registry.md`
    Workbench Adapter Registry、五类 Adapter manifest 和治理覆盖面展示记录。
32. `docs/trace/2026-06-14-runtime-adapter-invocation.md`
    Runtime Adapter invocation、CLI、Workbench API 和 adapter_result evidence 记录。
33. `docs/trace/2026-06-14-workbench-adapter-execute-input.md`
    Workbench Adapter Registry 真实执行开关、Input JSON 和 Runtime executor 调用记录。
34. `docs/trace/2026-06-14-adapter-trace-correlation.md`
    Adapter invocation、adapter_result evidence 和 trace record 的 record 级关联记录。
35. `docs/trace/2026-06-14-adapter-result-normalization.md`
    Adapter result 归一化契约、Evidence payload 和 Workbench 输出记录。
36. `docs/trace/2026-06-14-git-adapter-executor.md`
    Git Adapter 真实执行器、CLI 执行参数和真实 commit evidence 记录。
37. `docs/trace/2026-06-14-ci-adapter-executor.md`
    CI Adapter 真实执行器、本地检查命令和 ci_check evidence 记录。
38. `docs/trace/2026-06-14-mcp-adapter-executor.md`
    MCP Adapter 真实执行器、本地工具命令和 mcp_call evidence 记录。
39. `docs/trace/2026-06-14-mcp-resource-executor.md`
    MCP Resource 真实执行器、本地资源读取和越界路径保护记录。
40. `docs/trace/2026-06-14-human-approval-adapter-executor.md`
    Human Approval Adapter 真实执行器、人工决策和 human_decision evidence 记录。
41. `docs/trace/2026-06-14-human-approval-request-executor.md`
    Human Approval Request 真实执行器、审批请求和 pending human_decision evidence 记录。
42. `docs/trace/2026-06-13-package-registry-install.md`
    Package Registry 到 Instance 的安装链路记录。
43. `docs/trace/2026-06-13-workbench-first-surface.md`
    Workbench 首批只读界面记录。
44. `docs/trace/2026-06-13-workbench-design-studio.md`
    Workbench Design Studio 与 change workspace 记录。
45. `docs/trace/2026-06-13-workbench-package-install.md`
    Workbench Package Install 操作记录。
46. `docs/trace/2026-06-13-workbench-run-start.md`
    Workbench Run Start 操作记录。
47. `docs/trace/2026-06-13-workbench-run-actions.md`
    Workbench Run Actions 操作记录。
48. `docs/trace/2026-06-13-workbench-evidence.md`
    Workbench Evidence 提交与观察记录。
49. `docs/trace/2026-06-13-workbench-package-publish.md`
    Workbench Package 发布为 Registry-owned PackageLock 记录。
50. `docs/trace/2026-06-13-workbench-file-artifact-evidence.md`
    Workbench 文件产物证据提交与阶段推进记录。
51. `docs/trace/2026-06-13-workbench-recovery-center.md`
    Workbench Recovery Center 恢复事实展示记录。
52. `docs/trace/2026-06-14-workbench-stage-graph-recovery-ops.md`
    Workbench Stage Graph 与 Recovery 操作层记录。
53. `docs/trace/2026-06-13-workbench-evolution-inbox.md`
    Workbench Evolution Inbox 中 lesson candidate 审核晋升记录。

## 主设计

54. `docs/design/harness-next-product-architecture.md`
    成品系统架构主文档。

## 实施计划

55. `docs/implementation/harness-next-delivery-plan.md`
    工程实施批次、验收标准和风险。
56. `docs/implementation/codeagentcli-first-runtime-slice-contract.md`
    CodeAgentCLI 首批 Runtime Host Adapter 集成契约。

## 研究与参考

57. `docs/research/2026-06-13-open-source-harness-research.md`
    开源方案调研。
58. `docs/research/2026-06-13-local-reference-analysis.md`
    本地参考材料分析。

## 审视与溯源

59. `docs/review/2026-06-13-complete-system-design-adversarial-review.md`
    成品系统设计对抗审视结论。
60. `docs/review/2026-06-14-product-completion-gap-matrix.md`
    成品系统缺口矩阵和下一步实现优先级。
61. `docs/context/project-memory.md`
    项目长期记忆。
62. `docs/trace/2026-06-13-session-log.md`
    会话级溯源记录。

## Harness 工作区

63. `.harness/index.md`
    Harness 工作区入口。
64. `.harness/specs/design.md`
    规格层设计入口。
65. `.harness/specs/spec.md`
    当前项目规格摘要。
