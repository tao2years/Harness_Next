#!/usr/bin/env node
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir, readJsonFile, writeJsonFile } from '../src/core/fs.mjs';
import { sha256Hex } from '../src/core/hash.mjs';
import { appendEvent, readEvents } from '../src/runtime/events.mjs';
import {
  CLOUD_CONFIG_TYPES,
  loadCloudConfig,
  readCloudConfigSchema,
  validateCloudConfig
} from '../src/runtime/cloud-config.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    host: '127.0.0.1',
    port: 8791
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--host') args.host = next();
    else if (token === '--port') args.port = Number(next());
    else if (token === '--token') args.token = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function startCloudApiServer(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const host = options.host ?? '127.0.0.1';
  const port = Number(options.port ?? 8791);
  const token = options.token ?? null;
  const storeRoot = join(root, '.harness', 'cloud-api');
  await ensureDir(storeRoot);
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host}`);
      const match = url.pathname.match(/^\/projects\/([^/]+)\/harness\/(.+)$/);
      const projectId = match ? decodeURIComponent(match[1]) : null;
      if (!await isAuthorized({ request, bootstrapToken: token, root, projectId })) {
        sendJson(response, 401, { error: 'unauthorized' });
        return;
      }
      if (url.pathname === '/health') {
        sendJson(response, 200, { status: 'ok', kind: 'harness_next.cloud_api' });
        return;
      }
      if (!match) {
        sendJson(response, 404, { error: 'not_found' });
        return;
      }
      const suffix = match[2];
      if (suffix === 'auth/tokens') {
        await handleAuthTokens({ request, response, root, projectId });
        return;
      }
      const revokeTokenMatch = suffix.match(/^auth\/tokens\/([^/]+)\/revoke$/);
      if (revokeTokenMatch) {
        await handleAuthTokenRevoke({ request, response, root, projectId, tokenId: decodeURIComponent(revokeTokenMatch[1]) });
        return;
      }
      if (suffix === 'configs') {
        await handleConfigs({ request, response, root, projectId });
        return;
      }
      if (suffix === 'config-releases') {
        await handleConfigReleases({ request, response, root, projectId });
        return;
      }
      if (suffix === 'audit') {
        await handleAudit({ request, response, root, projectId });
        return;
      }
      const syncMatch = suffix.match(/^runs\/([^/]+)\/sync$/);
      if (syncMatch) {
        await handleRunSync({ request, response, root, projectId, runId: decodeURIComponent(syncMatch[1]) });
        return;
      }
      sendJson(response, 404, { error: 'not_found' });
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
  });
  await new Promise((resolveListen) => server.listen(port, host, resolveListen));
  return {
    server,
    url: `http://${host}:${port}`,
    auth_endpoint: `http://${host}:${port}/projects/{project_id}/harness/auth/tokens`,
    config_endpoint: `http://${host}:${port}/projects/{project_id}/harness/configs`,
    release_endpoint: `http://${host}:${port}/projects/{project_id}/harness/config-releases`,
    sync_endpoint: `http://${host}:${port}/projects/{project_id}/harness/runs/{run_id}/sync`,
    audit_endpoint: `http://${host}:${port}/projects/{project_id}/harness/audit`,
    store_root: storeRoot
  };
}

async function handleAuthTokens({ request, response, root, projectId }) {
  if (request.method === 'GET') {
    const registry = await readTokenRegistry(root, projectId);
    sendJson(response, 200, {
      schema_version: 1,
      kind: 'harness_next.cloud_api_tokens',
      project_id: projectId,
      tokens: registry.tokens.map(redactTokenRecord)
    });
    return;
  }
  if (request.method === 'POST') {
    const payload = await readJsonBody(request);
    const issuedAt = new Date().toISOString();
    const rawToken = `hca_${randomBytes(24).toString('base64url')}`;
    const tokenHash = sha256Hex(rawToken);
    const tokenId = payload.token_id ?? `tok-${tokenHash.slice(0, 12)}`;
    const registry = await readTokenRegistry(root, projectId);
    if (registry.tokens.some((item) => item.token_id === tokenId && item.status !== 'revoked')) {
      sendJson(response, 409, { error: 'token_id_conflict', token_id: tokenId });
      return;
    }
    const record = {
      schema_version: 1,
      kind: 'harness_next.cloud_api_token',
      project_id: projectId,
      token_id: tokenId,
      token_hash: tokenHash,
      status: 'active',
      scopes: Array.isArray(payload.scopes) && payload.scopes.length > 0 ? payload.scopes : ['configs:read', 'runs:sync', 'audit:read'],
      issued_at: issuedAt,
      expires_at: payload.expires_at ?? null,
      actor: payload.actor ?? 'cloud-api'
    };
    registry.tokens = [
      ...registry.tokens.filter((item) => item.token_id !== tokenId),
      record
    ];
    await writeJsonFile(projectTokenRegistryPath(root, projectId), registry);
    const event = await appendCloudApiEvent(root, projectId, {
      type: 'cloud_api.auth.token_issued',
      actor: { actor_id: record.actor, actor_type: 'system' },
      token_id: tokenId,
      token_hash: tokenHash,
      scopes: record.scopes,
      result: { status: 'issued' }
    });
    sendJson(response, 201, {
      status: 'issued',
      project_id: projectId,
      token_id: tokenId,
      token: rawToken,
      token_hash: tokenHash,
      scopes: record.scopes,
      event_hash: event.event_hash
    });
    return;
  }
  sendJson(response, 405, { error: 'method_not_allowed' });
}

async function handleAuthTokenRevoke({ request, response, root, projectId, tokenId }) {
  if (request.method !== 'POST') {
    sendJson(response, 405, { error: 'method_not_allowed' });
    return;
  }
  const payload = await readJsonBody(request);
  const registry = await readTokenRegistry(root, projectId);
  const existing = registry.tokens.find((item) => item.token_id === tokenId);
  if (!existing) {
    sendJson(response, 404, { error: 'token_not_found', token_id: tokenId });
    return;
  }
  const revokedAt = new Date().toISOString();
  registry.tokens = registry.tokens.map((item) => item.token_id === tokenId
    ? {
        ...item,
        status: 'revoked',
        revoked_at: revokedAt,
        revoked_by: payload.actor ?? 'cloud-api',
        revoke_reason: payload.reason ?? 'rotation'
      }
    : item);
  await writeJsonFile(projectTokenRegistryPath(root, projectId), registry);
  const event = await appendCloudApiEvent(root, projectId, {
    type: 'cloud_api.auth.token_revoked',
    actor: { actor_id: payload.actor ?? 'cloud-api', actor_type: 'system' },
    token_id: tokenId,
    token_hash: existing.token_hash,
    result: { status: 'revoked', reason: payload.reason ?? 'rotation' }
  });
  sendJson(response, 200, {
    status: 'revoked',
    project_id: projectId,
    token_id: tokenId,
    event_hash: event.event_hash
  });
}

async function handleConfigs({ request, response, root, projectId }) {
  if (request.method === 'GET') {
    const configs = await readProjectConfigs({ root, projectId });
    sendJson(response, 200, {
      schema_version: 1,
      kind: 'harness_next.cloud_config_bundle',
      project_id: projectId,
      configs
    });
    return;
  }
  if (request.method === 'POST') {
    const payload = await readJsonBody(request);
    const items = normalizeConfigBundle(payload);
    const results = [];
    for (const item of items) {
      const schema = await readCloudConfigSchema(item.config_type);
      const validation = validateCloudConfig(item.config_type, item.config, schema);
      if (!validation.ok) {
        results.push({ config_type: item.config_type, status: 'invalid', validation });
        continue;
      }
      const configHash = sha256Hex(item.config);
      const record = {
        schema_version: 1,
        kind: 'harness_next.cloud_config_draft',
        project_id: projectId,
        config_type: item.config_type,
        config_hash: configHash,
        saved_at: new Date().toISOString(),
        actor: payload.actor ?? 'cloud-api',
        config: item.config
      };
      const draftPath = projectConfigPath(root, projectId, item.config_type);
      await writeJsonFile(draftPath, record);
      const event = await appendCloudApiEvent(root, projectId, {
        type: 'cloud_api.config.saved',
        actor: { actor_id: record.actor, actor_type: 'system' },
        config_type: item.config_type,
        config_hash: configHash,
        result: { status: 'saved', draft_path: draftPath }
      });
      results.push({
        config_type: item.config_type,
        status: 'saved',
        config_hash: configHash,
        draft_path: draftPath,
        event_hash: event.event_hash,
        validation
      });
    }
    sendJson(response, results.every((item) => item.status === 'saved') ? 201 : 207, {
      status: results.every((item) => item.status === 'saved') ? 'saved' : 'partial',
      project_id: projectId,
      results
    });
    return;
  }
  sendJson(response, 405, { error: 'method_not_allowed' });
}

async function handleConfigReleases({ request, response, root, projectId }) {
  if (request.method === 'GET') {
    const releases = await readJsonFiles(projectReleasesRoot(root, projectId));
    sendJson(response, 200, {
      schema_version: 1,
      kind: 'harness_next.cloud_config_releases',
      project_id: projectId,
      releases
    });
    return;
  }
  if (request.method === 'POST') {
    const payload = await readJsonBody(request);
    const configs = await readProjectConfigs({ root, projectId });
    const releasedAt = new Date().toISOString();
    const release = {
      schema_version: 1,
      kind: 'harness_next.cloud_config_release',
      project_id: projectId,
      release_id: payload.release_id ?? `cloud-rel-${releasedAt.replace(/[:.]/g, '-')}`,
      channel: payload.channel ?? 'latest',
      released_at: releasedAt,
      actor: payload.actor ?? 'cloud-api',
      config_count: configs.length,
      configs
    };
    release.release_hash = sha256Hex(release);
    const releasePath = join(projectReleasesRoot(root, projectId), `${release.release_id}.json`);
    await writeJsonFile(releasePath, release);
    const event = await appendCloudApiEvent(root, projectId, {
      type: 'cloud_api.config.release_published',
      actor: { actor_id: release.actor, actor_type: 'system' },
      release_id: release.release_id,
      release_hash: release.release_hash,
      channel: release.channel,
      result: { status: 'published', release_path: releasePath, config_count: release.config_count }
    });
    sendJson(response, 201, {
      status: 'published',
      project_id: projectId,
      release_id: release.release_id,
      release_hash: release.release_hash,
      release_path: releasePath,
      event_hash: event.event_hash
    });
    return;
  }
  sendJson(response, 405, { error: 'method_not_allowed' });
}

async function handleRunSync({ request, response, root, projectId, runId }) {
  if (request.method === 'GET') {
    const records = await readJsonFiles(projectRunSyncRoot(root, projectId, runId));
    sendJson(response, 200, {
      schema_version: 1,
      kind: 'harness_next.cloud_run_sync_records',
      project_id: projectId,
      run_id: runId,
      records
    });
    return;
  }
  if (request.method === 'POST') {
    const payload = await readJsonBody(request);
    const receivedAt = new Date().toISOString();
    const receiptId = `cloud-sync-${receivedAt.replace(/[:.]/g, '-')}`;
    const recordPath = join(projectRunSyncRoot(root, projectId, runId), `${receiptId}.json`);
    const record = {
      schema_version: 1,
      kind: 'harness_next.cloud_run_sync_record',
      receipt_id: receiptId,
      project_id: projectId,
      run_id: runId,
      received_at: receivedAt,
      payload_hash: sha256Hex(payload),
      payload
    };
    await writeJsonFile(recordPath, record);
    const event = await appendCloudApiEvent(root, projectId, {
      type: 'cloud_api.run.synced',
      actor: { actor_id: 'runtime', actor_type: 'system' },
      run_id: runId,
      payload_hash: record.payload_hash,
      result: { status: 'accepted', receipt_id: receiptId, record_path: recordPath }
    });
    sendJson(response, 202, {
      status: 'accepted',
      project_id: projectId,
      run_id: runId,
      receipt_id: receiptId,
      record_path: recordPath,
      event_hash: event.event_hash
    });
    return;
  }
  sendJson(response, 405, { error: 'method_not_allowed' });
}

async function handleAudit({ request, response, root, projectId }) {
  if (request.method !== 'GET') {
    sendJson(response, 405, { error: 'method_not_allowed' });
    return;
  }
  const events = await readEvents(projectAuditPath(root, projectId));
  sendJson(response, 200, {
    schema_version: 1,
    kind: 'harness_next.cloud_api_audit',
    project_id: projectId,
    event_count: events.length,
    latest_event_hash: events.at(-1)?.event_hash ?? null,
    events
  });
}

async function readProjectConfigs({ root, projectId }) {
  const configs = [];
  for (const configType of Object.keys(CLOUD_CONFIG_TYPES)) {
    const draft = await readJsonFile(projectConfigPath(root, projectId, configType), null);
    if (draft?.config) {
      configs.push({
        config_type: configType,
        base_config_hash: draft.config_hash,
        config: draft.config
      });
      continue;
    }
    const local = await loadCloudConfig({ root, configType });
    configs.push({
      config_type: configType,
      base_config_hash: local.config_hash,
      config: local.config
    });
  }
  return configs;
}

function normalizeConfigBundle(payload) {
  const items = [];
  if (payload?.config_type && payload?.config) {
    items.push({ config_type: payload.config_type, config: payload.config });
  }
  for (const item of payload?.configs ?? payload?.entries ?? []) {
    items.push({ config_type: item.config_type ?? item.type, config: item.config ?? item.value });
  }
  for (const configType of Object.keys(CLOUD_CONFIG_TYPES)) {
    if (payload?.[configType]) {
      items.push({ config_type: configType, config: payload[configType] });
    }
  }
  const normalized = items.filter((item) => item.config_type && item.config);
  if (normalized.length === 0) {
    throw new Error('Cloud config payload did not contain supported config entries');
  }
  for (const item of normalized) {
    if (!CLOUD_CONFIG_TYPES[item.config_type]) {
      throw new Error(`Unsupported cloud config type: ${item.config_type}`);
    }
  }
  return normalized;
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

async function isAuthorized({ request, bootstrapToken, root, projectId }) {
  if (!bootstrapToken) {
    return true;
  }
  const auth = request.headers.authorization;
  if (auth === `Bearer ${bootstrapToken}`) {
    return true;
  }
  if (!projectId || !auth?.startsWith('Bearer ')) {
    return false;
  }
  const presented = auth.slice('Bearer '.length);
  const presentedHash = sha256Hex(presented);
  const registry = await readTokenRegistry(root, projectId);
  const now = Date.now();
  return registry.tokens.some((item) =>
    item.status === 'active' &&
    item.token_hash === presentedHash &&
    (!item.expires_at || Date.parse(item.expires_at) > now)
  );
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body, null, 2));
}

async function readJsonFiles(dir) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        records.push(await readJsonFile(join(dir, entry.name), null));
      }
    }
    return records.filter(Boolean).sort((a, b) =>
      String(a.released_at ?? a.received_at ?? '').localeCompare(String(b.released_at ?? b.received_at ?? ''))
    );
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function projectRoot(root, projectId) {
  return join(root, '.harness', 'cloud-api', 'projects', projectId);
}

function projectConfigPath(root, projectId, configType) {
  return join(projectRoot(root, projectId), 'configs', `${configType}.json`);
}

function projectReleasesRoot(root, projectId) {
  return join(projectRoot(root, projectId), 'config-releases');
}

function projectRunSyncRoot(root, projectId, runId) {
  return join(projectRoot(root, projectId), 'runs', runId, 'sync');
}

function projectAuditPath(root, projectId) {
  return join(projectRoot(root, projectId), 'audit', 'events.jsonl');
}

function projectTokenRegistryPath(root, projectId) {
  return join(projectRoot(root, projectId), 'auth', 'tokens.json');
}

async function readTokenRegistry(root, projectId) {
  return await readJsonFile(projectTokenRegistryPath(root, projectId), {
    schema_version: 1,
    kind: 'harness_next.cloud_api_token_registry',
    project_id: projectId,
    tokens: []
  });
}

function redactTokenRecord(record) {
  return {
    schema_version: record.schema_version,
    kind: record.kind,
    project_id: record.project_id,
    token_id: record.token_id,
    token_hash: record.token_hash,
    status: record.status,
    scopes: record.scopes,
    issued_at: record.issued_at,
    expires_at: record.expires_at ?? null,
    revoked_at: record.revoked_at ?? null,
    revoked_by: record.revoked_by ?? null,
    revoke_reason: record.revoke_reason ?? null,
    actor: record.actor
  };
}

async function appendCloudApiEvent(root, projectId, event) {
  return appendEvent(projectAuditPath(root, projectId), event);
}

function usage() {
  return [
    'Usage: node scripts/cloud-api-server.mjs --root <project> --host 127.0.0.1 --port 8791',
    '',
    'Options:',
    '  --token <token>   Require Authorization: Bearer <token>.',
    '',
    'Endpoints:',
    '  GET  /health',
    '  GET  /projects/{project_id}/harness/configs',
    '  POST /projects/{project_id}/harness/configs',
    '  GET  /projects/{project_id}/harness/auth/tokens',
    '  POST /projects/{project_id}/harness/auth/tokens',
    '  POST /projects/{project_id}/harness/auth/tokens/{token_id}/revoke',
    '  GET  /projects/{project_id}/harness/config-releases',
    '  POST /projects/{project_id}/harness/config-releases',
    '  GET  /projects/{project_id}/harness/runs/{run_id}/sync',
    '  POST /projects/{project_id}/harness/runs/{run_id}/sync',
    '  GET  /projects/{project_id}/harness/audit'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  startCloudApiServer(parseArgs(process.argv.slice(2)))
    .then((result) => {
      if (result.help) {
        console.log(result.help);
        return;
      }
      console.log(JSON.stringify({
        url: result.url,
        auth_endpoint: result.auth_endpoint,
        config_endpoint: result.config_endpoint,
        release_endpoint: result.release_endpoint,
        sync_endpoint: result.sync_endpoint,
        audit_endpoint: result.audit_endpoint,
        store_root: result.store_root
      }, null, 2));
    })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 1;
    });
}
