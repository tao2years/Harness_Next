# Cloud API 项目级 Token 轮换

日期：2026-06-16

## 目标

把本地 Cloud API 从单一 bootstrap bearer token 推进到可签发、可列出、可撤销、可审计的项目级 token 模型。该能力服务于后续云端对接中的组织鉴权、配置同步、Run 回传和审计归档。

## 实现范围

- `scripts/cloud-api-server.mjs` 新增项目级 token registry。
- 新增 `GET /projects/{project_id}/harness/auth/tokens`。
- 新增 `POST /projects/{project_id}/harness/auth/tokens`。
- 新增 `POST /projects/{project_id}/harness/auth/tokens/{token_id}/revoke`。
- token 原文只在签发响应中返回一次；落盘保存 `token_hash`、状态、scope、签发时间和撤销信息。
- bootstrap token 仍作为本地 smoke 与管理入口；项目级 token 可访问项目接口，撤销后访问返回 `401`。
- token 签发和撤销写入 Cloud API audit ledger。

## 验收证据

执行命令：

```powershell
npm run cloud-api:smoke -- --root D:\harness_repos\Harness_Next --project-id demo --run-id latest
```

结果摘要：

| 字段 | 值 |
| --- | --- |
| status | `pass` |
| run_id | `dev-20260613` |
| config_count | `4` |
| issued_token_id | `tok-8bf5a985be51` |
| revoked_token_access_status | `401` |
| sync_status | `synced` |
| audit_event_count | `8` |
| smoke_path | `D:\harness_repos\Harness_Next\.harness\cloud-api\smoke\2026-06-15T16-59-57-019Z.json` |

随后重新生成成品级验收报告：

```powershell
npm run acceptance:report -- --root D:\harness_repos\Harness_Next --run-id latest
```

报告入口：

```text
D:\harness_repos\Harness_Next\docs\review\2026-06-15-harness-next-acceptance-report.md
```

当前报告已汇总：

- Cloud API Smoke：3
- Cloud API JSON 记录：7
- Cloud API Audit Events：8
- 最新 Cloud API Smoke：`D:\harness_repos\Harness_Next\.harness\cloud-api\smoke\2026-06-15T16-59-57-019Z.json`

## 剩余边界

- 这仍是本地 Cloud API，不是真实部署的多租户云端服务。
- scope 当前先作为记录字段，尚未细化到每个 endpoint 的授权判定。
- 组织级审批、密钥轮换策略、到期自动清理和租户隔离仍需继续补。
