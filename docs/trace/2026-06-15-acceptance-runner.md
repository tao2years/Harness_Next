# Acceptance Runner

日期：2026-06-15

## 目标

项目按大阶段统一验收，而不是每个小改动后碎片化跑测试 / dogfood。

`npm run acceptance:run` 默认只生成 dry-run 计划；显式传入 `--execute` 才执行完整验收序列。

## 实现范围

文件：

```text
scripts/run-acceptance.mjs
package.json
docs/review/2026-06-15-harness-next-acceptance-run.md
progress_table.md
docs/review/2026-06-15-harness-next-requirement-implementation-matrix.md
```

命令：

```powershell
npm run acceptance:run -- --root D:\harness_repos\Harness_Next
npm run acceptance:run -- --root D:\harness_repos\Harness_Next --execute
```

## Execute 步骤

- 启动本地 mock cloud receiver。
- `codeagentcli plugin validate`
- `npm test`
- `npm run acceptance:plan`
- `npm run cloud-config:release`
- `npm run cloud-sync:run` 真实 POST 到本地 mock cloud receiver。
- `npm run workbench:report`
- `npm run acceptance:report`
- 关闭本地 mock cloud receiver。

## 当前边界

- 默认 dry-run 仍不执行命令。
- execute 模式已经覆盖本地 mock 云端接收，不再使用 Cloud Sync dry-run。
- 真实 MOCO dogfood 和 ccrt 长任务仍不纳入默认验收序列，避免单次验收无界耗时；它们需要作为大阶段独立验收运行并写入报告。
