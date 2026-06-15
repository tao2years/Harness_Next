#!/usr/bin/env node
import { readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureParentDir, readJsonFile } from '../src/core/fs.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    runId: 'all',
    output: null
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--run-id') args.runId = next();
    else if (token === '--output') args.output = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function checkTraceCorrelation(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const output = resolve(options.output ?? join(root, 'docs', 'review', '2026-06-16-trace-correlation-report.md'));
  const report = await collectTraceCorrelationReport({ root, runId: options.runId ?? 'all' });
  await ensureParentDir(output);
  await writeFile(output, renderMarkdown(report), 'utf8');
  const dogfoodCorrelationOnlyCount = report.external_dogfood.filter((item) => item.status === 'correlation_only').length;
  return {
    status: report.summary.missing_trace_record_count === 0 && dogfoodCorrelationOnlyCount === 0 ? 'pass' : 'partial',
    output,
    run_count: report.summary.run_count,
    evidence_correlation_count: report.summary.evidence_correlation_count,
    strict_match_count: report.summary.strict_match_count,
    missing_trace_record_count: report.summary.missing_trace_record_count,
    dogfood_external_correlation_count: report.summary.dogfood_external_correlation_count,
    dogfood_correlation_only_count: dogfoodCorrelationOnlyCount
  };
}

async function collectTraceCorrelationReport({ root, runId }) {
  const harnessRoot = join(root, '.harness');
  const runsRoot = join(harnessRoot, 'runs');
  const runIds = runId === 'all'
    ? await listDirectories(runsRoot)
    : [runId === 'latest' ? (await readJsonFile(join(harnessRoot, 'latest-run.json'), null))?.run_id : runId].filter(Boolean);
  const runs = [];
  for (const id of runIds) {
    runs.push(await summarizeRunCorrelation({ root, runId: id }));
  }
  const externalDogfood = await summarizeExternalDogfood(root);
  const evidenceCorrelationCount = runs.reduce((sum, run) => sum + run.evidence_correlations.length, 0);
  const strictMatchCount = runs.reduce((sum, run) => sum + run.evidence_correlations.filter((item) => item.status === 'strict_match').length, 0);
  const missingTraceRecordCount = runs.reduce((sum, run) => sum + run.evidence_correlations.filter((item) => item.status === 'missing_trace_record').length, 0);
  return {
    generated_at: new Date().toISOString(),
    root,
    summary: {
      run_count: runs.length,
      evidence_correlation_count: evidenceCorrelationCount,
      strict_match_count: strictMatchCount,
      missing_trace_record_count: missingTraceRecordCount,
      dogfood_external_correlation_count: externalDogfood.length
    },
    runs,
    external_dogfood: externalDogfood
  };
}

async function summarizeRunCorrelation({ root, runId }) {
  const runDir = join(root, '.harness', 'runs', runId);
  const evidenceRecords = await readJsonFiles(join(runDir, 'evidence'));
  const traceBundles = await readJsonFiles(join(runDir, 'traces'));
  const traceCorrelations = new Map();
  for (const bundle of traceBundles) {
    for (const record of bundle.records ?? []) {
      const correlationId = record.correlation?.correlation_id ?? null;
      if (correlationId) {
        const values = traceCorrelations.get(correlationId) ?? [];
        values.push({
          trace_id: bundle.trace_id,
          source_id: record.source_id ?? record.id ?? null,
          session_id: record.session_id ?? null
        });
        traceCorrelations.set(correlationId, values);
      }
    }
  }
  const evidenceCorrelations = [];
  for (const evidence of evidenceRecords) {
    const correlationId = evidence.payload?.correlation?.correlation_id ?? null;
    if (!correlationId) {
      continue;
    }
    const matches = traceCorrelations.get(correlationId) ?? [];
    evidenceCorrelations.push({
      evidence_id: evidence.evidence_id,
      kind: evidence.kind,
      subject: evidence.subject,
      correlation_id: correlationId,
      status: matches.length > 0 ? 'strict_match' : 'missing_trace_record',
      trace_matches: matches
    });
  }
  return {
    run_id: runId,
    evidence_count: evidenceRecords.length,
    trace_bundle_count: traceBundles.length,
    trace_record_count: traceBundles.reduce((sum, bundle) => sum + (bundle.records?.length ?? 0), 0),
    evidence_correlations: evidenceCorrelations
  };
}

async function summarizeExternalDogfood(root) {
  const e2eRoot = process.env.HARNESS_E2E_ROOT ?? join(resolve(root, '..'), 'Harness_Next_E2E');
  const cloudSyncFiles = (await listFilesRecursive(e2eRoot))
    .filter((file) => file.endsWith('-cloud-sync.json') && file.includes(join('.harness', 'dogfood', 'codeagentcli-execute')));
  const records = [];
  for (const file of cloudSyncFiles) {
    const payload = await readJsonFile(file, null);
    const correlationId = payload?.evidence?.trace_correlation_id ?? null;
    if (correlationId) {
      records.push({
        source: file,
        run_id: payload.run?.run_id ?? null,
        correlation_id: correlationId,
        trace_bundle_count: payload.trace?.bundle_count ?? 0,
        trace_record_count: payload.trace?.record_count ?? 0,
        status: Number(payload.trace?.record_count ?? 0) > 0 ? 'has_trace_records' : 'correlation_only'
      });
    }
  }
  return records.sort((a, b) => String(a.run_id).localeCompare(String(b.run_id)));
}

function renderMarkdown(report) {
  const runRows = report.runs.flatMap((run) => run.evidence_correlations.map((item) =>
    `| ${run.run_id} | ${item.evidence_id} | ${item.correlation_id} | ${item.status} | ${item.trace_matches.length} |`
  ));
  const dogfoodRows = report.external_dogfood.map((item) =>
    `| ${item.run_id ?? 'unknown'} | ${item.correlation_id} | ${item.status} | ${item.trace_record_count} | ${item.source} |`
  );
  return `# Trace Correlation 严格校验报告

生成时间：${report.generated_at}

工作区：\`${report.root}\`

## 汇总

| 指标 | 数量 |
| --- | ---: |
| Run 数 | ${report.summary.run_count} |
| Evidence Correlation | ${report.summary.evidence_correlation_count} |
| 严格匹配 | ${report.summary.strict_match_count} |
| 缺少 Trace Record | ${report.summary.missing_trace_record_count} |
| 外部 Dogfood Correlation | ${report.summary.dogfood_external_correlation_count} |

## 本仓库 Run 严格匹配

| Run | Evidence | Correlation | 状态 | Trace Record 匹配数 |
| --- | --- | --- | --- | ---: |
${runRows.length > 0 ? runRows.join('\n') : '| none | none | none | none | 0 |'}

## 外部 Dogfood Correlation

| Run | Correlation | 状态 | Trace Record 数 | 来源 |
| --- | --- | --- | ---: | --- |
${dogfoodRows.length > 0 ? dogfoodRows.join('\n') : '| none | none | none | 0 | none |'}

## 判读

- \`strict_match\` 表示 Evidence 的 correlation id 在同一 Run 的 trace bundle record 中存在同 id 记录。
- \`missing_trace_record\` 表示 Runtime 已生成 Evidence correlation，但尚未拉取或导入同 id trace record。
- \`correlation_only\` 表示外部 dogfood cloud sync 摘要中存在 correlation id，但对应摘要没有 trace record。`;
}

async function readJsonFiles(dir) {
  const files = (await listFiles(dir)).filter((file) => file.endsWith('.json'));
  const records = [];
  for (const file of files) {
    const record = await readJsonFile(join(dir, file), null);
    if (record) {
      records.push(record);
    }
  }
  return records;
}

async function listDirectories(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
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
    'Usage: node scripts/check-trace-correlation.mjs --root <repo> --run-id all',
    '',
    'Generates a read-only strict correlation report between Evidence correlation ids and trace bundle records.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  checkTraceCorrelation(parseArgs(process.argv.slice(2)))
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
