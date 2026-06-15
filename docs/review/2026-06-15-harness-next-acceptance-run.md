# Harness_Next 统一验收执行记录

生成时间：2026-06-15T14:24:19.393Z

工作区：`D:\harness_repos\Harness_Next`

模式：dry-run

| Step | Status | Exit | Command |
| --- | --- | --- | --- |
| plugin-validate | planned |  | `codeagentcli plugin validate D:\harness_repos\Harness_Next` |
| npm-test | planned |  | `npm test` |
| acceptance-plan | planned |  | `npm run acceptance:plan -- --root D:\harness_repos\Harness_Next` |
| cloud-config-release | planned |  | `npm run cloud-config:release -- --root D:\harness_repos\Harness_Next` |
| cloud-sync-dry-run | planned |  | `npm run cloud-sync:run -- --root D:\harness_repos\Harness_Next --run-id latest --project-id demo --endpoint http://127.0.0.1:8787/projects/{project_id}/harness/runs/{run_id}/sync --dry-run` |
| workbench-report | planned |  | `npm run workbench:report -- --root D:\harness_repos\Harness_Next` |
| acceptance-report | planned |  | `npm run acceptance:report -- --root D:\harness_repos\Harness_Next --run-id latest` |

## 说明

- 默认 dry-run 只输出计划，不执行命令。
- 只有传入 `--execute` 才会真正运行验收步骤。
- 该脚本用于大阶段统一验收，不用于每个小改动后碎片化验证。
