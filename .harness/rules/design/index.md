# 设计规则

- Workbench authoring 只配置意图，不直接写低层 runtime 脚本。
- Canvas 状态必须能序列化成 Harness Spec。
- 每个 stage 都需要明确 goal、input、output、gate、owner capability。
- UI 不是 source of truth；Spec、Package、Instance、Run 才是长期记录。
- CodeAgent native hook event 只是 adapter input。
- Harness internal slots，例如 `before_stage`、`before_step`、`before_tool`、`before_complete`，不能注册成 host hook key。
- 首批 Runtime 集成也必须保留 Spec、Package、Instance、Run 作为权威边界。
- 旧 Harness 生命周期只能作为 template/reference，不是 Runtime Kernel 状态机。
