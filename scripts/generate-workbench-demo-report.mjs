#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureParentDir } from '../src/core/fs.mjs';
import { buildWorkbenchSnapshot } from '../src/workbench/model.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    output: null
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--output') args.output = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function generateWorkbenchDemoReport(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const output = resolve(options.output ?? join(root, 'docs', 'review', '2026-06-15-workbench-demo-report.md'));
  const snapshot = await buildWorkbenchSnapshot({ root });
  await ensureParentDir(output);
  await writeFile(output, renderReport(snapshot), 'utf8');
  return {
    status: 'written',
    output
  };
}

function renderReport(snapshot) {
  const latestRun = snapshot.latest_run ?? null;
  const runRows = (snapshot.runs ?? []).map((run) =>
    `| ${run.run_id} | ${run.status} | ${run.current_stage ?? 'none'} | ${run.evidence_count ?? 0} | ${run.trace_count ?? 0} | ${run.cloud_sync?.latest?.status ?? 'none'} | ${run.validation?.status ?? 'none'} |`
  ).join('\n');
  const cloudPull = snapshot.cloud_configs?.pulls?.latest;
  const cloudRelease = snapshot.cloud_configs?.releases?.latest;
  const traceGraphCount = snapshot.trace_graphs?.length ?? 0;
  const traceNodeCount = (snapshot.trace_graphs ?? []).reduce((sum, graph) => sum + (graph.nodes ?? []).length, 0);
  const traceEdgeCount = (snapshot.trace_graphs ?? []).reduce((sum, graph) => sum + (graph.edges ?? []).length, 0);
  return `# Harness_Next Workbench 演示报告

生成时间：${snapshot.generated_at}

工作区：\`${snapshot.workspace.root}\`

## 演示结论

本报告只汇总 Workbench 当前可见状态和已接入的操作入口，不启动服务器、不执行测试、不跑 dogfood。

| 项目 | 数量 / 状态 |
| --- | --- |
| Package | ${snapshot.packages?.length ?? 0} |
| Instance | ${snapshot.instances?.length ?? 0} |
| Run | ${snapshot.runs?.length ?? 0} |
| 最新 Run | ${latestRun?.run_id ?? 'none'} |
| Evidence Group | ${snapshot.evidence?.length ?? 0} |
| Trace Group | ${snapshot.traces?.length ?? 0} |
| Trace Graph | ${traceGraphCount} |
| Trace Graph 节点 | ${traceNodeCount} |
| Trace Graph 边 | ${traceEdgeCount} |

## Run 可见状态

| Run | 状态 | Stage | Evidence | Trace | Cloud Sync | Validation |
| --- | --- | --- | ---: | ---: | --- | --- |
${runRows || '| none | none | none | 0 | 0 | none | none |'}

## 云端配置 Pull

| 字段 | 值 |
| --- | --- |
| Pull 次数 | ${snapshot.cloud_configs?.pulls?.count ?? 0} |
| 最近 Pull | ${cloudPull?.pulled_at ?? 'none'} |
| Dry Run | ${cloudPull?.dry_run ?? 'none'} |
| Saved | ${cloudPull?.saved_count ?? 0} |
| Conflict | ${cloudPull?.conflict_count ?? 0} |
| Invalid | ${cloudPull?.invalid_count ?? 0} |

## 云端配置 Release

| 字段 | 值 |
| --- | --- |
| Release 次数 | ${snapshot.cloud_configs?.releases?.count ?? 0} |
| 最近 Release | ${cloudRelease?.release_id ?? 'none'} |
| Channel | ${cloudRelease?.channel ?? 'none'} |
| Configs | ${cloudRelease?.config_count ?? 0} |
| Hash | ${cloudRelease?.release_hash ?? 'none'} |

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
`;
}

function usage() {
  return [
    'Usage: node scripts/generate-workbench-demo-report.mjs --root <repo> --output <markdown>',
    '',
    'Summarizes the current Workbench demo surface without starting the server.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  generateWorkbenchDemoReport(parseArgs(process.argv.slice(2)))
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
