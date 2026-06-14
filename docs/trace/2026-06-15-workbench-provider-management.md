# Workbench Provider 管理视图

## 本轮目标

把 Provider Trust Bundle、远程 JWKS key source、key refresh ledger 和失败记录接入 Workbench 控制平面，使可信根不只停留在运行时文件和审计报告里，而是成为可浏览、可对照、可追溯的治理对象。

## 实现内容

新增 Workbench snapshot 字段：

```text
governance.audit.anchor_providers
governance.audit.provider_key_refreshes
governance.audit.coverage.anchor_provider_count
governance.audit.coverage.anchor_provider_trusted_count
governance.audit.coverage.anchor_provider_key_count
governance.audit.coverage.anchor_provider_remote_jwks_key_count
governance.audit.coverage.anchor_provider_stale_key_count
governance.audit.coverage.anchor_provider_key_refresh_count
governance.audit.coverage.anchor_provider_key_refresh_failed_count
```

`anchor_providers` 读取：

```text
.harness/governance/anchor-providers.json
```

并汇总：

- provider 数量与 trusted provider 数量。
- key 数量与 trusted key 数量。
- remote JWKS key 数量。
- stale key 数量。
- provider 级 endpoint、signer、algorithm、active key。
- key 级 status、public key hash、source、pin hash、fetched_at、stale_after。

`provider_key_refreshes` 读取：

```text
.harness/governance/anchor-provider-key-refreshes.jsonl
```

并汇总：

- ledger 状态、事件数、head seq、head event hash。
- refresh 总数、成功数、失败数。
- 最近 refresh 记录。
- 失败 refresh 的 provider、key、reason、detail 和脱敏 source metadata。

## Workbench 展示

新增页面区域：

```text
Provider 管理
```

包含三类卡片：

- Provider Trust Summary：可信根总体计数、key 计数、remote JWKS key 计数、stale key 计数、更新时间。
- Provider Key Refresh：refresh ledger 状态、成功/失败计数、最近刷新、失败原因。
- Provider Trust：按 provider 展示 endpoint、signer、algorithm、active key、key ring 和 key source。

展示层只使用脱敏后的 `endpoint_origin`、`endpoint_hash`、`pin_hash` 和 key 摘要，不展示完整 JWKS URL，不展示 query token。

## 验证

新增 Workbench 端到端测试：

```text
workbench snapshot surfaces provider trust and key refresh governance
```

验证路径：

1. 启动本地 JWKS HTTP provider。
2. 通过 `trust provider-add --public-key-jwks-url` 注册 remote JWKS key。
3. 使用错误 pin 再执行一次注册，确认失败 refresh 写入 ledger。
4. 构建 Workbench snapshot。
5. 断言 provider trust、key source、refresh ledger、失败 reason、coverage 计数全部可见。
6. 断言 snapshot 中不包含 JWKS URL query token。

已通过：

```text
node --check src/workbench/model.mjs
node --check src/workbench/server.mjs
node --test test/workbench.test.mjs --test-name-pattern "app shell|provider trust"
npm test
codeagentcli plugin validate .
浏览器冒烟：http://127.0.0.1:4791 页面存在 Provider 管理、Provider Trust Summary、Provider Key Refresh
```

## 设计影响

这轮把可信根从运行时治理文件推进到控制平面，补齐了成品系统中治理对象可见性的关键一环。

现在 Workbench 可以同时看到：

- package / instance / run scope。
- registry ledger / report anchor。
- remote receipt trust。
- provider trust bundle。
- remote JWKS key source。
- provider key refresh ledger。
- refresh failure finding 的前置事实。

下一层应继续推进：

1. stale cache 自动刷新策略。
2. refresh failure recovery policy。
3. pin policy 与团队规则集联动。
4. X.509 证书链验证。
5. Receipt 在线重新验证入口与透明日志 inclusion proof。
