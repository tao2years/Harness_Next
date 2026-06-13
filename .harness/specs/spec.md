# Harness_Next 长期规格

Harness_Next 是面向软件工程生命周期的 Agentic Runtime 控制平面。

用户表达工程流程意图。平台把意图编译成 Harness Package，并补齐 Context、Policy、Hook Gateway、Checkpoint、Evidence、Recovery、Trace、Approval、Evolution 等治理能力。Runtime Kernel 加载 PackageLock 与 InstanceLock，在受控边界内驱动 agent、skill、tool、MCP、CI、Git 和 human approval。

主链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

权威边界：

- Spec 是用户意图。
- Package 是 hash-locked 编译控制资产。
- Instance 把 Package 绑定到 repo、request、actor、environment、adapter 与 approval。
- Run 是执行事实。
- `events.jsonl` 是 Run 事实权威。
- `state.json` 是 projection cache，必须能从 events 重建。
- required gate 必须使用 machine-verifiable evidence。
- Markdown、agent summary、trace ref 不能单独满足 required gate。

成品系统主设计：

`docs/design/harness-next-product-architecture.md`
