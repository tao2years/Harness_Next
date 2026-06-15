# MOCO Dogfood 验收报告

日期：2026-06-15

## 1. 验收结论

本次验收复跑了真实外部项目 MOCO 上的 `codeagentcli.execute` dogfood 主链，结果通过。

这说明当前 Harness_Next 已能在外部项目中：

- 初始化 `.harness` 工作区。
- 编译 dogfood HarnessSpec 为 PackageLock。
- 创建 InstanceLock。
- 启动 Run。
- 通过 Runtime Adapter 调用本机 `codeagentcli` 并加载当前 Harness_Next plugin。
- 生成 `adapter_result` Evidence。
- 通过 Gate validation，使 Run 进入 `validated` 状态。

本次验收仍不代表完整成品系统完成。缺口集中在：真实 ccrt query 归档、失败恢复演示、Workbench 一键操作闭环、云端配置下发与审计回传、统一验收包。

## 2. 验收环境

| 项 | 值 |
| --- | --- |
| Harness_Next 根目录 | `D:\harness_repos\Harness_Next` |
| 外部项目 | `D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO` |
| Runtime Host | `codeagentcli` |
| Plugin Dir | `D:\harness_repos\Harness_Next` |
| Dogfood 脚本 | `scripts/dogfood-codeagentcli-execute.mjs` |

## 3. 执行命令

```powershell
npm run dogfood:codeagentcli -- --root D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO --plugin-dir D:\harness_repos\Harness_Next --command codeagentcli --run-id run-codeagentcli-execute-refresh-20260615 --write-inputs
```

## 4. 运行结果

| 字段 | 值 |
| --- | --- |
| status | `pass` |
| run_id | `run-codeagentcli-execute-refresh-20260615` |
| package_id | `codeagentcli-execute-dogfood` |
| package_hash | `1a4b738d44624b3f33d4fb8969b9d7c661088a90b3ef9af9e75c65536be03c72` |
| instance_id | `inst-ee4d142e2721` |
| invocation_status | `valid` |
| validation_status | `pass` |
| run state | `validated` |
| event_count | `8` |
| hook_gateway_blocked_count | `0` |
| adapter_evidence_id | `ev-b7ff37b6293b078d` |
| normalized_result.kind | `codeagentcli_execute` |
| normalized_result.summary | `codeagentcli success` |
| exit_code | `0` |
| duration_ms | `21890` |
| trace_correlation_id | `corr-17852ee9c9b464d8` |

## 5. 本轮验证命令

```powershell
node --check scripts\dogfood-codeagentcli-execute.mjs
node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood|codeagentcli"
node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"
node --test test\trace-import.test.mjs test\trace-provider.test.mjs --test-name-pattern "ccrt|trace"
```

验证结果：

| 命令 | 结果 |
| --- | --- |
| `node --check scripts\dogfood-codeagentcli-execute.mjs` | 通过 |
| `node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood\|codeagentcli"` | 21 通过 |
| `node --test test\kernel.test.mjs --test-name-pattern "codeagentcli runtime host adapter"` | 79 通过 |
| `node --test test\trace-import.test.mjs test\trace-provider.test.mjs --test-name-pattern "ccrt\|trace"` | 3 通过 |

## 6. 已证明的能力

| 能力 | 结论 | 证据 |
| --- | --- | --- |
| 外部项目可运行 | 已证明 | MOCO run `run-codeagentcli-execute-refresh-20260615` |
| plugin 装配 | 已证明 | `codeagentcli` 通过 `--plugin-dir D:\harness_repos\Harness_Next` 调用 Harness_Next 命令 |
| Adapter Evidence | 已证明 | Evidence `ev-b7ff37b6293b078d` |
| Gate validation | 已证明 | `validation_status = pass` |
| 嵌套 hook 隔离 | 已证明 | `hook_gateway_blocked_count = 0` |
| Trace correlation 生成 | 已证明 | `trace_correlation_id = corr-17852ee9c9b464d8` |

## 7. 未覆盖缺口

| 缺口 | 当前状态 | 下一步 |
| --- | --- | --- |
| 真实 ccrt query 归档 | 已有 correlation 注入与测试，未归档本次真实 query | 用 `CCRT_TARGET=codeagentcli` 复跑长任务，导入真实 ccrt trace |
| 失败恢复演示 | 单元/集成测试覆盖失败和 timeout，MOCO 验收未演示 | 构造 MOCO 失败 run，执行 recovery，并写入报告 |
| Workbench 操作闭环 | 展示能力已有，补证据/恢复/跳转闭环不足 | 在 Workbench 中串联失败节点、Evidence、Trace、Recovery 操作 |
| 云端对接 | 本地 Cloud Config schema 已有，真实云端 API 未接 | 补 Cloud API contract、鉴权、同步、审计回传 |
| 成品验收包 | dogfood 脚本已有，统一验收报告生成器未完成 | 做一条命令生成 Package、Run、Evidence、Trace、Recovery、Report |

## 8. 当前判断

MOCO dogfood 的 `codeagentcli.execute` 主链已经完成并复跑通过。后续不应再把它标成“未完成 10%”。更准确的状态是：外部项目 Runtime Host 主链已完成，成品级 dogfood 验收仍部分完成。

## 9. 增量：屏幕验收包后复跑

本轮在 Workbench 屏幕级验收和本地 mock cloud sync 纳入统一验收之后，复跑 MOCO dogfood 主链，继续验证外部项目可用性。

复跑命令：

```powershell
npm run dogfood:codeagentcli -- --root D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO --plugin-dir D:\harness_repos\Harness_Next --command codeagentcli --run-id run-codeagentcli-screen-pack-20260615 --write-inputs --write-report --write-cloud-sync --include-recovery-demo --execute-recovery-demo
```

主链结果：

| 字段 | 值 |
| --- | --- |
| status | `pass` |
| run_id | `run-codeagentcli-screen-pack-20260615` |
| run state | `validated` |
| adapter_evidence_id | `ev-62acec78c50f6503` |
| trace_correlation_id | `corr-cdc70e865e5c24b5` |
| prompt_hash | `96cdc7616cd747695cc9e894e63c161120965d896ad3c48e6dd7e51edbe497a2` |
| exit_code | `0` |
| duration_ms | `19733` |
| hook_gateway_blocked_count | `0` |
| report_path | `D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO\.harness\dogfood\codeagentcli-execute\run-codeagentcli-screen-pack-20260615-acceptance.md` |
| cloud_sync_path | `D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO\.harness\dogfood\codeagentcli-execute\run-codeagentcli-screen-pack-20260615-cloud-sync.json` |

Recovery demo：

| 字段 | 值 |
| --- | --- |
| run_id | `run-codeagentcli-screen-pack-20260615-recovery-demo` |
| validation_status | `fail` |
| failure_code | `missing_required_evidence` |
| recovery_id | `recovery-run-codeagentcli-screen-pack-20260615-recovery-demo` |
| next_actions | `collect_required_evidence, replay_checkpoint_state, rerun_validation` |
| execution_status | `blocked` |
| execution_id | `rex-c194843666e68a6a` |
| recovery_plan_path | `D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO\.harness\runs\run-codeagentcli-screen-pack-20260615-recovery-demo\recovery\plan.json` |

当前边界：

- 本轮没有新建 ccrt 会话；`http://127.0.0.1:3001` 当前不可连接，因此严格 ccrt trace correlation 仍未完成。
- dogfood cloud sync 摘要已生成，但未回传真实云端服务端。
- Workbench 已有屏幕级截图证据，但尚未把 MOCO run 的 trace correlation 在 Workbench 中做联动截图。

## 10. 增量：验收包与 Recovery Demo

本轮把 dogfood 脚本从“输出 JSON 结果”推进为“可生成 Markdown 验收报告，并可附带缺失 evidence 的 recovery demo”。

新增脚本参数：

```powershell
--write-report
--report-path <path>
--write-cloud-sync
--cloud-sync-path <path>
--include-recovery-demo
--execute-recovery-demo
```

复跑命令：

```powershell
npm run dogfood:codeagentcli -- --root D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO --plugin-dir D:\harness_repos\Harness_Next --command codeagentcli --run-id run-codeagentcli-acceptance-pack-20260615 --write-inputs --write-report --include-recovery-demo --execute-recovery-demo
```

主链结果：

| 字段 | 值 |
| --- | --- |
| status | `pass` |
| run_id | `run-codeagentcli-acceptance-pack-20260615` |
| run state | `validated` |
| adapter_evidence_id | `ev-83893cadd4a7ce17` |
| trace_correlation_id | `corr-f159dba420f18b38` |
| hook_gateway_blocked_count | `0` |
| report_path | `D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO\.harness\dogfood\codeagentcli-execute\run-codeagentcli-acceptance-pack-20260615-acceptance.md` |
| ccrt_trace_id | `trace-e7e7a168053d8c3c` |
| ccrt_record_count | `2` |
| ccrt_source | `ccrt_rest / http://127.0.0.1:3001 / session c2ccfb2b-fe13-4d7b-96fd-6d5e3f2ced02` |

Recovery demo：

| 字段 | 值 |
| --- | --- |
| run_id | `run-codeagentcli-acceptance-pack-20260615-recovery-demo` |
| validation_status | `fail` |
| failure_code | `missing_required_evidence` |
| recovery_id | `recovery-run-codeagentcli-acceptance-pack-20260615-recovery-demo` |
| next_actions | `collect_required_evidence, replay_checkpoint_state, rerun_validation` |
| execution_status | `blocked` |
| recovery_plan_path | `D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO\.harness\runs\run-codeagentcli-acceptance-pack-20260615-recovery-demo\recovery\plan.json` |

Cloud sync JSON：

| 字段 | 说明 |
| --- | --- |
| `kind` | 固定为 `harness_next.dogfood_cloud_sync` |
| `run` | Run 状态、stage、event_count、event hash、projection hash |
| `package` | package_id、package_hash |
| `instance` | instance_id |
| `validation` | validation status 与 failures |
| `evidence` | adapter evidence、exit_code、duration、prompt_hash、trace_correlation_id |
| `trace` | trace bundle 数、record 数、source kind、source hash、correlation count |
| `recovery` | recovery demo 的 plan 与 execution 摘要 |
| `sync` | 云端建议入口 `POST /projects/{project_id}/harness/runs/{run_id}/sync`，模式为 append-only mirror |

该 JSON 是云端回传/数据湖镜像的首版成品验收摘要契约，不替代 Runtime 本地事实链；云端只能追加镜像、索引和审计记录。

本次增量验证：

```powershell
node --check scripts\dogfood-codeagentcli-execute.mjs
node --test test\codeagentcli.test.mjs --test-name-pattern "dogfood|codeagentcli"
node scripts\harness-next.mjs trace pull --root D:\harness_repos\Harness_Next_E2E\moco-codeagentcli-execute-20260615-151938\MOCO --run-id run-codeagentcli-acceptance-pack-20260615 --provider ccrt --from rest --base-url http://127.0.0.1:3001 --session-id c2ccfb2b-fe13-4d7b-96fd-6d5e3f2ced02 --limit 5 --label "MOCO dogfood ccrt provider pull"
```

验证结果：21 个定向测试通过；ccrt REST provider pull 写入 2 条 trace record；未跑全量测试。
