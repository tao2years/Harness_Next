#!/usr/bin/env node
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir, readJsonFile, writeJsonFile } from '../src/core/fs.mjs';
import {
  CLOUD_CONFIG_TYPES,
  loadCloudConfig,
  readCloudConfigSchema,
  saveCloudConfigDraft,
  validateCloudConfig
} from '../src/runtime/cloud-config.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    method: 'GET',
    actor: 'cloud-sync'
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--project-id') args.projectId = next();
    else if (token === '--endpoint') args.endpoint = next();
    else if (token === '--token') args.token = next();
    else if (token === '--method') args.method = next();
    else if (token === '--payload-path') args.payloadPath = next();
    else if (token === '--config-type') args.configTypes = parseCsv(next());
    else if (token === '--actor') args.actor = next();
    else if (token === '--dry-run') args.dryRun = true;
    else if (token === '--force') args.force = true;
    else if (token === '--receipt-path') args.receiptPath = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function runCloudConfigPull(options) {
  if (options.help) {
    return { help: usage() };
  }
  const root = options.root ?? process.cwd();
  const endpoint = resolveEndpoint(options.endpoint, { projectId: options.projectId ?? 'local' });
  const source = options.payloadPath
    ? { kind: 'file', payload: await readJsonFile(options.payloadPath), endpoint: null }
    : { kind: 'http', payload: await fetchConfigBundle({ endpoint, method: options.method ?? 'GET', token: options.token }), endpoint };
  const configs = normalizeConfigBundle(source.payload, options.configTypes);
  const results = [];
  for (const item of configs) {
    const schema = await readCloudConfigSchema(item.config_type);
    const validation = validateCloudConfig(item.config_type, item.config, schema);
    if (!validation.ok) {
      results.push({
        config_type: item.config_type,
        status: 'invalid',
        validation
      });
      continue;
    }
    const conflict = await detectConfigConflict({ root, item, force: options.force === true });
    if (conflict) {
      results.push(conflict);
      continue;
    }
    if (options.dryRun) {
      results.push({
        config_type: item.config_type,
        status: 'validated',
        validation
      });
      continue;
    }
    const saved = await saveCloudConfigDraft({
      root,
      configType: item.config_type,
      config: item.config,
      actor: options.actor ?? 'cloud-sync'
    });
    results.push({
      config_type: item.config_type,
      status: 'saved',
      config_hash: saved.config_hash,
      draft_path: saved.draft_path,
      event_hash: saved.event_hash,
      validation: saved.validation
    });
  }
  const receiptPath = options.receiptPath ?? join(root, '.harness', 'cloud-config', 'pulls', `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await ensureDir(join(root, '.harness', 'cloud-config', 'pulls'));
  await writeJsonFile(receiptPath, {
    schema_version: 1,
    kind: 'harness_next.cloud_config_pull_receipt',
    pulled_at: new Date().toISOString(),
    source: {
      kind: source.kind,
      endpoint: source.endpoint,
      payload_path: options.payloadPath ?? null,
      project_id: options.projectId ?? null
    },
    dry_run: options.dryRun === true,
    results
  });
  return {
    status: results.every((result) => result.validation?.ok && result.status !== 'conflict') ? (options.dryRun ? 'validated' : 'saved') : 'blocked',
    config_count: results.length,
    saved_count: results.filter((result) => result.status === 'saved').length,
    conflict_count: results.filter((result) => result.status === 'conflict').length,
    invalid_count: results.filter((result) => result.status === 'invalid').length,
    receipt_path: receiptPath
  };
}

async function detectConfigConflict({ root, item, force }) {
  const expectedHash = item.base_config_hash ?? item.expected_config_hash ?? null;
  if (!expectedHash || force) {
    return null;
  }
  const current = await loadCloudConfig({ root, configType: item.config_type });
  if (current.config_hash === expectedHash) {
    return null;
  }
  return {
    config_type: item.config_type,
    status: 'conflict',
    expected_config_hash: expectedHash,
    current_config_hash: current.config_hash,
    current_source: current.source,
    validation: { ok: true, failures: [] }
  };
}

async function fetchConfigBundle({ endpoint, method, token }) {
  if (!endpoint) {
    throw new Error('--endpoint is required unless --payload-path is set');
  }
  const response = await fetch(endpoint, {
    method,
    headers: {
      accept: 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    }
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`Cloud config pull failed: ${response.status} ${JSON.stringify(body)}`);
  }
  return body;
}

function normalizeConfigBundle(payload, requestedTypes = null) {
  const allowed = new Set(requestedTypes?.length ? requestedTypes : Object.keys(CLOUD_CONFIG_TYPES));
  const items = [];
  if (payload?.config_type && payload?.config) {
    items.push({
      config_type: payload.config_type,
      config: payload.config,
      base_config_hash: payload.base_config_hash ?? payload.expected_config_hash ?? null
    });
  }
  for (const item of payload?.configs ?? payload?.entries ?? []) {
    items.push({
      config_type: item.config_type ?? item.type,
      config: item.config ?? item.value,
      base_config_hash: item.base_config_hash ?? item.expected_config_hash ?? null
    });
  }
  for (const configType of Object.keys(CLOUD_CONFIG_TYPES)) {
    if (payload?.[configType]) {
      items.push({
        config_type: configType,
        config: payload[configType],
        base_config_hash: payload.base_config_hashes?.[configType] ?? payload.expected_config_hashes?.[configType] ?? null
      });
    }
  }
  const normalized = items
    .filter((item) => item.config_type && item.config && allowed.has(item.config_type))
    .map((item) => {
      if (!CLOUD_CONFIG_TYPES[item.config_type]) {
        throw new Error(`Unsupported cloud config type: ${item.config_type}`);
      }
      return item;
    });
  if (normalized.length === 0) {
    throw new Error('Cloud config bundle did not contain supported config entries');
  }
  return normalized;
}

function resolveEndpoint(endpoint, { projectId }) {
  return endpoint?.replaceAll('{project_id}', encodeURIComponent(projectId));
}

function parseCsv(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function usage() {
  return [
    'Usage: node scripts/cloud-config-pull.mjs --root <project> --project-id <id> --endpoint <url>',
    '',
    'Options:',
    '  --payload-path <path>      Read a local cloud config bundle instead of HTTP.',
    '  --config-type <csv>        Limit to project_profile,harness_spec,instance_config,run_request.',
    '  --token <token>            Bearer token for cloud API.',
    '  --dry-run                  Validate configs and write a receipt without saving drafts.',
    '  --force                    Save drafts even when base_config_hash does not match current local config.',
    '  --receipt-path <path>      Override receipt output path.',
    '',
    'Accepted payload shapes:',
    '  { "configs": [{ "config_type": "harness_spec", "config": {...} }] }',
    '  { "harness_spec": {...}, "run_request": {...} }',
    '  { "config_type": "run_request", "config": {...} }'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  runCloudConfigPull(parseArgs(process.argv.slice(2)))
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
