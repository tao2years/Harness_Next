# 2026-06-13 MOCO Dogfood 多阶段 Run 溯源记录

## 1. 目标

本轮目标是在真实 brownfield 项目 MOCO 上跑通 Harness_Next 的多阶段控制链：

```text
Spec -> Package -> Instance -> Run -> design evidence -> stage advance -> command evidence -> validation -> run completed
```

该验证使用 MOCO 的外部副本，不污染 Harness_Next 仓库和 `ref_material/MOCO`。

## 2. 路径

MOCO 参考仓库：

```text
D:\harness_repos\Harness_Next\ref_material\MOCO
```

Dogfood 副本：

```text
D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow
```

Run 目录：

```text
D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow\.harness\runs\moco-dogfood-stage-flow
```

## 3. 前置能力

为了让 MOCO dogfood 不停留在“生成目录”，本轮先补齐 runtime stage transition：

- `recordFileArtifactEvidence`：记录 `file_artifact` evidence。
- `advanceRun`：验证当前 stage gate，成功后进入下一 stage；无下一 stage 时完成 run。
- CLI `evidence file-artifact`。
- CLI `run advance`。
- CLI `evidence command-result --stdout-file --stderr-file`，用于真实命令日志。

## 4. Dogfood Spec

本次使用两阶段 Spec：

```text
design
  gate: design-reviewed
  evidence: file_artifact / design.md

implementation
  gate: tests
  evidence: command_result / mvn test
```

transition：

```text
design -> implementation
condition: design-reviewed.pass
```

## 5. 执行命令

编译 package：

```powershell
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs compile --root D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow --spec-file D:\harness_repos\Harness_Next_E2E\moco-dogfood-20260613-stage-flow\harness.spec.json
```

创建 instance：

```powershell
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs instance create --root <moco-dogfood-root> --package-lock <package.lock.json> --request "MOCO brownfield dogfood stage flow"
```

启动 run：

```powershell
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs run start --root <moco-dogfood-root> --run-id moco-dogfood-stage-flow --request "MOCO brownfield dogfood stage flow" --package-lock <package.lock.json> --instance-lock <instance.lock.json>
```

记录设计证据并推进：

```powershell
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs evidence file-artifact --root <moco-dogfood-root> --run-id latest --subject design.md --path <moco-dogfood-root>\design.md
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs run advance --root <moco-dogfood-root> --run-id latest
```

执行 Maven 验证：

```powershell
mvn test
```

记录命令证据并完成：

```powershell
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs evidence command-result --root <moco-dogfood-root> --run-id latest --subject "mvn test" --exit-code 0 --stdout-file <moco-dogfood-root>\mvn-test.stdout.log --stderr-file <moco-dogfood-root>\mvn-test.stderr.log
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs run validate --root <moco-dogfood-root> --run-id latest
node D:\harness_repos\Harness_Next\scripts\harness-next.mjs run advance --root <moco-dogfood-root> --run-id latest
```

## 6. 结果

最终状态：

```json
{
  "run_id": "moco-dogfood-stage-flow",
  "status": "completed",
  "current_stage": "implementation",
  "event_count": 19,
  "last_event_hash": "3e0f971a7e611298fbbee08ca8745ffd3899d2d568600d2cbed9dcf133766012",
  "projection_hash": "f10499bfbb22e60d0c458d97e04ba32c9ffbf14bb75ae0c70dac0e9faa41c8e9"
}
```

最终 validation：

```json
{
  "status": "pass",
  "event_chain": "pass",
  "gates": "pass",
  "projection": "pass",
  "failures": []
}
```

生成事实：

```text
events.jsonl: 19 events
evidence: 2 records
checkpoints: 2 records
reports/validation.json: pass
```

关键 evidence：

- `file_artifact / design.md`
- `command_result / mvn test`

## 7. Dogfood 暴露的问题

1. Runtime 没有 stage advance 能力。
   已处理：新增 `advanceRun` 和 CLI `run advance`。

2. Runtime 没有 `file_artifact` evidence 入口。
   已处理：新增 `recordFileArtifactEvidence` 和 CLI `evidence file-artifact`。

3. 真实命令日志不适合通过 `--stdout` / `--stderr` 直接传参。
   已处理：新增 `--stdout-file` 与 `--stderr-file`。

4. 空 stderr 在 PowerShell 参数中会触发缺值解析。
   已处理：使用日志文件输入规避空参数。

## 8. 后续缺口

- 仍需要真实 CodeAgentCLI / ccrt 参与 MOCO dogfood，而不是只用 Harness CLI。
- `advanceRun` 目前选择第一条 transition，还没有完整 condition evaluator。
- `file_artifact` evidence 目前记录内容 hash，但还没有 artifact store copy。
- `mvn test` 作为本次 gate 通过，但 MOCO 没有专门测试类，后续应区分 compile、unit test、integration probe。
- Recovery 仍是 plan 级别，还没有 replay / rollback 执行器。
