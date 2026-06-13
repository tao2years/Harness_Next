import test from 'node:test';
import assert from 'node:assert/strict';
import { createEvidenceRecord } from '../src/runtime/evidence.mjs';
import { createCheckpoint } from '../src/runtime/checkpoint.mjs';
import { decidePolicy } from '../src/runtime/policy.mjs';
import { validateGates } from '../src/runtime/validation.mjs';

test('createEvidenceRecord includes producer event id and payload hash', () => {
  const record = createEvidenceRecord({
    runId: 'run-1',
    kind: 'command_result',
    producerEventId: 'event-1',
    subject: 'npm test',
    payload: { exit_code: 0, stdout: 'pass' },
    gateRefs: ['tests']
  });

  assert.equal(record.run_id, 'run-1');
  assert.equal(record.kind, 'command_result');
  assert.equal(record.producer_event_id, 'event-1');
  assert.match(record.payload_hash, /^[a-f0-9]{64}$/);
  assert.equal(record.validation_status, 'valid');
});

test('validateGates fails when required evidence is missing', () => {
  const report = validateGates({
    gates: [
      {
        gate_id: 'tests',
        required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
      }
    ],
    evidenceRecords: []
  });

  assert.equal(report.status, 'fail');
  assert.deepEqual(report.failures, [
    {
      gate_id: 'tests',
      reason: 'missing_required_evidence',
      required: { kind: 'command_result', subject: 'npm test' }
    }
  ]);
});

test('agent summary evidence cannot satisfy a required command gate', () => {
  const summary = createEvidenceRecord({
    runId: 'run-1',
    kind: 'agent_summary',
    producerEventId: 'event-2',
    subject: 'npm test',
    payload: { markdown: 'All tests pass.' },
    gateRefs: ['tests']
  });

  const report = validateGates({
    gates: [
      {
        gate_id: 'tests',
        required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
      }
    ],
    evidenceRecords: [summary]
  });

  assert.equal(report.status, 'fail');
  assert.equal(report.failures[0].reason, 'missing_required_evidence');
});

test('command result evidence satisfies a required command gate', () => {
  const commandResult = createEvidenceRecord({
    runId: 'run-1',
    kind: 'command_result',
    producerEventId: 'event-3',
    subject: 'npm test',
    payload: { exit_code: 0, stdout: 'pass' },
    gateRefs: ['tests']
  });

  const report = validateGates({
    gates: [
      {
        gate_id: 'tests',
        required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
      }
    ],
    evidenceRecords: [commandResult]
  });

  assert.equal(report.status, 'pass');
  assert.deepEqual(report.failures, []);
});

test('failed command result evidence cannot satisfy a required command gate', () => {
  const commandResult = createEvidenceRecord({
    runId: 'run-1',
    kind: 'command_result',
    producerEventId: 'event-4',
    subject: 'npm test',
    payload: { exit_code: 1, stdout: '', stderr: 'failed' },
    gateRefs: ['tests']
  });

  const report = validateGates({
    gates: [
      {
        gate_id: 'tests',
        required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
      }
    ],
    evidenceRecords: [commandResult]
  });

  assert.equal(commandResult.validation_status, 'invalid');
  assert.equal(report.status, 'fail');
  assert.equal(report.failures[0].reason, 'missing_required_evidence');
});

test('createCheckpoint anchors event, package, instance and state hashes', () => {
  const checkpoint = createCheckpoint({
    runId: 'run-1',
    eventSeq: 7,
    eventHash: 'event-hash',
    packageHash: 'package-hash',
    instanceHash: 'instance-hash',
    state: { status: 'running', current_stage: 'implementation' },
    reason: 'stage.entered'
  });

  assert.equal(checkpoint.run_id, 'run-1');
  assert.equal(checkpoint.event_seq, 7);
  assert.equal(checkpoint.event_hash, 'event-hash');
  assert.equal(checkpoint.package_lock_hash, 'package-hash');
  assert.equal(checkpoint.instance_lock_hash, 'instance-hash');
  assert.match(checkpoint.state_hash, /^[a-f0-9]{64}$/);
});

test('decidePolicy returns explicit allow and unsupported decisions', () => {
  assert.equal(
    decidePolicy({
      actor: 'agent',
      capability: 'command.execute',
      resourceScope: 'repo',
      rules: [{ capability: 'command.execute', effect: 'allow', enforceability: 'enforced' }]
    }).effect,
    'allow'
  );
  assert.equal(
    decidePolicy({
      actor: 'agent',
      capability: 'mcp.invoke',
      resourceScope: 'repo',
      rules: []
    }).effect,
    'unsupported_block'
  );
});
