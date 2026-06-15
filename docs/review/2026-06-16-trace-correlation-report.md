# Trace Correlation 严格校验报告

生成时间：2026-06-15T17:04:05.957Z

工作区：`D:\harness_repos\Harness_Next`

## 汇总

| 指标 | 数量 |
| --- | ---: |
| Run 数 | 3 |
| Evidence Correlation | 0 |
| 严格匹配 | 0 |
| 缺少 Trace Record | 0 |
| 外部 Dogfood Correlation | 1 |

## 本仓库 Run 严格匹配

| Run | Evidence | Correlation | 状态 | Trace Record 匹配数 |
| --- | --- | --- | --- | ---: |
| none | none | none | none | 0 |

## 外部 Dogfood Correlation

| Run | Correlation | 状态 | Trace Record 数 | 来源 |
| --- | --- | --- | ---: | --- |
| run-codeagentcli-screen-pack-20260615 | corr-cdc70e865e5c24b5 | correlation_only | 0 | D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO\.harness\dogfood\codeagentcli-execute\run-codeagentcli-screen-pack-20260615-cloud-sync.json |

## 判读

- `strict_match` 表示 Evidence 的 correlation id 在同一 Run 的 trace bundle record 中存在同 id 记录。
- `missing_trace_record` 表示 Runtime 已生成 Evidence correlation，但尚未拉取或导入同 id trace record。
- `correlation_only` 表示外部 dogfood cloud sync 摘要中存在 correlation id，但对应摘要没有 trace record。