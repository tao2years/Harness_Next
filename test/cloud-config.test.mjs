import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildCloudConfigCenter,
  defaultCloudConfig,
  loadCloudConfig,
  readCloudConfigSchema,
  saveCloudConfigDraft,
  validateCloudConfig
} from '../src/runtime/cloud-config.mjs';

test('cloud config center exposes four user-editable cloud contract objects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-cloud-config-center-'));
  const center = await buildCloudConfigCenter({ root });

  assert.deepEqual(
    center.entries.map((entry) => entry.config_type),
    ['project_profile', 'harness_spec', 'instance_config', 'run_request']
  );
  assert.equal(center.event_log.status, 'valid');
  assert.equal(center.event_log.event_count, 0);
  assert.equal(center.entries.every((entry) => entry.validation.ok), true);
  assert.equal(
    center.entries.find((entry) => entry.config_type === 'project_profile').config.default_runtime.command,
    'codeagentcli'
  );
});

test('cloud config draft save validates schema and writes an event-ledger-backed draft', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-cloud-config-save-'));
  const config = {
    ...defaultCloudConfig('run_request'),
    request: '通过云端配置契约启动一次 Harness Run',
    instance_ref: 'project-main'
  };

  const saved = await saveCloudConfigDraft({
    root,
    configType: 'run_request',
    config,
    actor: 'cloud-user'
  });
  const center = await buildCloudConfigCenter({ root });
  const loaded = await loadCloudConfig({ root, configType: 'run_request' });
  const savedEntry = center.entries.find((entry) => entry.config_type === 'run_request');
  const draft = JSON.parse(await readFile(saved.draft_path, 'utf8'));

  assert.equal(saved.status, 'saved');
  assert.equal(saved.validation.ok, true);
  assert.equal(center.event_log.status, 'valid');
  assert.equal(center.event_log.event_count, 1);
  assert.equal(loaded.source, 'draft');
  assert.equal(loaded.config_hash, saved.config_hash);
  assert.equal(savedEntry.draft_actor, 'cloud-user');
  assert.equal(savedEntry.config.request, '通过云端配置契约启动一次 Harness Run');
  assert.equal(draft.config_hash, saved.config_hash);
});

test('cloud config validation rejects unsafe ProjectProfile runtime command', async () => {
  const schema = await readCloudConfigSchema('project_profile');
  const legacyShortCommand = ['ca', 'c'].join('');
  const validation = validateCloudConfig('project_profile', {
    ...defaultCloudConfig('project_profile'),
    default_runtime: {
      ...defaultCloudConfig('project_profile').default_runtime,
      command: legacyShortCommand
    }
  }, schema);

  assert.equal(validation.ok, false);
  assert.match(validation.failures.join('\n'), /default_runtime\.command/);
}
);
