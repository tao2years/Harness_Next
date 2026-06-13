# Workbench Evidence Browser 与命令证据提交记录

日期：2026-06-13

## 1. 工作范围

本轮补齐 Workbench 对 Runtime Evidence Plane 的首批写入和观察能力：

- 从 Workbench 向指定 run 提交 `command_result` evidence。
- Snapshot 聚合每个 run 的 evidence 摘要。
- Runs 面板显示 `evidence_count`。
- Evidence Browser 展示 run、evidence kind、subject、validation status 和 evidence id。

## 2. 新增行为

新增 HTTP API：

```text
POST /api/evidence/command-result
```

请求字段：

```json
{
  "run_id": "latest",
  "subject": "npm test",
  "exit_code": 0,
  "stdout": "",
  "stderr": ""
}
```

Runtime 写入：

```text
command.completed
evidence.created
```

Workbench 刷新后可观察：

```text
runs[].evidence_count
evidence[].records[]
Evidence Browser
```

## 3. 数据边界

- Workbench 不创建新的事实源。
- command evidence 仍由 Runtime Kernel 的 `recordCommandEvidence` 生成。
- policy、approval、event ledger、evidence 文件和 state projection 仍沿用 Runtime 规则。
- Snapshot 只读取 `.harness/` 事实并做展示摘要。
- stdout / stderr 在 Workbench snapshot 中只展示摘要，避免界面承载过长日志。

## 4. TDD 记录

新增测试：

```text
workbench server records command evidence and exposes it in the snapshot
```

该测试覆盖：

- Workbench API 返回 `201`。
- 返回 evidence kind 为 `command_result`。
- 返回 subject 为 `npm test`。
- 返回 validation status 为 `valid`。
- Snapshot 中 run 的 `evidence_count` 为 `1`。
- Snapshot 中 evidence group 绑定正确 `run_id`。
- Snapshot 中 evidence record subject 正确。

App shell 测试同步覆盖：

```text
Submit Evidence
Evidence Browser
```

## 5. 验证记录

定向验证：

```text
node --test test/workbench.test.mjs
tests 7
pass 7
fail 0
```

隔离工作区 API 写入验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-evidence-browser-20260613-215337
url: http://127.0.0.1:4790/
run_id: run-browser-evidence
api: POST /api/evidence/command-result
subject: npm test
status: valid
evidence_id: ev-e2d46c40a08c03a7
```

浏览器渲染验证：

```json
{
  "title": "Harness_Next Workbench",
  "hasEvidenceBrowser": true,
  "latestRun": "run-browser-evidence",
  "evidenceCountVisible": true,
  "evidenceText": "npm testrun-browser-evidence · command_resultvalidev-e2d46c40a08c03a7",
  "runsText": "run-browser-evidencerunningimplementationrefactor-standard@1.0.0 · evidence 1",
  "consoleErrors": []
}
```

完整验证在 `docs/PROGRESS.md` 中维护。

## 6. 后续缺口

- file artifact evidence 的 Workbench 表单。
- Evidence 详情页。
- Evidence 与 gate / policy / approval / trace 的关联视图。
- Recovery Center 独立视图。
- Evolution Inbox。
