import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { appendEvent, readEvents, validateEventChain } from '../src/runtime/events.mjs';
import { projectRunState } from '../src/runtime/state.mjs';

test('appendEvent writes a hash chained event ledger', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-events-'));
  const eventsPath = join(root, 'events.jsonl');

  const first = await appendEvent(eventsPath, {
    run_id: 'run-1',
    type: 'run.started',
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });
  const second = await appendEvent(eventsPath, {
    run_id: 'run-1',
    type: 'stage.entered',
    stage_id: 'design',
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });

  assert.equal(first.seq, 1);
  assert.equal(first.prev_event_hash, null);
  assert.match(first.event_hash, /^[a-f0-9]{64}$/);
  assert.equal(second.seq, 2);
  assert.equal(second.prev_event_hash, first.event_hash);

  const events = await readEvents(eventsPath);
  assert.equal(events.length, 2);
  assert.deepEqual(await validateEventChain(eventsPath), { ok: true, failures: [] });
});

test('appendEvent preserves a valid chain under concurrent appends', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-events-concurrent-'));
  const eventsPath = join(root, 'events.jsonl');

  await appendEvent(eventsPath, {
    run_id: 'run-1',
    type: 'run.started',
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });
  await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      appendEvent(eventsPath, {
        run_id: 'run-1',
        type: 'action.requested',
        actor: { actor_id: 'codeagentcli', actor_type: 'runtime_host' },
        result: { status: 'observed', index }
      })
    )
  );

  const events = await readEvents(eventsPath);
  const seqs = new Set(events.map((event) => event.seq));
  assert.equal(events.length, 21);
  assert.equal(seqs.size, 21);
  assert.deepEqual(await validateEventChain(eventsPath), { ok: true, failures: [] });
});

test('validateEventChain detects tampered event payload', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-tamper-'));
  const eventsPath = join(root, 'events.jsonl');

  await appendEvent(eventsPath, {
    run_id: 'run-1',
    type: 'run.started',
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });

  const lines = (await readFile(eventsPath, 'utf8')).trim().split(/\r?\n/);
  const tampered = JSON.parse(lines[0]);
  tampered.result.status = 'completed';
  await writeFile(eventsPath, `${JSON.stringify(tampered)}\n`, 'utf8');

  const validation = await validateEventChain(eventsPath);
  assert.equal(validation.ok, false);
  assert.match(validation.failures[0].message, /hash mismatch/);
});

test('projectRunState reconstructs run status and current stage from events', async () => {
  const events = [
    {
      seq: 1,
      type: 'run.started',
      run_id: 'run-1',
      event_hash: 'hash-1',
      result: { status: 'running' }
    },
    {
      seq: 2,
      type: 'stage.entered',
      run_id: 'run-1',
      stage_id: 'implementation',
      event_hash: 'hash-2',
      result: { status: 'running' }
    },
    {
      seq: 3,
      type: 'run.blocked',
      run_id: 'run-1',
      stage_id: 'implementation',
      event_hash: 'hash-3',
      result: { status: 'blocked', reason: 'missing_required_evidence' }
    }
  ];

  assert.deepEqual(projectRunState(events), {
    run_id: 'run-1',
    status: 'blocked',
    current_stage: 'implementation',
    event_count: 3,
    last_event_hash: 'hash-3',
    blocked_reason: 'missing_required_evidence'
  });
});
