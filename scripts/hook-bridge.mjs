#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { normalizeHostEvent, resolvePluginRoot } from '../src/adapter/codeagentcli.mjs';
import { readJsonFile } from '../src/core/fs.mjs';
import { appendEvent } from '../src/runtime/events.mjs';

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
  const input = JSON.parse(text);
  const normalized = normalizeHostEvent(input);
  const appendResult = await appendToLatestRun(normalized, env);
  return {
    ok: true,
    plugin_root: resolvePluginRoot(env),
    event: normalized,
    ...appendResult
  };
}

async function appendToLatestRun(normalized, env) {
  const root = env.HARNESS_ROOT ?? env.PWD ?? process.cwd();
  const latest = await readJsonFile(join(root, '.harness', 'latest-run.json'), null);
  if (!latest?.run_id) {
    return { appended: false, reason: 'latest_run_not_found' };
  }
  const runDir = latest.run_dir ?? join(root, '.harness', 'runs', latest.run_id);
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: latest.run_id,
    type: normalized.type,
    actor: normalized.actor,
    result: {
      status: 'observed',
      adapter_id: normalized.adapter_id,
      host_hook: normalized.host_hook
    },
    trace_refs: [],
    raw: normalized.raw
  });
  return { appended: true, event_hash: event.event_hash };
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}`) {
  runHookBridge()
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch((error) => {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 2;
    });
}
