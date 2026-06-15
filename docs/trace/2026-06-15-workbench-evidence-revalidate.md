# Workbench Evidence Revalidate

日期：2026-06-15

## 目标

Workbench 已经可以从 validation failure 预填 command / file / adapter evidence 表单，但用户提交 evidence 后还需要手动回到 Run 操作区点击校验。

本轮补齐“提交后校验”入口，让补证据和重新验证形成一条工作台操作闭环。

## 实现范围

文件：

```text
src/workbench/server.mjs
progress_table.md
```

新增能力：

- 命令 Evidence 表单增加“提交后校验”。
- 文件 Evidence 表单增加“提交后校验”。
- Adapter Evidence 表单增加“提交后校验”。
- 提交成功后自动调用 `POST /api/runs/validate`。
- 校验结果追加显示在当前表单状态区，并刷新 Workbench snapshot。

## 当前边界

- 仍需大阶段真实演示验证。
- 未把校验失败自动展开为新的缺失 evidence 列表；该列表会在 snapshot 刷新后出现在 Run 行。
- 本轮不跑测试或 dogfood，留到大阶段统一验证。
