# Workbench Adapter Registry

## 本轮目标

把 Adapter Registry 从编译期校验能力推进到 Workbench 可审视能力：控制面可以直接看到当前插件源码中声明了哪些 Adapter、每个 Adapter 的治理覆盖等级、证据来源和能力操作范围。

这一步不把 Adapter 调用执行器混入 Workbench。Workbench 展示的是 registry 事实，Runtime 后续再基于同一份 manifest 接入统一调用、事件记录和结果归一。

## 代码范围

- `adapters/ci.manifest.json`
- `adapters/git.manifest.json`
- `adapters/human_approval.manifest.json`
- `adapters/mcp.manifest.json`
- `src/workbench/model.mjs`
- `src/workbench/server.mjs`
- `test/workbench.test.mjs`

## 新增行为

- Workbench snapshot 新增 `adapters[]`。
- `adapters[]` 从 `loadAdapterRegistry()` 加载插件源码目录下的 `adapters/*.manifest.json`。
- 每个 Adapter 摘要包含：
  - `adapter_id`
  - `kind`
  - `trust_level`
  - `policy_surface`
  - `evidence_surface`
  - `coverage.enforced`
  - `coverage.observed`
  - `coverage.unsupported`
  - `capabilities[]`
- Workbench 页面新增 `Adapter Registry` 面板。
- 面板展示每个 Adapter 的治理覆盖计数和 operation 列表。
- Registry 当前包含五类 Adapter：
  - `codeagentcli`
  - `mcp`
  - `git`
  - `ci`
  - `human_approval`

## TDD 记录

第一轮 RED：

```text
node --test test\workbench.test.mjs
fail: app shell 缺少 Adapter Registry
```

第一轮 GREEN：

```text
node --test test\workbench.test.mjs
tests 17
pass 17
fail 0
```

第二轮 RED：

```text
node --test test\workbench.test.mjs
fail: snapshot.adapters 只有 codeagentcli，缺少 ci / git / human_approval / mcp
```

第二轮 GREEN：

```text
node --test test\workbench.test.mjs
tests 17
pass 17
fail 0
```

提交前验证：

```text
npm test
tests 103
pass 103
fail 0

codeagentcli plugin validate D:\harness_repos\Harness_Next
Validation passed

git diff --check
exit 0
```

浏览器验证：

```text
url: http://127.0.0.1:4788/
title: Harness_Next Workbench
has Adapter Registry: true
has ci: true
has codeagentcli: true
has git: true
has human_approval: true
has mcp: true
console_errors: []
```

## 当前边界

已完成：

- Adapter manifest registry 的 Workbench 可视化入口。
- CodeAgentCLI、MCP、Git、CI、Human Approval 五类 Adapter 的 manifest 声明。
- Workbench snapshot 层对 Adapter 治理覆盖面的结构化摘要。

仍需继续：

- Runtime 统一 Adapter invocation。
- Adapter 调用前后的 `adapter.invocation.requested`、`adapter.invocation.completed`、`adapter.invocation.failed` 事件。
- Adapter result normalization。
- Policy 对 Adapter invocation 的统一门控。
- Evidence 与 Adapter result 的绑定。
