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

test('cloud config defaults derive HarnessSpec InstanceConfig and RunRequest from ProjectProfile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-cloud-config-profile-defaults-'));
  const projectProfile = {
    ...defaultCloudConfig('project_profile', { root }),
    project_id: 'cloud-project',
    name: 'Cloud Project',
    primary_repo: {
      provider: 'github',
      url: 'git@github.com:example/cloud-project.git',
      default_branch: 'main'
    },
    workspace: {
      default_target_paths: ['src', 'test']
    },
    team: {
      owners: ['alice', 'bob'],
      approver_groups: ['platform']
    },
    default_trace: {
      provider: 'ccrt',
      required: true
    },
    default_auto_driver_daemon: {
      enabled: true,
      interval_ms: 5000,
      lock_ttl_ms: 45000,
      max_ticks: 3,
      max_runs: 7,
      max_jobs_per_run: 2,
      stale_job_ms: 120000,
      retry_limit: 4
    },
    default_task_scheduler_daemon: {
      enabled: true,
      interval_ms: 4000,
      lock_ttl_ms: 35000,
      max_ticks: 2,
      max_runs: 6,
      max_jobs_per_run: 3,
      stale_job_ms: 90000,
      retry_limit: 5
    }
  };

  await saveCloudConfigDraft({
    root,
    configType: 'project_profile',
    config: projectProfile,
    actor: 'cloud-admin'
  });
  const derivedSpec = await loadCloudConfig({ root, configType: 'harness_spec' });
  const derivedInstance = await loadCloudConfig({ root, configType: 'instance_config' });

  assert.equal(derivedSpec.source, 'default');
  assert.equal(derivedSpec.config.trace.required, true);
  assert.deepEqual(derivedSpec.config.stages[0].capabilities, ['codeagentcli.execute']);
  assert.equal(derivedSpec.config.capability_bindings[0].adapter_id, 'codeagentcli');
  assert.deepEqual(derivedInstance.config.target_paths, ['src', 'test']);
  assert.deepEqual(
    derivedInstance.config.actors.map((actor) => actor.actor_id),
    ['alice', 'bob']
  );
  assert.equal(derivedInstance.config.repo_set[0].path, root);
  assert.equal(derivedInstance.config.adapter_bindings[0].adapter_id, 'codeagentcli');

  await saveCloudConfigDraft({
    root,
    configType: 'harness_spec',
    config: {
      ...derivedSpec.config,
      package_id: 'cloud-profile-flow',
      version: '2.0.0'
    },
    actor: 'cloud-admin'
  });
  const derivedRunRequest = await loadCloudConfig({ root, configType: 'run_request' });

  assert.equal(derivedRunRequest.config.spec_ref.package_id, 'cloud-profile-flow');
  assert.equal(derivedRunRequest.config.spec_ref.version, '2.0.0');
  assert.equal(derivedRunRequest.config.trace.required, true);
  assert.equal(derivedRunRequest.config.execution.auto_driver_daemon.interval_ms, 5000);
  assert.equal(derivedRunRequest.config.execution.auto_driver_daemon.max_runs, 7);
  assert.equal(derivedRunRequest.config.execution.auto_driver_daemon.retry_limit, 4);
  assert.equal(derivedRunRequest.config.execution.task_scheduler_daemon.interval_ms, 4000);
  assert.equal(derivedRunRequest.config.execution.task_scheduler_daemon.max_runs, 6);
  assert.equal(derivedRunRequest.config.execution.task_scheduler_daemon.retry_limit, 5);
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
