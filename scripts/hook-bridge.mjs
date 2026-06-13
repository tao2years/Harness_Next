#!/usr/bin/env node
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeHostEvent, resolvePluginRoot } from '../src/adapter/codeagentcli.mjs';
import { readJsonFile, writeJsonFile } from '../src/core/fs.mjs';
import { appendEvent, readEvents } from '../src/runtime/events.mjs';
import { createPolicyDecision } from '../src/runtime/policy.mjs';
import { projectRunState, stateHash } from '../src/runtime/state.mjs';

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

async function appendToLatestRun(normalized, env) {
  const root = env.HARNESS_ROOT ?? process.cwd();
  const latest = await readJsonFile(join(root, '.harness', 'latest-run.json'), null);
  if (!latest?.run_id) {
    return { appended: false, reason: 'latest_run_not_found' };
  }
  const runDir = latest.run_dir ?? join(root, '.harness', 'runs', latest.run_id);
  const policy = createPolicyDecision({
    actor: normalized.actor.actor_id,
    capability: capabilityForHostEvent(normalized.host_hook),
    resourceScope: 'repo'
  });
  await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: latest.run_id,
    type: 'policy.evaluated',
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: policy
  });
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: latest.run_id,
    type: normalized.type,
    actor: normalized.actor,
    result: {
      status: 'observed',
      adapter_id: normalized.adapter_id,
      host_hook: normalized.host_hook,
      policy_decision_id: policy.policy_decision_id
    },
    trace_refs: [],
    raw: normalized.raw
  });
  await writeState(runDir);
  return { appended: true, event_hash: event.event_hash };
}

async function writeState(runDir) {
  const events = await readEvents(join(runDir, 'events.jsonl'));
  const projection = projectRunState(events);
  await writeJsonFile(join(runDir, 'state.json'), {
    ...projection,
    projection_hash: stateHash(projection)
  });
}

function capabilityForHostEvent(hostHook) {
  if (hostHook === 'PreToolUse') {
    return 'bash_command';
  }
  if (hostHook === 'PostToolUse' || hostHook === 'PostToolUseFailure') {
    return 'tool_result';
  }
  return 'host_event';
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
