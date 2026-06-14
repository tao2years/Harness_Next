# Package Registry 审计锚点

日期：2026-06-14  
分支：`wt/runtime-kernel-dev`

## 1. 背景

Package Registry 已具备 package record 本地签名、registry-owned PackageLock、install event ledger、依赖图和 dependency graph policy validation。为了继续接近组织级治理，需要把 registry 事件账本的当前头部固化为可校验锚点，为后续接入远端 append-only store 或组织审计系统保留稳定契约。

本轮先落地本地文件型 audit anchor provider。它不改变 registry event ledger 的事件数量，不改变 Package / Instance 契约，只在 `.harness/registry/audit-anchors/` 下生成锚点事实。

## 2. 本轮落地

涉及文件：

```text
src/runtime/kernel.mjs
scripts/harness-next.mjs
test/package-registry.test.mjs
```

新增 Runtime API：

```text
anchorRegistryAuditLog({ root, provider, subject, actor })
```

新增 CLI：

```powershell
node scripts/harness-next.mjs package audit-anchor --root <repo> --provider local_file --subject organization.registry --actor release-bot
```

生成文件：

```text
.harness/registry/audit-anchors/{anchor-id}.json
.harness/registry/audit-anchors/latest.json
```

## 3. 锚点内容

锚点记录：

- provider
- subject
- actor
- registry event log path
- event_count
- head_seq
- head_event_hash
- previous_anchor_hash
- anchored_at
- anchor_hash
- 本地签名摘要

`latest.json` 保存当前锚点指针，第二次锚定会把上一次的 `anchor_hash` 写入 `previous_anchor_hash`，形成锚点链。

## 4. 验证规则

生成锚点前会执行：

- registry event ledger 必须存在且至少有一个事件。
- `events.jsonl` 必须通过 hash chain 校验。
- `anchor_hash` 必须覆盖当前 head event hash、事件数量、provider、subject、actor 和 previous anchor hash。

## 5. 验收

已通过：

```powershell
node --test test\package-registry.test.mjs --test-name-pattern "audit anchor|recursive dependency graph"
```

结果：

```text
tests 17
pass 17
fail 0
```

新增覆盖点：

- `package audit-anchor` 生成 anchor 文件。
- anchor signature 为 `sha256-local`。
- `latest.json` 指向最新锚点。
- 连续两次锚定时，第二个锚点记录第一个锚点的 hash。

## 6. 后续衔接

下一层应把 provider 从 `local_file` 扩展为远端 append-only store，并在 Governance / Audit 视图中展示 registry head、anchor chain、package promote/install 事件和组织策略快照。
