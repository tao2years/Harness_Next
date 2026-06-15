#!/usr/bin/env node
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeHostEvent, resolvePluginRoot } from '../src/adapter/codeagentcli.mjs';
import { readJsonFile } from '../src/core/fs.mjs';
import { recordHookGatewayEvent } from '../src/runtime/kernel.mjs';

async function readStdin() {
  if (process.stdin.isTTY) {
    return '{}';
  }
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data || '{}'));
    process.stdin.on('error', reject);
  });
}

export async function runHookBridge({ stdin = null, env = process.env } = {}) {
  const text = stdin ?? (await readStdin());
  if (hookBridgeDisabled(env)) {
    return {
      ok: true,
      plugin_root: resolvePluginRoot(env),
      appended: false,
      reason: 'hook_bridge_disabled'
    };
  }
  const input = JSON.parse(stripBom(text));
  const normalized = normalizeHostEvent(input);
  const appendResult = await appendToLatestRun(normalized, env);
  return {
    ok: true,
    plugin_root: resolvePluginRoot(env),
    event: normalized,
    ...appendResult
  };
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function hookBridgeDisabled(env) {
  const value = String(env.HARNESS_HOOK_BRIDGE_DISABLED ?? '').toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

async function appendToLatestRun(normalized, env) {
  const root = env.HARNESS_ROOT ?? process.cwd();
  const latest = await readJsonFile(join(root, '.harness', 'latest-run.json'), null);
  if (!latest?.run_id) {
    return { appended: false, reason: 'latest_run_not_found' };
  }
  const result = await recordHookGatewayEvent({
    root,
    runId: latest.run_id,
    normalizedEvent: normalized,
    provider: normalized.adapter_id ?? 'codeagentcli'
  });
  return {
    appended: true,
    status: result.status,
    event_hash: result.event_hash,
    hook_event_id: result.hook_event_id,
    internal_slot: result.internal_slot,
    evidence_id: result.evidence.evidence_id,
    gateway_record_path: result.gateway_record_path
  };
}

export function isMainModule(metaUrl, argvPath) {
  if (!argvPath) {
    return false;
  }
  return resolve(fileURLToPath(metaUrl)) === resolve(argvPath);
}

if (isMainModule(import.meta.url, process.argv[1])) {
  runHookBridge()
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch((error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 2;
    });
}
