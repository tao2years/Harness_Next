# Workbench Cloud Sync Status

日期：2026-06-15

## 目标

云端同步客户端会在 `.harness/runs/{run_id}/cloud-sync/` 写入回执。此前这些回执只能通过文件系统查看，Workbench Run 列表无法判断某个 Run 是否已经同步到云端或 mock receiver。

本轮把 Run 的 Cloud Sync 回执接入 Workbench snapshot 和 Run 行展示。

## 实现范围

文件：

```text
src/workbench/model.mjs
src/workbench/server.mjs
progress_table.md
```

新增能力：

- `readRuns()` 读取 `.harness/runs/{run_id}/cloud-sync/*.json`。
- Run snapshot 增加 `cloud_sync.count`、`cloud_sync.latest`、`cloud_sync.records`。
- Run 行展示最新状态：`Cloud Sync {status}/{response_status}`。
- Run 行的 Cloud Sync 状态可点击，展开该 run 的全部回执详情。
- Workbench 增加 Cloud Sync 表单。
- `/api/cloud-sync/run` 调用 `runCloudSyncRun()`，默认 dry-run。
- 表单提交后刷新 snapshot，让 Run 行能看到最新回执状态。

## 当前边界

- 只展示最新回执摘要。
- 本轮不跑测试或 dogfood，留到大阶段统一验证。
