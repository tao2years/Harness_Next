# Workbench File Artifact Evidence 记录

日期：2026-06-13

## 1. 工作范围

本轮补齐 Workbench 对文件产物证据的首批写入链路，让设计文档、方案文件、报告等工程生命周期产物可以从 Workbench 进入 Runtime Evidence Plane。

核心链路：

```text
Workspace file
-> POST /api/evidence/file-artifact
-> recordFileArtifactEvidence
-> artifact.changed
-> run artifact snapshot
-> evidence.created
-> validate
-> advance
-> Workbench snapshot
```

## 2. 新增行为

Workbench 新增 HTTP API：

```text
POST /api/evidence/file-artifact
```

请求字段：

```json
{
  "run_id": "latest",
  "subject": "design.md",
  "path": "design.md"
}
```

页面新增：

```text
Submit File Evidence
Run ID
Subject
Artifact Path
```

Evidence Browser 新增展示：

```text
artifact_refs[].path
```

## 3. 安全边界

- Workbench API 只接受当前 workspace 内的文件路径。
- 证据文件读取、hash、artifact snapshot、evidence record、event ledger 仍由 Runtime Kernel 完成。
- Workbench 不直接写 evidence 文件。
- Workbench 不绕过 validation、transition condition 或 artifact drift validation。

## 4. TDD 记录

新增测试：

```text
workbench server records file artifact evidence and can advance the run
```

测试覆盖：

- app shell 包含 `Submit File Evidence` 和 `artifact_path` 输入。
- `POST /api/evidence/file-artifact` 返回 `201`。
- evidence kind 为 `file_artifact`。
- evidence subject 为 `design.md`。
- evidence validation status 为 `valid`。
- evidence 含 artifact ref。
- validation 通过。
- advance 从 `design` 推进到 `implementation`。
- snapshot 中 run 的 `evidence_count` 和 `current_stage` 正确刷新。

## 5. 验证记录

定向验证：

```text
node --test test/workbench.test.mjs
tests 10
pass 10
fail 0
```

隔离工作区 API 验证：

```text
root: D:\harness_repos\Harness_Next_E2E\workbench-publish-file-evidence-20260613-221543
url: http://127.0.0.1:4791/
run_id: run-browser-file
evidence_id: ev-32284bd7f2abd2a3
validation: pass
advance: advanced
current_stage: implementation
evidence_count: 1
```

浏览器渲染验证：

```json
{
  "title": "Harness_Next Workbench",
  "hasSubmitFileEvidence": true,
  "latestRun": "run-browser-file",
  "runsText": "run-browser-filerunningimplementationbrowser-publish-file@1.0.0 · evidence 1",
  "evidenceText": "design.mdrun-browser-file · file_artifactvalidev-32284bd7f2abd2a3artifacts: artifacts/ev-32284bd7f2abd2a3/design.md",
  "consoleErrors": []
}
```

完整验证在 `docs/PROGRESS.md` 中维护。

## 6. 后续缺口

- Evidence 详情页。
- Evidence 与 gate / policy / approval / trace 的关联视图。
- Recovery Center 独立视图。
- Evolution Inbox。
