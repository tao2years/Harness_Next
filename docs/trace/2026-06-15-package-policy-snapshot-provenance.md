# Package Policy Snapshot 来源追踪

更新时间：2026-06-15

## 背景

ProjectProfile 可以把 `default_policy_set_ids[]` 指向已经发布的 package policy snapshot。此前审计报告能够说明该策略集来自哪个 package 和版本，但缺少两类强事实引用：

- registry event hash：证明这个 package 版本确实经过发布、安装、晋升等 registry 事件链。
- registry audit anchor：证明相关 registry event 已经被 append-only audit anchor 覆盖。

这会让云端或 Workbench 在展示默认策略来源时只能看到“包版本”，不能继续追到“哪个 registry 事件”和“是否已经锚定”。

## 本次实现

Runtime Governance Audit 中的 `registry.package_policy_snapshots[]` 新增：

```json
{
  "registry_record_path": ".harness/registry/packages/{package}/versions/{version}.json",
  "registry_events": [
    {
      "seq": 1,
      "type": "package.installed",
      "event_hash": "...",
      "package_id": "...",
      "resolved_version": "1.0.0",
      "package_hash": "..."
    }
  ],
  "latest_registry_event_hash": "...",
  "registry_anchor_ref": {
    "anchor_id": "...",
    "anchor_hash": "...",
    "status": "anchored",
    "source_event_seq": 1,
    "source_event_hash": "..."
  }
}
```

ProjectProfile 默认策略集解析到 package policy snapshot 时，`cloud_configs.default_policy_sets.resolution_sources[].source_ref` 会透传同一组 provenance 字段。

Workbench snapshot 的 `governance.audit.policy_snapshots[]` 也按同一规则补齐 provenance，避免 Runtime 报告和工作台视图口径不一致。

Cloud Config Center 中的默认策略集来源展示会把 package 版本、package hash、registry event hash 摘要和 anchor 状态一起展示。

## 追踪链路

```text
ProjectProfile.default_policy_set_ids[]
-> package policy snapshot
-> registry version record
-> registry package event
-> registry audit anchor
-> Governance Audit Report
-> Workbench Cloud Config / Governance Audit
```

## 验证

已覆盖：

```text
node --check src\runtime\kernel.mjs
node --check src\workbench\model.mjs
node --check src\workbench\server.mjs
node --test test\kernel.test.mjs --test-name-pattern "package policy snapshots|default policy set"
node --test test\workbench.test.mjs --test-name-pattern "snapshot summarizes|default policy set"
```

## 后续

这一轮关闭了 `package policy snapshot 来源缺少 registry event hash 与 audit anchor 引用` 的缺口。下一步可继续深化：

- `codeagentcli.execute` 与 ccrt trace provider 的真实 query 级关联。
- `codeagentcli.execute` 长任务超时、真实模型失败和恢复链路验证。
