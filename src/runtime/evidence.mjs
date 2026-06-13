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
    validation_status: isMachineVerifiable(kind) ? 'valid' : 'explanatory'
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
