import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { startRun } from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';
import { runCli } from '../scripts/harness-next.mjs';

const execFileAsync = promisify(execFile);

test('trace pull imports a ccrt SQLite session without storing raw bodies', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-trace-sqlite-provider-'));
  const run = await startRun({
    root,
    runId: 'run-trace-sqlite-provider',
    request: 'ccrt sqlite trace provider validation'
  });
  const dbPath = join(root, 'traces.db');
  await createCcrtSqliteDb(dbPath);

  const pulled = await runCli([
    'trace',
    'pull',
    '--root',
    root,
    '--run-id',
    'latest',
    '--provider',
    'ccrt',
    '--from',
    'sqlite',
    '--db-path',
    dbPath,
    '--session-id',
    'session-sqlite',
    '--label',
    'ccrt sqlite session'
  ]);
  const traceFile = join(run.runDir, 'traces', `${pulled.trace_id}.json`);
  const traceBundle = JSON.parse(await readFile(traceFile, 'utf8'));
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(pulled.status, 'pulled');
  assert.equal(pulled.source.kind, 'ccrt_sqlite');
  assert.equal(pulled.record_count, 2);
  assert.equal(existsSync(traceFile), true);
  assert.equal(traceBundle.source.kind, 'ccrt_sqlite');
  assert.equal(traceBundle.source.session_id, 'session-sqlite');
  assert.equal(traceBundle.stats.tokens_input, 21);
  assert.equal(traceBundle.stats.tokens_output, 9);
  assert.deepEqual(traceBundle.stats.sessions, ['session-sqlite']);
  assert.equal(traceBundle.records[0].source_id, 'sqlite-trace-1');
  assert.equal(traceBundle.records[0].call.kind, 'main_agent');
  assert.match(traceBundle.records[0].hashes.request_body_hash, /^[a-f0-9]{64}$/);
  assert.match(traceBundle.records[0].hashes.response_body_hash, /^[a-f0-9]{64}$/);
  assert.equal('request_body' in traceBundle.records[0], false);
  assert.equal('response_body' in traceBundle.records[0], false);
  assert.equal(JSON.stringify(traceBundle).includes('sqlite raw prompt'), false);
  assert.equal(JSON.stringify(traceBundle).includes('sqlite raw answer'), false);
  assert.equal(events.some((event) => event.type === 'trace.pulled'), true);
});

test('trace pull imports ccrt REST trace details and records the source URL', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-trace-rest-provider-'));
  const run = await startRun({
    root,
    runId: 'run-trace-rest-provider',
    request: 'ccrt rest trace provider validation'
  });
  const server = createCcrtRestServer();
  await listen(server);
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const pulled = await runCli([
      'trace',
      'pull',
      '--root',
      root,
      '--run-id',
      'latest',
      '--provider',
      'ccrt',
      '--from',
      'rest',
      '--base-url',
      baseUrl,
      '--session-id',
      'session-rest',
      '--label',
      'ccrt rest session'
    ]);
    const traceFile = join(run.runDir, 'traces', `${pulled.trace_id}.json`);
    const traceBundle = JSON.parse(await readFile(traceFile, 'utf8'));
    const events = await readEvents(join(run.runDir, 'events.jsonl'));

    assert.equal(pulled.status, 'pulled');
    assert.equal(pulled.source.kind, 'ccrt_rest');
    assert.equal(pulled.record_count, 2);
    assert.equal(traceBundle.source.base_url, baseUrl);
    assert.equal(traceBundle.source.session_id, 'session-rest');
    assert.equal(traceBundle.stats.tokens_input, 15);
    assert.equal(traceBundle.stats.tokens_output, 6);
    assert.equal(traceBundle.records[1].source_id, 'rest-trace-2');
    assert.equal(traceBundle.records[1].call.label, 'Title');
    assert.equal(JSON.stringify(traceBundle).includes('rest raw prompt'), false);
    assert.equal(JSON.stringify(traceBundle).includes('rest raw answer'), false);
    assert.equal(events.some((event) => event.type === 'trace.pulled'), true);
  } finally {
    await close(server);
  }
});

async function createCcrtSqliteDb(dbPath) {
  const script = `(${createCcrtSqliteDbInChild.toString()})(process.argv[1]);`;
  await execFileAsync(process.execPath, ['--no-warnings', '-e', script, dbPath]);
}

function createCcrtSqliteDbInChild(dbPath) {
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(dbPath);
db.exec(`
    CREATE TABLE sessions (
      id          TEXT    PRIMARY KEY,
      agent       TEXT    NOT NULL,
      client_ip   TEXT    NOT NULL DEFAULT '',
      name        TEXT    NOT NULL DEFAULT '',
      note        TEXT    NOT NULL DEFAULT '',
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL,
      trace_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE traces (
      id               TEXT    PRIMARY KEY,
      session_id       TEXT    NOT NULL,
      agent            TEXT    NOT NULL,
      port             INTEGER NOT NULL,
      protocol         TEXT    NOT NULL,
      timestamp        INTEGER NOT NULL,
      request_method   TEXT,
      request_path     TEXT,
      request_headers  TEXT,
      request_body     TEXT,
      response_status  INTEGER,
      response_headers TEXT,
      response_body    TEXT,
      duration_ms      INTEGER,
      model            TEXT,
      tokens_input     INTEGER,
      tokens_output    INTEGER,
      note             TEXT    NOT NULL DEFAULT '',
      tags             TEXT    NOT NULL DEFAULT '[]',
      starred          INTEGER NOT NULL DEFAULT 0
    );
  `);
db.prepare(`INSERT INTO sessions (id, agent, client_ip, created_at, updated_at, trace_count) VALUES (?, ?, ?, ?, ?, ?)`)
  .run('session-sqlite', 'codeagentcli', 'stable-session', 1781315050000, 1781315052000, 2);
const insert = db.prepare(`
  INSERT INTO traces
    (id, session_id, agent, port, protocol, timestamp,
     request_method, request_path, request_headers, request_body,
     response_status, response_headers, response_body,
     duration_ms, model, tokens_input, tokens_output)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`);
insert.run(
  'sqlite-trace-1',
  'session-sqlite',
  'codeagentcli',
  3001,
  'anthropic',
  1781315051000,
  'POST',
  '/v1/messages',
  '{"x-session-tag":"session-sqlite"}',
  JSON.stringify({ model: 'claude-sonnet-4', tools: [{ name: 'Bash' }], messages: [{ role: 'user', content: 'sqlite raw prompt' }] }),
  200,
  '{}',
  JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 13, output_tokens: 4 }, content: [{ type: 'text', text: 'sqlite raw answer' }] }),
  200,
  'claude-sonnet-4',
  13,
  4
);
insert.run(
  'sqlite-trace-2',
  'session-sqlite',
  'codeagentcli',
  3001,
  'anthropic',
  1781315052000,
  'POST',
  '/v1/messages',
  '{}',
  JSON.stringify({ model: 'claude-sonnet-4', system: 'generate a concise title', messages: [{ role: 'user', content: 'sqlite raw prompt 2' }] }),
  200,
  '{}',
  JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 8, output_tokens: 5 }, content: [{ type: 'text', text: 'sqlite raw answer 2' }] }),
  111,
  'claude-sonnet-4',
  8,
  5
);
db.close();
}

function createCcrtRestServer() {
  return createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const traces = {
      'rest-trace-1': {
        id: 'rest-trace-1',
        session_id: 'session-rest',
        agent: 'codeagentcli',
        protocol: 'anthropic',
        timestamp: 1781315061000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', tools: [{ name: 'Bash' }], messages: [{ role: 'user', content: 'rest raw prompt' }] }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 4 }, content: [{ type: 'text', text: 'rest raw answer' }] }),
        duration_ms: 222,
        model: 'claude-sonnet-4',
        tokens_input: 10,
        tokens_output: 4,
        call_kind: 'main_agent',
        call_label: 'Main'
      },
      'rest-trace-2': {
        id: 'rest-trace-2',
        session_id: 'session-rest',
        agent: 'codeagentcli',
        protocol: 'anthropic',
        timestamp: 1781315062000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', system: 'generate a concise title', messages: [{ role: 'user', content: 'rest raw prompt 2' }] }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 5, output_tokens: 2 }, content: [{ type: 'text', text: 'rest raw answer 2' }] }),
        duration_ms: 100,
        model: 'claude-sonnet-4',
        tokens_input: 5,
        tokens_output: 2,
        call_kind: 'utility',
        call_label: 'Title'
      }
    };
    if (url.pathname === '/api/sessions/session-rest/traces') {
      sendJson(response, 200, Object.values(traces).map(({ request_body, response_body, ...summary }) => summary));
      return;
    }
    const match = url.pathname.match(/^\/api\/traces\/([^/]+)$/);
    if (match && traces[match[1]]) {
      sendJson(response, 200, traces[match[1]]);
      return;
    }
    sendJson(response, 404, { error: 'not found' });
  });
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}
