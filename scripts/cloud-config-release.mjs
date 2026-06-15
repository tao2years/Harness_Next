#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureParentDir } from '../src/core/fs.mjs';
import { sha256Hex } from '../src/core/hash.mjs';
import { appendEvent } from '../src/runtime/events.mjs';
import { buildCloudConfigCenter } from '../src/runtime/cloud-config.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    actor: 'cloud-release',
    releaseId: null,
    channel: 'latest'
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--release-id') args.releaseId = next();
    else if (token === '--channel') args.channel = next();
    else if (token === '--actor') args.actor = next();
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function releaseCloudConfig(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const center = await buildCloudConfigCenter({ root });
  const invalid = (center.entries ?? []).filter((entry) => !entry.validation?.ok);
  if (invalid.length > 0) {
    throw new Error(`Cannot release invalid cloud config: ${invalid.map((entry) => entry.config_type).join(', ')}`);
  }
  const releasedAt = new Date().toISOString();
  const releaseId = options.releaseId ?? `ccfg-${releasedAt.replace(/[:.]/g, '-')}`;
  const release = {
    schema_version: 1,
    kind: 'harness_next.cloud_config_release',
    release_id: releaseId,
    channel: options.channel ?? 'latest',
    released_at: releasedAt,
    actor: options.actor ?? 'cloud-release',
    config_count: center.entries.length,
    configs: center.entries.map((entry) => ({
      config_type: entry.config_type,
      title: entry.title,
      config_hash: entry.config_hash,
      source: entry.draft_saved_at ? 'draft' : 'default',
      draft_saved_at: entry.draft_saved_at ?? null,
      config: entry.config
    }))
  };
  release.release_hash = sha256Hex(release);
  const releasePath = join(root, '.harness', 'cloud-config', 'releases', `${releaseId}.json`);
  await ensureParentDir(releasePath);
  await writeFile(releasePath, `${JSON.stringify(release, null, 2)}\n`, 'utf8');
  const event = await appendEvent(join(root, '.harness', 'cloud-config', 'events.jsonl'), {
    type: 'cloud_config.release.published',
    actor: { actor_id: release.actor, actor_type: 'system' },
    release_id: releaseId,
    channel: release.channel,
    release_hash: release.release_hash,
    result: {
      status: 'published',
      release_path: releasePath,
      config_count: release.config_count
    }
  });
  return {
    status: 'published',
    release_id: releaseId,
    channel: release.channel,
    release_hash: release.release_hash,
    release_path: releasePath,
    event_hash: event.event_hash
  };
}

function usage() {
  return [
    'Usage: node scripts/cloud-config-release.mjs --root <repo> --release-id <id> --channel latest',
    '',
    'Publishes the current effective cloud config drafts/defaults into an immutable local release.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  releaseCloudConfig(parseArgs(process.argv.slice(2)))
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
