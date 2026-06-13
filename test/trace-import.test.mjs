import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startRun } from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';
import { runCli } from '../scripts/harness-next.mjs';

test('trace import ingests ccrt JSONL as hashed trace facts without raw bodies', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-trace-import-'));
  const run = await startRun({
    root,
    runId: 'run-trace-import',
    request: 'trace import validation'
  });
  const tracePath = join(root, 'ccrt-traces.jsonl');
  await writeFile(
    tracePath,
    [
      JSON.stringify({
        id: 'trace-1',
        session_id: 'session-a',
        agent: 'codeagent_cli',
        protocol: 'anthropic',
        timestamp: 1781315055006,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', messages: [{ role: 'user', content: 'raw prompt' }] }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 12, output_tokens: 5 }, content: [{ type: 'text', text: 'raw answer' }] }),
        duration_ms: 321,
        model: 'claude-sonnet-4',
        tokens_input: 12,
        tokens_output: 5,
        call_kind: 'main_agent',
        call_label: 'Main'
      }),
      JSON.stringify({
        id: 'trace-2',
        session_id: 'session-a',
        agent: 'codeagent_cli',
        protocol: 'anthropic',
        timestamp: 1781315056000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', messages: [{ role: 'user', content: 'another raw prompt' }] }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 7, output_tokens: 3 } }),
        duration_ms: 111,
        model: 'claude-sonnet-4',
        tokens_input: 7,
        tokens_output: 3,
        call_kind: 'utility',
        call_label: 'Title'
      })
    ].join('\n') + '\n',
    'utf8'
  );

  const imported = await runCli([
    'trace',
    'import',
    '--root',
    root,
    '--run-id',
    'latest',
    '--provider',
    'ccrt',
    '--path',
    tracePath,
    '--label',
    'ccrt session-a'
  ]);
  const traceFile = join(run.runDir, 'traces', `${imported.trace_id}.json`);
  const traceBundle = JSON.parse(await readFile(traceFile, 'utf8'));
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(imported.status, 'imported');
  assert.equal(imported.record_count, 2);
  assert.equal(existsSync(traceFile), true);
  assert.equal(traceBundle.provider, 'ccrt');
  assert.equal(traceBundle.label, 'ccrt session-a');
  assert.equal(traceBundle.privacy.raw_payload_stored, false);
  assert.equal(traceBundle.stats.tokens_input, 19);
  assert.equal(traceBundle.stats.tokens_output, 8);
  assert.equal(traceBundle.records[0].session_id, 'session-a');
  assert.equal(traceBundle.records[0].model, 'claude-sonnet-4');
  assert.equal(traceBundle.records[0].request.path, '/v1/messages');
  assert.equal(traceBundle.records[0].response.status, 200);
  assert.match(traceBundle.records[0].hashes.request_body_hash, /^[a-f0-9]{64}$/);
  assert.match(traceBundle.records[0].hashes.response_body_hash, /^[a-f0-9]{64}$/);
  assert.equal('request_body' in traceBundle.records[0], false);
  assert.equal('response_body' in traceBundle.records[0], false);
  assert.equal(JSON.stringify(traceBundle).includes('raw prompt'), false);
  assert.equal(JSON.stringify(traceBundle).includes('raw answer'), false);
  assert.equal(events.some((event) => event.type === 'trace.imported'), true);
});
