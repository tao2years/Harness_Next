# Workbench Evidence 与 Trace 点击加载详情

本轮目标是把已有 Evidence Detail / Trace Detail API 接到 Workbench 页面交互上，让用户从列表卡片直接进入详情，而不是手工拼接接口。

## 新增能力

- Evidence Browser 的 evidence 卡片新增 `data-run-id` 和 `data-evidence-id`。
- Trace Center 的 trace 卡片新增 `data-run-id` 和 `data-trace-id`。
- Workbench 前端新增 `loadEvidenceDetail()`，点击 evidence 卡片后请求 `/api/evidence/detail`。
- Workbench 前端新增 `loadTraceDetail()`，点击 trace 卡片后请求 `/api/traces/detail`。
- Evidence Detail 面板展示 evidence id、kind、validation status、producer event、created event 和 related trace records。
- Trace Detail 面板展示 trace id、record count、provider、related events 和 related evidence。
- Evidence/Trace 卡片支持 Enter 键触发详情加载。
- Evidence/Trace 卡片新增 hover/focus 状态，明确这是可进入详情的项目。

## 交互链路

```text
Evidence Browser card
-> data-run-id + data-evidence-id
-> loadEvidenceDetail()
-> /api/evidence/detail
-> Evidence Detail panel
```

```text
Trace Center card
-> data-run-id + data-trace-id
-> loadTraceDetail()
-> /api/traces/detail
-> Trace Detail panel
```

## TDD 记录

红灯：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench exposes evidence and trace detail correlation for a run"
```

失败原因：

```text
/app.js 没有 data-evidence-id、data-trace-id、loadEvidenceDetail、loadTraceDetail。
```

绿灯：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench exposes evidence and trace detail correlation for a run"
```

回归：

```text
node --test test\workbench.test.mjs --test-name-pattern "workbench exposes evidence and trace detail correlation for a run"
tests 21
pass 21
fail 0
```

## 浏览器验证

使用系统 Chrome 通过 Playwright 打开：

```text
http://127.0.0.1:4791
```

点击 evidence 卡片和 trace 卡片后得到：

```json
{
  "evidenceCards": 1,
  "traceCards": 1,
  "evidenceDetailText": "ev-e421aad06b549f92dev-20260613 · command_resultvalidproducer: command.completedcreated: evidence.created",
  "traceDetailText": "trace-4f03e7e62f5ef151dev-20260613 · records 0codex9 · trace.attached",
  "keyboardResult": {
    "evidenceLoaded": true,
    "traceLoaded": true
  },
  "consoleErrors": []
}
```

## 涉及文件

```text
src/workbench/server.mjs
test/workbench.test.mjs
docs/PROGRESS.md
docs/INDEX.md
docs/READING_ORDER.md
docs/context/project-memory.md
docs/review/2026-06-14-product-completion-gap-matrix.md
docs/trace/2026-06-14-workbench-evidence-trace-click-detail.md
```

## 当前边界

- 点击加载已覆盖 evidence 和 trace 卡片。
- adapter invocation 与 recovery action 的点击联动仍可继续增强。
