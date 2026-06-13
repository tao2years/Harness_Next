import { validateEventChain, readEvents } from './events.mjs';
import { readEvidenceRecords, isMachineVerifiable } from './evidence.mjs';
import { projectRunState, stateHash } from './state.mjs';
import { readJsonFile } from '../core/fs.mjs';

export function validateGates({ gates = [], evidenceRecords = [] }) {
  const failures = [];

  for (const gate of gates) {
    for (const required of gate.required_evidence ?? []) {
      const matched = evidenceRecords.some((record) => {
        return (
          record.kind === required.kind &&
          record.subject === required.subject &&
          record.validation_status === 'valid' &&
          isMachineVerifiable(record.kind)
        );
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
  const gateReport = validateGates({ gates, evidenceRecords });
  const projected = projectRunState(events);
  const recordedState = await readJsonFile(statePath, null);
  const projectionHashMatches =
    recordedState === null || recordedState.projection_hash === stateHash(projected);
  const failures = [
    ...eventValidation.failures,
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
