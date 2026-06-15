# Harness_Next Workbench 演示报告

生成时间：2026-06-15T14:36:06.296Z

工作区：`D:\harness_repos\Harness_Next`

## 演示结论

本报告只汇总 Workbench 当前可见状态和已接入的操作入口，不启动服务器、不执行测试、不跑 dogfood。

| 项目 | 数量 / 状态 |
| --- | --- |
| Package | 0 |
| Instance | 1 |
| Run | 3 |
| 最新 Run | dev-20260613 |
| Evidence Group | 3 |
| Trace Group | 1 |
| Trace Graph | 3 |
| Trace Graph 节点 | 18 |
| Trace Graph 边 | 17 |

## Run 可见状态

| Run | 状态 | Stage | Evidence | Trace | Cloud Sync | Validation |
| --- | --- | --- | ---: | ---: | --- | --- |
| adversarial-20260613 | complete | none | 0 | 0 | none | none |
| dev-20260613 | validated | implementation | 1 | 1 | synced | pass |
| research-20260613 | unknown | none | 0 | 0 | none | none |

## 云端配置 Pull

| 字段 | 值 |
| --- | --- |
| Pull 次数 | 0 |
| 最近 Pull | none |
| Dry Run | none |
| Saved | 0 |
| Conflict | 0 |
| Invalid | 0 |

## 云端配置 Release

| 字段 | 值 |
| --- | --- |
| Release 次数 | 3 |
| 最近 Release | ccfg-2026-06-15T14-35-02-741Z |
| Channel | latest |
| Configs | 4 |
| Hash | 488d274c09c2b860899afdc685d50647e5837ecabade5a5eb77053ca5e914b99 |

## Workbench 已具备操作入口

- Cloud Config Pull：从云端或 payload path 拉取配置草稿。
- Cloud Config Release：将当前有效配置固化成本地 release。
- Cloud Sync：将 run 事实摘要回传到云端或 mock receiver。
- Run 行内操作：validate、recover plan、execute recovery。
- 缺失 evidence 预填：command_result、file_artifact、adapter_result。
- Evidence 提交后自动校验。
- Trace Graph 节点跳转 Evidence / Trace / Event 详情。
- Cloud Sync 回执详情展开。

## 仍需真实演示验证

- 启动 Workbench 后按验收计划逐项操作。
- 记录 Cloud Config Pull 到 Run Start 到 Evidence Revalidate 到 Cloud Sync 的完整屏幕过程。
- 对 MOCO dogfood 重新跑同 correlation trace，并把结果写入成品验收报告。
