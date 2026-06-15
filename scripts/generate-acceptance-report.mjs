#!/usr/bin/env node
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureParentDir, readJsonFile } from '../src/core/fs.mjs';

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
    else if (token === '--run-id') args.runId = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function generateAcceptanceReport(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const output = resolve(options.output ?? join(root, 'docs', 'review', '2026-06-15-harness-next-acceptance-report.md'));
  const report = await collectReport({ root, runId: options.runId ?? 'latest' });
  await ensureParentDir(output);
  await writeFile(output, renderReport(report), 'utf8');
  return {
    status: 'written',
    output,
    run_id: report.run?.run_id ?? null
  };
}

async function collectReport({ root, runId }) {
  const harnessRoot = join(root, '.harness');
  const resolvedRunId = runId === 'latest'
    ? (await readJsonFile(join(harnessRoot, 'latest-run.json'), null))?.run_id
    : runId;
  const runDir = resolvedRunId ? join(harnessRoot, 'runs', resolvedRunId) : null;
  const progress = await readTextIfExists(join(root, 'progress_table.md'));
  const validation = runDir ? await readJsonFile(join(runDir, 'reports', 'validation.json'), null) : null;
  const cloudSyncReceipts = runDir ? await countJsonFiles(join(runDir, 'cloud-sync')) : 0;
  const cloudConfigPulls = await countJsonFiles(join(harnessRoot, 'cloud-config', 'pulls'));
  const cloudConfigReleases = await readJsonFiles(join(harnessRoot, 'cloud-config', 'releases'));
  const mockCloudRecords = await countJsonFilesRecursive(join(harnessRoot, 'cloud-sync', 'mock'));
  const cloudApiSmokeRecords = await readJsonFiles(join(harnessRoot, 'cloud-api', 'smoke'));
  const cloudApiJsonRecords = await countJsonFilesRecursive(join(harnessRoot, 'cloud-api', 'projects'));
  const cloudApiAuditEvents = await countCloudApiAuditEvents(join(harnessRoot, 'cloud-api', 'projects'));
  const dogfoodReports = await listMarkdownFiles(join(harnessRoot, 'dogfood', 'codeagentcli-execute'));
  return {
    generated_at: new Date().toISOString(),
    root,
    run: resolvedRunId
      ? {
          run_id: resolvedRunId,
          state: await readJsonFile(join(runDir, 'state.json'), null),
          validation
        }
      : null,
    artifacts: {
      cloud_sync_receipt_count: cloudSyncReceipts,
      cloud_config_pull_receipt_count: cloudConfigPulls,
      cloud_config_release_count: cloudConfigReleases.length,
      latest_cloud_config_release: cloudConfigReleases.at(-1) ?? null,
      mock_cloud_record_count: mockCloudRecords,
      cloud_api_smoke_count: cloudApiSmokeRecords.length,
      latest_cloud_api_smoke: cloudApiSmokeRecords.at(-1) ?? null,
      cloud_api_json_record_count: cloudApiJsonRecords,
      cloud_api_audit_event_count: cloudApiAuditEvents,
      dogfood_report_count: dogfoodReports.length,
      dogfood_reports: dogfoodReports
    },
    progress_summary: extractProgressSummary(progress)
  };
}

function renderReport(report) {
  const validationStatus = report.run?.validation?.status ?? 'not_run';
  const runStatus = report.run?.state?.status ?? 'not_found';
  const failureCount = report.run?.validation?.failures?.length ?? 0;
  return `# Harness_Next 成品级验收报告

生成时间：${report.generated_at}

工作区：\`${report.root}\`

## 当前结论

当前报告只汇总已有产物，不执行测试、dogfood 或外部命令。若验收产物数量为 0，表示对应阶段尚未统一执行。

| 项目 | 状态 |
| --- | --- |
| Run ID | ${report.run?.run_id ?? 'none'} |
| Run 状态 | ${runStatus} |
| Validation | ${validationStatus} |
| Validation failures | ${failureCount} |
| Cloud Sync 回执 | ${report.artifacts.cloud_sync_receipt_count} |
| Cloud Config Pull 回执 | ${report.artifacts.cloud_config_pull_receipt_count} |
| Cloud Config Release | ${report.artifacts.cloud_config_release_count} |
| 最新 Release | ${report.artifacts.latest_cloud_config_release?.release_id ?? 'none'} |
| Mock Cloud 接收记录 | ${report.artifacts.mock_cloud_record_count} |
| Cloud API Smoke | ${report.artifacts.cloud_api_smoke_count} |
| Cloud API JSON 记录 | ${report.artifacts.cloud_api_json_record_count} |
| Cloud API Audit Events | ${report.artifacts.cloud_api_audit_event_count} |
| 最新 Cloud API Smoke | ${report.artifacts.latest_cloud_api_smoke?.smoke_path ?? 'none'} |
| Dogfood 报告 | ${report.artifacts.dogfood_report_count} |

## Dogfood 报告

${report.artifacts.dogfood_reports.length > 0
  ? report.artifacts.dogfood_reports.map((item) => `- ${item}`).join('\n')
  : '- 暂无 dogfood markdown 报告。'}

## 进度摘要

${report.progress_summary || '未读取到 progress_table.md 摘要。'}

## 剩余缺口

- 真实云端服务端、鉴权、租户隔离和配置版本发布策略仍需完成。
- Workbench 端到端演示仍需统一执行并截图/记录。
- codeagentcli / ccrt / trace correlation 仍需统一验收。
- 本报告生成器只汇总产物，不替代大阶段验收命令。
`;
}

function extractProgressSummary(text) {
  if (!text) {
    return '';
  }
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes('| 完整目标 |'));
  if (start < 0) {
    return lines.slice(0, 20).join('\n');
  }
  return lines.slice(start, start + 8).join('\n');
}

async function readTextIfExists(path) {
  try {
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return '';
    }
    throw error;
  }
}

async function countJsonFiles(dir) {
  return (await listFiles(dir)).filter((file) => file.endsWith('.json')).length;
}

async function readJsonFiles(dir) {
  const files = (await listFiles(dir)).filter((file) => file.endsWith('.json'));
  const records = [];
  for (const file of files) {
    records.push(await readJsonFile(join(dir, file), null));
  }
  return records.filter(Boolean);
}

async function countJsonFilesRecursive(dir) {
  const files = await listFilesRecursive(dir);
  return files.filter((file) => file.endsWith('.json')).length;
}

async function countCloudApiAuditEvents(projectsRoot) {
  const files = (await listFilesRecursive(projectsRoot))
    .filter((file) => file.endsWith(join('audit', 'events.jsonl')));
  let count = 0;
  for (const file of files) {
    const text = await readTextIfExists(file);
    count += text.split(/\r?\n/).filter(Boolean).length;
  }
  return count;
}

async function listMarkdownFiles(dir) {
  return (await listFiles(dir)).filter((file) => file.endsWith('.md')).map((file) => join(dir, file));
}

async function listFiles(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function listFilesRecursive(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        files.push(...await listFilesRecursive(path));
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
    return files.sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function usage() {
  return [
    'Usage: node scripts/generate-acceptance-report.mjs --root <repo> --output <markdown>',
    '',
    'Summarizes existing Harness_Next acceptance artifacts without executing tests or dogfood.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  generateAcceptanceReport(parseArgs(process.argv.slice(2)))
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
