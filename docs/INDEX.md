# Harness_Next 文档索引

## 当前进度

1. `docs/PROGRESS.md`
   项目整体进度、已完成能力、验证状态、下一步优先级和当前风险。

2. `docs/trace/2026-06-13-codeagentcli-e2e.md`
   本机 `codeagentcli` 真实宿主 E2E 记录，包括命令、路径、修复点和验证结果。

3. `docs/trace/2026-06-13-assembler-spec-package.md`
   Spec -> Package Assembler 的 TDD、subagent 审查、CLI 验证和后续缺口记录。

4. `docs/trace/2026-06-13-moco-dogfood-stage-flow.md`
   MOCO 真实 brownfield 副本上的多阶段 Harness run、evidence、checkpoint 和 validation 记录。

5. `docs/trace/2026-06-13-policy-runtime-enforcement.md`
   Package policy 进入 Runtime command evidence 链路的 TDD、阻断行为和 CLI 验证记录。

6. `docs/trace/2026-06-13-approval-broker.md`
   `require_approval` 的结构化审批请求、审批决定、CLI 验证和后续缺口记录。

7. `docs/trace/2026-06-13-transition-condition-runtime.md`
   Runtime 按 transition condition 选择目标阶段、无匹配条件阻断和 TDD 验证记录。

8. `docs/trace/2026-06-13-recovery-executor.md`
   Recovery plan 执行器、`run recover --execute`、恢复事件和 execution 文件记录。

9. `docs/trace/2026-06-13-ccrt-trace-import.md`
   ccrt JSON / JSONL trace 导入、hash-only raw payload 策略和 `trace.imported` 记录。

10. `docs/trace/2026-06-13-ccrt-trace-provider.md`
   ccrt SQLite / REST provider 拉取、hash-only trace bundle 和 `trace.pulled` 记录。

11. `docs/trace/2026-06-14-workbench-trace-center.md`
   Workbench Trace Center、provider 拉取 API、trace 摘要展示和浏览器验证记录。

12. `docs/trace/2026-06-13-package-registry.md`
   Package Registry 本地发布、latest 解析、列表和不可变版本保护记录。

13. `docs/trace/2026-06-13-package-registry-governance.md`
   Package Registry deprecate、rollback、pin/unpin、compatibility check 和锁文件漂移校验记录。

14. `docs/trace/2026-06-14-package-registry-signature-dependencies.md`
   Package Registry 签名、依赖解析和安装事件账本记录。

15. `docs/trace/2026-06-14-adapter-manifest-registry.md`
   Adapter Manifest Registry、编译期 coverage 校验和 CodeAgentCLI manifest 更新记录。

16. `docs/trace/2026-06-13-package-registry-install.md`
   Package Registry -> Instance 安装链路、registry_ref、compatibility 和 instance-lock 启动记录。

17. `docs/trace/2026-06-13-workbench-first-surface.md`
   Workbench 首批只读界面、snapshot API、本地 server 和浏览器验证记录。

18. `docs/trace/2026-06-13-workbench-design-studio.md`
   Workbench Design Studio、change workspace、`package.spec.json` 生成、Package 发布和端到端证据链验证记录。

19. `docs/trace/2026-06-13-workbench-package-install.md`
   Workbench Package Install 表单、POST API、Runtime install 调用和浏览器操作验证记录。

20. `docs/trace/2026-06-13-workbench-run-start.md`
   Workbench Start Run 表单、POST API、Runtime run 启动和浏览器渲染验证记录。

21. `docs/trace/2026-06-13-workbench-run-actions.md`
   Workbench Run Actions 表单、validate/advance/recover API 和 blocked 状态刷新验证记录。

22. `docs/trace/2026-06-13-workbench-evidence.md`
   Workbench Submit Evidence 表单、command evidence API、snapshot evidence 聚合和 Evidence Browser 验证记录。

23. `docs/trace/2026-06-13-workbench-package-publish.md`
   Workbench Package Publish 表单、Spec 编译发布 API、Registry-owned PackageLock 和失败原子性验证记录。

24. `docs/trace/2026-06-13-workbench-file-artifact-evidence.md`
   Workbench File Artifact Evidence 表单、文件产物 evidence API、artifact snapshot 和阶段推进验证记录。

25. `docs/trace/2026-06-13-workbench-recovery-center.md`
   Workbench Recovery Center、recovery plan / execution 聚合和恢复事实展示验证记录。

26. `docs/trace/2026-06-13-workbench-evolution-inbox.md`
   Workbench Evolution Inbox、lesson candidate 提取、审核、晋升和浏览器验证记录。

## 主设计

27. `docs/design/harness-next-product-architecture.md`
   成品系统架构主文档，定义产品定位、主链路、对象模型、Runtime Kernel、Adapter、Evidence、Policy、Recovery、Evolution、Governance 和 `.harness/` 目录。

## 实施计划

28. `docs/implementation/harness-next-delivery-plan.md`
   工程实施批次、验收标准、dogfood 场景和实施风险。

29. `docs/implementation/codeagentcli-first-runtime-slice-contract.md`
   CodeAgentCLI 首批 Runtime Host Adapter 集成契约。

## 研究与参考

30. `docs/research/2026-06-13-open-source-harness-research.md`
   开源方案调研与可借鉴实践。

31. `docs/research/2026-06-13-local-reference-analysis.md`
   本地 CodeAgentCLI、旧 Harness、ccrt、MOCO 等参考材料分析。

## 审视与溯源

32. `docs/review/2026-06-13-complete-system-design-adversarial-review.md`
   成品系统设计对抗审视结论。

33. `docs/review/2026-06-14-product-completion-gap-matrix.md`
   成品系统缺口矩阵、当前能力审视和下一步实现优先级。

34. `docs/context/project-memory.md`
   项目长期记忆：路径、命令、依赖、集成边界、dogfood 目标和持久化约定。

35. `docs/trace/2026-06-13-session-log.md`
   会话级溯源记录。

## Harness 工作区

36. `.harness/index.md`
   Harness 工作区入口。

37. `.harness/specs/design.md`
    规格层设计入口。

38. `.harness/specs/spec.md`
    当前项目规格摘要。
