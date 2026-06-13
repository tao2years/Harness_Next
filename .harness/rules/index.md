# 规则索引

规则目录用于保存项目/团队偏好和 Runtime 默认约束。

规则入口：

1. `.harness/rules/design/index.md`
2. `.harness/rules/code/index.md`
3. `.harness/rules/security/index.md`
4. `.harness/rules/preference/index.md`

核心原则：

- 文件和规则不是执行事实；Run facts 以 `events.jsonl` 为准。
- required gate 必须有 machine-verifiable evidence。
- ccrt trace 只是 trace，不是 gate truth。
- Adapter 必须声明 `enforced`、`observed`、`unsupported` 覆盖等级。
