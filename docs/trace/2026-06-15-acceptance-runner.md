# Acceptance Runner

日期：2026-06-15

## 目标

项目需要最终按大阶段统一验收，而不是每个小改动后碎片化跑测试 / dogfood。

本轮新增统一验收 runner，默认 dry-run，只生成执行计划；只有显式传入 `--execute` 才会真正运行命令。

## 实现范围

文件：

```text
scripts/run-acceptance.mjs
package.json
docs/review/2026-06-15-harness-next-acceptance-run.md
progress_table.md
docs/review/2026-06-15-harness-next-requirement-implementation-matrix.md
```

新增命令：

```powershell
npm run acceptance:run -- --root D:\harness_repos\Harness_Next
```

实际执行：

```powershell
npm run acceptance:run -- --root D:\harness_repos\Harness_Next --execute
```

## 计划步骤

- `codeagentcli plugin validate`
- `npm test`
- `npm run acceptance:plan`
- `npm run cloud-config:release`
- `npm run cloud-sync:run -- --dry-run`
- `npm run workbench:report`
- `npm run acceptance:report`

## 当前边界

- 默认 dry-run，不执行命令。
- 真实 MOCO dogfood 和 ccrt 长任务未纳入默认执行，避免无界耗时；仍需大阶段单独跑。
- 本轮没有执行验收，只生成 dry-run 计划。
