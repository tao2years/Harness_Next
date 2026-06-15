#!/usr/bin/env node
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir, readJsonFile, writeJsonFile } from '../src/core/fs.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    runId: 'latest',
    method: 'POST',
    dryRun: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--run-id') args.runId = next();
    else if (token === '--project-id') args.projectId = next();
    else if (token === '--endpoint') args.endpoint = next();
    else if (token === '--token') args.token = next();
    else if (token === '--method') args.method = next();
    else if (token === '--dry-run') args.dryRun = true;
    else if (token === '--payload-path') args.payloadPath = next();
    else if (token === '--receipt-path') args.receiptPath = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function runCloudSyncRun(options) {
  if (options.help) {
    return { help: usage() };
  }
  const root = options.root ?? process.cwd();
  const runId = await resolveRunId(root, options.runId ?? 'latest');
  const runDir = join(root, '.harness', 'runs', runId);
  const payload = options.payloadPath
    ? await readJsonFile(options.payloadPath)
    : await buildRunSyncPayload({ root, runId, runDir, projectId: options.projectId });
  const endpoint = resolveEndpoint(options.endpoint, {
    projectId: options.projectId ?? payload.project?.project_id ?? 'local',
    runId: payload.run?.run_id ?? runId
  });
  const receipt = options.dryRun
    ? {
        status: 'dry_run',
        endpoint,
        method: options.method ?? 'POST',
        response_status: null,
        response_body: null
      }
    : await postSyncPayload({ endpoint, method: options.method ?? 'POST', token: options.token, payload });
  const receiptPath = options.receiptPath ?? join(runDir, 'cloud-sync', `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await writeJsonFile(receiptPath, {
    schema_version: 1,
    kind: 'harness_next.cloud_sync_receipt',
    run_id: runId,
    synced_at: new Date().toISOString(),
    payload,
    receipt
  });
  return {
    run_id: runId,
    endpoint,
    status: receipt.status,
    response_status: receipt.response_status,
    receipt_path: receiptPath
  };
}

async function buildRunSyncPayload({ root, runId, runDir, projectId }) {
  const run = await readJsonFile(join(runDir, 'run.json'), {});
  const state = await readJsonFile(join(runDir, 'state.json'), {});
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'), {});
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'), {});
  const validation = await readJsonFile(join(runDir, 'reports', 'validation.json'), null);
  const recovery = await readLatestRecovery(runDir);
  const evidenceRecords = await readJsonFiles(join(runDir, 'evidence'));
  const traceBundles = await readJsonFiles(join(runDir, 'traces'));
  return {
    schema_version: 1,
    kind: 'harness_next.run_cloud_sync',
    project: {
      project_id: projectId ?? instanceLock.project_id ?? run.request?.project_id ?? 'local'
    },
    run: {
      run_id: runId,
      status: state.status ?? 'unknown',
      current_stage: state.current_stage ?? null,
      event_count: state.event_count ?? 0,
      last_event_hash: state.last_event_hash ?? null,
      projection_hash: state.projection_hash ?? null
    },
    package: {
      package_id: packageLock.package_id ?? run.package_id ?? null,
      package_hash: packageLock.package_hash ?? run.package_hash ?? null,
      version: packageLock.version ?? null
    },
    instance: {
      instance_id: instanceLock.instance_id ?? null,
      instance_hash: instanceLock.instance_hash ?? run.instance_hash ?? null
    },
    validation: validation
      ? {
          status: validation.status ?? null,
          failure_count: (validation.failures ?? []).length,
          failures: validation.failures ?? []
        }
      : null,
    evidence: {
      count: evidenceRecords.length,
      records: evidenceRecords.map((record) => ({
        evidence_id: record.evidence_id ?? null,
        kind: record.kind ?? null,
        subject: record.subject ?? null,
        validation_status: record.validation_status ?? null,
        event_hash: record.event_hash ?? null
      }))
    },
    trace: {
      bundle_count: traceBundles.length,
      record_count: traceBundles.reduce((sum, bundle) => sum + Number(bundle.stats?.record_count ?? 0), 0),
      bundles: traceBundles.map((bundle) => ({
        trace_id: bundle.trace_id ?? null,
        provider: bundle.provider ?? null,
        label: bundle.label ?? null,
        record_count: bundle.stats?.record_count ?? 0
      }))
    },
    recovery,
    sync: {
      endpoint_hint: 'POST /projects/{project_id}/harness/runs/{run_id}/sync',
      mode: 'append_only_mirror',
      raw_payload_stored: true
    }
  };
}

async function postSyncPayload({ endpoint, method, token, payload }) {
  if (!endpoint) {
    throw new Error('--endpoint is required unless --dry-run is set');
  }
  const response = await fetch(endpoint, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(payload)
  });
  const text = await response.text();
  let body = text;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return {
    status: response.ok ? 'synced' : 'failed',
    endpoint,
    method,
    response_status: response.status,
    response_body: body
  };
}

async function readLatestRecovery(runDir) {
  const plans = await readJsonFiles(join(runDir, 'recovery'));
  const latestPlan = plans.at(-1) ?? null;
  const executions = await readJsonFiles(join(runDir, 'recovery-executions'));
  const latestExecution = executions.at(-1) ?? null;
  if (!latestPlan && !latestExecution) {
    return null;
  }
  return {
    recovery_id: latestPlan?.recovery_id ?? null,
    failure_code: latestPlan?.failure_code ?? null,
    next_actions: latestPlan?.next_actions ?? [],
    execution_id: latestExecution?.execution_id ?? null,
    execution_status: latestExecution?.status ?? null,
    validation_status: latestExecution?.validation?.status ?? null
  };
}

async function readJsonFiles(dir) {
  try {
    await ensureDir(dir);
    const entries = await readdir(dir, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        records.push(await readJsonFile(join(dir, entry.name)));
      }
    }
    return records.sort((a, b) =>
      String(a.created_at ?? a.synced_at ?? a.completed_at ?? '').localeCompare(String(b.created_at ?? b.synced_at ?? b.completed_at ?? ''))
    );
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function resolveRunId(root, runId) {
  if (runId !== 'latest') {
    return runId;
  }
  const latest = await readJsonFile(join(root, '.harness', 'latest-run.json'), null);
  if (!latest?.run_id) {
    throw new Error('No latest run found. Pass --run-id explicitly.');
  }
  return latest.run_id;
}

function resolveEndpoint(endpoint, { projectId, runId }) {
  return endpoint
    ?.replaceAll('{project_id}', encodeURIComponent(projectId))
    .replaceAll('{run_id}', encodeURIComponent(runId));
}

function usage() {
  return [
    'Usage: node scripts/cloud-sync-run.mjs --root <project> --run-id <id|latest> --endpoint <url>',
    '',
    'Options:',
    '  --project-id <id>       Cloud project id used in payload and endpoint placeholders.',
    '  --endpoint <url>        Sync endpoint. Supports {project_id} and {run_id}.',
    '  --token <token>         Bearer token for cloud API.',
    '  --dry-run               Build payload and write receipt without network POST.',
    '  --payload-path <path>   Send an existing cloud sync JSON payload.',
    '  --receipt-path <path>   Override receipt output path.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  runCloudSyncRun(parseArgs(process.argv.slice(2)))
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
