# 本地 Cloud API 服务端闭环

日期：2026-06-16

## 目标

云端对接不能只停留在 Runtime 回传客户端和 mock receiver。需要一个本地可运行的 Cloud API 服务端，用于验证云端配置、发布、运行事实回传和审计账本的闭环。

## 新增入口

```powershell
npm run cloud-api:server -- --root D:\harness_repos\Harness_Next --port 8791 --token local-cloud-smoke-token
npm run cloud-api:smoke -- --root D:\harness_repos\Harness_Next --project-id demo --run-id latest
```

## API 范围

`scripts/cloud-api-server.mjs` 提供：

- `GET /health`
- `GET /projects/{project_id}/harness/configs`
- `POST /projects/{project_id}/harness/configs`
- `GET /projects/{project_id}/harness/config-releases`
- `POST /projects/{project_id}/harness/config-releases`
- `GET /projects/{project_id}/harness/runs/{run_id}/sync`
- `POST /projects/{project_id}/harness/runs/{run_id}/sync`
- `GET /projects/{project_id}/harness/audit`

所有接口支持可选 bearer token。开启 `--token` 后，必须传入 `Authorization: Bearer <token>`。

## 运行事实

`scripts/cloud-api-smoke.mjs` 会启动本地 Cloud API，并验证：

- health endpoint 可访问。
- 云端配置 bundle 可读取。
- 云端 config release 可发布。
- Runtime run sync 可真实 POST 到 Cloud API。
- Cloud API 可查询 sync 记录。
- Cloud API audit 事件链可查询。

证据写入：

```text
.harness/cloud-api/smoke/*.json
.harness/cloud-api/projects/{project_id}/config-releases/*.json
.harness/cloud-api/projects/{project_id}/runs/{run_id}/sync/*.json
.harness/cloud-api/projects/{project_id}/audit/events.jsonl
```

## 验收状态

统一验收 `npm run acceptance:run -- --execute` 已纳入 `cloud-api-smoke` 步骤。

最近一次验收结果：

- `cloud-api-smoke`：pass
- Cloud API Smoke：2
- Cloud API JSON 记录：4
- Cloud API Audit Events：4

## 当前边界

- 这是本地 Cloud API 服务端，不是真实部署在云端的多租户服务。
- 鉴权是 bearer token 校验，未接组织、角色、租户、密钥轮换。
- 云端 release 生命周期已有本地发布与审计记录，但没有远端审批流。
