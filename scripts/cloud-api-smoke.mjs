#!/usr/bin/env node
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeJsonFile } from '../src/core/fs.mjs';
import { startCloudApiServer } from './cloud-api-server.mjs';
import { runCloudSyncRun } from './cloud-sync-run.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    projectId: 'demo',
    runId: 'latest',
    host: '127.0.0.1',
    port: 8791,
    token: 'local-cloud-smoke-token'
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--project-id') args.projectId = next();
    else if (token === '--run-id') args.runId = next();
    else if (token === '--host') args.host = next();
    else if (token === '--port') args.port = Number(next());
    else if (token === '--token') args.token = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function runCloudApiSmoke(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const projectId = options.projectId ?? 'demo';
  const runId = options.runId ?? 'latest';
  const token = options.token ?? 'local-cloud-smoke-token';
  let cloud = null;
  try {
    cloud = await startCloudApiServer({
      root,
      host: options.host ?? '127.0.0.1',
      port: options.port ?? 8791,
      token
    });
    const health = await fetchJson(`${cloud.url}/health`, { token });
    const issuedToken = await fetchJson(resolveEndpoint(cloud.auth_endpoint, { projectId, runId }), {
      method: 'POST',
      token,
      body: {
        actor: 'cloud-api-smoke',
        scopes: ['configs:read', 'runs:sync', 'audit:read']
      }
    });
    const projectToken = issuedToken.token;
    const configs = await fetchJson(resolveEndpoint(cloud.config_endpoint, { projectId, runId }), { token });
    const configsWithIssuedToken = await fetchJson(resolveEndpoint(cloud.config_endpoint, { projectId, runId }), { token: projectToken });
    const release = await fetchJson(resolveEndpoint(cloud.release_endpoint, { projectId, runId }), {
      method: 'POST',
      token,
      body: { channel: 'acceptance', actor: 'cloud-api-smoke' }
    });
    const sync = await runCloudSyncRun({
      root,
      projectId,
      runId,
      token,
      endpoint: cloud.sync_endpoint
    });
    const syncRecords = await fetchJson(resolveEndpoint(cloud.sync_endpoint, { projectId, runId: sync.run_id }), { token });
    const tokenRegistryBeforeRevoke = await fetchJson(resolveEndpoint(cloud.auth_endpoint, { projectId, runId }), { token });
    const revoke = await fetchJson(`${resolveEndpoint(cloud.auth_endpoint, { projectId, runId })}/${encodeURIComponent(issuedToken.token_id)}/revoke`, {
      method: 'POST',
      token,
      body: { actor: 'cloud-api-smoke', reason: 'smoke rotation complete' }
    });
    const revokedAccess = await fetchJsonAllowFailure(resolveEndpoint(cloud.config_endpoint, { projectId, runId }), { token: projectToken });
    const audit = await fetchJson(resolveEndpoint(cloud.audit_endpoint, { projectId, runId: sync.run_id }), { token });
    const smokePath = join(root, '.harness', 'cloud-api', 'smoke', `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    const record = {
      schema_version: 1,
      kind: 'harness_next.cloud_api_smoke',
      generated_at: new Date().toISOString(),
      smoke_path: smokePath,
      project_id: projectId,
      requested_run_id: runId,
      resolved_run_id: sync.run_id,
      health,
      config_count: configs.configs?.length ?? 0,
      issued_token: {
        token_id: issuedToken.token_id,
        token_hash: issuedToken.token_hash,
        scopes: issuedToken.scopes
      },
      config_count_with_issued_token: configsWithIssuedToken.configs?.length ?? 0,
      release,
      sync,
      sync_record_count: syncRecords.records?.length ?? 0,
      token_registry_count_before_revoke: tokenRegistryBeforeRevoke.tokens?.length ?? 0,
      revoke,
      revoked_token_access_status: revokedAccess.status,
      audit_event_count: audit.event_count ?? 0,
      latest_audit_event_hash: audit.latest_event_hash ?? null,
      endpoints: {
        url: cloud.url,
        auth_endpoint: cloud.auth_endpoint,
        config_endpoint: cloud.config_endpoint,
        release_endpoint: cloud.release_endpoint,
        sync_endpoint: cloud.sync_endpoint,
        audit_endpoint: cloud.audit_endpoint
      }
    };
    await writeJsonFile(smokePath, record);
    return {
      status: 'pass',
      project_id: projectId,
      run_id: sync.run_id,
      config_count: record.config_count,
      issued_token_id: issuedToken.token_id,
      revoked_token_access_status: revokedAccess.status,
      release_id: release.release_id,
      sync_status: sync.status,
      sync_record_count: record.sync_record_count,
      audit_event_count: record.audit_event_count,
      smoke_path: smokePath
    };
  } finally {
    if (cloud?.server) {
      await new Promise((resolveClose) => cloud.server.close(resolveClose));
    }
  }
}

async function fetchJson(url, { method = 'GET', token, body = null } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`Cloud API request failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  return payload;
}

async function fetchJsonAllowFailure(url, { method = 'GET', token, body = null } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const payload = await response.json();
  return {
    ok: response.ok,
    status: response.status,
    payload
  };
}

function resolveEndpoint(endpoint, { projectId, runId }) {
  return endpoint
    .replaceAll('{project_id}', encodeURIComponent(projectId))
    .replaceAll('{run_id}', encodeURIComponent(runId));
}

function usage() {
  return [
    'Usage: node scripts/cloud-api-smoke.mjs --root <project> --project-id demo --run-id latest',
    '',
    'Starts the local Cloud API server, verifies configs, release publishing, run sync, and audit records, then shuts it down.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  runCloudApiSmoke(parseArgs(process.argv.slice(2)))
    .then((result) => {
      if (result.help) {
        console.log(result.help);
      } else {
        console.log(JSON.stringify(result, null, 2));
      }
    })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 1;
    });
}
