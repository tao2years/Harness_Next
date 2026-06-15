import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import {
  initWorkspace,
  compilePackage,
  publishPackage,
  installPackage,
  anchorRegistryAuditLog,
  createInstance,
  createInstanceWizard,
  createTemplate,
  publishTemplate,
  resolveTemplate,
  deprecateTemplate,
  rollbackTemplate,
  promoteTemplate,
  instantiateTemplate,
  startLifecycleRun,
  recoverLifecycleRun,
  startRun,
  statusRun,
  validateRunById,
  recoverRun,
  executeCurrentStage,
  resumeCurrentStageExecution,
  executeRunAutoDriver,
  resumeRunAutoDriver,
  renewRunAutoDriverLease,
  enqueueRunAutoDriver,
  enqueueTaskExecution,
  runAutoDriverWorker,
  runTaskWorker,
  recordAutoDriverWorkerHeartbeat,
  recordTaskWorkerHeartbeat,
  renewTaskLease,
  runAutoDriverScheduler,
  runTaskScheduler,
  runTaskSchedulerDaemon,
  runAutoDriverSchedulerDaemon,
  recordApprovalDecision,
  recordAdapterInvocation,
  recordCommandEvidence,
  generateGovernanceAuditReport,
  listEvidence
} from '../src/runtime/kernel.mjs';
import { readEvents, validateEventChain } from '../src/runtime/events.mjs';
import { defaultCloudConfig, saveCloudConfigDraft } from '../src/runtime/cloud-config.mjs';
import { runCli } from '../scripts/harness-next.mjs';

const execFileAsync = promisify(execFile);

test('initWorkspace creates Harness project directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-init-'));
  await initWorkspace({ root });

  for (const dir of ['rules', 'specs', 'packages', 'instances', 'runs', 'lifecycle', 'evo']) {
    assert.equal(existsSync(join(root, '.harness', dir)), true);
  }
  assert.equal(existsSync(join(root, '.harness', 'index.md')), true);
});

test('initWorkspace preserves existing Harness index document', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-preserve-index-'));
  await mkdir(join(root, '.harness'), { recursive: true });
  await writeFile(join(root, '.harness', 'index.md'), '# Existing Harness Index\n', 'utf8');

  await initWorkspace({ root });
  const index = await readFile(join(root, '.harness', 'index.md'), 'utf8');

  assert.equal(index, '# Existing Harness Index\n');
});

test('generateGovernanceAuditReport reports invalid cloud config schema findings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-cloud-config-audit-'));
  await initWorkspace({ root });
  const cloudConfigDir = join(root, '.harness', 'cloud-config');
  await mkdir(cloudConfigDir, { recursive: true });
  await writeFile(
    join(cloudConfigDir, 'project-profile.json'),
    `${JSON.stringify({
      schema_version: 1,
      config_type: 'project_profile',
      config_hash: 'invalid',
      saved_at: new Date().toISOString(),
      actor: 'test',
      config: {
        project_id: 'bad-project',
        name: 'Bad Project',
        primary_repo: { provider: 'local', url: root },
        default_runtime: {
          adapter_id: 'codeagentcli',
          command: 'invalid-command',
          plugin_dir: root
        }
      }
    }, null, 2)}\n`,
    'utf8'
  );

  const report = await generateGovernanceAuditReport({ root, actor: 'test' });
  const finding = report.findings.find((item) =>
    item.reason === 'cloud_config_schema_invalid' &&
    item.refs?.config_type === 'project_profile'
  );

  assert.equal(report.coverage.status, 'fail');
  assert.equal(report.coverage.cloud_config_count, 4);
  assert.equal(report.coverage.cloud_config_invalid_count, 1);
  assert.equal(report.cloud_configs.invalid_count, 1);
  assert.equal(finding.severity, 'error');
  assert.match(finding.refs.failures.join('\n'), /default_runtime\.command/);
});

test('generateGovernanceAuditReport audits ProjectProfile default policy set bindings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-cloud-policy-set-audit-'));
  await initWorkspace({ root });
  const cloudConfigDir = join(root, '.harness', 'cloud-config');
  const policyDir = join(root, '.harness', 'rules', 'policy', 'evolution');
  await mkdir(cloudConfigDir, { recursive: true });
  await mkdir(policyDir, { recursive: true });
  await writeFile(
    join(policyDir, 'org-default.json'),
    `${JSON.stringify({
      policy_id: 'org-default',
      status: 'active',
      source_candidate_id: 'candidate-org-default',
      review_ref: { reviewer: 'policy-board', decision: 'accept' },
      applied_at: new Date().toISOString(),
      applied_by: 'policy-board',
      policy_rules: [
        {
          capability: 'codeagentcli.execute',
          resource_scope: 'repo',
          effect: 'allow_observed',
          enforceability: 'observed',
          reason: 'default_org_policy'
        }
      ]
    }, null, 2)}\n`,
    'utf8'
  );
  await writeFile(
    join(cloudConfigDir, 'project-profile.json'),
    `${JSON.stringify({
      schema_version: 1,
      config_type: 'project_profile',
      config_hash: 'policy-profile',
      saved_at: new Date().toISOString(),
      actor: 'test',
      config: {
        project_id: 'policy-project',
        name: 'Policy Project',
        primary_repo: { provider: 'local', url: root },
        default_runtime: {
          adapter_id: 'codeagentcli',
          command: 'codeagentcli',
          plugin_dir: root
        },
        default_policy_set_ids: ['org-default', 'missing-policy']
      }
    }, null, 2)}\n`,
    'utf8'
  );

  const report = await generateGovernanceAuditReport({ root, actor: 'test' });
  const finding = report.findings.find((item) =>
    item.reason === 'project_profile_default_policy_set_unresolved'
  );

  assert.equal(report.coverage.status, 'fail');
  assert.equal(report.coverage.project_profile_default_policy_set_count, 2);
  assert.equal(report.coverage.project_profile_default_policy_set_resolved_count, 1);
  assert.equal(report.coverage.project_profile_default_policy_set_unresolved_count, 1);
  assert.equal(report.cloud_configs.default_policy_sets.resolved[0].source, 'formalized_evolution_policy');
  assert.equal(report.cloud_configs.default_policy_sets.resolved[0].source_label, 'Formalized Evolution Policy');
  assert.equal(report.cloud_configs.default_policy_sets.resolution_sources[0].policy_set_id, 'org-default');
  assert.equal(report.cloud_configs.default_policy_sets.resolution_sources[0].source_ref.policy_id, 'org-default');
  assert.equal(report.cloud_configs.default_policy_sets.resolution_sources[0].source_ref.applied_by, 'policy-board');
  assert.deepEqual(report.cloud_configs.default_policy_sets.resolved_policy_set_ids, ['org-default']);
  assert.deepEqual(report.cloud_configs.default_policy_sets.unresolved_policy_set_ids, ['missing-policy']);
  assert.equal(finding.severity, 'error');
  assert.deepEqual(finding.refs.unresolved_policy_set_ids, ['missing-policy']);
  assert.equal(finding.refs.resolution_sources[0].source_label, 'Formalized Evolution Policy');
});

test('generateGovernanceAuditReport links package policy snapshots to registry events and anchors', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-package-policy-anchor-audit-'));
  await initWorkspace({ root });
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'org-package-policy',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          title: 'Implementation',
          gates: ['tests'],
          capabilities: ['bash_command']
        }
      ],
      gates: [
        {
          gate_id: 'tests',
          required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'bash_command',
          adapter_id: 'codeagentcli',
          operation: 'execute',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      },
      trace: { provider: 'manual', required: false },
      context: { items: [] },
      evolution: { candidate_types: [] },
      dependencies: []
    }
  });
  await publishPackage({ root, packageLockPath: compiled.packageLockPath, channel: 'latest', source: 'test' });
  await installPackage({
    root,
    packageId: 'org-package-policy',
    version: '1.0.0',
    request: 'install package policy snapshot',
    actor: 'test'
  });
  const anchor = await anchorRegistryAuditLog({ root, actor: 'test', subject: 'organization.registry' });
  await saveCloudConfigDraft({
    root,
    configType: 'project_profile',
    actor: 'test',
    config: {
      ...defaultCloudConfig('project_profile'),
      project_id: 'policy-anchor-project',
      default_policy_set_ids: ['org-package-policy@1.0.0']
    }
  });

  const report = await generateGovernanceAuditReport({ root, actor: 'test' });
  const snapshot = report.registry.package_policy_snapshots.find((item) => item.package_id === 'org-package-policy');
  const source = report.cloud_configs.default_policy_sets.resolution_sources.find((item) =>
    item.policy_set_id === 'org-package-policy@1.0.0'
  );

  assert.equal(snapshot.rule_count, 1);
  assert.equal(snapshot.registry_events[0].type, 'package.installed');
  assert.match(snapshot.latest_registry_event_hash, /^[a-f0-9]{64}$/);
  assert.equal(snapshot.registry_anchor_ref.anchor_id, anchor.anchor_id);
  assert.equal(snapshot.registry_anchor_ref.status, 'anchored');
  assert.equal(source.source, 'package_policy_snapshot');
  assert.equal(source.source_ref.latest_registry_event_hash, snapshot.latest_registry_event_hash);
  assert.equal(source.source_ref.registry_events[0].event_hash, snapshot.registry_events[0].event_hash);
  assert.equal(source.source_ref.registry_anchor_ref.anchor_hash, anchor.anchor_hash);
});

test('generateGovernanceAuditReport audits lifecycle recovery phases', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-lifecycle-recovery-audit-'));
  await startLifecycleRun({
    root,
    lifecycleId: 'lc-governance-recovery',
    runId: 'run-governance-recovery',
    request: 'lifecycle recovery governance audit',
    actor: 'audit-test'
  });
  const job = await enqueueRunAutoDriver({
    root,
    runId: 'run-governance-recovery',
    actor: 'audit-test'
  });
  const queuePath = join(root, '.harness', 'runs', 'run-governance-recovery', 'executions', 'auto', 'queue', `${job.job_id}.json`);
  await writeFile(
    queuePath,
    `${JSON.stringify({
      ...job,
      status: 'running',
      worker: 'lost-worker',
      attempt_count: 1,
      heartbeat_at: new Date(Date.now() - 60000).toISOString(),
      updated_at: new Date(Date.now() - 60000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await runAutoDriverScheduler({
    root,
    actor: 'audit-scheduler',
    staleJobMs: 1,
    retryLimit: 1
  });

  const report = await generateGovernanceAuditReport({ root, actor: 'audit-test' });
  const body = JSON.parse(await readFile(report.report_path, 'utf8'));
  const finding = report.findings.find((item) => item.reason === 'lifecycle_recovery_needs_recovery');

  assert.equal(report.coverage.status, 'fail');
  assert.equal(report.coverage.lifecycle_recovery_count, 1);
  assert.equal(report.coverage.lifecycle_recovery_phase_count, 4);
  assert.equal(report.coverage.lifecycle_recovery_needs_recovery_count, 1);
  assert.equal(report.coverage.lifecycle_recovery_failed_phase_count, 1);
  assert.equal(report.lifecycle_recoveries.records[0].recommended_actions.includes('review_auto_driver_stale_failure'), true);
  assert.equal(body.lifecycle_recoveries.records[0].phases.some((phase) => phase.phase_id === 'auto_driver_queue' && phase.status === 'failed'), true);
  assert.equal(finding.severity, 'error');
  assert.equal(finding.refs.lifecycle_id, 'lc-governance-recovery');
  assert.deepEqual(finding.refs.phase_ids, ['auto_driver_queue']);
});

test('generateGovernanceAuditReport audits task scheduler and worker lease failures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-scheduler-audit-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-scheduler-audit-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['task-audit-gate'],
          tasks: [{ task_id: 'run-ci', capabilities: ['ci.run_check'] }]
        }
      ],
      gates: [
        {
          gate_id: 'task-audit-gate',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci audit', status: 'success' }]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.run_check', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.run_check', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'task scheduler audit validation'
  });
  await startRun({
    root,
    runId: 'run-task-audit-stale',
    request: 'task scheduler stale audit validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task scheduler stale audit validation',
      inputs: {
        'ci.run_check': {
          check: 'stale',
          command: process.execPath,
          args: ['-e', 'console.log("stale")']
        }
      },
      execution: { mode: 'automatic', auto_advance: true },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const staleJob = await enqueueTaskExecution({ root, runId: 'run-task-audit-stale', actor: 'audit-test' });
  const staleQueuePath = join(root, '.harness', 'runs', 'run-task-audit-stale', 'executions', 'tasks', 'queue', `${staleJob.job_id}.json`);
  await writeFile(
    staleQueuePath,
    `${JSON.stringify({
      ...staleJob,
      status: 'running',
      worker: 'lost-task-worker',
      attempt_count: 1,
      heartbeat_at: new Date(Date.now() - 60000).toISOString(),
      updated_at: new Date(Date.now() - 60000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await runTaskScheduler({
    root,
    actor: 'audit-task-scheduler',
    staleJobMs: 1,
    retryLimit: 1
  });

  await startRun({
    root,
    runId: 'run-task-audit-lease',
    request: 'task worker lease audit validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task worker lease audit validation',
      inputs: {
        'ci.run_check': {
          check: 'lease',
          command: process.execPath,
          args: ['-e', 'console.log("lease")']
        }
      },
      execution: { mode: 'automatic', auto_advance: true },
      trace: { provider: 'ccrt', required: false }
    }
  });
  await enqueueTaskExecution({ root, runId: 'run-task-audit-lease', taskId: 'run-ci', actor: 'audit-test' });
  const leaseDir = join(root, '.harness', 'runs', 'run-task-audit-lease', 'executions', 'tasks', 'leases');
  await mkdir(leaseDir, { recursive: true });
  await writeFile(
    join(leaseDir, 'tdl-conflict.json'),
    `${JSON.stringify({
      schema_version: 1,
      lease_id: 'tdl-conflict',
      run_id: 'run-task-audit-lease',
      stage_id: 'implementation',
      task_id: 'run-ci',
      status: 'active',
      job_id: 'manual-conflict',
      acquired_by: 'conflicting-worker',
      acquired_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await runTaskWorker({ root, runId: 'run-task-audit-lease', actor: 'audit-conflict-worker' });
  await enqueueTaskExecution({ root, runId: 'run-task-audit-lease', taskId: 'run-ci', actor: 'audit-test' });
  await writeFile(
    join(leaseDir, 'tdl-conflict.json'),
    `${JSON.stringify({
      schema_version: 1,
      lease_id: 'tdl-conflict',
      run_id: 'run-task-audit-lease',
      stage_id: 'implementation',
      task_id: 'run-ci',
      status: 'released',
      job_id: 'manual-conflict',
      acquired_by: 'conflicting-worker',
      acquired_at: new Date(Date.now() - 120000).toISOString(),
      expires_at: new Date(Date.now() - 60000).toISOString(),
      released_at: new Date().toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await writeFile(
    join(leaseDir, 'tdl-expired.json'),
    `${JSON.stringify({
      schema_version: 1,
      lease_id: 'tdl-expired',
      run_id: 'run-task-audit-lease',
      stage_id: 'implementation',
      task_id: 'run-ci',
      status: 'active',
      job_id: 'manual-expired',
      acquired_by: 'expired-worker',
      acquired_at: new Date(Date.now() - 120000).toISOString(),
      expires_at: new Date(Date.now() - 60000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await runTaskWorker({ root, runId: 'run-task-audit-lease', actor: 'audit-complete-worker' });
  await enqueueTaskExecution({ root, runId: 'run-task-audit-lease', taskId: 'run-ci', actor: 'audit-test' });
  await runTaskWorker({ root, runId: 'run-task-audit-lease', actor: 'audit-skip-worker' });

  const daemonDir = join(root, '.harness', 'scheduler', 'tasks', 'daemon');
  await mkdir(daemonDir, { recursive: true });
  await writeFile(
    join(daemonDir, 'latest.json'),
    `${JSON.stringify({
      schema_version: 1,
      daemon_id: 'tdd-audit-failed',
      status: 'failed',
      actor: 'audit-daemon',
      started_at: new Date(Date.now() - 1000).toISOString(),
      failed_at: new Date().toISOString(),
      error: 'task daemon crashed',
      tick_count: 1
    }, null, 2)}\n`,
    'utf8'
  );

  const report = await generateGovernanceAuditReport({ root, actor: 'audit-test' });
  const body = JSON.parse(await readFile(report.report_path, 'utf8'));
  const reasons = new Set(report.findings.map((finding) => finding.reason));
  const leaseRun = body.runs.find((run) => run.run_id === 'run-task-audit-lease');

  assert.equal(report.coverage.status, 'fail');
  assert.equal(report.coverage.task_scheduler_stale_failed_job_count, 1);
  assert.equal(report.coverage.task_scheduler_daemon_failed_count, 1);
  assert.equal(report.coverage.task_lease_conflict_count, 1);
  assert.equal(report.coverage.task_lease_expired_count, 1);
  assert.equal(report.coverage.task_duplicate_skip_count, 1);
  assert.equal(report.task_scheduler.daemon.status, 'failed');
  assert.equal(leaseRun.task_runtime.lease_conflict_count, 1);
  assert.equal(leaseRun.task_runtime.expired_lease_count, 1);
  assert.equal(leaseRun.task_runtime.duplicate_skip_count, 1);
  assert.equal(reasons.has('task_scheduler_stale_job_failed'), true);
  assert.equal(reasons.has('task_scheduler_daemon_failed'), true);
  assert.equal(reasons.has('task_worker_lease_conflict'), true);
  assert.equal(reasons.has('task_lease_expired'), true);
  assert.equal(reasons.has('task_duplicate_completed_skipped'), true);
});

test('compilePackage and createInstance write hash locked control files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-locks-'));
  await initWorkspace({ root });
  await mkdir(join(root, 'services', 'api'), { recursive: true });

  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'refactor-standard',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'refactor this project',
    environment: 'staging',
    instanceConfig: {
      repo_set: [{ repo_id: 'primary', root: '.', branch: 'feature/harness', role: 'primary' }],
      workspace: { root: '.', mode: 'worktree' },
      target_paths: ['services/api'],
      actors: [{ actor_id: 'codeagentcli', actor_type: 'agent', role: 'builder' }],
      approvers: [{ actor_id: 'architect', actor_type: 'human', role: 'owner' }],
      permissions: [{ capability: 'git.commit', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
      adapter_bindings: [{ adapter_id: 'git', kind: 'scm', trust_level: 'local', operations: ['commit'] }],
      secret_profile: { profile_id: 'ci-secrets', required: true, refs: ['GITHUB_TOKEN'] },
      policy_overrides: { rules: [{ capability: 'git.commit', effect: 'allow' }] },
      delivery_settings: { mode: 'review_branch', auto_advance: true }
    }
  });
  const instanceLock = JSON.parse(await readFile(instance.instanceLockPath, 'utf8'));

  assert.match(compiled.packageHash, /^[a-f0-9]{64}$/);
  assert.match(instance.instanceHash, /^[a-f0-9]{64}$/);
  assert.equal(existsSync(compiled.packageLockPath), true);
  assert.equal(existsSync(instance.instanceLockPath), true);
  assert.equal(instanceLock.environment, 'staging');
  assert.equal(instanceLock.repo_set[0].repo_id, 'primary');
  assert.equal(instanceLock.repo_set[0].branch, 'feature/harness');
  assert.deepEqual(instanceLock.target_paths, ['services/api']);
  assert.equal(instanceLock.permissions[0].capability, 'git.commit');
  assert.equal(instanceLock.adapter_bindings[0].adapter_id, 'git');
  assert.equal(instanceLock.secret_profile.profile_id, 'ci-secrets');
  assert.equal(instanceLock.delivery_settings.mode, 'review_branch');
  assert.equal(instanceLock.instance_hash, instance.instanceHash);
});

test('createInstance rejects workspace and target paths outside the harness root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-instance-paths-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'instance-paths',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });

  await assert.rejects(
    () =>
      createInstance({
        root,
        packageLockPath: compiled.packageLockPath,
        request: 'bad workspace',
        instanceConfig: { workspace: { root: '..' } }
      }),
    /Instance workspace path must stay within the harness root/
  );
  await assert.rejects(
    () =>
      createInstance({
        root,
        packageLockPath: compiled.packageLockPath,
        request: 'bad target',
        instanceConfig: { target_paths: ['../outside'] }
      }),
    /Instance target path must stay within the harness root/
  );
});

test('instance create CLI accepts structured instance config files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-instance-config-cli-'));
  await mkdir(join(root, 'src'), { recursive: true });
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'instance-config-cli',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  const configPath = join(root, 'instance.config.json');
  await writeFile(
    configPath,
    `${JSON.stringify(
      {
        repo_set: [{ repo_id: 'primary', root: '.', branch: 'main', role: 'primary' }],
        target_paths: ['src'],
        permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
        adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local', operations: ['execute'] }],
        secret_profile: { profile_id: 'none', required: false },
        delivery_settings: { mode: 'manual', auto_advance: false }
      },
      null,
      2
    )}\n`,
    'utf8'
  );

  const created = await runCli([
    'instance',
    'create',
    '--root',
    root,
    '--package-lock',
    compiled.packageLockPath,
    '--request',
    'configured instance',
    '--instance-config-file',
    configPath
  ]);
  const lock = JSON.parse(await readFile(created.instanceLockPath, 'utf8'));

  assert.equal(lock.request, 'configured instance');
  assert.deepEqual(lock.target_paths, ['src']);
  assert.equal(lock.permissions[0].enforceability, 'enforced');
  assert.equal(lock.adapter_bindings[0].operations[0], 'execute');
});

test('instance wizard creates a runnable instance from a template change workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-instance-wizard-'));
  await mkdir(join(root, 'src'), { recursive: true });
  const instantiated = await instantiateTemplate({
    root,
    templateId: 'frontend-feature-delivery',
    changeId: 'us-010-instance-wizard',
    packageId: 'instance-wizard-flow',
    version: '1.0.0',
    title: 'Instance Wizard Flow',
    intent: 'create instance from template change'
  });

  const wizard = await createInstanceWizard({
    root,
    changeId: instantiated.change_id,
    request: 'configured template instance',
    environment: 'dev',
    actor: 'architect',
    approver: 'lead',
    instanceConfig: {
      repo_set: [{ repo_id: 'primary', root: '.', branch: 'main', role: 'primary' }],
      target_paths: ['src'],
      permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
      adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local', operations: ['execute'] }],
      secret_profile: { profile_id: 'none', required: false },
      delivery_settings: { mode: 'manual', auto_advance: false }
    }
  });
  const lock = JSON.parse(await readFile(wizard.instanceLockPath, 'utf8'));
  const wizardRecord = JSON.parse(await readFile(wizard.wizardPath, 'utf8'));
  const changeWizard = JSON.parse(await readFile(wizard.changeWizardPath, 'utf8'));
  const run = await startRun({
    root,
    runId: 'run-instance-wizard',
    request: 'run wizard instance',
    instanceLockPath: wizard.instanceLockPath
  });

  assert.equal(wizard.status, 'instance_wizard_completed');
  assert.equal(lock.request, 'configured template instance');
  assert.equal(lock.environment, 'dev');
  assert.deepEqual(lock.target_paths, ['src']);
  assert.equal(lock.source_ref.change_id, 'us-010-instance-wizard');
  assert.equal(lock.source_ref.template_ref.template_id, 'frontend-feature-delivery');
  assert.equal(wizardRecord.instance_id, wizard.instanceId);
  assert.equal(changeWizard.instance_id, wizard.instanceId);
  assert.equal(run.runId, 'run-instance-wizard');
});

test('lifecycle orchestrator compiles publishes instantiates and starts a traceable run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-lifecycle-'));
  await mkdir(join(root, 'src'), { recursive: true });

  const lifecycle = await startLifecycleRun({
    root,
    lifecycleId: 'lc-full-chain',
    runId: 'run-full-chain',
    request: 'deliver full lifecycle',
    actor: 'architect',
    spec: {
      package_id: 'full-lifecycle-flow',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          title: 'Implementation',
          gates: ['tests'],
          capabilities: ['bash_command']
        }
      ],
      gates: [
        {
          gate_id: 'tests',
          required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'bash_command',
          adapter_id: 'codeagentcli',
          operation: 'execute',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    },
    instanceConfig: {
      repo_set: [{ repo_id: 'primary', root: '.', branch: 'main', role: 'primary' }],
      target_paths: ['src'],
      permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
      adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local', operations: ['execute'] }],
      secret_profile: { profile_id: 'none', required: false },
      delivery_settings: { mode: 'manual', auto_advance: false }
    }
  });

  const lifecycleRecord = JSON.parse(await readFile(join(root, '.harness', 'lifecycle', 'lc-full-chain', 'lifecycle.json'), 'utf8'));
  const latestLifecycle = JSON.parse(await readFile(join(root, '.harness', 'lifecycle', 'latest.json'), 'utf8'));
  const lifecycleRef = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-full-chain', 'lifecycle_ref.json'), 'utf8'));
  const lifecycleEventsPath = join(root, '.harness', 'lifecycle', 'lc-full-chain', 'events.jsonl');
  const lifecycleEvents = await readEvents(lifecycleEventsPath);
  const eventChain = await validateEventChain(lifecycleEventsPath);
  const run = await statusRun({ root, runId: 'run-full-chain' });

  assert.equal(lifecycle.lifecycle_id, 'lc-full-chain');
  assert.equal(lifecycle.status, 'running');
  assert.equal(lifecycle.package.package_id, 'full-lifecycle-flow');
  assert.equal(lifecycle.package.published, true);
  assert.equal(lifecycle.package.channel, 'latest');
  assert.equal(lifecycle.instance.instance_id, lifecycleRecord.instance.instance_id);
  assert.equal(lifecycle.run.run_id, 'run-full-chain');
  assert.equal(lifecycleRecord.request, 'deliver full lifecycle');
  assert.equal(latestLifecycle.lifecycle_id, 'lc-full-chain');
  assert.equal(lifecycleRef.lifecycle_id, 'lc-full-chain');
  assert.deepEqual(lifecycleEvents.map((event) => event.type), [
    'lifecycle.started',
    'lifecycle.package_compiled',
    'lifecycle.package_published',
    'lifecycle.instance_created',
    'lifecycle.run_started'
  ]);
  assert.equal(eventChain.ok, true);
  assert.equal(run.run_id, 'run-full-chain');
  assert.equal(run.status, 'running');
  assert.equal(existsSync(lifecycle.package.package_lock_path), true);
  assert.equal(existsSync(lifecycle.package.registry_record_path), true);
  assert.equal(existsSync(lifecycle.instance.instance_lock_path), true);
});

test('recoverLifecycleRun plans and executes recommended recovery actions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-lifecycle-recover-'));
  const lifecycle = await startLifecycleRun({
    root,
    lifecycleId: 'lc-recover-actions',
    runId: 'run-lifecycle-recover',
    request: 'recover lifecycle actions',
    actor: 'lifecycle-test'
  });
  const job = await enqueueRunAutoDriver({
    root,
    runId: 'run-lifecycle-recover',
    actor: 'lifecycle-test'
  });
  const queuePath = join(root, '.harness', 'runs', 'run-lifecycle-recover', 'executions', 'auto', 'queue', `${job.job_id}.json`);
  await writeFile(
    queuePath,
    `${JSON.stringify({
      ...job,
      status: 'running',
      worker: 'lost-worker',
      attempt_count: 1,
      heartbeat_at: new Date(Date.now() - 60000).toISOString(),
      updated_at: new Date(Date.now() - 60000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await runAutoDriverScheduler({
    root,
    actor: 'lifecycle-scheduler',
    staleJobMs: 1,
    retryLimit: 1
  });

  const planned = await recoverLifecycleRun({
    root,
    lifecycleId: 'lc-recover-actions',
    actor: 'lifecycle-test'
  });
  const executed = await recoverLifecycleRun({
    root,
    lifecycleId: 'lc-recover-actions',
    actor: 'lifecycle-test',
    execute: true
  });
  const latestRecovery = JSON.parse(
    await readFile(join(root, '.harness', 'lifecycle', 'lc-recover-actions', 'recovery', 'latest.json'), 'utf8')
  );
  const lifecycleRecord = JSON.parse(
    await readFile(join(root, '.harness', 'lifecycle', 'lc-recover-actions', 'lifecycle.json'), 'utf8')
  );
  const lifecycleEvents = await readEvents(join(root, '.harness', 'lifecycle', 'lc-recover-actions', 'events.jsonl'));

  assert.equal(lifecycle.lifecycle_id, 'lc-recover-actions');
  assert.equal(planned.status, 'planned');
  assert.equal(planned.actions.every((action) => action.status === 'planned'), true);
  assert.equal(executed.status, 'completed');
  assert.equal(executed.actions.some((action) => action.action === 'review_auto_driver_stale_failure'), true);
  assert.equal(latestRecovery.recovery_id, executed.recovery_id);
  assert.equal(lifecycleRecord.latest_recovery.recovery_id, executed.recovery_id);
  assert.equal(lifecycleEvents.some((event) => event.type === 'lifecycle.recovery_started'), true);
  assert.equal(lifecycleEvents.some((event) => event.type === 'lifecycle.recovery_action_completed'), true);
  assert.equal(lifecycleEvents.some((event) => event.type === 'lifecycle.recovery_completed'), true);
});

test('template instantiation resolves versioned parameters into package specs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-template-parameters-'));
  const customSpec = {
    package_id: 'parameterized-flow',
    version: '0.1.0',
    entry_stage: 'implementation',
    stages: [
      {
        stage_id: 'implementation',
        title: 'Implementation',
        gates: ['tests'],
        capabilities: ['bash_command']
      }
    ],
    gates: [
      {
        gate_id: 'tests',
        required_evidence: [{ kind: 'command_result', subject: '{{test_command}}' }]
      }
    ],
    capability_bindings: [
      { capability_id: 'bash_command', adapter_id: 'codeagentcli', operation: 'execute', enforceability: 'enforced' }
    ],
    policy: {
      rules: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }]
    },
    trace: { provider: '{{trace_provider}}', required: '{{trace_required}}' }
  };
  await createTemplate({
    root,
    templateId: 'parameterized-template',
    templateVersion: '2.1.0',
    name: 'Parameterized Template',
    description: 'parameterized delivery template',
    category: 'delivery',
    tags: ['parameters'],
    parameterSchema: {
      schema_version: 1,
      fields: [
        { name: 'test_command', type: 'string', required: true, default: 'npm test' },
        { name: 'trace_provider', type: 'string', required: false, default: 'manual' },
        { name: 'trace_required', type: 'boolean', required: false, default: false }
      ]
    },
    parameterDefaults: {
      test_command: 'npm test',
      trace_provider: 'manual',
      trace_required: false
    },
    spec: customSpec
  });

  const instantiated = await instantiateTemplate({
    root,
    templateId: 'parameterized-template',
    changeId: 'us-011-template-parameters',
    packageId: 'parameterized-package',
    version: '1.0.0',
    parameters: {
      test_command: 'pnpm test',
      trace_provider: 'ccrt',
      trace_required: true
    }
  });
  const spec = JSON.parse(await readFile(join(root, '.harness', 'changes', instantiated.change_id, 'package.spec.json'), 'utf8'));
  const instantiation = JSON.parse(await readFile(join(root, '.harness', 'changes', instantiated.change_id, 'template.instantiation.json'), 'utf8'));

  assert.equal(spec.package_id, 'parameterized-package');
  assert.equal(spec.gates[0].required_evidence[0].subject, 'pnpm test');
  assert.equal(spec.trace.provider, 'ccrt');
  assert.equal(spec.trace.required, true);
  assert.equal(spec.metadata.template_version, '2.1.0');
  assert.match(spec.metadata.template_parameters_hash, /^[a-f0-9]{64}$/);
  assert.equal(instantiation.template_ref.template_version, '2.1.0');
  assert.equal(instantiation.parameters.values.test_command, 'pnpm test');
  assert.equal(instantiation.parameters.values.trace_required, true);
  assert.equal(instantiated.parameter_hash, instantiation.parameters.parameter_hash);
});

test('template registry publishes resolves and instantiates channel versions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-template-registry-'));
  const spec = {
    package_id: 'registry-template-flow',
    version: '1.0.0',
    entry_stage: 'implementation',
    stages: [{ stage_id: 'implementation', gates: ['tests'], capabilities: ['bash_command'] }],
    gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: '{{test_command}}' }] }],
    capability_bindings: [
      { capability_id: 'bash_command', adapter_id: 'codeagentcli', operation: 'execute', enforceability: 'enforced' }
    ],
    policy: {
      rules: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }]
    }
  };
  await createTemplate({
    root,
    templateId: 'registry-template',
    templateVersion: '1.2.0',
    name: 'Registry Template',
    parameterSchema: {
      schema_version: 1,
      fields: [{ name: 'test_command', type: 'string', required: true, default: 'npm test' }]
    },
    spec
  });
  const published = await publishTemplate({
    root,
    templateId: 'registry-template',
    channel: 'latest',
    source: 'test',
    actor: 'architect'
  });
  const resolved = await resolveTemplate({
    root,
    templateId: 'registry-template',
    version: 'latest'
  });
  const instantiated = await instantiateTemplate({
    root,
    templateId: 'registry-template',
    templateVersion: 'latest',
    changeId: 'us-012-template-registry',
    packageId: 'registry-template-package',
    parameters: { test_command: 'npm run verify' }
  });
  const specJson = JSON.parse(await readFile(join(root, '.harness', 'changes', instantiated.change_id, 'package.spec.json'), 'utf8'));
  const change = JSON.parse(await readFile(join(root, '.harness', 'changes', instantiated.change_id, 'change.json'), 'utf8'));
  const record = JSON.parse(await readFile(published.registry_record_path, 'utf8'));

  assert.equal(published.status, 'template_published');
  assert.equal(published.template_version, '1.2.0');
  assert.equal(resolved.source, 'registry');
  assert.equal(resolved.requested_version, 'latest');
  assert.equal(resolved.resolved_version, '1.2.0');
  assert.equal(resolved.channel, 'latest');
  assert.equal(record.signature.status, 'signed');
  assert.equal(specJson.gates[0].required_evidence[0].subject, 'npm run verify');
  assert.equal(specJson.metadata.template_version, '1.2.0');
  assert.equal(change.template_ref.source, 'registry');
  assert.equal(change.template_ref.requested_version, 'latest');
  assert.equal(change.template_ref.resolved_version, '1.2.0');
  assert.equal(change.template_ref.channel, 'latest');
});

test('template registry governs promote rollback deprecate and channel history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-template-governance-'));
  const baseSpec = {
    package_id: 'governed-template-flow',
    version: '1.0.0',
    entry_stage: 'implementation',
    stages: [{ stage_id: 'implementation', gates: ['tests'], capabilities: ['bash_command'] }],
    gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
    capability_bindings: [
      { capability_id: 'bash_command', adapter_id: 'codeagentcli', operation: 'execute', enforceability: 'enforced' }
    ],
    policy: {
      rules: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }]
    }
  };
  await createTemplate({
    root,
    templateId: 'governed-template',
    templateVersion: '1.0.0',
    name: 'Governed Template',
    spec: baseSpec
  });
  await publishTemplate({
    root,
    templateId: 'governed-template',
    channel: 'latest',
    source: 'test',
    actor: 'architect'
  });
  await createTemplate({
    root,
    templateId: 'governed-template',
    templateVersion: '2.0.0',
    name: 'Governed Template',
    spec: {
      ...baseSpec,
      version: '2.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm run verify' }] }]
    }
  });
  await publishTemplate({
    root,
    templateId: 'governed-template',
    channel: 'candidate',
    source: 'test',
    actor: 'architect'
  });
  const promoted = await promoteTemplate({
    root,
    templateId: 'governed-template',
    version: '2.0.0',
    fromChannel: 'candidate',
    toChannel: 'stable',
    reason: 'validated in template center',
    actor: 'architect'
  });
  const stable = await resolveTemplate({
    root,
    templateId: 'governed-template',
    version: 'stable'
  });
  const rolledBack = await rollbackTemplate({
    root,
    templateId: 'governed-template',
    version: '1.0.0',
    channel: 'stable',
    reason: 'restore proven template',
    actor: 'architect'
  });
  const stableChannel = JSON.parse(await readFile(
    join(root, '.harness', 'registry', 'templates', 'governed-template', 'channels', 'stable.json'),
    'utf8'
  ));
  const deprecated = await deprecateTemplate({
    root,
    templateId: 'governed-template',
    version: '1.0.0',
    reason: 'superseded by policy coverage',
    actor: 'architect'
  });
  const allowedDeprecated = await resolveTemplate({
    root,
    templateId: 'governed-template',
    version: 'stable',
    allowDeprecated: true
  });
  const registryEvents = await readEvents(join(root, '.harness', 'registry', 'events.jsonl'));

  assert.equal(promoted.status, 'promoted');
  assert.equal(promoted.from_channel, 'candidate');
  assert.equal(promoted.to_channel, 'stable');
  assert.equal(stable.resolved_version, '2.0.0');
  assert.equal(rolledBack.status, 'rolled_back');
  assert.equal(rolledBack.previous_version, '2.0.0');
  assert.equal(stableChannel.template_version, '1.0.0');
  assert.equal(stableChannel.previous_version, '2.0.0');
  assert.equal(stableChannel.history.length, 2);
  assert.equal(deprecated.status, 'deprecated');
  assert.equal(allowedDeprecated.status, 'deprecated');
  assert.equal(allowedDeprecated.resolved_version, '1.0.0');
  assert.equal(registryEvents.some((event) => event.type === 'template.promoted'), true);
  assert.equal(registryEvents.some((event) => event.type === 'template.rolled_back'), true);
  assert.equal(registryEvents.some((event) => event.type === 'template.deprecated'), true);
  await assert.rejects(
    () => resolveTemplate({ root, templateId: 'governed-template', version: 'stable' }),
    /Template version is deprecated/
  );
  await assert.rejects(
    () => rollbackTemplate({ root, templateId: 'governed-template', version: '1.0.0', channel: 'latest' }),
    /Cannot rollback channel to deprecated template version/
  );
});

test('startRun writes events, checkpoint and readable status projection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-run-'));
  await initWorkspace({ root });

  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'self loop validation'
  });
  const status = await statusRun({ root, runId: 'run-fixed' });

  assert.equal(run.runId, 'run-fixed');
  assert.equal(status.status, 'running');
  assert.equal(status.current_stage, 'implementation');
  assert.equal(status.event_count, 3);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'events.jsonl')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'checkpoints')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'config.yaml')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'reports')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'artifacts')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'task-graph.json')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'next-action.json')), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-fixed', 'logs', 'runtime.log')), true);
  const taskGraph = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-fixed', 'task-graph.json'), 'utf8'));
  const nextAction = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-fixed', 'next-action.json'), 'utf8'));
  assert.equal(taskGraph.stages[0].tasks[0].task_id, 'implementation-capability-1');
  assert.equal(nextAction.next_action.type, 'execute_task');
});

test('startRun captures RunRequest inputs execution and trace as run facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-run-request-'));
  await initWorkspace({ root });

  const run = await startRun({
    root,
    runId: 'run-request-facts',
    request: 'run request fact validation',
    runRequest: {
      request: 'run request fact validation',
      spec_ref: { package_id: 'refactor-standard', version: '1.0.0' },
      instance_ref: 'project-main',
      inputs: {
        request: 'run request fact validation',
        'ci.run_check': { check: 'unit' }
      },
      execution: {
        mode: 'supervised',
        auto_advance: true,
        require_approval_on_risky_action: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const facts = JSON.parse(await readFile(join(run.runDir, 'run.request.json'), 'utf8'));
  const runRecord = JSON.parse(await readFile(join(run.runDir, 'run.json'), 'utf8'));
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const captured = events.find((event) => event.type === 'run.request.captured');

  assert.match(facts.run_request_hash, /^[a-f0-9]{64}$/);
  assert.equal(runRecord.run_request_hash, facts.run_request_hash);
  assert.deepEqual(facts.inputs['ci.run_check'], { check: 'unit' });
  assert.equal(facts.execution.mode, 'supervised');
  assert.equal(facts.trace.provider, 'ccrt');
  assert.equal(captured.result.run_request_hash, facts.run_request_hash);
  assert.deepEqual(captured.result.input_keys, ['ci.run_check', 'request']);
  assert.equal(captured.result.execution_mode, 'supervised');
  assert.equal(captured.result.trace_provider, 'ccrt');
});

test('statusRun resolves latest run pointer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-latest-'));
  await initWorkspace({ root });
  await startRun({
    root,
    runId: 'run-latest',
    request: 'latest pointer validation'
  });

  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(status.run_id, 'run-latest');
  assert.equal(status.status, 'running');
});

test('validateRunById blocks missing required evidence and recoverRun writes a plan', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-validate-'));
  await initWorkspace({ root });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'self loop validation'
  });

  const report = await validateRunById({ root, runId: 'run-fixed' });
  const status = await statusRun({ root, runId: 'run-fixed' });
  const recovery = await recoverRun({ root, runId: 'run-fixed' });
  const planText = await readFile(recovery.recoveryPlanPath, 'utf8');

  assert.equal(report.status, 'fail');
  assert.equal(report.failures[0].reason, 'missing_required_evidence');
  assert.equal(status.status, 'blocked');
  assert.equal(status.blocked_reason, 'missing_required_evidence');
  assert.equal(recovery.plan.failure_code, 'missing_required_evidence');
  assert.equal(recovery.plan.next_actions.includes('replay_checkpoint_state'), true);
  assert.equal(recovery.plan.checkpoint_replay.candidates.length, 1);
  assert.equal(recovery.plan.checkpoint_replay.candidates[0].status, 'verified');
  assert.match(planText, /validation_after_recovery/);
});

test('run recover --execute reruns validation after evidence is supplied and records recovery facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-recovery-execute-'));
  await initWorkspace({ root });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'recovery execution validation'
  });
  await validateRunById({ root, runId: 'latest' });
  await recoverRun({ root, runId: 'latest' });
  await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'recovered tests pass'
  });

  const execution = await runCli([
    'run',
    'recover',
    '--root',
    root,
    '--run-id',
    'latest',
    '--execute'
  ]);
  const status = await statusRun({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(execution.status, 'recovered');
  assert.equal(execution.validation.status, 'pass');
  assert.equal(status.status, 'validated');
  assert.equal(events.some((event) => event.type === 'recovery.started'), true);
  assert.equal(events.some((event) => event.type === 'recovery.checkpoint_replayed'), true);
  assert.equal(events.some((event) => event.type === 'recovery.executed'), true);
  assert.equal(events.some((event) => event.type === 'run.recovered'), true);
  assert.equal(existsSync(join(run.runDir, 'recovery', 'executions', `${execution.execution_id}.json`)), true);
});

test('recordCommandEvidence lets required command gate validate successfully', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-evidence-'));
  await initWorkspace({ root });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'self loop validation'
  });

  const evidence = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: '22 tests pass'
  });
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(evidence.record.kind, 'command_result');
  assert.equal(evidence.record.subject, 'npm test');
  assert.equal(report.status, 'pass');
});

test('recordAdapterInvocation records governed adapter result evidence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-adapter-invocation-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'adapter-invocation-flow',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['git-commit'],
          capabilities: ['git.commit']
        }
      ],
      gates: [
        {
          gate_id: 'git-commit',
          required_evidence: [{ kind: 'adapter_result', subject: 'git commit' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'git.commit',
          adapter_id: 'git',
          operation: 'commit',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'git.commit',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'adapter invocation validation'
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'adapter invocation validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const evidence = await recordAdapterInvocation({
    root,
    runId: 'latest',
    adapterId: 'git',
    operation: 'commit',
    capability: 'git.commit',
    subject: 'git commit',
    status: 'success',
    output: { commit_sha: 'abc123' }
  });
  const report = await validateRunById({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const requested = events.find((event) => event.type === 'adapter.invocation.requested');
  const completed = events.find((event) => event.type === 'adapter.invocation.completed');

  assert.equal(evidence.record.kind, 'adapter_result');
  assert.equal(evidence.record.source, 'git');
  assert.equal(evidence.record.validation_status, 'valid');
  assert.equal(evidence.record.payload.adapter_id, 'git');
  assert.equal(evidence.record.payload.operation, 'commit');
  assert.match(evidence.record.payload.correlation.correlation_id, /^corr-[a-f0-9]{16}$/);
  assert.equal(evidence.record.payload.correlation.adapter_id, 'git');
  assert.equal(evidence.record.payload.correlation.operation, 'commit');
  assert.equal(evidence.record.payload.normalized_result.kind, 'git_commit');
  assert.equal(evidence.record.payload.normalized_result.refs[0].kind, 'commit_sha');
  assert.equal(evidence.record.payload.normalized_result.refs[0].value, 'abc123');
  assert.match(evidence.record.payload.output_hash, /^[a-f0-9]{64}$/);
  assert.equal('output' in evidence.record.payload, false);
  assert.equal(evidence.record.gate_refs[0], 'git-commit');
  assert.equal(requested.result.correlation.correlation_id, evidence.record.payload.correlation.correlation_id);
  assert.equal(completed.result.correlation.correlation_id, evidence.record.payload.correlation.correlation_id);
  assert.equal(requested.result.policy_decision_id, completed.result.policy_decision_id);
  assert.equal(completed.result.invocation_id, evidence.invocation.invocation_id);
  assert.equal(report.status, 'pass');
});

test('recordAdapterInvocation blocks operations denied by package policy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-adapter-policy-deny-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'adapter-deny-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: [],
          capabilities: ['git.commit']
        }
      ],
      capability_bindings: [
        {
          capability_id: 'git.commit',
          adapter_id: 'git',
          operation: 'commit',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'git.commit',
            resource_scope: 'repo',
            effect: 'deny',
            enforceability: 'enforced',
            reason: 'commit_not_allowed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'adapter deny validation'
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'adapter deny validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await recordAdapterInvocation({
    root,
    runId: 'latest',
    adapterId: 'git',
    operation: 'commit',
    capability: 'git.commit',
    subject: 'git commit',
    status: 'success'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.status, 'blocked');
  assert.equal(result.policy.effect, 'deny');
  assert.equal(events.some((event) => event.type === 'adapter.invocation.completed'), false);
  assert.equal(events.some((event) => event.type === 'evidence.created'), false);
  assert.equal(events.some((event) => event.type === 'action.blocked'), true);
});

test('recordAdapterInvocation writes violation evidence when adapter is outside instance bindings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-instance-adapter-policy-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'instance-adapter-policy-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: [],
          capabilities: ['git.commit']
        }
      ],
      capability_bindings: [
        {
          capability_id: 'git.commit',
          adapter_id: 'git',
          operation: 'commit',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'git.commit',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'instance adapter policy validation',
    instanceConfig: {
      permissions: [{ capability: 'git.commit', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
      adapter_bindings: [{ adapter_id: 'ci', kind: 'ci', trust_level: 'local', operations: ['run_check'] }]
    }
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'instance adapter policy validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await recordAdapterInvocation({
    root,
    runId: 'latest',
    adapterId: 'git',
    operation: 'commit',
    capability: 'git.commit',
    subject: 'git commit',
    status: 'success'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.status, 'blocked');
  assert.equal(result.reason, 'instance_policy_violation');
  assert.equal(result.record.kind, 'policy_violation');
  assert.equal(result.record.payload.boundary.violations[0].reason, 'instance_adapter_not_bound');
  assert.equal(events.some((event) => event.type === 'adapter.invocation.completed'), false);
  assert.equal(events.some((event) => event.type === 'evidence.created' && event.result.kind === 'policy_violation'), true);
});

test('adapter invoke CLI records adapter result evidence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-adapter-cli-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'adapter-cli-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'adapter cli validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'adapter cli validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'ci',
    '--operation',
    'run_check',
    '--capability',
    'ci.run_check',
    '--subject',
    'ci check',
    '--status',
    'success',
    '--output-json',
    '{"check":"unit","conclusion":"success"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.record.kind, 'adapter_result');
  assert.equal(result.record.payload.normalized_result.kind, 'ci_check');
  assert.equal(result.record.payload.normalized_result.summary, 'unit');
  assert.equal(result.record.payload.normalized_result.status, 'success');
  assert.equal(result.record.payload.normalized_result.refs[0].kind, 'ci_conclusion');
  assert.equal(result.record.payload.normalized_result.refs[0].value, 'success');
  assert.equal(report.status, 'pass');
});

test('adapter invoke CLI can execute a local ci run_check adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-ci-adapter-exec-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'ci-adapter-execute-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'ci adapter execution validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'ci adapter execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'ci',
    '--operation',
    'run_check',
    '--capability',
    'ci.run_check',
    '--subject',
    'ci check',
    '--execute-adapter',
    '--input-json',
    '{"check":"unit","command":"node","args":["-e","console.log(\\\"ci-ok\\\")"]}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'ci_check');
  assert.equal(result.record.payload.normalized_result.summary, 'unit');
  assert.equal(result.record.payload.normalized_result.refs[0].value, 'success');
  assert.equal(Number.isFinite(result.record.payload.normalized_result.metrics.duration_ms), true);
  assert.equal(result.record.payload.output_hash.length, 64);
  assert.equal(report.status, 'pass');
});

test('adapter invoke CLI can execute a codeagentcli runtime host adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-codeagentcli-adapter-exec-'));
  const wrapperPath = join(root, 'fake-codeagentcli.mjs');
  await writeFile(
    wrapperPath,
    [
      'const args = process.argv.slice(2);',
      'console.log(JSON.stringify({',
      '  adapter: "codeagentcli",',
      '  args,',
      '  hookBridgeDisabled: process.env.HARNESS_HOOK_BRIDGE_DISABLED ?? null,',
      '  ccrtCorrelationId: process.env.CCRT_CORRELATION_ID ?? null,',
      '  harnessTraceCorrelationId: process.env.HARNESS_TRACE_CORRELATION_ID ?? null,',
      '  harnessTraceProvider: process.env.HARNESS_TRACE_PROVIDER ?? null,',
      '  ccrtSessionId: process.env.CCRT_SESSION_ID ?? null,',
      '  harnessTraceMetadata: JSON.parse(process.env.HARNESS_TRACE_METADATA_JSON ?? "{}")',
      '}));'
    ].join('\n'),
    'utf8'
  );
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'codeagentcli-adapter-execute-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['runtime-host'],
          capabilities: ['codeagentcli.execute']
        }
      ],
      gates: [
        {
          gate_id: 'runtime-host',
          required_evidence: [{ kind: 'adapter_result', subject: 'codeagentcli execute' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'codeagentcli.execute',
          adapter_id: 'codeagentcli',
          operation: 'execute',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'codeagentcli.execute',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'codeagentcli adapter execution validation',
    instanceConfig: {
      permissions: [
        {
          capability: 'codeagentcli.execute',
          resource_scope: 'repo',
          effect: 'allow',
          enforceability: 'enforced'
        }
      ],
      adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', operations: ['execute'] }]
    }
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'codeagentcli adapter execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'codeagentcli',
    '--operation',
    'execute',
    '--capability',
    'codeagentcli.execute',
    '--subject',
    'codeagentcli execute',
    '--execute-adapter',
    '--input-json',
    JSON.stringify({
      command: process.execPath,
      args: [wrapperPath],
      plugin_dir: root,
      prompt: '/harness-next:harness run start --root . --request "adapter smoke"',
      output_format: 'json',
      trace_provider: 'ccrt',
      ccrt_session_id: 'session-codeagentcli-adapter',
      timeout_ms: 10000
    })
  ]);
  const report = await validateRunById({ root, runId: 'latest' });
  const hostOutput = JSON.parse(result.invocation.output.stdout);
  const hostArgs = hostOutput.args;

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'codeagentcli_execute');
  assert.equal(result.record.payload.normalized_result.summary, 'codeagentcli success');
  assert.equal(result.record.payload.normalized_result.refs.some((ref) => ref.kind === 'prompt_hash'), true);
  assert.equal(result.record.payload.normalized_result.refs.some((ref) => ref.kind === 'plugin_dir_hash'), true);
  assert.equal(result.record.payload.normalized_result.refs.some((ref) => ref.kind === 'trace_correlation_id'), true);
  assert.equal(result.record.payload.normalized_result.refs.some((ref) => ref.kind === 'ccrt_session_id' && ref.value === 'session-codeagentcli-adapter'), true);
  assert.equal(result.record.payload.normalized_result.metrics.exit_code, 0);
  assert.equal(result.invocation.output.trace_correlation.correlation_id, result.record.payload.correlation.correlation_id);
  assert.equal(result.invocation.output.trace_correlation.session_id, 'session-codeagentcli-adapter');
  assert.equal(hostArgs.includes('--plugin-dir'), true);
  assert.equal(hostArgs.includes('-p'), true);
  assert.equal(hostArgs.includes('--output-format'), true);
  assert.equal(hostArgs.includes('/harness-next:harness run start --root . --request "adapter smoke"'), true);
  assert.equal(hostOutput.hookBridgeDisabled, '1');
  assert.equal(hostOutput.ccrtCorrelationId, result.record.payload.correlation.correlation_id);
  assert.equal(hostOutput.harnessTraceCorrelationId, result.record.payload.correlation.correlation_id);
  assert.equal(hostOutput.harnessTraceProvider, 'ccrt');
  assert.equal(hostOutput.ccrtSessionId, 'session-codeagentcli-adapter');
  assert.equal(hostOutput.harnessTraceMetadata.correlation_id, result.record.payload.correlation.correlation_id);
  const tracePath = join(root, 'codeagentcli-ccrt-trace.jsonl');
  await writeFile(
    tracePath,
    `${JSON.stringify({
      id: 'codeagentcli-query-1',
      session_id: hostOutput.ccrtSessionId,
      agent: 'codeagentcli',
      protocol: 'anthropic',
      timestamp: 1781315080000,
      request_method: 'POST',
      request_path: '/v1/messages',
      request_body: JSON.stringify({
        model: 'claude-sonnet-4',
        tools: [{ name: 'Bash' }],
        correlation_id: hostOutput.ccrtCorrelationId,
        prompt_hash: result.invocation.output.prompt_hash
      }),
      response_status: 200,
      response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 11, output_tokens: 5 } }),
      duration_ms: 120,
      model: 'claude-sonnet-4',
      tokens_input: 11,
      tokens_output: 5,
      correlation_id: hostOutput.ccrtCorrelationId,
      adapter_id: 'codeagentcli',
      operation: 'execute',
      capability: 'codeagentcli.execute',
      subject: 'codeagentcli execute'
    })}\n`,
    'utf8'
  );
  const imported = await runCli([
    'trace',
    'import',
    '--root',
    root,
    '--run-id',
    'latest',
    '--provider',
    'ccrt',
    '--path',
    tracePath,
    '--label',
    'CodeAgentCLI ccrt query correlation'
  ]);
  const traceBundle = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-fixed', 'traces', `${imported.trace_id}.json`), 'utf8'));
  assert.equal(traceBundle.records[0].source_id, 'codeagentcli-query-1');
  assert.equal(traceBundle.records[0].session_id, 'session-codeagentcli-adapter');
  assert.equal(traceBundle.records[0].correlation.correlation_id, result.record.payload.correlation.correlation_id);
  assert.equal(traceBundle.records[0].correlation.adapter_id, 'codeagentcli');
  assert.equal(report.status, 'pass');
});

test('codeagentcli runtime host failures produce invalid evidence and recovery plans', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-codeagentcli-failure-'));
  const wrapperPath = join(root, 'failing-codeagentcli.mjs');
  await writeFile(
    wrapperPath,
    [
      'console.error("simulated model failure");',
      'process.exit(42);'
    ].join('\n'),
    'utf8'
  );
  await createCodeAgentCliExecutionRun({ root, runId: 'run-codeagentcli-failure' });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'codeagentcli',
    '--operation',
    'execute',
    '--capability',
    'codeagentcli.execute',
    '--subject',
    'codeagentcli execute',
    '--execute-adapter',
    '--input-json',
    JSON.stringify({
      command: process.execPath,
      args: [wrapperPath],
      plugin_dir: root,
      prompt: '/harness-next:harness run status --root . --run-id latest',
      output_format: 'json',
      timeout_ms: 10000
    })
  ]);
  const report = await validateRunById({ root, runId: 'latest' });
  const recovery = await recoverRun({ root, runId: 'latest' });

  assert.equal(result.status, 'invalid');
  assert.equal(result.invocation.status, 'failed');
  assert.equal(result.invocation.output.conclusion, 'failed');
  assert.equal(result.record.validation_status, 'invalid');
  assert.equal(result.record.payload.normalized_result.status, 'failed');
  assert.equal(result.record.payload.normalized_result.refs.some((ref) => ref.kind === 'error_code' && ref.value === '42'), true);
  assert.equal(result.record.payload.normalized_result.diagnostics.some((item) => /codeagentcli failed/.test(item.message)), true);
  assert.equal(report.status, 'fail');
  assert.equal(report.failures.some((failure) => failure.reason === 'missing_required_evidence'), true);
  assert.equal(recovery.plan.failure_code, 'missing_required_evidence');
  assert.equal(recovery.plan.next_actions.includes('collect_required_evidence'), true);
});

test('codeagentcli runtime host timeouts produce timeout diagnostics and blocked validation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-codeagentcli-timeout-'));
  const wrapperPath = join(root, 'slow-codeagentcli.mjs');
  await writeFile(
    wrapperPath,
    'setTimeout(() => {}, 5000);\n',
    'utf8'
  );
  await createCodeAgentCliExecutionRun({ root, runId: 'run-codeagentcli-timeout' });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'codeagentcli',
    '--operation',
    'execute',
    '--capability',
    'codeagentcli.execute',
    '--subject',
    'codeagentcli execute',
    '--execute-adapter',
    '--input-json',
    JSON.stringify({
      command: process.execPath,
      args: [wrapperPath],
      plugin_dir: root,
      prompt: '/harness-next:harness run status --root . --run-id latest',
      output_format: 'json',
      timeout_ms: 50
    })
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'invalid');
  assert.equal(result.invocation.status, 'failed');
  assert.equal(result.invocation.output.conclusion, 'timeout');
  assert.equal(result.invocation.output.timed_out, true);
  assert.equal(result.record.validation_status, 'invalid');
  assert.equal(result.record.payload.normalized_result.summary, 'codeagentcli timeout');
  assert.equal(result.record.payload.normalized_result.refs.some((ref) => ref.kind === 'timeout' && ref.value === '50'), true);
  assert.equal(result.record.payload.normalized_result.diagnostics.some((item) => /codeagentcli timeout/.test(item.message)), true);
  assert.equal(report.status, 'fail');
});

test('executeCurrentStage runs stage capabilities, validates gates, and advances the run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-stage-executor-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'stage-executor-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'stage executor validation'
  });
  await startRun({
    root,
    runId: 'run-stage-executor',
    request: 'stage executor validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const execution = await executeCurrentStage({
    root,
    runId: 'run-stage-executor',
    inputs: {
      'ci.run_check': {
        check: 'unit',
        command: process.execPath,
        args: ['-e', 'console.log("stage-ok")']
      }
    }
  });
  const state = await statusRun({ root, runId: 'run-stage-executor' });
  const events = await readEvents(join(root, '.harness', 'runs', 'run-stage-executor', 'events.jsonl'));
  const evidence = await listEvidence({ root, runId: 'run-stage-executor' });
  const hookEvidence = evidence.filter((record) => record.kind === 'hook_gateway');
  const hookSlots = hookEvidence.map((record) => record.subject);

  assert.equal(execution.status, 'completed');
  assert.equal(execution.validation.status, 'pass');
  assert.equal(execution.advance.status, 'completed');
  assert.equal(execution.capabilities[0].subject, 'ci check');
  assert.equal(execution.capabilities[0].status, 'valid');
  assert.deepEqual(execution.hooks.map((hook) => hook.internal_slot), [
    'before_stage',
    'before_capability',
    'after_capability',
    'after_stage'
  ]);
  assert.equal(execution.hooks.every((hook) => hook.status === 'observed'), true);
  assert.equal(hookSlots.includes('before_stage'), true);
  assert.equal(hookSlots.includes('before_capability'), true);
  assert.equal(hookSlots.includes('after_capability'), true);
  assert.equal(hookSlots.includes('after_stage'), true);
  assert.equal(existsSync(join(root, '.harness', 'runs', 'run-stage-executor', 'executions', 'stages', `${execution.execution_id}.json`)), true);
  assert.equal(state.status, 'completed');
  assert.equal(events.some((event) => event.type === 'stage.execution.started'), true);
  assert.equal(events.some((event) => event.type === 'stage.execution.completed'), true);
});

test('executeCurrentStage executes explicit task DAG projections and task checkpoints', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-dag-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-dag-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['task-dag-gate'],
          tasks: [
            { task_id: 'prepare', title: 'Prepare', capabilities: ['ci.prepare'] },
            { task_id: 'verify', title: 'Verify', previous_tasks: ['prepare'], capabilities: ['ci.verify'] }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'task-dag-gate',
          required_evidence: [
            { kind: 'adapter_result', subject: 'ci.prepare' },
            { kind: 'adapter_result', subject: 'ci.verify' }
          ]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.prepare', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.verify', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.prepare', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.verify', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'explicit task dag validation'
  });
  await startRun({
    root,
    runId: 'run-task-dag',
    request: 'explicit task dag validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const execution = await executeCurrentStage({
    root,
    runId: 'run-task-dag',
    inputs: {
      'ci.prepare': { check: 'prepare', command: process.execPath, args: ['-e', 'console.log("prepare-ok")'] },
      'ci.verify': { check: 'verify', command: process.execPath, args: ['-e', 'console.log("verify-ok")'] }
    }
  });
  const runDir = join(root, '.harness', 'runs', 'run-task-dag');
  const taskGraph = JSON.parse(await readFile(join(runDir, 'task-graph.json'), 'utf8'));
  const nextAction = JSON.parse(await readFile(join(runDir, 'next-action.json'), 'utf8'));
  const runtimeLog = await readFile(join(runDir, 'logs', 'runtime.log'), 'utf8');
  const checkpoints = await Promise.all(
    (await readdir(join(runDir, 'checkpoints')))
      .filter((name) => name.endsWith('.json'))
      .map(async (name) => JSON.parse(await readFile(join(runDir, 'checkpoints', name), 'utf8')))
  );

  assert.equal(execution.status, 'completed');
  assert.deepEqual(execution.tasks.map((task) => [task.task_id, task.status]), [
    ['prepare', 'completed'],
    ['verify', 'completed']
  ]);
  assert.deepEqual(taskGraph.stages[0].tasks.map((task) => [task.task_id, task.previous_tasks]), [
    ['prepare', []],
    ['verify', ['prepare']]
  ]);
  assert.equal(nextAction.next_action.type, 'complete');
  assert.equal(runtimeLog.includes('"type":"task.started"'), true);
  assert.equal(runtimeLog.includes('"task_id":"verify"'), true);
  assert.equal(checkpoints.some((checkpoint) => checkpoint.reason === 'before_task_start'), true);
  assert.equal(checkpoints.some((checkpoint) => checkpoint.reason === 'after_task_complete'), true);
});

test('executeCurrentStage blocks task pre-constraints and resumes after constraints pass', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-constraint-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-constraint-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['constraint-gate'],
          tasks: [
            {
              task_id: 'verify-design',
              constraints: [{ expression: 'file_exists', path: 'design.md' }],
              capabilities: ['ci.run_check']
            }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'constraint-gate',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci.run_check' }]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.run_check', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.run_check', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({ root, packageLockPath: compiled.packageLockPath, request: 'constraint validation' });
  await startRun({ root, runId: 'run-task-constraint', request: 'constraint validation', packageLockPath: compiled.packageLockPath, instanceLockPath: instance.instanceLockPath });

  const firstExecution = await executeCurrentStage({
    root,
    runId: 'run-task-constraint',
    inputs: {
      'ci.run_check': { check: 'constraint', command: process.execPath, args: ['-e', 'console.log("constraint-ok")'] }
    }
  });
  const blockedNextAction = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-task-constraint', 'next-action.json'), 'utf8'));
  assert.equal(firstExecution.status, 'blocked');
  assert.equal(firstExecution.tasks[0].status, 'blocked');
  assert.equal(firstExecution.tasks[0].constraints[0].reason, 'file_missing');
  assert.equal(blockedNextAction.next_action.type, 'blocked_task');

  await writeFile(join(root, 'design.md'), '# Design\n', 'utf8');
  const resumedExecution = await resumeCurrentStageExecution({
    root,
    runId: 'run-task-constraint',
    executionId: firstExecution.execution_id,
    inputs: {
      'ci.run_check': { check: 'constraint', command: process.execPath, args: ['-e', 'console.log("constraint-ok")'] }
    }
  });
  assert.equal(resumedExecution.status, 'completed');
  assert.equal(resumedExecution.tasks[0].status, 'completed');
  assert.equal(resumedExecution.validation.status, 'pass');
});

test('executeCurrentStage evaluates task acceptance after capability execution', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-acceptance-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-acceptance-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['acceptance-gate'],
          tasks: [
            {
              task_id: 'verify-output',
              capabilities: ['ci.run_check'],
              acceptance: [{ expression: 'file_exists', path: 'acceptance.md' }]
            }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'acceptance-gate',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci.run_check' }]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.run_check', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.run_check', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({ root, packageLockPath: compiled.packageLockPath, request: 'acceptance validation' });
  await startRun({ root, runId: 'run-task-acceptance', request: 'acceptance validation', packageLockPath: compiled.packageLockPath, instanceLockPath: instance.instanceLockPath });

  const firstExecution = await executeCurrentStage({
    root,
    runId: 'run-task-acceptance',
    inputs: {
      'ci.run_check': { check: 'acceptance', command: process.execPath, args: ['-e', 'console.log("acceptance-ok")'] }
    }
  });
  const firstNextAction = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-task-acceptance', 'next-action.json'), 'utf8'));
  assert.equal(firstExecution.status, 'blocked');
  assert.equal(firstExecution.tasks[0].status, 'failed');
  assert.equal(firstExecution.tasks[0].reason, 'acceptance_not_satisfied');
  assert.equal(firstExecution.tasks[0].acceptance[0].reason, 'file_missing');
  assert.equal(firstNextAction.next_action.type, 'acceptance_failed');

  await writeFile(join(root, 'acceptance.md'), '# Accepted\n', 'utf8');
  const resumedExecution = await resumeCurrentStageExecution({
    root,
    runId: 'run-task-acceptance',
    executionId: firstExecution.execution_id,
    inputs: {}
  });
  assert.equal(resumedExecution.status, 'completed');
  assert.equal(resumedExecution.tasks[0].status, 'completed');
  assert.equal(resumedExecution.capabilities[0].status, 'reused');
  assert.equal(resumedExecution.validation.status, 'pass');
});

test('executeCurrentStage pauses need_confirm tasks and resumes after confirmation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-confirm-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-confirm-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['confirm-gate'],
          tasks: [
            {
              task_id: 'confirm-output',
              need_confirm: true,
              capabilities: ['ci.run_check']
            }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'confirm-gate',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci.run_check' }]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.run_check', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.run_check', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({ root, packageLockPath: compiled.packageLockPath, request: 'confirmation validation' });
  await startRun({ root, runId: 'run-task-confirm', request: 'confirmation validation', packageLockPath: compiled.packageLockPath, instanceLockPath: instance.instanceLockPath });

  const firstExecution = await executeCurrentStage({
    root,
    runId: 'run-task-confirm',
    inputs: {
      'ci.run_check': { check: 'confirm', command: process.execPath, args: ['-e', 'console.log("confirm-ok")'] }
    }
  });
  const pausedNextAction = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-task-confirm', 'next-action.json'), 'utf8'));
  assert.equal(firstExecution.status, 'approval_required');
  assert.equal(firstExecution.tasks[0].status, 'needs_confirmation');
  assert.equal(pausedNextAction.next_action.type, 'confirmation');

  const resumedExecution = await resumeCurrentStageExecution({
    root,
    runId: 'run-task-confirm',
    executionId: firstExecution.execution_id,
    inputs: {
      confirmations: {
        'confirm-output': { decision: 'approved' }
      }
    }
  });
  assert.equal(resumedExecution.status, 'completed');
  assert.equal(resumedExecution.tasks[0].status, 'completed');
  assert.equal(resumedExecution.capabilities[0].status, 'reused');
  assert.equal(resumedExecution.validation.status, 'pass');
});

test('executeCurrentStage uses RunRequest inputs and auto advance defaults', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-stage-run-request-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'stage-run-request-flow',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          title: 'Implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        },
        {
          stage_id: 'review',
          title: 'Review',
          gates: []
        }
      ],
      transitions: [
        { from: 'implementation', to: 'review', condition: 'validation.pass' }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'run request stage input validation'
  });
  await startRun({
    root,
    runId: 'run-stage-run-request',
    request: 'run request stage input validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'run request stage input validation',
      spec_ref: { package_id: 'stage-run-request-flow', version: '1.0.0' },
      instance_ref: instance.instanceId,
      inputs: {
        'ci.run_check': {
          check: 'unit',
          command: process.execPath,
          args: ['-e', 'console.log("run-request-input-ok")']
        }
      },
      execution: {
        mode: 'supervised',
        auto_advance: false
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const execution = await executeCurrentStage({
    root,
    runId: 'run-stage-run-request'
  });
  const state = await statusRun({ root, runId: 'run-stage-run-request' });

  assert.equal(execution.status, 'validated');
  assert.equal(execution.auto_advance, false);
  assert.equal(execution.validation.status, 'pass');
  assert.equal(execution.advance, null);
  assert.equal(execution.capabilities[0].status, 'valid');
  assert.deepEqual(execution.input_source.run_request_input_keys, ['ci.run_check']);
  assert.deepEqual(execution.input_source.explicit_input_keys, []);
  assert.equal(execution.inputs['ci.run_check'].check, 'unit');
  assert.equal(state.status, 'validated');
  assert.equal(state.current_stage, 'implementation');
});

test('resumeCurrentStageExecution revalidates a blocked stage after evidence is supplied', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-stage-resume-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'stage-resume-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: []
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'command_result', subject: 'tests', status: 'success' }]
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'stage resume validation'
  });
  await startRun({
    root,
    runId: 'run-stage-resume',
    request: 'stage resume validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const firstExecution = await executeCurrentStage({
    root,
    runId: 'run-stage-resume'
  });
  assert.equal(firstExecution.status, 'blocked');
  assert.equal(firstExecution.capabilities.length, 0);
  assert.equal(firstExecution.validation.status, 'fail');

  await recordCommandEvidence({
    root,
    runId: 'run-stage-resume',
    command: 'npm test',
    subject: 'tests',
    exitCode: 0,
    stdout: 'stage resume evidence supplied'
  });
  const resumedExecution = await resumeCurrentStageExecution({
    root,
    runId: 'run-stage-resume'
  });
  const state = await statusRun({ root, runId: 'run-stage-resume' });
  const events = await readEvents(join(root, '.harness', 'runs', 'run-stage-resume', 'events.jsonl'));
  const latestPointer = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-stage-resume', 'executions', 'stages', 'latest.json'), 'utf8')
  );

  assert.equal(resumedExecution.resumed_from.execution_id, firstExecution.execution_id);
  assert.equal(resumedExecution.input_source.resumed_from_execution_id, firstExecution.execution_id);
  assert.equal(resumedExecution.capabilities.length, 0);
  assert.equal(resumedExecution.validation.status, 'pass');
  assert.equal(resumedExecution.status, 'completed');
  assert.equal(state.status, 'completed');
  assert.equal(latestPointer.execution_id, resumedExecution.execution_id);
  assert.equal(events.some((event) => event.type === 'stage.execution.resumed'), true);
});

test('resumeCurrentStageExecution continues an approval-required adapter stage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-stage-approval-resume-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'stage-approval-resume-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'require_approval',
            enforceability: 'enforced',
            reason: 'ci check needs review'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'stage approval resume validation'
  });
  await startRun({
    root,
    runId: 'run-stage-approval-resume',
    request: 'stage approval resume validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const firstExecution = await executeCurrentStage({
    root,
    runId: 'run-stage-approval-resume',
    inputs: {
      'ci.run_check': {
        check: 'unit',
        command: process.execPath,
        args: ['-e', 'console.log("stage-approval-resume-ok")']
      }
    }
  });
  const firstState = await statusRun({ root, runId: 'run-stage-approval-resume' });
  const beforeCapabilityHook = firstExecution.hooks.find((hook) => hook.internal_slot === 'before_capability');

  assert.equal(firstExecution.status, 'approval_required');
  assert.equal(firstExecution.capabilities[0].status, 'approval_required');
  assert.equal(firstExecution.capabilities[0].approval_id.startsWith('ap-'), true);
  assert.equal(beforeCapabilityHook.status, 'approval_required');
  assert.equal(beforeCapabilityHook.policy_effect, 'require_approval');
  assert.equal(firstState.status, 'blocked');
  assert.equal(firstState.blocked_reason, 'approval_required');

  await recordApprovalDecision({
    root,
    runId: 'run-stage-approval-resume',
    approvalId: firstExecution.capabilities[0].approval_id,
    decision: 'approve',
    approver: 'stage-owner',
    reason: 'stage adapter resume approved'
  });
  const resumedExecution = await resumeCurrentStageExecution({
    root,
    runId: 'run-stage-approval-resume'
  });
  const state = await statusRun({ root, runId: 'run-stage-approval-resume' });
  const events = await readEvents(join(root, '.harness', 'runs', 'run-stage-approval-resume', 'events.jsonl'));
  const hookBlockedEvents = events.filter((event) => event.type === 'hook.gateway.blocked');

  assert.equal(resumedExecution.resumed_from.execution_id, firstExecution.execution_id);
  assert.equal(resumedExecution.capabilities[0].status, 'valid');
  assert.equal(resumedExecution.capabilities[0].approval_id, firstExecution.capabilities[0].approval_id);
  assert.equal(resumedExecution.validation.status, 'pass');
  assert.equal(resumedExecution.status, 'completed');
  assert.equal(state.status, 'completed');
  assert.equal(events.some((event) => event.type === 'approval.requested'), true);
  assert.equal(events.some((event) => event.type === 'approval.decided'), true);
  assert.equal(events.some((event) => event.type === 'stage.execution.resumed'), true);
  assert.equal(hookBlockedEvents.length, 0);
});

test('executeRunAutoDriver runs automatic RunRequest stages until completion', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'auto-driver-flow',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          title: 'Implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        },
        {
          stage_id: 'verification',
          title: 'Verification',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      transitions: [
        { from: 'implementation', to: 'verification', condition: 'validation.pass' }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'auto driver validation'
  });
  await startRun({
    root,
    runId: 'run-auto-driver',
    request: 'auto driver validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'auto driver validation',
      spec_ref: { package_id: 'auto-driver-flow', version: '1.0.0' },
      instance_ref: instance.instanceId,
      inputs: {
        'ci.run_check': {
          check: 'unit',
          command: process.execPath,
          args: ['-e', 'console.log("auto-driver-ok")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const driver = await executeRunAutoDriver({ root, runId: 'run-auto-driver' });
  const state = await statusRun({ root, runId: 'run-auto-driver' });
  const events = await readEvents(join(root, '.harness', 'runs', 'run-auto-driver', 'events.jsonl'));

  assert.equal(driver.status, 'completed');
  assert.equal(driver.executions.length, 2);
  assert.equal(driver.executions[0].stage_id, 'implementation');
  assert.equal(driver.executions[1].stage_id, 'verification');
  assert.equal(existsSync(driver.record_path), true);
  assert.equal(state.status, 'completed');
  assert.equal(events.some((event) => event.type === 'run.auto_driver.started'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.completed'), true);
});

test('resumeRunAutoDriver resumes a paused approval-required auto driver lease', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-resume-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'auto-driver-resume-flow',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          title: 'Implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'require_approval',
            enforceability: 'enforced',
            reason: 'auto driver needs approval'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'auto driver resume validation'
  });
  await startRun({
    root,
    runId: 'run-auto-driver-resume',
    request: 'auto driver resume validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'auto driver resume validation',
      spec_ref: { package_id: 'auto-driver-resume-flow', version: '1.0.0' },
      instance_ref: instance.instanceId,
      inputs: {
        'ci.run_check': {
          check: 'unit',
          command: process.execPath,
          args: ['-e', 'console.log("auto-driver-resume-ok")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const pausedDriver = await executeRunAutoDriver({ root, runId: 'run-auto-driver-resume' });
  const pausedLease = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-auto-driver-resume', 'executions', 'auto', 'leases', 'latest.json'), 'utf8')
  );
  assert.equal(pausedDriver.status, 'paused');
  assert.equal(pausedDriver.pause.reason, 'approval_required');
  assert.equal(pausedDriver.pause.approval_id.startsWith('ap-'), true);
  assert.equal(pausedLease.status, 'paused');
  assert.equal(pausedLease.pause.stage_execution_id, pausedDriver.pause.stage_execution_id);

  await recordApprovalDecision({
    root,
    runId: 'run-auto-driver-resume',
    approvalId: pausedDriver.pause.approval_id,
    decision: 'approve',
    approver: 'auto-driver-owner',
    reason: 'auto driver lease approved'
  });
  const resumedDriver = await resumeRunAutoDriver({ root, runId: 'run-auto-driver-resume' });
  const state = await statusRun({ root, runId: 'run-auto-driver-resume' });
  const releasedLease = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-auto-driver-resume', 'executions', 'auto', 'leases', 'latest.json'), 'utf8')
  );
  const events = await readEvents(join(root, '.harness', 'runs', 'run-auto-driver-resume', 'events.jsonl'));

  assert.equal(resumedDriver.status, 'completed');
  assert.equal(resumedDriver.executions[0].resumed, true);
  assert.equal(resumedDriver.executions[0].status, 'completed');
  assert.equal(releasedLease.status, 'released');
  assert.equal(state.status, 'completed');
  assert.equal(events.some((event) => event.type === 'run.auto_driver.lease_acquired'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.paused'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.resumed'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.lease_released'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.completed'), true);
});

test('runAutoDriverWorker processes queued automatic driver jobs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-worker-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'auto-driver-worker-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'auto driver worker validation'
  });
  await startRun({
    root,
    runId: 'run-auto-driver-worker',
    request: 'auto driver worker validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'auto driver worker validation',
      spec_ref: { package_id: 'auto-driver-worker-flow', version: '1.0.0' },
      instance_ref: instance.instanceId,
      inputs: {
        'ci.run_check': {
          check: 'unit',
          command: process.execPath,
          args: ['-e', 'console.log("auto-driver-worker-ok")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const job = await enqueueRunAutoDriver({ root, runId: 'run-auto-driver-worker', actor: 'scheduler' });
  const worker = await runAutoDriverWorker({ root, runId: 'run-auto-driver-worker', actor: 'worker-1' });
  const state = await statusRun({ root, runId: 'run-auto-driver-worker' });
  const jobRecord = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-auto-driver-worker', 'executions', 'auto', 'queue', `${job.job_id}.json`), 'utf8')
  );
  const events = await readEvents(join(root, '.harness', 'runs', 'run-auto-driver-worker', 'events.jsonl'));

  assert.equal(worker.processed_count, 1);
  assert.equal(worker.results[0].job.status, 'completed');
  assert.equal(worker.results[0].driver.status, 'completed');
  assert.equal(jobRecord.status, 'completed');
  assert.equal(jobRecord.worker, 'worker-1');
  assert.equal(state.status, 'completed');
  assert.equal(events.some((event) => event.type === 'run.auto_driver.queued'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.worker_started'), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.worker_completed'), true);
});

test('runTaskWorker processes queued task jobs with leases', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-worker-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-worker-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          tasks: [
            {
              task_id: 'run-ci',
              title: '运行 CI',
              capabilities: ['ci.run_check']
            }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'task worker validation'
  });
  await startRun({
    root,
    runId: 'run-task-worker',
    request: 'task worker validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task worker validation',
      spec_ref: { package_id: 'task-worker-flow', version: '1.0.0' },
      instance_ref: instance.instanceId,
      inputs: {
        'ci.run_check': {
          check: 'unit',
          command: process.execPath,
          args: ['-e', 'console.log("task-worker-ok")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const job = await enqueueTaskExecution({ root, runId: 'run-task-worker', actor: 'scheduler' });
  const worker = await runTaskWorker({ root, runId: 'run-task-worker', actor: 'task-worker-1' });
  const state = await statusRun({ root, runId: 'run-task-worker' });
  const jobRecord = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-task-worker', 'executions', 'tasks', 'queue', `${job.job_id}.json`), 'utf8')
  );
  const latestLease = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-task-worker', 'executions', 'tasks', 'leases', 'latest.json'), 'utf8')
  );
  const events = await readEvents(join(root, '.harness', 'runs', 'run-task-worker', 'events.jsonl'));

  assert.equal(job.task_id, 'run-ci');
  assert.equal(worker.processed_count, 1);
  assert.equal(worker.results[0].job.status, 'completed');
  assert.equal(worker.results[0].execution.status, 'completed');
  assert.equal(jobRecord.worker, 'task-worker-1');
  assert.equal(latestLease.status, 'released');
  assert.equal(state.status, 'completed');
  assert.equal(events.some((event) => event.type === 'task.scheduler.queued'), true);
  assert.equal(events.some((event) => event.type === 'task.lease_acquired'), true);
  assert.equal(events.some((event) => event.type === 'task.worker.started'), true);
  assert.equal(events.some((event) => event.type === 'task.worker.completed'), true);
  assert.equal(events.some((event) => event.type === 'task.lease_released'), true);
});

test('runTaskWorker executes only the queued task and advances after the DAG is complete', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-worker-scoped-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-worker-scoped-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['scoped-gate'],
          tasks: [
            { task_id: 'prepare', capabilities: ['ci.prepare'] },
            { task_id: 'verify', previous_tasks: ['prepare'], capabilities: ['ci.verify'] }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'scoped-gate',
          required_evidence: [
            { kind: 'adapter_result', subject: 'ci.prepare' },
            { kind: 'adapter_result', subject: 'ci.verify' }
          ]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.prepare', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.verify', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.prepare', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.verify', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'task worker scoped validation'
  });
  await startRun({
    root,
    runId: 'run-task-worker-scoped',
    request: 'task worker scoped validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task worker scoped validation',
      spec_ref: { package_id: 'task-worker-scoped-flow', version: '1.0.0' },
      instance_ref: instance.instanceId,
      inputs: {
        'ci.prepare': {
          check: 'prepare',
          command: process.execPath,
          args: ['-e', 'console.log("prepare-only")']
        },
        'ci.verify': {
          check: 'verify',
          command: process.execPath,
          args: ['-e', 'console.log("verify-only")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const prepareJob = await enqueueTaskExecution({
    root,
    runId: 'run-task-worker-scoped',
    taskId: 'prepare',
    actor: 'scheduler'
  });
  const firstWorker = await runTaskWorker({ root, runId: 'run-task-worker-scoped', actor: 'task-worker-1' });
  const firstExecution = firstWorker.results[0].execution;
  const firstNextAction = JSON.parse(await readFile(join(root, '.harness', 'runs', 'run-task-worker-scoped', 'next-action.json'), 'utf8'));
  const prepareJobRecord = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-task-worker-scoped', 'executions', 'tasks', 'queue', `${prepareJob.job_id}.json`), 'utf8')
  );

  assert.equal(firstExecution.status, 'task_completed');
  assert.deepEqual(firstExecution.tasks.map((task) => [task.task_id, task.status]), [['prepare', 'completed']]);
  assert.deepEqual(firstExecution.capabilities.map((item) => item.capability), ['ci.prepare']);
  assert.equal(prepareJobRecord.execution_status, 'task_completed');
  assert.equal(firstNextAction.next_action.type, 'execute_task');
  assert.equal(firstNextAction.next_action.task_id, 'verify');
  assert.equal((await statusRun({ root, runId: 'run-task-worker-scoped' })).status, 'running');

  await enqueueTaskExecution({
    root,
    runId: 'run-task-worker-scoped',
    taskId: 'verify',
    actor: 'scheduler'
  });
  const secondWorker = await runTaskWorker({ root, runId: 'run-task-worker-scoped', actor: 'task-worker-2' });
  const secondExecution = secondWorker.results[0].execution;

  assert.equal(secondExecution.status, 'completed');
  assert.deepEqual(secondExecution.tasks.map((task) => [task.task_id, task.status]), [
    ['prepare', 'completed'],
    ['verify', 'completed']
  ]);
  assert.deepEqual(secondExecution.capabilities.map((item) => item.capability), ['ci.verify']);
  assert.equal((await statusRun({ root, runId: 'run-task-worker-scoped' })).status, 'completed');
});

test('runTaskScheduler processes queued task jobs across runs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-scheduler-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-scheduler-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          tasks: [
            {
              task_id: 'run-ci',
              capabilities: ['ci.run_check']
            }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'task scheduler validation'
  });
  for (const runId of ['run-task-scheduler-a', 'run-task-scheduler-b']) {
    await startRun({
      root,
      runId,
      request: 'task scheduler validation',
      packageLockPath: compiled.packageLockPath,
      instanceLockPath: instance.instanceLockPath,
      runRequest: {
        request: 'task scheduler validation',
        spec_ref: { package_id: 'task-scheduler-flow', version: '1.0.0' },
        instance_ref: instance.instanceId,
        inputs: {
          'ci.run_check': {
            check: runId,
            command: process.execPath,
            args: ['-e', `console.log(${JSON.stringify(runId)})`]
          }
        },
        execution: {
          mode: 'automatic',
          auto_advance: true
        },
        trace: { provider: 'ccrt', required: false }
      }
    });
    await enqueueTaskExecution({ root, runId, actor: 'task-scheduler-test' });
  }

  const scheduler = await runTaskScheduler({
    root,
    actor: 'task-scheduler-test',
    maxRuns: 10,
    maxJobsPerRun: 1
  });
  const latest = JSON.parse(await readFile(join(root, '.harness', 'scheduler', 'tasks', 'latest.json'), 'utf8'));
  const schedulerEvents = await readEvents(join(root, '.harness', 'scheduler', 'tasks', 'events.jsonl'));

  assert.equal(scheduler.processed_run_count, 2);
  assert.equal(scheduler.processed_job_count, 2);
  assert.equal(latest.scheduler_id, scheduler.scheduler_id);
  assert.equal((await statusRun({ root, runId: 'run-task-scheduler-a' })).status, 'completed');
  assert.equal((await statusRun({ root, runId: 'run-task-scheduler-b' })).status, 'completed');
  assert.deepEqual(schedulerEvents.map((event) => event.type), [
    'task.scheduler.tick_started',
    'task.scheduler.tick_completed'
  ]);
});

test('runTaskScheduler consumes auto-enqueued next tasks within the same tick budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-scheduler-auto-enqueue-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-scheduler-auto-enqueue-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['auto-enqueue-gate'],
          tasks: [
            { task_id: 'prepare', capabilities: ['ci.prepare'] },
            { task_id: 'verify', previous_tasks: ['prepare'], capabilities: ['ci.verify'] }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'auto-enqueue-gate',
          required_evidence: [
            { kind: 'adapter_result', subject: 'ci.prepare' },
            { kind: 'adapter_result', subject: 'ci.verify' }
          ]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.prepare', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.verify', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.prepare', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.verify', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'task scheduler auto enqueue validation'
  });
  await startRun({
    root,
    runId: 'run-task-scheduler-auto-enqueue',
    request: 'task scheduler auto enqueue validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task scheduler auto enqueue validation',
      inputs: {
        'ci.prepare': {
          check: 'prepare',
          command: process.execPath,
          args: ['-e', 'console.log("prepare-auto")']
        },
        'ci.verify': {
          check: 'verify',
          command: process.execPath,
          args: ['-e', 'console.log("verify-auto")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  await enqueueTaskExecution({
    root,
    runId: 'run-task-scheduler-auto-enqueue',
    taskId: 'prepare',
    actor: 'task-scheduler-test'
  });

  const tick = await runTaskScheduler({
    root,
    actor: 'task-scheduler-test',
    maxRuns: 1,
    maxJobsPerRun: 2
  });
  const queueAfterTick = await readdir(
    join(root, '.harness', 'runs', 'run-task-scheduler-auto-enqueue', 'executions', 'tasks', 'queue')
  );

  assert.equal(tick.processed_job_count, 2);
  assert.equal(tick.auto_enqueued_job_count, 1);
  assert.equal(tick.results[0].auto_enqueue.task_id, 'verify');
  assert.equal(tick.results[0].auto_enqueues.length, 1);
  assert.equal(tick.results[0].worker.processed_count, 2);
  assert.deepEqual(
    tick.results[0].worker.results.map((result) => result.execution_status),
    ['task_completed', 'completed']
  );
  assert.equal(queueAfterTick.length, 2);
  assert.equal((await statusRun({ root, runId: 'run-task-scheduler-auto-enqueue' })).status, 'completed');
});

test('runTaskScheduler auto-enqueues parallel ready tasks within the same tick budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-scheduler-parallel-ready-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-scheduler-parallel-ready-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['parallel-ready-gate'],
          tasks: [
            { task_id: 'prepare', capabilities: ['ci.prepare'] },
            { task_id: 'lint', previous_tasks: ['prepare'], capabilities: ['ci.lint'] },
            { task_id: 'unit', previous_tasks: ['prepare'], capabilities: ['ci.unit'] },
            { task_id: 'package', previous_tasks: ['lint', 'unit'], capabilities: ['ci.package'] }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'parallel-ready-gate',
          required_evidence: [
            { kind: 'adapter_result', subject: 'ci.prepare' },
            { kind: 'adapter_result', subject: 'ci.lint' },
            { kind: 'adapter_result', subject: 'ci.unit' },
            { kind: 'adapter_result', subject: 'ci.package' }
          ]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.prepare', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.lint', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.unit', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.package', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.prepare', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.lint', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.unit', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.package', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'task scheduler parallel ready validation'
  });
  await startRun({
    root,
    runId: 'run-task-scheduler-parallel-ready',
    request: 'task scheduler parallel ready validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task scheduler parallel ready validation',
      inputs: {
        'ci.prepare': { check: 'prepare', command: process.execPath, args: ['-e', 'console.log("prepare")'] },
        'ci.lint': { check: 'lint', command: process.execPath, args: ['-e', 'console.log("lint")'] },
        'ci.unit': { check: 'unit', command: process.execPath, args: ['-e', 'console.log("unit")'] },
        'ci.package': { check: 'package', command: process.execPath, args: ['-e', 'console.log("package")'] }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  await enqueueTaskExecution({
    root,
    runId: 'run-task-scheduler-parallel-ready',
    taskId: 'prepare',
    actor: 'task-scheduler-test'
  });

  const tick = await runTaskScheduler({
    root,
    actor: 'task-scheduler-test',
    maxRuns: 1,
    maxJobsPerRun: 4
  });
  const nextAction = JSON.parse(await readFile(
    join(root, '.harness', 'runs', 'run-task-scheduler-parallel-ready', 'next-action.json'),
    'utf8'
  ));
  const queueFiles = await readdir(
    join(root, '.harness', 'runs', 'run-task-scheduler-parallel-ready', 'executions', 'tasks', 'queue')
  );

  assert.equal(tick.processed_job_count, 4);
  assert.equal(tick.auto_enqueued_job_count, 3);
  assert.deepEqual(tick.results[0].auto_enqueues.map((item) => item.enqueued_count), [2, 1]);
  assert.deepEqual(
    tick.results[0].auto_enqueues[0].enqueued_jobs.map((job) => job.task_id).sort(),
    ['lint', 'unit']
  );
  assert.equal(tick.results[0].auto_enqueues[1].task_id, 'package');
  assert.equal(tick.results[0].worker.processed_count, 4);
  assert.equal(nextAction.next_action.type, 'complete');
  assert.equal(queueFiles.length, 4);
  assert.equal((await statusRun({ root, runId: 'run-task-scheduler-parallel-ready' })).status, 'completed');
});

test('runTaskSchedulerDaemon owns a deployment lock and records bounded ticks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-daemon-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-daemon-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          tasks: [{ task_id: 'run-ci', capabilities: ['ci.run_check'] }]
        }
      ],
      gates: [{ gate_id: 'ci-check', required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }] }],
      capability_bindings: [
        { capability_id: 'ci.run_check', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.run_check', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({ root, packageLockPath: compiled.packageLockPath, request: 'task daemon validation' });
  await startRun({
    root,
    runId: 'run-task-daemon',
    request: 'task daemon validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task daemon validation',
      inputs: {
        'ci.run_check': {
          check: 'daemon',
          command: process.execPath,
          args: ['-e', 'console.log("task-daemon")']
        }
      },
      execution: { mode: 'automatic', auto_advance: true },
      trace: { provider: 'ccrt', required: false }
    }
  });
  await enqueueTaskExecution({ root, runId: 'run-task-daemon', taskId: 'run-ci', actor: 'daemon-test' });

  const daemon = await runTaskSchedulerDaemon({
    root,
    actor: 'task-daemon-test',
    intervalMs: 0,
    maxTicks: 2,
    lockTtlMs: 30000
  });
  const daemonLatest = JSON.parse(await readFile(join(root, '.harness', 'scheduler', 'tasks', 'daemon', 'latest.json'), 'utf8'));
  const daemonLock = JSON.parse(await readFile(join(root, '.harness', 'scheduler', 'tasks', 'daemon', 'lock.json'), 'utf8'));
  const schedulerEvents = await readEvents(join(root, '.harness', 'scheduler', 'tasks', 'events.jsonl'));

  assert.equal(daemon.status, 'completed');
  assert.equal(daemon.tick_count, 2);
  assert.equal(daemon.ticks[0].processed_job_count, 1);
  assert.equal(daemonLatest.daemon_id, daemon.daemon_id);
  assert.equal(daemonLock.status, 'released');
  assert.equal((await statusRun({ root, runId: 'run-task-daemon' })).status, 'completed');
  assert.equal(schedulerEvents.some((event) => event.type === 'task.scheduler.daemon_started'), true);
  assert.equal(schedulerEvents.some((event) => event.type === 'task.scheduler.daemon_tick_completed'), true);
  assert.equal(schedulerEvents.some((event) => event.type === 'task.scheduler.daemon_stopped'), true);

  const activeLock = {
    ...daemonLock,
    daemon_id: 'tsd-active',
    status: 'active',
    expires_at: new Date(Date.now() + 60000).toISOString()
  };
  await writeFile(
    join(root, '.harness', 'scheduler', 'tasks', 'daemon', 'lock.json'),
    `${JSON.stringify(activeLock, null, 2)}\n`,
    'utf8'
  );
  await assert.rejects(
    () => runTaskSchedulerDaemon({ root, actor: 'task-daemon-test-2', maxTicks: 1, intervalMs: 0 }),
    /daemon lock is active/
  );
});

test('runTaskSchedulerDaemon resolves cloud config defaults and disabled sessions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-daemon-cloud-'));
  await saveCloudConfigDraft({
    root,
    configType: 'project_profile',
    actor: 'cloud-admin',
    config: {
      ...defaultCloudConfig('project_profile', { root }),
      default_task_scheduler_daemon: {
        enabled: true,
        interval_ms: 2500,
        lock_ttl_ms: 45000,
        max_runs: 9,
        max_jobs_per_run: 3,
        stale_job_ms: 240000,
        retry_limit: 5
      }
    }
  });
  await saveCloudConfigDraft({
    root,
    configType: 'run_request',
    actor: 'cloud-user',
    config: {
      request: 'task daemon config',
      spec_ref: { package_id: 'task-daemon-flow', version: '1.0.0' },
      instance_ref: 'project-main',
      inputs: {},
      execution: {
        mode: 'automatic',
        auto_advance: true,
        require_approval_on_risky_action: true,
        task_scheduler_daemon: {
          interval_ms: 0,
          max_ticks: 1,
          max_runs: 4,
          retry_limit: 1
        }
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const daemon = await runTaskSchedulerDaemon({ root, actor: 'cloud-task-daemon' });

  assert.equal(daemon.status, 'completed');
  assert.equal(daemon.tick_count, 1);
  assert.equal(daemon.interval_ms, 0);
  assert.equal(daemon.lock_ttl_ms, 45000);
  assert.equal(daemon.max_runs, 4);
  assert.equal(daemon.max_jobs_per_run, 3);
  assert.equal(daemon.stale_job_ms, 240000);
  assert.equal(daemon.retry_limit, 1);
  assert.equal(daemon.config_source.lockTtlMs, 'draft:project_profile.default_task_scheduler_daemon');
  assert.equal(daemon.config_source.maxRuns, 'draft:run_request.execution.task_scheduler_daemon');
  assert.equal(daemon.config_source.intervalMs, 'draft:run_request.execution.task_scheduler_daemon');

  const disabledRoot = await mkdtemp(join(tmpdir(), 'harness-kernel-task-daemon-disabled-'));
  await saveCloudConfigDraft({
    root: disabledRoot,
    configType: 'project_profile',
    actor: 'cloud-admin',
    config: {
      ...defaultCloudConfig('project_profile', { root: disabledRoot }),
      default_task_scheduler_daemon: {
        enabled: false,
        interval_ms: 0,
        lock_ttl_ms: 30000,
        max_runs: 1,
        max_jobs_per_run: 1,
        stale_job_ms: 1000,
        retry_limit: 1
      }
    }
  });
  const disabled = await runTaskSchedulerDaemon({ root: disabledRoot, actor: 'disabled-task-daemon' });
  const schedulerEvents = await readEvents(join(disabledRoot, '.harness', 'scheduler', 'tasks', 'events.jsonl'));

  assert.equal(disabled.status, 'disabled');
  assert.equal(disabled.tick_count, 0);
  assert.equal(disabled.config_source.enabled, 'draft:project_profile.default_task_scheduler_daemon');
  assert.equal(schedulerEvents.some((event) => event.type === 'task.scheduler.daemon_disabled'), true);
  assert.equal(existsSync(join(disabledRoot, '.harness', 'scheduler', 'tasks', 'daemon', 'lock.json')), false);
});

test('runAutoDriverScheduler processes queued jobs across runs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-scheduler-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'auto-driver-scheduler-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'auto driver scheduler validation'
  });
  for (const runId of ['run-auto-scheduler-a', 'run-auto-scheduler-b']) {
    await startRun({
      root,
      runId,
      request: 'auto driver scheduler validation',
      packageLockPath: compiled.packageLockPath,
      instanceLockPath: instance.instanceLockPath,
      runRequest: {
        request: 'auto driver scheduler validation',
        spec_ref: { package_id: 'auto-driver-scheduler-flow', version: '1.0.0' },
        instance_ref: instance.instanceId,
        inputs: {
          'ci.run_check': {
            check: runId,
            command: process.execPath,
            args: ['-e', `console.log(${JSON.stringify(runId)})`]
          }
        },
        execution: {
          mode: 'automatic',
          auto_advance: true
        },
        trace: { provider: 'ccrt', required: false }
      }
    });
    await enqueueRunAutoDriver({ root, runId, actor: 'scheduler-test' });
  }

  const scheduler = await runAutoDriverScheduler({
    root,
    actor: 'scheduler-test',
    maxRuns: 10,
    maxJobsPerRun: 1
  });
  const latest = JSON.parse(await readFile(join(root, '.harness', 'scheduler', 'auto-driver', 'latest.json'), 'utf8'));
  const schedulerEvents = await readEvents(join(root, '.harness', 'scheduler', 'auto-driver', 'events.jsonl'));

  assert.equal(scheduler.processed_run_count, 2);
  assert.equal(scheduler.processed_job_count, 2);
  assert.equal(latest.scheduler_id, scheduler.scheduler_id);
  assert.equal((await statusRun({ root, runId: 'run-auto-scheduler-a' })).status, 'completed');
  assert.equal((await statusRun({ root, runId: 'run-auto-scheduler-b' })).status, 'completed');
  assert.deepEqual(schedulerEvents.map((event) => event.type), [
    'auto_driver.scheduler.tick_started',
    'auto_driver.scheduler.tick_completed'
  ]);
});

test('runAutoDriverSchedulerDaemon owns a deployment lock and records bounded ticks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-daemon-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'auto-driver-daemon-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'auto driver daemon validation'
  });
  await startRun({
    root,
    runId: 'run-auto-daemon',
    request: 'auto driver daemon validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'auto driver daemon validation',
      inputs: {
        'ci.run_check': {
          check: 'daemon',
          command: process.execPath,
          args: ['-e', 'console.log("daemon")']
        }
      },
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  await enqueueRunAutoDriver({ root, runId: 'run-auto-daemon', actor: 'daemon-test' });

  const daemon = await runAutoDriverSchedulerDaemon({
    root,
    actor: 'daemon-test',
    intervalMs: 0,
    maxTicks: 2,
    lockTtlMs: 30000
  });
  const daemonLatest = JSON.parse(await readFile(join(root, '.harness', 'scheduler', 'auto-driver', 'daemon', 'latest.json'), 'utf8'));
  const daemonLock = JSON.parse(await readFile(join(root, '.harness', 'scheduler', 'auto-driver', 'daemon', 'lock.json'), 'utf8'));
  const schedulerEvents = await readEvents(join(root, '.harness', 'scheduler', 'auto-driver', 'events.jsonl'));

  assert.equal(daemon.status, 'completed');
  assert.equal(daemon.tick_count, 2);
  assert.equal(daemon.ticks[0].processed_job_count, 1);
  assert.equal(daemonLatest.daemon_id, daemon.daemon_id);
  assert.equal(daemonLock.status, 'released');
  assert.equal((await statusRun({ root, runId: 'run-auto-daemon' })).status, 'completed');
  assert.equal(schedulerEvents.some((event) => event.type === 'auto_driver.scheduler.daemon_started'), true);
  assert.equal(schedulerEvents.some((event) => event.type === 'auto_driver.scheduler.daemon_tick_completed'), true);
  assert.equal(schedulerEvents.some((event) => event.type === 'auto_driver.scheduler.daemon_stopped'), true);

  const activeLock = {
    ...daemonLock,
    daemon_id: 'add-active',
    status: 'active',
    expires_at: new Date(Date.now() + 60000).toISOString()
  };
  await writeFile(
    join(root, '.harness', 'scheduler', 'auto-driver', 'daemon', 'lock.json'),
    `${JSON.stringify(activeLock, null, 2)}\n`,
    'utf8'
  );
  await assert.rejects(
    () => runAutoDriverSchedulerDaemon({ root, actor: 'daemon-test-2', maxTicks: 1, intervalMs: 0 }),
    /daemon lock is active/
  );
});

test('runAutoDriverSchedulerDaemon resolves cloud config defaults and run overrides', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-daemon-cloud-'));
  await saveCloudConfigDraft({
    root,
    configType: 'project_profile',
    actor: 'cloud-admin',
    config: {
      ...defaultCloudConfig('project_profile', { root }),
      default_auto_driver_daemon: {
        enabled: true,
        interval_ms: 2500,
        lock_ttl_ms: 45000,
        max_runs: 9,
        max_jobs_per_run: 3,
        stale_job_ms: 240000,
        retry_limit: 5
      }
    }
  });
  await saveCloudConfigDraft({
    root,
    configType: 'run_request',
    actor: 'cloud-user',
    config: {
      request: 'cloud daemon config',
      spec_ref: { package_id: 'cloud-daemon-flow', version: '1.0.0' },
      instance_ref: 'project-main',
      inputs: {},
      execution: {
        mode: 'automatic',
        auto_advance: true,
        require_approval_on_risky_action: true,
        auto_driver_daemon: {
          interval_ms: 0,
          max_ticks: 1,
          max_runs: 4,
          retry_limit: 1
        }
      },
      trace: { provider: 'ccrt', required: false }
    }
  });

  const daemon = await runAutoDriverSchedulerDaemon({ root, actor: 'cloud-daemon' });

  assert.equal(daemon.status, 'completed');
  assert.equal(daemon.tick_count, 1);
  assert.equal(daemon.interval_ms, 0);
  assert.equal(daemon.lock_ttl_ms, 45000);
  assert.equal(daemon.max_runs, 4);
  assert.equal(daemon.max_jobs_per_run, 3);
  assert.equal(daemon.stale_job_ms, 240000);
  assert.equal(daemon.retry_limit, 1);
  assert.equal(daemon.config_source.lockTtlMs, 'draft:project_profile.default_auto_driver_daemon');
  assert.equal(daemon.config_source.maxRuns, 'draft:run_request.execution.auto_driver_daemon');
  assert.equal(daemon.config_source.intervalMs, 'draft:run_request.execution.auto_driver_daemon');
});

test('runAutoDriverSchedulerDaemon records disabled cloud config sessions without taking a lock', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-daemon-disabled-'));
  await saveCloudConfigDraft({
    root,
    configType: 'project_profile',
    actor: 'cloud-admin',
    config: {
      ...defaultCloudConfig('project_profile', { root }),
      default_auto_driver_daemon: {
        enabled: false,
        interval_ms: 0,
        lock_ttl_ms: 30000,
        max_runs: 1,
        max_jobs_per_run: 1,
        stale_job_ms: 1000,
        retry_limit: 1
      }
    }
  });

  const daemon = await runAutoDriverSchedulerDaemon({ root, actor: 'cloud-daemon' });
  const schedulerEvents = await readEvents(join(root, '.harness', 'scheduler', 'auto-driver', 'events.jsonl'));

  assert.equal(daemon.status, 'disabled');
  assert.equal(daemon.tick_count, 0);
  assert.equal(daemon.config_source.enabled, 'draft:project_profile.default_auto_driver_daemon');
  assert.equal(schedulerEvents.some((event) => event.type === 'auto_driver.scheduler.daemon_disabled'), true);
  assert.equal(existsSync(join(root, '.harness', 'scheduler', 'auto-driver', 'daemon', 'lock.json')), false);
});

test('Auto Driver scheduler handles stale running jobs and worker heartbeats', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-stale-'));
  await startRun({
    root,
    runId: 'run-auto-stale',
    request: 'auto driver stale worker validation',
    runRequest: {
      request: 'auto driver stale worker validation',
      execution: {
        mode: 'manual',
        auto_advance: false
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const job = await enqueueRunAutoDriver({ root, runId: 'run-auto-stale', actor: 'scheduler-test' });
  const queuePath = join(root, '.harness', 'runs', 'run-auto-stale', 'executions', 'auto', 'queue', `${job.job_id}.json`);
  const staleJob = {
    ...job,
    status: 'running',
    worker: 'worker-lost',
    attempt_count: 1,
    heartbeat_at: new Date(Date.now() - 60000).toISOString(),
    updated_at: new Date(Date.now() - 60000).toISOString()
  };
  await writeFile(queuePath, `${JSON.stringify(staleJob, null, 2)}\n`, 'utf8');

  const scheduler = await runAutoDriverScheduler({
    root,
    actor: 'scheduler-test',
    maxRuns: 1,
    staleJobMs: 1,
    retryLimit: 1
  });
  const failedJob = JSON.parse(await readFile(queuePath, 'utf8'));
  const events = await readEvents(join(root, '.harness', 'runs', 'run-auto-stale', 'events.jsonl'));

  assert.equal(scheduler.failed_stale_job_count, 1);
  assert.equal(failedJob.status, 'failed');
  assert.equal(failedJob.error, 'stale_worker_heartbeat_retry_exhausted');
  assert.equal(events.some((event) => event.type === 'run.auto_driver.scheduler_failed_stale_job'), true);

  const heartbeatJob = await enqueueRunAutoDriver({ root, runId: 'run-auto-stale', actor: 'scheduler-test' });
  const heartbeatPath = join(root, '.harness', 'runs', 'run-auto-stale', 'executions', 'auto', 'queue', `${heartbeatJob.job_id}.json`);
  await writeFile(
    heartbeatPath,
    `${JSON.stringify({
      ...heartbeatJob,
      status: 'running',
      worker: 'worker-alive',
      heartbeat_at: new Date(Date.now() - 1000).toISOString(),
      heartbeat_count: 1,
      updated_at: new Date(Date.now() - 1000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );

  const heartbeat = await recordAutoDriverWorkerHeartbeat({
    root,
    runId: 'run-auto-stale',
    jobId: heartbeatJob.job_id,
    actor: 'worker-alive'
  });
  const heartbeatEvents = await readEvents(join(root, '.harness', 'runs', 'run-auto-stale', 'events.jsonl'));

  assert.equal(heartbeat.status, 'running');
  assert.equal(heartbeat.heartbeat_count, 2);
  assert.equal(heartbeat.heartbeat_by, 'worker-alive');
  assert.equal(heartbeatEvents.some((event) => event.type === 'run.auto_driver.worker_heartbeat'), true);
});

test('Task scheduler handles stale running jobs, heartbeats, and lease renewal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-stale-'));
  await startRun({
    root,
    runId: 'run-task-stale',
    request: 'task stale worker validation',
    runRequest: {
      request: 'task stale worker validation',
      execution: {
        mode: 'manual',
        auto_advance: false
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const job = await enqueueTaskExecution({
    root,
    runId: 'run-task-stale',
    actor: 'task-scheduler-test'
  });
  const queuePath = join(root, '.harness', 'runs', 'run-task-stale', 'executions', 'tasks', 'queue', `${job.job_id}.json`);
  const staleJob = {
    ...job,
    status: 'running',
    worker: 'task-worker-lost',
    attempt_count: 1,
    heartbeat_at: new Date(Date.now() - 60000).toISOString(),
    updated_at: new Date(Date.now() - 60000).toISOString()
  };
  await writeFile(queuePath, `${JSON.stringify(staleJob, null, 2)}\n`, 'utf8');

  const scheduler = await runTaskScheduler({
    root,
    actor: 'task-scheduler-test',
    maxRuns: 1,
    staleJobMs: 1,
    retryLimit: 1
  });
  const failedJob = JSON.parse(await readFile(queuePath, 'utf8'));
  const events = await readEvents(join(root, '.harness', 'runs', 'run-task-stale', 'events.jsonl'));

  assert.equal(scheduler.failed_stale_job_count, 1);
  assert.equal(failedJob.status, 'failed');
  assert.equal(failedJob.error, 'stale_worker_heartbeat_retry_exhausted');
  assert.equal(events.some((event) => event.type === 'task.scheduler.failed_stale_job'), true);

  const heartbeatJob = await enqueueTaskExecution({
    root,
    runId: 'run-task-stale',
    actor: 'task-scheduler-test'
  });
  const heartbeatPath = join(root, '.harness', 'runs', 'run-task-stale', 'executions', 'tasks', 'queue', `${heartbeatJob.job_id}.json`);
  await writeFile(
    heartbeatPath,
    `${JSON.stringify({
      ...heartbeatJob,
      status: 'running',
      worker: 'task-worker-alive',
      heartbeat_at: new Date(Date.now() - 1000).toISOString(),
      heartbeat_count: 1,
      updated_at: new Date(Date.now() - 1000).toISOString()
    }, null, 2)}\n`,
    'utf8'
  );

  const leaseDir = join(root, '.harness', 'runs', 'run-task-stale', 'executions', 'tasks', 'leases');
  await mkdir(leaseDir, { recursive: true });
  const lease = {
    schema_version: 1,
    lease_id: 'tdl-active-test',
    job_id: heartbeatJob.job_id,
    run_id: 'run-task-stale',
    stage_id: heartbeatJob.stage_id,
    task_id: heartbeatJob.task_id,
    status: 'active',
    acquired_by: 'task-worker-alive',
    acquired_at: new Date(Date.now() - 1000).toISOString(),
    updated_at: new Date(Date.now() - 1000).toISOString(),
    expires_at: new Date(Date.now() + 1000).toISOString()
  };
  await writeFile(join(leaseDir, 'tdl-active-test.json'), `${JSON.stringify(lease, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'latest.json'), `${JSON.stringify(lease, null, 2)}\n`, 'utf8');

  const heartbeat = await recordTaskWorkerHeartbeat({
    root,
    runId: 'run-task-stale',
    jobId: heartbeatJob.job_id,
    actor: 'task-worker-alive'
  });
  const renewed = await renewTaskLease({
    root,
    runId: 'run-task-stale',
    leaseId: 'tdl-active-test',
    actor: 'task-worker-alive'
  });
  const heartbeatEvents = await readEvents(join(root, '.harness', 'runs', 'run-task-stale', 'events.jsonl'));

  assert.equal(heartbeat.status, 'running');
  assert.equal(heartbeat.heartbeat_count, 2);
  assert.equal(heartbeat.heartbeat_by, 'task-worker-alive');
  assert.equal(renewed.status, 'active');
  assert.equal(renewed.renewed_by, 'task-worker-alive');
  assert.equal(Date.parse(renewed.expires_at) > Date.parse(lease.expires_at), true);
  assert.equal(heartbeatEvents.some((event) => event.type === 'task.worker.heartbeat'), true);
  assert.equal(heartbeatEvents.some((event) => event.type === 'task.lease_renewed'), true);
});

test('runTaskWorker protects active task leases and skips completed task duplicates', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-task-lease-protect-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'task-lease-protect-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          tasks: [{ task_id: 'run-ci', capabilities: ['ci.run_check'] }]
        }
      ],
      gates: [{ gate_id: 'ci-check', required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }] }],
      capability_bindings: [
        { capability_id: 'ci.run_check', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.run_check', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  const instance = await createInstance({ root, packageLockPath: compiled.packageLockPath, request: 'task lease protection' });
  await startRun({
    root,
    runId: 'run-task-lease-protect',
    request: 'task lease protection',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      request: 'task lease protection',
      inputs: {
        'ci.run_check': {
          check: 'lease',
          command: process.execPath,
          args: ['-e', 'console.log("lease-protect")']
        }
      },
      execution: { mode: 'automatic', auto_advance: true },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const blockedJob = await enqueueTaskExecution({
    root,
    runId: 'run-task-lease-protect',
    taskId: 'run-ci',
    actor: 'lease-test'
  });
  const leaseDir = join(root, '.harness', 'runs', 'run-task-lease-protect', 'executions', 'tasks', 'leases');
  await mkdir(leaseDir, { recursive: true });
  const activeLease = {
    schema_version: 1,
    lease_id: 'tdl-conflict',
    job_id: 'tdj-conflict',
    run_id: 'run-task-lease-protect',
    stage_id: 'implementation',
    task_id: 'run-ci',
    status: 'active',
    acquired_by: 'worker-a',
    acquired_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 60000).toISOString()
  };
  await writeFile(join(leaseDir, 'tdl-conflict.json'), `${JSON.stringify(activeLease, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'latest.json'), `${JSON.stringify(activeLease, null, 2)}\n`, 'utf8');

  const blockedWorker = await runTaskWorker({
    root,
    runId: 'run-task-lease-protect',
    actor: 'worker-b'
  });
  const blockedRecord = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-task-lease-protect', 'executions', 'tasks', 'queue', `${blockedJob.job_id}.json`), 'utf8')
  );
  const blockedEvents = await readEvents(join(root, '.harness', 'runs', 'run-task-lease-protect', 'events.jsonl'));

  assert.equal(blockedWorker.results[0].job.status, 'blocked');
  assert.equal(blockedRecord.reason, 'task_active_lease_exists');
  assert.equal(blockedEvents.some((event) => event.type === 'task.worker.blocked'), true);

  const executableJob = await enqueueTaskExecution({
    root,
    runId: 'run-task-lease-protect',
    taskId: 'run-ci',
    actor: 'lease-test'
  });
  const expiredLease = {
    ...activeLease,
    lease_id: 'tdl-expired',
    status: 'active',
    expires_at: new Date(Date.now() - 1000).toISOString()
  };
  await writeFile(join(leaseDir, 'tdl-conflict.json'), `${JSON.stringify({ ...activeLease, status: 'released' }, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'tdl-expired.json'), `${JSON.stringify(expiredLease, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'latest.json'), `${JSON.stringify(expiredLease, null, 2)}\n`, 'utf8');

  const completedWorker = await runTaskWorker({
    root,
    runId: 'run-task-lease-protect',
    actor: 'worker-c'
  });
  const executableRecord = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-task-lease-protect', 'executions', 'tasks', 'queue', `${executableJob.job_id}.json`), 'utf8')
  );
  const expiredRecord = JSON.parse(await readFile(join(leaseDir, 'tdl-expired.json'), 'utf8'));
  const completedEvents = await readEvents(join(root, '.harness', 'runs', 'run-task-lease-protect', 'events.jsonl'));

  assert.equal(completedWorker.results[0].job.status, 'completed');
  assert.equal(executableRecord.status, 'completed');
  assert.equal(expiredRecord.status, 'expired');
  assert.equal(completedEvents.some((event) => event.type === 'task.lease_expired'), true);
  assert.equal((await statusRun({ root, runId: 'run-task-lease-protect' })).status, 'completed');

  const duplicateJob = await enqueueTaskExecution({
    root,
    runId: 'run-task-lease-protect',
    taskId: 'run-ci',
    actor: 'lease-test'
  });
  const skippedWorker = await runTaskWorker({
    root,
    runId: 'run-task-lease-protect',
    actor: 'worker-d'
  });
  const duplicateRecord = JSON.parse(
    await readFile(join(root, '.harness', 'runs', 'run-task-lease-protect', 'executions', 'tasks', 'queue', `${duplicateJob.job_id}.json`), 'utf8')
  );
  const skippedEvents = await readEvents(join(root, '.harness', 'runs', 'run-task-lease-protect', 'events.jsonl'));

  assert.equal(skippedWorker.results[0].job.status, 'skipped');
  assert.equal(duplicateRecord.reason, 'task_already_completed');
  assert.equal(skippedEvents.some((event) => event.type === 'task.worker.skipped'), true);
});

test('executeRunAutoDriver protects active leases and renews them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-auto-driver-lease-protect-'));
  const run = await startRun({
    root,
    runId: 'run-auto-driver-lease-protect',
    request: 'auto driver active lease protection',
    runRequest: {
      request: 'auto driver active lease protection',
      execution: {
        mode: 'automatic',
        auto_advance: true
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const leaseDir = join(run.runDir, 'executions', 'auto', 'leases');
  await mkdir(leaseDir, { recursive: true });
  const lease = {
    schema_version: 1,
    lease_id: 'adl-active-test',
    driver_id: 'auto-driver-active-test',
    run_id: 'run-auto-driver-lease-protect',
    status: 'active',
    acquired_by: 'worker-1',
    acquired_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 300000).toISOString(),
    stage_limit: 1,
    remaining_stage_limit: 1
  };
  await writeFile(join(leaseDir, 'adl-active-test.json'), `${JSON.stringify(lease, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'latest.json'), `${JSON.stringify(lease, null, 2)}\n`, 'utf8');

  await assert.rejects(
    () => executeRunAutoDriver({ root, runId: 'run-auto-driver-lease-protect', actor: 'worker-2' }),
    /active lease already exists/
  );
  const renewed = await renewRunAutoDriverLease({
    root,
    runId: 'run-auto-driver-lease-protect',
    leaseId: 'adl-active-test',
    actor: 'worker-1'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(renewed.status, 'active');
  assert.equal(renewed.renewed_by, 'worker-1');
  assert.equal(Date.parse(renewed.expires_at) > Date.parse(lease.expires_at), true);
  assert.equal(events.some((event) => event.type === 'run.auto_driver.lease_renewed'), true);
});

test('executeCurrentStage blocks before capability execution when Hook Gateway policy denies the capability slot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-stage-hook-deny-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'stage-hook-deny-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['ci-check'],
          capabilities: ['ci.run_check']
        }
      ],
      gates: [
        {
          gate_id: 'ci-check',
          required_evidence: [{ kind: 'adapter_result', subject: 'ci check' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'ci.run_check',
          adapter_id: 'ci',
          operation: 'run_check',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'stage.execute',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'deny',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'stage hook deny validation'
  });
  await startRun({
    root,
    runId: 'run-stage-hook-deny',
    request: 'stage hook deny validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const execution = await executeCurrentStage({
    root,
    runId: 'run-stage-hook-deny',
    inputs: {
      'ci.run_check': {
        check: 'unit',
        command: process.execPath,
        args: ['-e', 'console.log("should-not-run")']
      }
    }
  });
  const state = await statusRun({ root, runId: 'run-stage-hook-deny' });
  const events = await readEvents(join(root, '.harness', 'runs', 'run-stage-hook-deny', 'events.jsonl'));
  const evidence = await listEvidence({ root, runId: 'run-stage-hook-deny' });
  const adapterEvidence = evidence.filter((record) => record.kind === 'adapter_result');
  const hookEvidence = evidence.filter((record) => record.kind === 'hook_gateway');
  const deniedHook = hookEvidence.find((record) => record.subject === 'before_capability');

  assert.equal(execution.status, 'blocked');
  assert.equal(execution.capabilities[0].status, 'blocked');
  assert.equal(execution.capabilities[0].reason, 'before_capability_hook_blocked');
  assert.equal(execution.hooks.find((hook) => hook.internal_slot === 'before_capability').status, 'blocked');
  assert.equal(adapterEvidence.length, 0);
  assert.equal(deniedHook.payload.policy_effect, 'deny');
  assert.equal(events.some((event) => event.type === 'hook.gateway.blocked'), true);
  assert.equal(state.status, 'blocked');
  assert.equal(state.blocked_reason, 'hook_policy_denied');
});

test('adapter invoke CLI can execute a local mcp invoke adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-mcp-adapter-exec-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'mcp-adapter-execute-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['mcp-call'],
          capabilities: ['mcp.invoke']
        }
      ],
      gates: [
        {
          gate_id: 'mcp-call',
          required_evidence: [{ kind: 'adapter_result', subject: 'mcp tool' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'mcp.invoke',
          adapter_id: 'mcp',
          operation: 'invoke',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'mcp.invoke',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'mcp adapter execution validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'mcp adapter execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'mcp',
    '--operation',
    'invoke',
    '--capability',
    'mcp.invoke',
    '--subject',
    'mcp tool',
    '--execute-adapter',
    '--input-json',
    '{"tool":"repo.inspect","command":"node","args":["-e","console.log(\\\"mcp-ok\\\")"]}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'mcp_call');
  assert.equal(result.record.payload.normalized_result.summary, 'repo.inspect');
  assert.equal(result.record.payload.normalized_result.refs[0].kind, 'mcp_tool');
  assert.equal(result.record.payload.normalized_result.refs[0].value, 'repo.inspect');
  assert.equal(result.record.payload.normalized_result.metrics.duration_ms >= 0, true);
  assert.equal(result.record.payload.output_hash.length, 64);
  assert.equal(report.status, 'pass');
});

test('adapter invoke CLI can execute a local mcp read_resource adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-mcp-resource-exec-'));
  await mkdir(join(root, 'context'), { recursive: true });
  await writeFile(join(root, 'context', 'design.md'), '# Design\n\nHarness resource facts.\n', 'utf8');
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'mcp-resource-execute-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['mcp-resource'],
          capabilities: ['mcp.read_resource']
        }
      ],
      gates: [
        {
          gate_id: 'mcp-resource',
          required_evidence: [{ kind: 'adapter_result', subject: 'mcp resource' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'mcp.read_resource',
          adapter_id: 'mcp',
          operation: 'read_resource',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'mcp.read_resource',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'mcp resource execution validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'mcp resource execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'mcp',
    '--operation',
    'read_resource',
    '--capability',
    'mcp.read_resource',
    '--subject',
    'mcp resource',
    '--execute-adapter',
    '--input-json',
    '{"resource":"context/design.md","path":"context/design.md"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'mcp_call');
  assert.equal(result.record.payload.normalized_result.summary, 'context/design.md');
  assert.equal(result.record.payload.normalized_result.refs[0].kind, 'mcp_resource');
  assert.equal(result.record.payload.normalized_result.refs[0].value, 'context/design.md');
  assert.equal(result.record.payload.normalized_result.metrics.bytes > 0, true);
  assert.equal(result.record.payload.output_hash.length, 64);
  assert.equal(report.status, 'pass');
});

test('adapter invoke CLI blocks mcp read_resource paths outside the harness root', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-mcp-resource-escape-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'mcp-resource-escape-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['mcp-resource'],
          capabilities: ['mcp.read_resource']
        }
      ],
      gates: [
        {
          gate_id: 'mcp-resource',
          required_evidence: [{ kind: 'adapter_result', subject: 'mcp resource' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'mcp.read_resource',
          adapter_id: 'mcp',
          operation: 'read_resource',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'mcp.read_resource',
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'mcp resource escape validation'
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'mcp resource escape validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'mcp',
    '--operation',
    'read_resource',
    '--capability',
    'mcp.read_resource',
    '--subject',
    'mcp resource',
    '--execute-adapter',
    '--input-json',
    '{"resource":"outside","path":"../outside.md"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.status, 'blocked');
  assert.equal(result.reason, 'instance_policy_violation');
  assert.equal(result.record.kind, 'policy_violation');
  assert.equal(result.record.payload.boundary.violations[0].reason, 'instance_target_path_outside_workspace');
  assert.equal(events.some((event) => event.type === 'adapter.invocation.completed'), false);
  assert.equal(events.some((event) => event.type === 'evidence.created' && event.result.kind === 'policy_violation'), true);
  assert.equal(report.status, 'fail');
});

test('adapter invoke CLI can execute a human approval record_decision adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-human-approval-exec-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'human-approval-execute-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['human-decision'],
          capabilities: ['human_approval.record_decision']
        }
      ],
      gates: [
        {
          gate_id: 'human-decision',
          required_evidence: [{ kind: 'adapter_result', subject: 'human decision' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'human_approval.record_decision',
          adapter_id: 'human_approval',
          operation: 'record_decision',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'human_approval.record_decision',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'human approval adapter execution validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'human approval adapter execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'human_approval',
    '--operation',
    'record_decision',
    '--capability',
    'human_approval.record_decision',
    '--subject',
    'human decision',
    '--execute-adapter',
    '--input-json',
    '{"decision":"approved","approver":"architect","reason":"design accepted","scope":"implementation"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'human_decision');
  assert.equal(result.record.payload.normalized_result.summary, 'approved');
  assert.equal(result.record.payload.normalized_result.refs[0].kind, 'decision');
  assert.equal(result.record.payload.normalized_result.refs[0].value, 'approved');
  assert.equal(result.record.payload.normalized_result.refs[1].kind, 'approver');
  assert.equal(result.record.payload.normalized_result.refs[1].value, 'architect');
  assert.equal(result.record.payload.output_hash.length, 64);
  assert.equal(report.status, 'pass');
});

test('adapter invoke CLI rejects invalid human approval decisions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-human-approval-invalid-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'human-approval-invalid-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['human-decision'],
          capabilities: ['human_approval.record_decision']
        }
      ],
      gates: [
        {
          gate_id: 'human-decision',
          required_evidence: [{ kind: 'adapter_result', subject: 'human decision' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'human_approval.record_decision',
          adapter_id: 'human_approval',
          operation: 'record_decision',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'human_approval.record_decision',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'human approval invalid decision validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'human approval invalid decision validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'human_approval',
    '--operation',
    'record_decision',
    '--capability',
    'human_approval.record_decision',
    '--subject',
    'human decision',
    '--execute-adapter',
    '--input-json',
    '{"decision":"maybe","approver":"architect","reason":"unclear"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'invalid');
  assert.equal(result.record.payload.status, 'failed');
  assert.equal(result.record.payload.normalized_result.kind, 'human_decision');
  assert.match(result.record.payload.error.message, /requires decision approved or rejected/);
  assert.equal(report.status, 'fail');
});

test('adapter invoke CLI can execute a human approval request_decision adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-human-request-exec-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'human-approval-request-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['human-request'],
          capabilities: ['human_approval.request_decision']
        }
      ],
      gates: [
        {
          gate_id: 'human-request',
          required_evidence: [{ kind: 'adapter_result', subject: 'approval request' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'human_approval.request_decision',
          adapter_id: 'human_approval',
          operation: 'request_decision',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'human_approval.request_decision',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'human approval request adapter execution validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'human approval request adapter execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'human_approval',
    '--operation',
    'request_decision',
    '--capability',
    'human_approval.request_decision',
    '--subject',
    'approval request',
    '--execute-adapter',
    '--input-json',
    '{"request":"Review implementation plan","approver_group":"architecture","scope":"implementation"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'human_decision');
  assert.equal(result.record.payload.normalized_result.summary, 'pending');
  assert.equal(result.record.payload.normalized_result.refs[0].kind, 'decision');
  assert.equal(result.record.payload.normalized_result.refs[0].value, 'pending');
  assert.equal(result.record.payload.normalized_result.refs[1].kind, 'approver');
  assert.equal(result.record.payload.normalized_result.refs[1].value, 'architecture');
  assert.match(result.record.payload.output_hash, /^[a-f0-9]{64}$/);
  assert.equal(report.status, 'pass');
});

test('adapter invoke CLI rejects human approval requests without an approver group', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-human-request-invalid-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'human-approval-request-invalid-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['human-request'],
          capabilities: ['human_approval.request_decision']
        }
      ],
      gates: [
        {
          gate_id: 'human-request',
          required_evidence: [{ kind: 'adapter_result', subject: 'approval request' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'human_approval.request_decision',
          adapter_id: 'human_approval',
          operation: 'request_decision',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'human_approval.request_decision',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'human approval request invalid validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'human approval request invalid validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'human_approval',
    '--operation',
    'request_decision',
    '--capability',
    'human_approval.request_decision',
    '--subject',
    'approval request',
    '--execute-adapter',
    '--input-json',
    '{"request":"Review implementation plan"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(result.status, 'invalid');
  assert.equal(result.record.payload.status, 'failed');
  assert.equal(result.record.payload.normalized_result.kind, 'human_decision');
  assert.match(result.record.payload.error.message, /requires input.approver_group/);
  assert.equal(report.status, 'fail');
});

test('adapter invoke CLI can execute a real git commit adapter', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-git-adapter-exec-'));
  await execFileAsync('git', ['init'], { cwd: root });
  await execFileAsync('git', ['config', 'user.email', 'harness@example.invalid'], { cwd: root });
  await execFileAsync('git', ['config', 'user.name', 'Harness Runtime'], { cwd: root });
  await writeFile(join(root, 'README.md'), '# Harness Git Adapter\n', 'utf8');

  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'git-adapter-execute-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['git-commit'],
          capabilities: ['git.commit']
        }
      ],
      gates: [
        {
          gate_id: 'git-commit',
          required_evidence: [{ kind: 'adapter_result', subject: 'git commit' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'git.commit',
          adapter_id: 'git',
          operation: 'commit',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'git.commit',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'git adapter execution validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'git adapter execution validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runCli([
    'adapter',
    'invoke',
    '--root',
    root,
    '--run-id',
    'latest',
    '--adapter-id',
    'git',
    '--operation',
    'commit',
    '--capability',
    'git.commit',
    '--subject',
    'git commit',
    '--execute-adapter',
    '--input-json',
    '{"message":"harness managed commit"}'
  ]);
  const report = await validateRunById({ root, runId: 'latest' });
  const gitHead = (await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim();

  assert.equal(result.status, 'valid');
  assert.equal(result.record.payload.normalized_result.kind, 'git_commit');
  assert.equal(result.record.payload.normalized_result.refs[0].value, gitHead);
  assert.equal(result.record.payload.normalized_result.summary, 'harness managed commit');
  assert.equal(report.status, 'pass');
});

test('validateRunById verifies adapter invocation approval references', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-adapter-approval-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'adapter-approval-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['git-commit'],
          capabilities: ['git.commit']
        }
      ],
      gates: [
        {
          gate_id: 'git-commit',
          required_evidence: [{ kind: 'adapter_result', subject: 'git commit' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'git.commit',
          adapter_id: 'git',
          operation: 'commit',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'git.commit',
            resource_scope: 'repo',
            effect: 'require_approval',
            enforceability: 'enforced',
            reason: 'commit_needs_review'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'adapter approval validation'
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'adapter approval validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const requested = await recordAdapterInvocation({
    root,
    runId: 'latest',
    adapterId: 'git',
    operation: 'commit',
    capability: 'git.commit',
    subject: 'git commit',
    status: 'success'
  });
  const decision = await recordApprovalDecision({
    root,
    runId: 'latest',
    approvalId: requested.approval.approval_id,
    decision: 'approve',
    approver: 'reviewer',
    reason: 'commit approved'
  });
  await recordAdapterInvocation({
    root,
    runId: 'latest',
    adapterId: 'git',
    operation: 'commit',
    capability: 'git.commit',
    subject: 'git commit',
    status: 'success'
  });
  await writeFile(
    join(run.runDir, 'approvals', `${requested.approval.approval_id}.json`),
    `${JSON.stringify({ ...decision, status: 'pending' }, null, 2)}\n`,
    'utf8'
  );

  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(report.status, 'fail');
  assert.equal(report.failures.some((failure) => failure.reason === 'approval_not_approved'), true);
});

test('recordCommandEvidence records a policy decision before command event', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-policy-'));
  await initWorkspace({ root });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'policy validation'
  });

  await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const policyEvent = events.find((event) => event.type === 'policy.evaluated');
  const commandEvent = events.find((event) => event.type === 'command.completed');

  assert.equal(policyEvent.result.effect, 'allow');
  assert.equal(commandEvent.result.policy_decision_id, policyEvent.result.policy_decision_id);
});

test('recordCommandEvidence blocks a command denied by package policy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-policy-deny-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'deny-command-flow',
      version: '1.0.0',
      policy: {
        rules: [
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'deny',
            enforceability: 'enforced',
            reason: 'tests_disabled_for_policy_check'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'policy deny validation'
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'policy deny validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(result.status, 'blocked');
  assert.equal(result.policy.effect, 'deny');
  assert.equal(events.some((event) => event.type === 'command.completed'), false);
  assert.equal(events.some((event) => event.type === 'evidence.created'), false);
  assert.equal(events.some((event) => event.type === 'action.blocked'), true);
  assert.equal(status.status, 'blocked');
  assert.equal(status.blocked_reason, 'policy_denied');
});

test('recordCommandEvidence blocks a command with unsupported package policy coverage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-policy-unsupported-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'unsupported-command-flow',
      version: '1.0.0',
      policy: { rules: [] }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'policy unsupported validation'
  });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'policy unsupported validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });

  assert.equal(result.status, 'blocked');
  assert.equal(result.policy.effect, 'unsupported_block');
});

test('recordCommandEvidence writes violation evidence when command target escapes instance scope', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-instance-target-policy-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'instance-target-policy-flow',
      version: '1.0.0',
      policy: {
        rules: [
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'instance target policy validation',
    instanceConfig: {
      target_paths: ['src'],
      permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }]
    }
  });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'instance target policy validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass',
    targetPath: 'docs/readme.md'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(result.status, 'blocked');
  assert.equal(result.reason, 'instance_policy_violation');
  assert.equal(result.record.kind, 'policy_violation');
  assert.equal(result.record.payload.boundary.violations[0].reason, 'instance_target_path_out_of_scope');
  assert.equal(result.record.payload.boundary.target_path, 'docs/readme.md');
  assert.equal(events.some((event) => event.type === 'command.completed'), false);
  assert.equal(events.some((event) => event.type === 'evidence.created' && event.result.kind === 'policy_violation'), true);
  assert.equal(status.status, 'blocked');
  assert.equal(status.blocked_reason, 'instance_policy_violation');
});

test('recordCommandEvidence requests structured approval before an approval-gated command', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-approval-request-'));
  const { run } = await startApprovalRun({ root, runId: 'run-fixed' });

  const result = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(result.status, 'approval_required');
  assert.match(result.approval.approval_id, /^ap-/);
  assert.equal(events.some((event) => event.type === 'approval.requested'), true);
  assert.equal(events.some((event) => event.type === 'command.completed'), false);
  assert.equal(status.status, 'blocked');
  assert.equal(status.blocked_reason, 'approval_required');
  assert.equal(existsSync(join(run.runDir, 'approvals', `${result.approval.approval_id}.json`)), true);
});

test('approved command policy lets the command evidence satisfy the gate', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-approval-approved-'));
  const { run } = await startApprovalRun({ root, runId: 'run-fixed' });
  const requested = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });

  const decision = await recordApprovalDecision({
    root,
    runId: 'latest',
    approvalId: requested.approval.approval_id,
    decision: 'approve',
    approver: 'reviewer',
    reason: 'test evidence command allowed'
  });
  const evidence = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  const report = await validateRunById({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const commandEvent = events.find((event) => event.type === 'command.completed');

  assert.equal(decision.status, 'approved');
  assert.equal(evidence.record.validation_status, 'valid');
  assert.equal(commandEvent.result.approval_id, requested.approval.approval_id);
  assert.equal(report.status, 'pass');
});

test('validateRunById fails when a command approval file is missing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-approval-missing-'));
  const { run } = await startApprovalRun({ root, runId: 'run-fixed' });
  const requested = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  await recordApprovalDecision({
    root,
    runId: 'latest',
    approvalId: requested.approval.approval_id,
    decision: 'approve',
    approver: 'reviewer',
    reason: 'approved'
  });
  await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  await writeFile(
    join(run.runDir, 'approvals', `${requested.approval.approval_id}.json`),
    '',
    'utf8'
  );

  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(report.status, 'fail');
  assert.equal(report.failures.some((failure) => failure.reason === 'approval_record_invalid'), true);
});

test('validateRunById fails when a command approval is no longer approved', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-approval-drift-'));
  const { run } = await startApprovalRun({ root, runId: 'run-fixed' });
  const requested = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  const decision = await recordApprovalDecision({
    root,
    runId: 'latest',
    approvalId: requested.approval.approval_id,
    decision: 'approve',
    approver: 'reviewer',
    reason: 'approved'
  });
  await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
  await writeFile(
    join(run.runDir, 'approvals', `${requested.approval.approval_id}.json`),
    `${JSON.stringify({ ...decision, status: 'pending' }, null, 2)}\n`,
    'utf8'
  );

  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(report.status, 'fail');
  assert.equal(report.failures.some((failure) => failure.reason === 'approval_not_approved'), true);
});

test('approval decide CLI records a structured approval decision', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-approval-cli-'));
  await startApprovalRun({ root, runId: 'run-fixed' });
  const requested = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });

  const decision = await runCli([
    'approval',
    'decide',
    '--root',
    root,
    '--run-id',
    'latest',
    '--approval-id',
    requested.approval.approval_id,
    '--decision',
    'approve',
    '--approver',
    'reviewer',
    '--reason',
    'CLI approval'
  ]);

  assert.equal(decision.status, 'approved');
  assert.equal(decision.approver, 'reviewer');
  assert.equal(decision.reason, 'CLI approval');
});

test('failed command evidence leaves required command gate blocked', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-failed-evidence-'));
  await initWorkspace({ root });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'self loop validation'
  });

  const evidence = await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 1,
    stderr: 'tests failed'
  });
  const report = await validateRunById({ root, runId: 'latest' });
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(evidence.record.validation_status, 'invalid');
  assert.equal(report.status, 'fail');
  assert.equal(status.status, 'blocked');
  assert.equal(status.blocked_reason, 'missing_required_evidence');
});

async function startApprovalRun({ root, runId }) {
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'approval-command-flow',
      version: '1.0.0',
      policy: {
        rules: [
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'require_approval',
            enforceability: 'enforced',
            reason: 'command_needs_human_approval'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'approval validation'
  });
  const run = await startRun({
    root,
    runId,
    request: 'approval validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  return { compiled, instance, run };
}

async function createCodeAgentCliExecutionRun({ root, runId }) {
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: `codeagentcli-execution-${runId}`,
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['runtime-host'],
          capabilities: ['codeagentcli.execute']
        }
      ],
      gates: [
        {
          gate_id: 'runtime-host',
          required_evidence: [{ kind: 'adapter_result', subject: 'codeagentcli execute' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: 'codeagentcli.execute',
          adapter_id: 'codeagentcli',
          operation: 'execute',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'codeagentcli.execute',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'codeagentcli failure and timeout validation',
    instanceConfig: {
      permissions: [
        {
          capability: 'codeagentcli.execute',
          resource_scope: 'repo',
          effect: 'allow',
          enforceability: 'enforced'
        }
      ],
      adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', operations: ['execute'] }]
    }
  });
  return startRun({
    root,
    runId,
    request: 'codeagentcli failure and timeout validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
}

test('run id rejects path traversal segments', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-safe-id-'));
  await initWorkspace({ root });

  await assert.rejects(
    () =>
      startRun({
        root,
        runId: '..\\escape',
        request: 'unsafe id validation'
      }),
    /Invalid run id/
  );
});

test('validateRunById detects package lock hash drift', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-lock-drift-'));
  await initWorkspace({ root });
  const run = await startRun({
    root,
    runId: 'run-fixed',
    request: 'lock drift validation'
  });
  const packageLockPath = join(run.runDir, 'package.lock.json');
  const packageLock = JSON.parse(await readFile(packageLockPath, 'utf8'));
  packageLock.gates = [];
  await writeFile(packageLockPath, `${JSON.stringify(packageLock, null, 2)}\n`, 'utf8');

  const report = await validateRunById({ root, runId: 'run-fixed' });

  assert.equal(report.status, 'fail');
  assert.equal(report.failures.some((failure) => failure.reason === 'package_lock_hash_mismatch'), true);
});

test('successful revalidation clears previous blocked projection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-revalidate-'));
  await initWorkspace({ root });
  await startRun({
    root,
    runId: 'run-fixed',
    request: 'self loop validation'
  });
  await validateRunById({ root, runId: 'latest' });
  assert.equal((await statusRun({ root, runId: 'latest' })).status, 'blocked');

  await recordCommandEvidence({
    root,
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: '24 tests pass'
  });
  await validateRunById({ root, runId: 'latest' });
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(status.status, 'validated');
  assert.equal('blocked_reason' in status, false);
});
