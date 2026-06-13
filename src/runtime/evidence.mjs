import { join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { readJsonFile, writeJsonFile } from '../core/fs.mjs';
import { sha256Hex } from '../core/hash.mjs';

export function createEvidenceRecord({
  runId,
  kind,
  producerEventId,
  subject,
  payload,
  gateRefs = [],
  source = 'runtime',
  scope = 'run'
}) {
  const payloadHash = sha256Hex(payload);
  const evidenceSeed = {
    run_id: runId,
    kind,
    producer_event_id: producerEventId,
    subject,
    payload_hash: payloadHash,
    gate_refs: gateRefs
  };
  return {
    evidence_id: `ev-${sha256Hex(evidenceSeed).slice(0, 16)}`,
    run_id: runId,
    kind,
    source,
    scope,
    subject,
    producer_event_id: producerEventId,
    payload,
    payload_hash: payloadHash,
    gate_refs: gateRefs,
    validation_status: validateEvidencePayload(kind, payload)
  };
}

export async function writeEvidenceRecord(evidenceDir, record) {
  const path = join(evidenceDir, `${record.evidence_id}.json`);
  await writeJsonFile(path, record);
  return path;
}

export async function readEvidenceRecords(evidenceDir) {
  try {
    const entries = await readdir(evidenceDir);
    const records = [];
    for (const entry of entries.filter((name) => name.endsWith('.json')).sort()) {
      records.push(await readJsonFile(join(evidenceDir, entry)));
    }
    return records;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

export function isMachineVerifiable(kind) {
  return !['agent_summary', 'trace_ref', 'markdown_summary', 'chat_text'].includes(kind);
}

export function validateEvidencePayload(kind, payload = {}) {
  if (!isMachineVerifiable(kind)) {
    return 'explanatory';
  }
  if (kind === 'command_result') {
    return Number.isInteger(payload.exit_code) && payload.exit_code === 0 ? 'valid' : 'invalid';
  }
  return 'valid';
}

export function evidencePayloadHashMatches(record) {
  return record.payload_hash === sha256Hex(record.payload);
}

export function evidenceSatisfiesRequirement(record, required) {
  return (
    record.kind === required.kind &&
    record.subject === required.subject &&
    record.validation_status === 'valid' &&
    validateEvidencePayload(record.kind, record.payload) === 'valid' &&
    evidencePayloadHashMatches(record) &&
    isMachineVerifiable(record.kind)
  );
}

export function validateEvidenceRecord(record, { events = [] } = {}) {
  const failures = [];
  const expectedStatus = validateEvidencePayload(record.kind, record.payload);
  if (record.validation_status !== expectedStatus) {
    failures.push({
      gate_id: 'evidence',
      reason: 'evidence_validation_status_mismatch',
      evidence_id: record.evidence_id
    });
  }
  if (!evidencePayloadHashMatches(record)) {
    failures.push({
      gate_id: 'evidence',
      reason: 'evidence_payload_hash_mismatch',
      evidence_id: record.evidence_id
    });
  }
  if (events.length > 0 && record.producer_event_id) {
    const producerExists = events.some((event) => {
      return event.event_hash === record.producer_event_id || event.event_id === record.producer_event_id;
    });
    if (!producerExists) {
      failures.push({
        gate_id: 'evidence',
        reason: 'evidence_producer_event_not_found',
        evidence_id: record.evidence_id
      });
    }
  }
  return failures;
}
