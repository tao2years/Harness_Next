# Cloud Run Sync Client

日期：2026-06-15

## 目标

云端对接此前只有配置 schema、Workbench 草稿和 dogfood cloud sync JSON。为了把运行事实真正送到云端或 mock 服务，本轮新增 Runtime -> Cloud 的 run sync 客户端。

这一步只做追加回传，不允许云端反写本地事实链。

## 实现范围

文件：

```text
scripts/cloud-sync-run.mjs
scripts/mock-cloud-sync-server.mjs
scripts/cloud-config-pull.mjs
package.json
docs/design/cloud-config-contract.md
progress_table.md
docs/review/2026-06-15-harness-next-requirement-implementation-matrix.md
```

新增命令：

```powershell
npm run cloud-sync:run -- --root D:\path\to\project --run-id latest --project-id demo --endpoint "https://cloud.example.com/projects/{project_id}/harness/runs/{run_id}/sync"
```

dry-run：

```powershell
npm run cloud-sync:run -- --root D:\path\to\project --run-id latest --project-id demo --endpoint "https://cloud.example.com/projects/{project_id}/harness/runs/{run_id}/sync" --dry-run
```

## Payload 来源

默认从本地 run 目录聚合：

- `run.json`
- `state.json`
- `package.lock.json`
- `instance.lock.json`
- `reports/validation.json`
- `evidence/*.json`
- `traces/*.json`
- `recovery/*.json`
- `recovery-executions/*.json`

也可以使用 `--payload-path` 发送已有 JSON，例如 dogfood 生成的 cloud sync summary。

## Cloud -> Runtime Config Pull

新增命令：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --project-id demo --endpoint "https://cloud.example.com/projects/{project_id}/harness/configs"
```

本地 payload：

```powershell
npm run cloud-config:pull -- --root D:\path\to\project --payload-path D:\path\to\cloud-config-bundle.json
```

支持 payload：

```json
{ "configs": [{ "config_type": "harness_spec", "config": {} }] }
```

```json
{ "harness_spec": {}, "run_request": {} }
```

拉取客户端复用 `readCloudConfigSchema()`、`validateCloudConfig()` 和 `saveCloudConfigDraft()`，所以配置会进入 `.harness/cloud-config/` 并留下 `cloud_config.draft.saved` 事件。dry-run 模式只校验和写 pull receipt，不保存草稿。

冲突保护：

- 云端配置项可携带 `base_config_hash` 或 `expected_config_hash`。
- 本地当前 hash 不匹配时，客户端写入 `conflict` 结果并跳过保存。
- `--force` 可以显式覆盖冲突。

Workbench 操作入口：

- `/api/cloud-config/pull` 调用 `runCloudConfigPull()`。
- 云端配置契约面板新增 Cloud Config Pull 表单。
- 表单支持 endpoint、payload path、config type、dry-run、force 和 bearer token。
- 提交后刷新 snapshot，云端配置草稿会立即反映到 Workbench 配置卡片。
- Workbench snapshot 读取 `.harness/cloud-config/pulls/*.json`。
- 云端配置契约面板展示最近一次 pull 的 dry-run/saved 状态、保存数、冲突数、无效数和来源。

## 回执

每次执行会写入：

```text
.harness/runs/{run_id}/cloud-sync/{timestamp}.json
```

回执类型为 `harness_next.cloud_sync_receipt`，包含：

- 本次 payload。
- endpoint 和 method。
- dry-run 状态或 HTTP response 状态。
- response body。

## 本地 Mock Receiver

新增命令：

```powershell
npm run cloud-sync:mock -- --root D:\path\to\project --port 8787
```

可选鉴权：

```powershell
npm run cloud-sync:mock -- --root D:\path\to\project --port 8787 --token dev-token
```

设置 token 后，mock 会要求 `Authorization: Bearer dev-token`。

接收 endpoint：

```text
GET /projects/{project_id}/harness/configs
POST /projects/{project_id}/harness/runs/{run_id}/sync
```

配置返回规则：

- 如果存在 `.harness/cloud-sync/mock-configs/{project_id}.json`，直接返回该 bundle。
- 否则从 `.harness/cloud-config/*.json` 汇总当前草稿，返回 `configs[]`。

收到 payload 后写入：

```text
.harness/cloud-sync/mock/{project_id}/{run_id}/{receipt_id}.json
```

该 mock 只用于本地闭环验证和云端契约联调，不承担鉴权、冲突处理或服务端治理。

## 当前边界

- 未实现真实云端服务端；当前只有本地 mock receiver。
- 本地 mock 已支持 bearer token 校验；真实租户鉴权策略仍未实现。
- 未实现草稿发布、远端 registry 同步；配置拉取已有 hash 冲突保护。
- 本轮按当前节奏未跑测试或 dogfood，留到大阶段统一验证。

## 下一步

- 增加 mock cloud receiver，用于本地闭环验收。
- 增加 Cloud -> Runtime config pull，把 ProjectProfile、HarnessSpec、InstanceConfig、RunRequest 拉到 `.harness/cloud-config/`。
- 在 Workbench 增加 sync 状态入口。
