# Workbench Run Action Strip

日期：2026-06-15

## 目标

Workbench 已有 Run 操作表单和 `/api/runs/validate`、`/api/runs/recover` 接口，但用户在 Run 列表看到 blocked / failed 状态时，还需要就地处理，而不是手工复制 Run ID 到上方表单。

本轮新增 Run 行内操作条，把失败排障路径前移到 Run 列表：

```text
Run row
-> validate
-> recover plan
-> execute recovery
-> refresh snapshot
```

## 实现范围

文件：

```text
src/workbench/server.mjs
test/workbench.test.mjs
```

新增能力：

- Run 列表每行显示 `校验`、`恢复计划`、`执行恢复` 按钮。
- blocked Run 展示 `blocked_reason`。
- 行内按钮复用已有 API：
  - `POST /api/runs/validate`
  - `POST /api/runs/recover`
- 操作成功后自动刷新 Workbench snapshot。
- 操作时同步把 Run ID 写回全局 Run 操作表单，便于继续手工处理。

## 当前边界

- 本轮只串联现有 API，没有新增 Runtime 语义。
- 还未做补证据表单的自动填充。
- 还未把按钮直接跳到对应 Evidence / Trace / Event 详情节点。
- 本轮未跑测试，按当前项目节奏留到大阶段收口统一验证。

## 下一步

- 从 validation failures 自动生成“补 evidence”表单预填。
- 在 recovery plan 区域直接链接相关 evidence / trace / event。
- 把 action strip 的结果纳入成品级 dogfood Workbench 演示报告。

