import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonFile } from '../core/fs.mjs';
import { listEvidence, listPackages } from '../runtime/kernel.mjs';

export async function buildWorkbenchSnapshot({ root }) {
  const harnessRoot = join(root, '.harness');
  const packageSummary = await listPackages({ root });
  const changes = await readChanges(harnessRoot);
  const instances = await readInstances(harnessRoot);
  const evidence = await readEvidence(root, harnessRoot);
  const runs = await readRuns(harnessRoot, evidence);
  const recovery = await readRecovery(harnessRoot);
  const latestRun = await readJsonFile(join(harnessRoot, 'latest-run.json'), null);

  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    workspace: {
      root,
      harness_root: harnessRoot
    },
    packages: packageSummary.packages,
    changes,
    instances,
    runs,
    evidence,
    recovery,
    latest_run: latestRun
      ? runs.find((run) => run.run_id === latestRun.run_id) ?? { run_id: latestRun.run_id }
      : null
  };
}

async function readChanges(harnessRoot) {
  const changeIds = (await listDirNames(join(harnessRoot, 'changes'))).filter((changeId) => changeId !== 'archive');
  const changes = [];
  for (const changeId of changeIds) {
    const changeDir = join(harnessRoot, 'changes', changeId);
    const metadata = await readJsonFile(join(changeDir, 'change.json'), null);
    const spec = await readJsonFile(join(changeDir, 'package.spec.json'), null);
    const publication = await readJsonFile(join(changeDir, 'publish.json'), null);
    const files = await listFileNames(changeDir);
    changes.push({
      change_id: changeId,
      title: metadata?.title ?? changeId,
      intent: metadata?.intent ?? '',
      package_id: spec?.package_id ?? metadata?.package_id ?? null,
      version: spec?.version ?? metadata?.version ?? null,
      entry_stage: spec?.entry_stage ?? null,
      spec_status: spec ? 'ready' : 'missing',
      package_status: publication?.status ?? 'draft',
      published_package_hash: publication?.package_hash ?? null,
      published_package_lock_path: publication?.package_lock_path ?? null,
      files
    });
  }
  return changes.sort((a, b) => a.change_id.localeCompare(b.change_id));
}

async function readInstances(harnessRoot) {
  const instanceIds = await listDirNames(join(harnessRoot, 'instances'));
  const instances = [];
  for (const instanceId of instanceIds) {
    const lock = await readJsonFile(join(harnessRoot, 'instances', instanceId, 'instance.lock.json'), null);
    if (!lock) {
      continue;
    }
    instances.push({
      instance_id: lock.instance_id,
      instance_hash: lock.instance_hash,
      package_hash: lock.package_hash,
      package_ref: lock.package_ref,
      package_lock_path: lock.package_lock_path ?? null,
      registry_ref: lock.registry_ref ?? null,
      compatibility: lock.compatibility ?? null,
      request: lock.request,
      environment: lock.environment,
      actors: lock.actors ?? [],
      approvers: lock.approvers ?? []
    });
  }
  return instances.sort((a, b) => a.instance_id.localeCompare(b.instance_id));
}

async function readRuns(harnessRoot, evidence = []) {
  const evidenceByRun = new Map(evidence.map((item) => [item.run_id, item.records]));
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const runs = [];
  for (const runId of runIds) {
    const run = await readJsonFile(join(harnessRoot, 'runs', runId, 'run.json'), null);
    const state = await readJsonFile(join(harnessRoot, 'runs', runId, 'state.json'), null);
    const instance = await readJsonFile(join(harnessRoot, 'runs', runId, 'instance.lock.json'), null);
    const packageLock = await readJsonFile(join(harnessRoot, 'runs', runId, 'package.lock.json'), null);
    runs.push({
      run_id: runId,
      request: run?.request ?? null,
      status: state?.status ?? 'unknown',
      current_stage: state?.current_stage ?? null,
      blocked_reason: state?.blocked_reason ?? null,
      event_count: state?.event_count ?? 0,
      evidence_count: evidenceByRun.get(runId)?.length ?? 0,
      package_hash: run?.package_hash ?? packageLock?.package_hash ?? null,
      package_ref: instance?.package_ref ?? null,
      instance_hash: run?.instance_hash ?? instance?.instance_hash ?? null,
      registry_ref: instance?.registry_ref ?? null
    });
  }
  return runs.sort((a, b) => a.run_id.localeCompare(b.run_id));
}

async function readEvidence(root, harnessRoot) {
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const evidence = [];
  for (const runId of runIds) {
    const records = await listEvidence({ root, runId });
    evidence.push({
      run_id: runId,
      records: records.map((record) => ({
        evidence_id: record.evidence_id,
        kind: record.kind,
        subject: record.subject,
        validation_status: record.validation_status,
        source: record.source,
        scope: record.scope,
        gate_refs: record.gate_refs ?? [],
        artifact_refs: record.artifact_refs ?? [],
        payload: summarizePayload(record.payload)
      }))
    });
  }
  return evidence;
}

async function readRecovery(harnessRoot) {
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const recovery = [];
  for (const runId of runIds) {
    const recoveryRoot = join(harnessRoot, 'runs', runId, 'recovery');
    const plan = await readJsonFile(join(recoveryRoot, 'plan.json'), null);
    const executions = await readJsonFiles(join(recoveryRoot, 'executions'));
    if (!plan && executions.length === 0) {
      continue;
    }
    recovery.push({
      run_id: runId,
      plan: plan ? summarizeRecoveryPlan(plan) : null,
      executions: executions.map(summarizeRecoveryExecution)
    });
  }
  return recovery.sort((a, b) => a.run_id.localeCompare(b.run_id));
}

function summarizeRecoveryPlan(plan) {
  return {
    recovery_id: plan.recovery_id,
    failure_code: plan.failure_code,
    failed_stage: plan.failed_stage ?? null,
    safe_checkpoint_candidates: plan.safe_checkpoint_candidates ?? [],
    data_loss_risk: plan.data_loss_risk ?? null,
    confidence: plan.confidence ?? null,
    required_approval: plan.required_approval ?? false,
    next_actions: plan.next_actions ?? [],
    validation_after_recovery: plan.validation_after_recovery ?? null
  };
}

function summarizeRecoveryExecution(execution) {
  return {
    execution_id: execution.execution_id,
    recovery_id: execution.recovery_id,
    run_id: execution.run_id,
    status: execution.status,
    started_at: execution.started_at,
    completed_at: execution.completed_at,
    actions: execution.actions ?? [],
    validation_status: execution.validation?.status ?? null,
    failure_count: execution.validation?.failures?.length ?? 0
  };
}

function summarizePayload(payload = {}) {
  return {
    ...payload,
    stdout: summarizeText(payload.stdout),
    stderr: summarizeText(payload.stderr)
  };
}

function summarizeText(value) {
  if (typeof value !== 'string') {
    return value;
  }
  return value.length > 240 ? `${value.slice(0, 240)}...` : value;
}

async function readJsonFiles(path) {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        records.push(await readJsonFile(join(path, entry.name)));
      }
    }
    return records.sort((a, b) =>
      String(a.completed_at ?? a.started_at ?? '').localeCompare(String(b.completed_at ?? b.started_at ?? ''))
    );
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function listDirNames(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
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

async function listFileNames(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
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
