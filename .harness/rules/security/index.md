# 安全规则

- 受控 Run 中，文件写入和 shell 命令必须经过 policy 和 hook 检查。
- 敏感路径必须有显式 policy。
- commit、push、PR、deploy、auto-merge 等 delivery action 必须有显式 workflow 授权。
- trace 可能包含 prompt 或代码上下文，必须按敏感项目材料处理。
- `codeagentcli --dangerously-skip-permissions` 下的本地运行依赖 hook-mediated enforcement 与 validation，不等同于 OS-level sandbox。
- policy decision 必须标注 `enforced`、`observed` 或 `unsupported`。
- ccrt raw prompt/raw response 默认不能复制进 evidence。
- Checkpoint 是 recovery anchor，不等同于 automatic rollback。
