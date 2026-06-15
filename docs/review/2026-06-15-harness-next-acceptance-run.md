# Harness_Next 统一验收执行记录

生成时间：2026-06-15T16:49:19.616Z

工作区：`D:\harness_repos\Harness_Next`

模式：execute

| Step | Status | Exit | Command |
| --- | --- | --- | --- |
| mock-cloud-server | pass | 0 | `internal listen:8787` |
| plugin-validate | pass | 0 | `codeagentcli plugin validate D:\harness_repos\Harness_Next` |
| npm-test | pass | 0 | `npm test` |
| acceptance-plan | pass | 0 | `npm run acceptance:plan -- --root D:\harness_repos\Harness_Next` |
| cloud-config-release | pass | 0 | `npm run cloud-config:release -- --root D:\harness_repos\Harness_Next` |
| cloud-sync-mock | pass | 0 | `npm run cloud-sync:run -- --root D:\harness_repos\Harness_Next --run-id latest --project-id demo --endpoint http://127.0.0.1:8787/projects/{project_id}/harness/runs/{run_id}/sync` |
| cloud-api-smoke | pass | 0 | `npm run cloud-api:smoke -- --root D:\harness_repos\Harness_Next --run-id latest --project-id demo` |
| workbench-report | pass | 0 | `npm run workbench:report -- --root D:\harness_repos\Harness_Next` |
| acceptance-report | pass | 0 | `npm run acceptance:report -- --root D:\harness_repos\Harness_Next --run-id latest` |

## 说明

- 默认 dry-run 只输出计划，不执行命令。
- 只有传入 `--execute` 才会真正运行验收步骤。
- 该脚本用于大阶段统一验收，不用于每个小改动后碎片化验证。
