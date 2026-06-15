# Cloud Config Release

日期：2026-06-15

## 目标

Cloud Config 已支持本地草稿保存、云端拉取、hash 冲突保护，但缺少把当前有效配置固化为版本化 release 的机制。

本轮新增本地 release 发布能力。

## 实现范围

文件：

```text
scripts/cloud-config-release.mjs
package.json
docs/design/cloud-config-contract.md
progress_table.md
docs/review/2026-06-15-harness-next-requirement-implementation-matrix.md
```

新增命令：

```powershell
npm run cloud-config:release -- --root D:\path\to\project --release-id rel-20260615 --channel latest
```

Workbench 入口：

- `/api/cloud-config/release` 调用 `releaseCloudConfig()`。
- 云端配置契约面板新增 Cloud Config Release 表单。
- 云端配置卡片区展示最近 release 的 id、channel、hash、actor 和 config 数量。

## 行为

- 读取当前有效 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest。
- 所有配置必须通过 schema 校验。
- 写入 `.harness/cloud-config/releases/{release_id}.json`。
- 生成 `release_hash`。
- 追加 `cloud_config.release.published` 事件到 `.harness/cloud-config/events.jsonl`。

## 当前边界

- 这是本地 release，不是真实云端 release 服务。
- 还没有组织级审批、灰度发布、回滚 channel 管理。
- 不修改已运行 Run 的事实链。
- 本轮不跑测试或 dogfood，留到大阶段统一验证。
