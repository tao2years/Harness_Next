# Provider Key Status Ledger

## 本轮目标

把 Provider key 状态变更从“直接写入 trust bundle”推进到“同时写入独立治理账本”。这样安全管理员将 key 标记为 `revoked`、`suspended`、`untrusted`、`disabled` 或恢复为 `trusted` 时，系统能保留可验证的事件链，并能在 Governance Audit 与 Workbench 中查看。

## 实现内容

新增治理账本：

```text
.harness/governance/anchor-provider-key-statuses.jsonl
```

`trust key-status` 现在会：

1. 更新 `.harness/governance/anchor-providers.json` 中对应 key 的状态。
2. 记录 `status_reason`、`status_updated_by`、`status_updated_at`。
3. 根据 trusted key 自动更新 active key。
4. 追加 `anchor_provider_key.status_changed` 事件。
5. 返回 `status_event_hash`，用于追踪本次治理动作。

账本事件包含：

- provider_id
- key_id
- status
- reason
- previous_status
- previous_active_key_id
- active_key_id
- public_key_hash
- actor

账本不保存 public key 原文，不保存 JWKS URL。

## Governance Audit

Governance Audit Report 新增：

```text
anchor_provider_key_statuses
coverage.anchor_provider_key_status_change_count
coverage.anchor_provider_key_status_revoked_count
coverage.anchor_provider_key_status_suspended_count
coverage.anchor_provider_key_status_untrusted_count
coverage.anchor_provider_key_status_disabled_count
coverage.anchor_provider_key_status_trusted_count
```

如果 status ledger hash chain 被破坏，报告会生成：

```text
anchor_provider_key_status_log_invalid
```

严重级别为 `critical`。

## Workbench

Workbench Provider 管理视图新增：

```text
Provider Key Status
```

展示：

- status ledger 路径与链状态。
- status change 总数。
- trusted / revoked / suspended / untrusted / disabled 计数。
- 最近 key 状态变更。
- 每条变更的 provider、key、previous status、active key、reason、hash 和 timestamp。

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/package-registry.test.mjs --test-name-pattern "rotation"
node --test test/workbench.test.mjs --test-name-pattern "app shell|provider trust"
npm test
codeagentcli plugin validate .
浏览器冒烟：http://127.0.0.1:4792 页面存在 Provider Key Status
```

端到端覆盖：

- `trust key-status` 返回 `status_event_hash`。
- Provider key 被标记为 revoked 后进入 status ledger。
- Audit report 读取 status ledger 并生成 coverage。
- Workbench snapshot 读取 status ledger。
- Workbench 页面存在 Provider Key Status 渲染入口。
- remote JWKS token 不进入 snapshot。

## 后续主线

1. stale cache 自动刷新策略。
2. refresh failure recovery policy。
3. pin policy 与团队规则集联动。
4. X.509 证书链验证。
5. Receipt 在线重新验证入口与透明日志 inclusion proof。
