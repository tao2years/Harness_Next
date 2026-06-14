# Provider Key Status Governance

## 目标

把 Provider Trust Bundle 从“能保存多把 key”推进到“能治理单把 key 的生命周期”。同一 provider 完成 key rotation 后，安全管理员可以按 `provider_id + key_id` 将旧 key 标记为 `revoked`、`suspended`、`untrusted`、`disabled` 或恢复为 `trusted`，并把状态原因写入本地治理事实。

这块能力服务于完整控制链路：

```text
Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution
```

## 本轮完成

- Runtime 新增 `updateAnchorProviderKeyStatus()`。
- CLI 新增 `trust key-status`。
- key 状态枚举扩展为 `trusted`、`untrusted`、`disabled`、`suspended`、`revoked`。
- key record 新增 `status_reason`、`status_updated_by`、`status_updated_at`。
- trust bundle 摘要会暴露 key 级 `status_reason` 和状态更新时间。
- active key 治理规则明确：
  - 将某把 key 恢复为 `trusted` 时，该 key 成为 active key。
  - 将当前 active key 标记为非 `trusted` 时，系统自动选择下一把 trusted key。
  - 如果没有 trusted key，仍保留可追溯的 selected key，但 provider trust 判定会降级。
- Governance Audit 保持事实分层：
  - 被 revoked 的历史 key 仍可完成 Ed25519 密码学验签。
  - 对应 receipt 的 `provider_trust.status` 会变成 `untrusted`。
  - 对应 reason 为 `key_status_revoked`。
  - Audit finding 会记录 `registry_anchor_provider_untrusted`。

## CLI

```text
codeagentcli ... --plugin-dir <Harness_Next> -p "/harness trust key-status --provider-id rotation-provider --key-id rotation-old-key --status revoked --reason \"old signing key retired after rotation\""
```

插件脚本实际调用的 Runtime 命令参数为：

```text
trust key-status
  --provider-id <provider_id>
  --key-id <key_id>
  --status revoked|suspended|untrusted|disabled|trusted
  --reason <reason>
  --actor <actor>
```

## 验证

已通过：

```text
node --check src/runtime/kernel.mjs
node --check scripts/harness-next.mjs
node --test test/codeagentcli.test.mjs --test-name-pattern "parseCliArgs"
node --test test/package-registry.test.mjs --test-name-pattern "rotation"
```

端到端断言覆盖：

- `trust key-status` CLI 参数解析。
- old key 被标记为 `revoked` 后，active key 自动保持为 new key。
- old receipt 的 `signature_verification_status` 仍为 `verified`。
- old receipt 的 `provider_trust.status` 变为 `untrusted`。
- Audit coverage 中 verified / cryptographic 计数仍为 2，trusted 计数降为 1，untrusted 计数升为 1。
- Governance Audit finding 包含 `registry_anchor_provider_untrusted`。

## 后续缺口

1. JWK / JWKS trust material。
2. X.509 证书链验证。
3. Receipt 在线重新验证入口。
4. 透明日志 inclusion proof。
5. Provider key 状态变更进入独立治理 ledger，并在 Workbench Provider 管理视图中展示。
