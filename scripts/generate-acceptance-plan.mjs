#!/usr/bin/env node
import { join, resolve } from 'node:path';
import { ensureParentDir } from '../src/core/fs.mjs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    output: null,
    projectId: 'demo',
    runId: 'latest',
    mockPort: 8787
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--output') args.output = next();
    else if (token === '--project-id') args.projectId = next();
    else if (token === '--run-id') args.runId = next();
    else if (token === '--mock-port') args.mockPort = Number(next());
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function generateAcceptancePlan(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const output = resolve(options.output ?? join(root, 'docs', 'review', '2026-06-15-harness-next-acceptance-plan.md'));
  const markdown = renderPlan({
    root,
    projectId: options.projectId ?? 'demo',
    runId: options.runId ?? 'latest',
    mockPort: options.mockPort ?? 8787
  });
  await ensureParentDir(output);
  await writeFile(output, markdown, 'utf8');
  return {
    status: 'written',
    output
  };
}

function renderPlan({ root, projectId, runId, mockPort }) {
  const mockEndpoint = `http://127.0.0.1:${mockPort}/projects/{project_id}/harness/runs/{run_id}/sync`;
  return `# Harness_Next 成品级验收计划

日期：2026-06-15

## 目标

本计划用于在大阶段收口时统一验证 Harness_Next，而不是在每个小改动后碎片化跑测试。验收范围覆盖本地 Runtime、Workbench、Cloud Config Pull、Cloud Run Sync、mock cloud receiver、codeagentcli plugin 和 MOCO dogfood。

## 验收前提

- 工作区：\`${root}\`
- Node.js：20+
- codeagentcli 已安装在本机环境。
- 真实 dogfood 使用 MOCO 或固定样例项目。
- 验收时再统一运行命令；开发中不要求每步运行。

## 验收步骤

### 1. 基础完整性

\`\`\`powershell
codeagentcli plugin validate ${root}
npm test
\`\`\`

预期：

- plugin manifest 和命令入口可被 codeagentcli 识别。
- 单元与集成测试通过。

### 2. Cloud Config Pull

dry-run：

\`\`\`powershell
npm run cloud-config:pull -- --root ${root} --payload-path ${root}\\fixtures\\cloud-config-bundle.json --dry-run
\`\`\`

保存草稿：

\`\`\`powershell
npm run cloud-config:pull -- --root ${root} --payload-path ${root}\\fixtures\\cloud-config-bundle.json --force
\`\`\`

预期：

- \`.harness/cloud-config/pulls/\` 写入 pull receipt。
- Workbench 云端配置面板显示最近 pull 的 saved / conflict / invalid 数量。
- 通过 schema 校验的配置进入 \`.harness/cloud-config/\`。

### 3. Runtime -> Cloud Sync

启动 mock receiver：

\`\`\`powershell
npm run cloud-sync:mock -- --root ${root} --port ${mockPort}
\`\`\`

同步 run：

\`\`\`powershell
npm run cloud-sync:run -- --root ${root} --run-id ${runId} --project-id ${projectId} --endpoint "${mockEndpoint}"
\`\`\`

预期：

- \`.harness/runs/{run_id}/cloud-sync/\` 写入 Runtime 本地回执。
- \`.harness/cloud-sync/mock/{project_id}/{run_id}/\` 写入 mock 云端接收记录。
- Workbench Run 行显示最新 Cloud Sync 状态。

### 4. Workbench 操作闭环

\`\`\`powershell
npm run workbench
\`\`\`

预期：

- 可保存/拉取 Cloud Config。
- 可启动 Run。
- Run 行可触发 validate / recover / execute recovery。
- blocked run 可从 validation failure 预填 command / file / adapter evidence。
- 可触发 Cloud Sync，并在 Run 行看到回执状态。

### 5. MOCO codeagentcli dogfood

\`\`\`powershell
npm run dogfood:codeagentcli -- --root D:\\harness_repos\\Harness_Next_E2E\\MOCO --plugin-dir ${root} --command codeagentcli --run-id run-codeagentcli-acceptance --write-inputs --write-report --write-cloud-sync --include-recovery-demo --execute-recovery-demo
\`\`\`

预期：

- 生成 Package、Instance、Run、Evidence、Trace、Recovery。
- 生成 Markdown 验收报告。
- 生成 cloud sync JSON 摘要。
- recovery demo 能体现 missing_required_evidence 到 recovery plan / execution。

### 6. ccrt / LLM Router Trace

\`\`\`powershell
$env:CCRT_TARGET="codeagentcli"
ccrt --dangerously-skip-permissions --plugin-dir ${root}
\`\`\`

预期：

- ccrt 记录真实 query。
- Harness run 可拉取 REST/SQLite/JSONL trace。
- trace correlation 能关联到 adapter evidence。

## 当前已知缺口

- 真实云端服务端、组织鉴权、租户隔离仍未完成。
- 配置版本发布策略仍是客户端 hash 冲突保护，没有完整云端 draft/release 生命周期。
- Workbench 还缺 Cloud Sync 详情面板和 trace/evidence/event 精确跳转的完整演示。
- MOCO dogfood 的严格 correlation 对齐仍需大阶段统一验证。

## 验收产物

- \`.harness/runs/{run_id}/reports/validation.json\`
- \`.harness/runs/{run_id}/cloud-sync/*.json\`
- \`.harness/cloud-config/pulls/*.json\`
- \`.harness/cloud-sync/mock/{project_id}/{run_id}/*.json\`
- \`.harness/dogfood/codeagentcli-execute/*-acceptance.md\`
- \`docs/review/2026-06-15-moco-dogfood-acceptance-report.md\`
`;
}

function usage() {
  return [
    'Usage: node scripts/generate-acceptance-plan.mjs --root <repo> --output <markdown>',
    '',
    'Writes a Chinese acceptance plan without executing tests or dogfood.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  generateAcceptancePlan(parseArgs(process.argv.slice(2)))
    .then((result) => {
      if (result.help) {
        console.log(result.help);
      } else {
        console.log(JSON.stringify(result, null, 2));
      }
    })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 1;
    });
}
