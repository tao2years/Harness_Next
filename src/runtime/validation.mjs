import { join } from 'node:path';
import { validateEventChain, readEvents } from './events.mjs';
import {
  readEvidenceRecords,
  evidenceSatisfiesRequirement,
  validateEvidenceRecord
} from './evidence.mjs';
import { projectRunState, stateHash } from './state.mjs';
import { readJsonFile } from '../core/fs.mjs';
import { sha256Hex } from '../core/hash.mjs';

export function validateGates({ gates = [], evidenceRecords = [] }) {
  const failures = [];

  for (const gate of gates) {
    for (const required of gate.required_evidence ?? []) {
      const matched = evidenceRecords.some((record) => {
        return evidenceSatisfiesRequirement(record, required);
      });
      if (!matched) {
        failures.push({
          gate_id: gate.gate_id,
          reason: 'missing_required_evidence',
          required
        });
      }
    }
  }

  return {
    status: failures.length === 0 ? 'pass' : 'fail',
    failures
  };
}

export async function validateRun({ runDir, gates = [] }) {
  const eventsPath = `${runDir}/events.jsonl`;
  const evidenceDir = `${runDir}/evidence`;
  const statePath = `${runDir}/state.json`;
  const eventValidation = await validateEventChain(eventsPath);
  const events = await readEvents(eventsPath);
  const evidenceRecords = await readEvidenceRecords(evidenceDir);
  const evidenceFailures = (
    await Promise.all(
      evidenceRecords.map((record) => validateEvidenceRecord(record, { events, runDir }))
    )
  ).flat();
  const lockFailures = await validateLockFiles(runDir);
  const approvalFailures = await validateApprovalReferences({ runDir, events });
  const gateReport = validateGates({ gates, evidenceRecords });
  const projected = projectRunState(events);
  const recordedState = await readJsonFile(statePath, null);
  const projectionHashMatches =
    recordedState === null || recordedState.projection_hash === stateHash(projected);
  const failures = [
    ...eventValidation.failures,
    ...lockFailures,
    ...approvalFailures,
    ...evidenceFailures,
    ...gateReport.failures,
    ...(projectionHashMatches
      ? []
      : [{ reason: 'state_projection_hash_mismatch', gate_id: 'state' }])
  ];

  return {
    status: failures.length === 0 ? 'pass' : 'fail',
    event_chain: eventValidation.ok ? 'pass' : 'fail',
    gates: gateReport.status,
    projection: projectionHashMatches ? 'pass' : 'fail',
    failures
  };
}

async function validateApprovalReferences({ runDir, events }) {
  const failures = [];
  for (const event of events) {
    if (!['adapter.invocation.completed', 'command.completed'].includes(event.type) || !event.result?.approval_id) {
      continue;
    }
    const approvalId = event.result.approval_id;
    let approval = null;
    try {
      approval = await readJsonFile(join(runDir, 'approvals', `${approvalId}.json`), null);
    } catch {
      failures.push({
        gate_id: 'approval',
        reason: 'approval_record_invalid',
        approval_id: approvalId,
        event_seq: event.seq
      });
      continue;
    }
    if (!approval) {
      failures.push({
        gate_id: 'approval',
        reason: 'approval_record_missing',
        approval_id: approvalId,
        event_seq: event.seq
      });
      continue;
    }
    if (approval.status !== 'approved') {
      failures.push({
        gate_id: 'approval',
        reason: 'approval_not_approved',
        approval_id: approvalId,
        event_seq: event.seq
      });
    }
  }
  return failures;
}

async function validateLockFiles(runDir) {
  const failures = [];
  const run = await readJsonFile(join(runDir, 'run.json'), null);
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'), null);
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'), null);

  if (!run) {
    failures.push({ gate_id: 'locks', reason: 'run_file_missing' });
  }
  if (!packageLock) {
    failures.push({ gate_id: 'locks', reason: 'package_lock_missing' });
  } else {
    const expectedHash = hashWithout(packageLock, 'package_hash');
    if (packageLock.package_hash !== expectedHash) {
      failures.push({ gate_id: 'locks', reason: 'package_lock_hash_mismatch' });
    }
    if (run?.package_hash && run.package_hash !== packageLock.package_hash) {
      failures.push({ gate_id: 'locks', reason: 'run_package_hash_mismatch' });
    }
  }
  if (!instanceLock) {
    failures.push({ gate_id: 'locks', reason: 'instance_lock_missing' });
  } else {
    const expectedHash = hashWithout(instanceLock, 'instance_hash', 'instance_id');
    if (instanceLock.instance_hash !== expectedHash) {
      failures.push({ gate_id: 'locks', reason: 'instance_lock_hash_mismatch' });
    }
    if (run?.instance_hash && run.instance_hash !== instanceLock.instance_hash) {
      failures.push({ gate_id: 'locks', reason: 'run_instance_hash_mismatch' });
    }
  }
  return failures;
}

function hashWithout(record, ...keys) {
  const body = { ...record };
  for (const key of keys) {
    delete body[key];
  }
  return sha256Hex(body);
}
