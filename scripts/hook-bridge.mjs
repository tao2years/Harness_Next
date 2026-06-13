#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { normalizeHostEvent, resolvePluginRoot } from '../src/adapter/codeagentcli.mjs';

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
  return {
    ok: true,
    plugin_root: resolvePluginRoot(env),
    event: normalized
  };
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
