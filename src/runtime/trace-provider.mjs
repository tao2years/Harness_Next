import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function pullCcrtTraceRows({
  from,
  dbPath = null,
  baseUrl = null,
  sessionId = null,
  traceId = null,
  limit = 200
}) {
  const source = normalizeTraceSource(from);
  const safeLimit = normalizeLimit(limit);
  if (source === 'sqlite') {
    return pullCcrtSqliteRows({ dbPath, sessionId, traceId, limit: safeLimit });
  }
  if (source === 'rest') {
    return pullCcrtRestRows({ baseUrl, sessionId, traceId, limit: safeLimit });
  }
  throw new Error(`Unsupported trace pull source: ${from}`);
}

function normalizeTraceSource(from) {
  if (from === 'sqlite' || from === 'rest') {
    return from;
  }
  throw new Error(`Trace pull source is required: ${from ?? ''}`);
}

function normalizeLimit(limit) {
  const numeric = Number(limit ?? 200);
  if (!Number.isInteger(numeric) || numeric < 1) {
    throw new Error(`Invalid trace pull limit: ${limit}`);
  }
  return numeric;
}

async function pullCcrtSqliteRows({ dbPath, sessionId, traceId, limit }) {
  if (typeof dbPath !== 'string' || dbPath.trim() === '') {
    throw new Error('ccrt sqlite trace pull requires --db-path');
  }
  const script = `(${readCcrtSqliteRowsInChild.toString()})(JSON.parse(process.argv[1]));`;
  const { stdout } = await execFileAsync(
    process.execPath,
    [
      '--no-warnings',
      '-e',
      script,
      JSON.stringify({
        dbPath,
        sessionId: sessionId ?? null,
        traceId: traceId ?? null,
        limit
      })
    ],
    { maxBuffer: 20 * 1024 * 1024 }
  );
  const rows = JSON.parse(stdout);
  return {
    rows,
    source: {
      kind: 'ccrt_sqlite',
      db_path: dbPath,
      session_id: sessionId ?? null,
      trace_id: traceId ?? null,
      limit
    }
  };
}

function readCcrtSqliteRowsInChild(options) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(options.dbPath);
  const clauses = [];
  const params = [];
  if (options.traceId) {
    clauses.push('id = ?');
    params.push(options.traceId);
  }
  if (options.sessionId) {
    clauses.push('session_id = ?');
    params.push(options.sessionId);
  }
  let sql = `
    SELECT id, session_id, agent, port, protocol, timestamp,
           request_method, request_path, request_headers, request_body,
           response_status, response_headers, response_body,
           duration_ms, model, tokens_input, tokens_output,
           note, tags, starred
    FROM traces
  `;
  if (clauses.length > 0) {
    sql += ` WHERE ${clauses.join(' AND ')}`;
  }
  sql += ' ORDER BY timestamp ASC LIMIT ?';
  params.push(options.limit);
  const rows = db.prepare(sql).all(...params);
  db.close();
  console.log(JSON.stringify(rows));
}

async function pullCcrtRestRows({ baseUrl, sessionId, traceId, limit }) {
  if (typeof baseUrl !== 'string' || baseUrl.trim() === '') {
    throw new Error('ccrt rest trace pull requires --base-url');
  }
  const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');
  const traceIds = traceId
    ? [traceId]
    : (await fetchJson(`${normalizedBaseUrl}/api/sessions/${encodeURIComponent(sessionId)}/traces`))
        .map((trace) => trace.id)
        .filter((id) => typeof id === 'string')
        .slice(0, limit);
  const rows = [];
  for (const id of traceIds) {
    rows.push(await fetchJson(`${normalizedBaseUrl}/api/traces/${encodeURIComponent(id)}`));
  }
  return {
    rows,
    source: {
      kind: 'ccrt_rest',
      base_url: normalizedBaseUrl,
      session_id: sessionId ?? null,
      trace_id: traceId ?? null,
      limit
    }
  };
}

async function fetchJson(url) {
  const response = await fetch(url);
  const body = await response.text();
  let parsed;
  try {
    parsed = body ? JSON.parse(body) : null;
  } catch {
    throw new Error(`ccrt REST returned non-JSON response from ${url}`);
  }
  if (!response.ok) {
    throw new Error(`ccrt REST request failed ${response.status} for ${url}: ${body}`);
  }
  return parsed;
}
