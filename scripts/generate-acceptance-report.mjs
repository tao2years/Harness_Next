#!/usr/bin/env node
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureParentDir, readJsonFile } from '../src/core/fs.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    output: null,
    runId: 'latest'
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
    run_id: report.run?.run_id ?? null,
    dogfood_report_count: report.artifacts.dogfood_report_count,
    dogfood_trace_correlation_count: report.artifacts.dogfood_trace_correlation_count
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
  const cloudConfigReleases = await readJsonFiles(join(harnessRoot, 'cloud-config', 'releases'));
  const cloudApiSmokeRecords = await readJsonFiles(join(harnessRoot, 'cloud-api', 'smoke'));
  const dogfood = await collectDogfoodEvidence({ root, harnessRoot });
  const traceCorrelationReportPath = join(root, 'docs', 'review', '2026-06-16-trace-correlation-report.md');
  const traceCorrelationReport = await readTextIfExists(traceCorrelationReportPath);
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
      cloud_sync_receipt_count: runDir ? await countJsonFiles(join(runDir, 'cloud-sync')) : 0,
      cloud_config_pull_receipt_count: await countJsonFiles(join(harnessRoot, 'cloud-config', 'pulls')),
      cloud_config_release_count: cloudConfigReleases.length,
      latest_cloud_config_release: cloudConfigReleases.at(-1) ?? null,
      mock_cloud_record_count: await countJsonFilesRecursive(join(harnessRoot, 'cloud-sync', 'mock')),
      cloud_api_smoke_count: cloudApiSmokeRecords.length,
      latest_cloud_api_smoke: cloudApiSmokeRecords.at(-1) ?? null,
      cloud_api_json_record_count: await countJsonFilesRecursive(join(harnessRoot, 'cloud-api', 'projects')),
      cloud_api_audit_event_count: await countCloudApiAuditEvents(join(harnessRoot, 'cloud-api', 'projects')),
      dogfood_report_count: dogfood.reports.length,
      dogfood_cloud_sync_count: dogfood.cloud_sync_records.length,
      dogfood_trace_correlation_count: dogfood.trace_correlations.length,
      dogfood_reports: dogfood.reports,
      dogfood,
      trace_correlation_report_path: traceCorrelationReport ? traceCorrelationReportPath : null,
      trace_correlation_report_summary: extractTraceCorrelationReportSummary(traceCorrelationReport)
    },
    progress_summary: extractProgressSummary(progress)
  };
}

function renderReport(report) {
  const validationStatus = report.run?.validation?.status ?? 'not_run';
  const runStatus = report.run?.state?.status ?? 'not_found';
  const failureCount = report.run?.validation?.failures?.length ?? 0;
  const latestDogfoodRun = report.artifacts.dogfood.latest_run;
  return `# Harness_Next 成品级验收报告

生成时间：${report.generated_at}

工作区：\`${report.root}\`

## 当前结论

本报告只汇总现有验收产物，不执行测试、dogfood 或外部命令。若某类产物数量为 0，表示对应阶段尚未形成可被统一索引的证据。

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
| Dogfood Cloud Sync 摘要 | ${report.artifacts.dogfood_cloud_sync_count} |
| Dogfood Trace Correlation | ${report.artifacts.dogfood_trace_correlation_count} |
| Trace Correlation 严格校验报告 | ${report.artifacts.trace_correlation_report_path ?? 'none'} |

## Dogfood 证据

${report.artifacts.dogfood_reports.length > 0
  ? report.artifacts.dogfood_reports.map((item) => `- ${item}`).join('\n')
  : '- 暂无 dogfood markdown 报告。'}

### 最新 Dogfood Run

${latestDogfoodRun ? renderDogfoodRun(latestDogfoodRun) : '暂无可解析 dogfood cloud sync 摘要。'}

### Trace Correlation

${report.artifacts.dogfood.trace_correlations.length > 0
  ? report.artifacts.dogfood.trace_correlations.map((item) => `- ${item.correlation_id} / ${item.run_id ?? 'unknown-run'} / ${item.source}`).join('\n')
  : '- 暂无可索引 trace correlation。'}

## 进度摘要

${report.progress_summary || '未读取到 progress_table.md 摘要。'}

## Trace Correlation 严格校验

${report.artifacts.trace_correlation_report_summary || '尚未生成严格校验报告。'}

## 剩余缺口

- 真实部署的多租户云端服务、组织级鉴权、租户隔离和配置版本发布策略仍需完成。
- Workbench 端到端演示已经有截图证据，但还缺 MOCO trace correlation 的屏幕联动归档。
- codeagentcli / ccrt 已有 correlation 注入和历史 trace pull，仍缺一次新会话的严格同 correlation 归档。
- 本报告生成器只汇总产物，不替代大阶段验收命令。`;
}

function renderDogfoodRun(run) {
  return [
    '| 字段 | 值 |',
    '| --- | --- |',
    `| run_id | ${run.run_id ?? 'unknown'} |`,
    `| status | ${run.status ?? 'unknown'} |`,
    `| stage | ${run.current_stage ?? 'unknown'} |`,
    `| adapter_evidence_id | ${run.adapter_evidence_id ?? 'none'} |`,
    `| trace_correlation_id | ${run.trace_correlation_id ?? 'none'} |`,
    `| recovery_run_id | ${run.recovery_run_id ?? 'none'} |`,
    `| recovery_status | ${run.recovery_status ?? 'none'} |`,
    `| source | ${run.source ?? 'unknown'} |`
  ].join('\n');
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

function extractTraceCorrelationReportSummary(text) {
  if (!text) {
    return '';
  }
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.includes('| Run 数 |'));
  if (start < 0) {
    return lines.slice(0, 20).join('\n');
  }
  return lines.slice(start - 2, start + 8).join('\n');
}

async function collectDogfoodEvidence({ root, harnessRoot }) {
  const localDogfoodRoot = join(harnessRoot, 'dogfood', 'codeagentcli-execute');
  const reviewRoot = join(root, 'docs', 'review');
  const e2eRoot = process.env.HARNESS_E2E_ROOT ?? join(resolve(root, '..'), 'Harness_Next_E2E');
  const reports = dedupe([
    ...await listMarkdownFiles(localDogfoodRoot),
    ...await listReviewDogfoodReports(reviewRoot),
    ...await listFilesRecursive(e2eRoot).then((files) => files.filter((file) => isDogfoodArtifact(file, '-acceptance.md')))
  ]);
  const cloudSyncPaths = dedupe([
    ...await listFilesRecursive(localDogfoodRoot).then((files) => files.filter((file) => file.endsWith('-cloud-sync.json'))),
    ...await listFilesRecursive(e2eRoot).then((files) => files.filter((file) => isDogfoodArtifact(file, '-cloud-sync.json')))
  ]);
  const cloudSyncRecords = [];
  for (const path of cloudSyncPaths) {
    const record = await readJsonFile(path, null);
    if (record) {
      cloudSyncRecords.push({ path, record });
    }
  }
  const markdownCorrelations = await extractMarkdownCorrelations(reports);
  const jsonRuns = cloudSyncRecords.map(({ path, record }) => ({
    source: path,
    run_id: record.run?.run_id ?? null,
    status: record.run?.status ?? null,
    current_stage: record.run?.current_stage ?? null,
    adapter_evidence_id: record.evidence?.adapter_evidence_id ?? null,
    trace_correlation_id: record.evidence?.trace_correlation_id ?? null,
    recovery_run_id: record.recovery?.run_id ?? null,
    recovery_status: record.recovery?.execution_status ?? record.recovery?.validation_status ?? null
  }));
  const traceCorrelations = [
    ...jsonRuns
      .filter((run) => run.trace_correlation_id)
      .map((run) => ({ correlation_id: run.trace_correlation_id, run_id: run.run_id, source: run.source })),
    ...markdownCorrelations
  ];
  return {
    reports,
    cloud_sync_records: cloudSyncPaths,
    runs: jsonRuns,
    latest_run: jsonRuns.at(-1) ?? null,
    trace_correlations: dedupeCorrelations(traceCorrelations)
  };
}

function isDogfoodArtifact(file, suffix) {
  return file.endsWith(suffix) && file.includes(join('.harness', 'dogfood', 'codeagentcli-execute'));
}

async function extractMarkdownCorrelations(paths) {
  const records = [];
  for (const path of paths) {
    const text = await readTextIfExists(path);
    const matches = text.matchAll(/corr-[a-f0-9]{16}/g);
    for (const match of matches) {
      records.push({ correlation_id: match[0], run_id: extractRunIdNear(text, match.index), source: path });
    }
  }
  return records;
}

function extractRunIdNear(text, index = 0) {
  const start = Math.max(0, index - 1000);
  const end = Math.min(text.length, index + 1000);
  const window = text.slice(start, end);
  const explicit = window.match(/run_id\s*\|\s*`?(run-[A-Za-z0-9_-]+)/);
  if (explicit) {
    return explicit[1];
  }
  const candidates = [...window.matchAll(/run-[A-Za-z0-9_-]+/g)].map((match) => match[0]);
  return candidates.find((candidate) => candidate !== 'run-id') ?? null;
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

async function listReviewDogfoodReports(dir) {
  return (await listFiles(dir))
    .filter((file) => file.endsWith('.md') && file.includes('dogfood'))
    .map((file) => join(dir, file));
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

function dedupe(items) {
  return [...new Set(items)].sort();
}

function dedupeCorrelations(items) {
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const key = `${item.correlation_id}|${item.run_id ?? ''}|${item.source}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result.sort((a, b) => `${a.run_id ?? ''}${a.correlation_id}`.localeCompare(`${b.run_id ?? ''}${b.correlation_id}`));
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
