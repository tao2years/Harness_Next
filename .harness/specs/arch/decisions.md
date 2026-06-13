# 架构决策记录

## ADR-001：CodeAgentCLI 是首个 Runtime Host Adapter

CodeAgentCLI 通过 `codeagentcli --dangerously-skip-permissions --plugin-dir <Harness_Next>` 加载 Harness_Next 插件。

原因：这是当前可直接 dogfood 的运行环境，也是验证 hook bridge、policy、evidence、checkpoint 的最短路径。

## ADR-002：ccrt 只是观测能力

ccrt 是 trace provider，不是 Runtime Kernel 权威。

Harness 可以记录 ccrt session、trace/query id、UI/API URL、summary path，但 raw prompt/raw response 默认不进入 evidence。gate truth 仍以 Harness events/evidence 为准。

## ADR-003：Assembler 不执行

Assembler 只读取 Spec/Rules，输出 Package 或 PackageLock。它不执行任务，不写 Run success，不记录 evidence。

## ADR-004：Runtime 不发明用户意图

Runtime Kernel 只加载 PackageLock/InstanceLock 并写 Run facts。它不能静默改变用户 workflow、stage goal 或 acceptance criteria。

## ADR-005：本地运行是 tamper-evident

本地普通文件系统和同权限用户场景下不承诺 tamper-proof，也不承诺 OS-level sandbox。系统通过 event hash chain、machine evidence、metadata checkpoint 和 deterministic validate 发现不一致并阻断完成。
