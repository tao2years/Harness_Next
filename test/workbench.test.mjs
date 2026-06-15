import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonicalJson, sha256Hex } from '../src/core/hash.mjs';
import {
  compilePackage,
  createInstance,
  enqueueRunAutoDriver,
  enqueueTaskExecution,
  executeCurrentStage,
  executeRunAutoDriver,
  generateGovernanceAuditReport,
  recordAutoDriverWorkerHeartbeat,
  runAutoDriverScheduler,
  runAutoDriverSchedulerDaemon,
  runTaskSchedulerDaemon,
  startLifecycleRun,
  startRun
} from '../src/runtime/kernel.mjs';
import { runCli } from '../scripts/harness-next.mjs';
import { runHookBridge } from '../scripts/hook-bridge.mjs';
import { buildGovernanceAuditReportDetail, buildLifecycleDetail, buildWorkbenchSnapshot } from '../src/workbench/model.mjs';
import { createWorkbenchServer } from '../src/workbench/server.mjs';

test('workbench snapshot summarizes registry packages instances and runs from harness facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-snapshot-'));
  await writeFile(join(root, 'design.md'), '# Design\n\nWorkbench context.\n', 'utf8');
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-flow',
      version: '1.0.0',
      entry_stage: 'design',
      stages: [
        { stage_id: 'design', gates: ['design-doc'] },
        { stage_id: 'implementation', gates: ['tests'] }
      ],
      transitions: [{ from: 'design', to: 'implementation', condition: 'design-doc.pass' }],
      gates: [
        { gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] },
        { gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }
      ],
      context: {
        items: [
          {
            context_id: 'design-context',
            source: 'repo_file',
            path: 'design.md',
            required: true,
            lifecycle: ['load', 'inject', 'freeze'],
            stage_refs: ['design']
          }
        ]
      }
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-flow',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1',
    '--request',
    'design workbench flow',
    '--instance-config-json',
    JSON.stringify({
      repo_set: [{ repo_id: 'primary', root: '.', branch: 'main', role: 'primary' }],
      target_paths: ['.'],
      permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
      adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local', operations: ['execute'] }],
      secret_profile: { profile_id: 'none', required: false },
      delivery_settings: { mode: 'manual', auto_advance: false }
    })
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-workbench',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'design workbench flow'
  ]);
  await runCli([
    'package',
    'audit-anchor',
    '--root',
    root,
    '--provider',
    'local_file',
    '--subject',
    'organization.registry',
    '--actor',
    'workbench-test'
  ]);

  const snapshot = await buildWorkbenchSnapshot({ root });

  assert.equal(snapshot.workspace.root, root);
  assert.equal(snapshot.packages[0].package_id, 'workbench-flow');
  assert.equal(snapshot.packages[0].latest, '1.0.0');
  assert.equal(snapshot.packages[0].versions[0].status, 'published');
  assert.equal(snapshot.instances[0].instance_id, installed.instanceId);
  assert.equal(snapshot.instances[0].package_ref.package_id, 'workbench-flow');
  assert.equal(snapshot.instances[0].registry_ref.resolved_version, '1.0.0');
  assert.equal(snapshot.instances[0].repo_set[0].repo_id, 'primary');
  assert.equal(snapshot.instances[0].repo_set[0].branch, 'main');
  assert.deepEqual(snapshot.instances[0].target_paths, ['.']);
  assert.equal(snapshot.instances[0].permissions[0].capability, 'bash_command');
  assert.equal(snapshot.instances[0].adapter_bindings[0].adapter_id, 'codeagentcli');
  assert.equal(snapshot.instances[0].delivery_settings.mode, 'manual');
  assert.equal(snapshot.runs[0].run_id, 'run-workbench');
  assert.equal(snapshot.runs[0].status, 'running');
  assert.equal(snapshot.runs[0].current_stage, 'design');
  assert.equal(snapshot.runs[0].repo_set[0].repo_id, 'primary');
  assert.equal(snapshot.runs[0].adapter_bindings[0].operations[0], 'execute');
  assert.equal(snapshot.runs[0].stage_graph.entry_stage, 'design');
  assert.equal(snapshot.runs[0].stage_graph.stages.length, 2);
  assert.equal(snapshot.runs[0].stage_graph.stages[0].status, 'current');
  assert.equal(snapshot.runs[0].stage_graph.transitions[0].condition, 'design-doc.pass');
  assert.equal(snapshot.latest_run.run_id, 'run-workbench');
  assert.equal(snapshot.contexts[0].run_id, 'run-workbench');
  assert.equal(snapshot.contexts[0].item_count, 1);
  assert.equal(snapshot.contexts[0].loaded_count, 1);
  assert.equal(snapshot.contexts[0].injected_count, 1);
  assert.equal(snapshot.contexts[0].frozen_count, 1);
  assert.equal(snapshot.contexts[0].items[0].context_id, 'design-context');
  assert.equal(snapshot.contexts[0].items[0].status, 'frozen');
  assert.match(snapshot.contexts[0].items[0].context_hash, /^[a-f0-9]{64}$/);
  assert.equal(snapshot.contexts[0].items[0].events.loaded.type, 'context.loaded');
  assert.equal(snapshot.contexts[0].items[0].events.injected.type, 'context.injected');
  assert.equal(snapshot.contexts[0].items[0].events.frozen.type, 'context.frozen');
  assert.equal(snapshot.governance.audit.registry_event_log.status, 'valid');
  assert.equal(snapshot.governance.audit.registry_event_log.event_count, 1);
  assert.equal(snapshot.governance.audit.coverage.registry_event_count, 1);
  assert.equal(snapshot.governance.audit.coverage.anchored_event_count, 1);
  assert.equal(snapshot.governance.audit.latest_anchor.subject, 'organization.registry');
  assert.equal(snapshot.governance.audit.anchor_chain.length, 1);
  assert.equal(snapshot.governance.audit.anchor_chain[0].signature.status, 'signed');
  assert.equal(snapshot.governance.audit.package_events[0].type, 'package.installed');
  assert.equal(snapshot.governance.audit.policy_snapshots[0].package_id, 'workbench-flow');
  assert.equal(snapshot.governance.audit.policy_snapshots[0].rule_count, 1);
  assert.match(snapshot.governance.audit.policy_snapshots[0].latest_registry_event_hash, /^[a-f0-9]{64}$/);
  assert.equal(snapshot.governance.audit.policy_snapshots[0].registry_events[0].type, 'package.installed');
  assert.equal(snapshot.governance.audit.policy_snapshots[0].registry_anchor_ref.status, 'anchored');
  assert.equal(snapshot.governance.audit.policy_snapshots[0].registry_anchor_ref.anchor_id, snapshot.governance.audit.latest_anchor.anchor_id);
  assert.equal(snapshot.governance.audit.instance_scopes[0].instance_id, installed.instanceId);
  assert.equal(snapshot.governance.audit.instance_scopes[0].permission_count, 1);
  assert.equal(snapshot.governance.audit.instance_scopes[0].enforced_permission_count, 1);
  assert.equal(snapshot.governance.audit.run_scopes[0].run_id, 'run-workbench');
  assert.equal(snapshot.governance.audit.run_scopes[0].adapter_count, 1);
});

test('workbench snapshot exposes Auto Driver scheduler and queue heartbeat facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-auto-scheduler-'));
  await startRun({
    root,
    runId: 'run-workbench-auto-scheduler',
    request: 'workbench auto scheduler visibility',
    runRequest: {
      request: 'workbench auto scheduler visibility',
      execution: {
        mode: 'manual',
        auto_advance: false
      },
      trace: { provider: 'ccrt', required: false }
    }
  });
  const job = await enqueueRunAutoDriver({
    root,
    runId: 'run-workbench-auto-scheduler',
    actor: 'snapshot-test'
  });
  const queuePath = join(root, '.harness', 'runs', 'run-workbench-auto-scheduler', 'executions', 'auto', 'queue', `${job.job_id}.json`);
  await writeFile(
    queuePath,
    `${JSON.stringify({
      ...job,
      status: 'running',
      worker: 'snapshot-worker',
      heartbeat_at: new Date().toISOString(),
      heartbeat_count: 1,
      updated_at: new Date().toISOString()
    }, null, 2)}\n`,
    'utf8'
  );
  await recordAutoDriverWorkerHeartbeat({
    root,
    runId: 'run-workbench-auto-scheduler',
    jobId: job.job_id,
    actor: 'snapshot-worker'
  });
  await runAutoDriverScheduler({
    root,
    actor: 'snapshot-scheduler',
    staleJobMs: 300000
  });
  await runAutoDriverSchedulerDaemon({
    root,
    actor: 'snapshot-daemon',
    intervalMs: 0,
    maxTicks: 1,
    staleJobMs: 300000
  });
  await enqueueTaskExecution({
    root,
    runId: 'run-workbench-auto-scheduler',
    actor: 'snapshot-task-scheduler'
  });
  await runTaskSchedulerDaemon({
    root,
    actor: 'snapshot-task-daemon',
    intervalMs: 0,
    maxTicks: 1,
    staleJobMs: 300000
  });

  const snapshot = await buildWorkbenchSnapshot({ root });

  assert.equal(snapshot.auto_driver_scheduler.latest.actor, 'snapshot-daemon:tick');
  assert.equal(snapshot.auto_driver_scheduler.latest.scanned_run_count, 1);
  assert.equal(snapshot.auto_driver_scheduler.daemon.actor, 'snapshot-daemon');
  assert.equal(snapshot.auto_driver_scheduler.daemon.tick_count, 1);
  assert.equal(snapshot.auto_driver_scheduler.daemon.interval_ms, 0);
  assert.equal(snapshot.auto_driver_scheduler.daemon.max_runs, 10);
  assert.equal(snapshot.auto_driver_scheduler.daemon.stale_job_ms, 300000);
  assert.equal(snapshot.auto_driver_scheduler.daemon.config_source.intervalMs, 'explicit_argument');
  assert.equal(snapshot.auto_driver_scheduler.daemon.config_source.maxRuns, 'default:project_profile.default_auto_driver_daemon');
  assert.equal(snapshot.auto_driver_scheduler.daemon_lock.status, 'released');
  assert.equal(snapshot.auto_driver_scheduler.event_log.status, 'valid');
  assert.equal(snapshot.task_scheduler.latest.actor, 'snapshot-task-daemon:tick');
  assert.equal(snapshot.task_scheduler.latest.processed_job_count, 1);
  assert.equal(snapshot.task_scheduler.daemon.actor, 'snapshot-task-daemon');
  assert.equal(snapshot.task_scheduler.daemon.tick_count, 1);
  assert.equal(snapshot.task_scheduler.daemon.interval_ms, 0);
  assert.equal(snapshot.task_scheduler.daemon.config_source.intervalMs, 'explicit_argument');
  assert.equal(snapshot.task_scheduler.daemon_lock.status, 'released');
  assert.equal(snapshot.task_scheduler.event_log.status, 'valid');
  assert.equal(snapshot.runs[0].auto_driver.queue[0].status, 'running');
  assert.equal(snapshot.runs[0].auto_driver.queue[0].heartbeat_count, 2);
  assert.equal(snapshot.runs[0].auto_driver.queue[0].worker, 'snapshot-worker');
});

test('workbench server serves the app shell and snapshot api', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-server-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-flow',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const appResponse = await fetch(`http://127.0.0.1:${port}/`);
    const app = await appResponse.text();
    const appScriptResponse = await fetch(`http://127.0.0.1:${port}/app.js`);
    const appScript = await appScriptResponse.text();
    const snapshotResponse = await fetch(`http://127.0.0.1:${port}/api/snapshot`);
    const snapshot = await snapshotResponse.json();
    const cloudConfigResponse = await fetch(`http://127.0.0.1:${port}/api/cloud-config`);
    const cloudConfigCenter = await cloudConfigResponse.json();
    const saveCloudConfigResponse = await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'run_request',
        actor: 'workbench-test',
        config: cloudConfigCenter.entries.find((entry) => entry.config_type === 'run_request').config
      })
    });
    const savedCloudConfig = await saveCloudConfigResponse.json();

    assert.equal(appResponse.status, 200);
    assert.equal(appScriptResponse.status, 200);
    assert.equal(cloudConfigResponse.status, 200);
    assert.equal(saveCloudConfigResponse.status, 201);
    assert.equal(savedCloudConfig.status, 'saved');
    assert.equal(snapshot.cloud_configs.entries.length, 4);
    assert.equal(snapshot.cloud_configs.entries[0].validation.ok, true);
    assert.match(app, /Harness_Next Workbench/);
    assert.match(app, /api\/snapshot/);
    assert.match(app, /云端配置契约/);
    assert.match(app, /id="cloud-config-form"/);
    assert.match(app, /id="cloud-configs"/);
    assert.match(app, /使用 HarnessSpec 草稿发布/);
    assert.match(app, /使用 HarnessSpec 草稿启动/);
    assert.match(app, /使用 InstanceConfig 草稿生成/);
    assert.match(app, /使用 RunRequest 草稿启动/);
    assert.match(app, /id="template-create-form"/);
    assert.match(app, /id="template-instantiate-form"/);
    assert.match(app, /id="template-publish-form"/);
    assert.match(app, /id="template-govern-form"/);
    assert.match(app, /id="templates"/);
    assert.match(app, /Lifecycle Orchestrator/);
    assert.match(app, /id="lifecycle-start-form"/);
    assert.match(app, /id="lifecycles"/);
    assert.match(app, /id="lifecycle-detail"/);
    assert.match(app, /id="instance-wizard-form"/);
    assert.match(app, /name="parameters_json"/);
    assert.match(app, /name="parameter_schema_json"/);
    assert.match(app, /name="parameter_defaults_json"/);
    assert.match(app, /name="template_version"/);
    assert.match(appScript, /api\/templates\/create/);
    assert.match(appScript, /api\/cloud-config\/save/);
    assert.match(appScript, /renderCloudConfigs/);
    assert.match(appScript, /renderCloudConfigGovernanceSummary/);
    assert.match(appScript, /Cloud Config Governance/);
    assert.match(appScript, /default_policy_sets/);
    assert.match(appScript, /cloud_config_invalid_count/);
    assert.match(appScript, /project_profile_default_policy_set_unresolved_count/);
    assert.match(appScript, /data-audit-finding-id/);
    assert.match(appScript, /cloud_config_schema_invalid/);
    assert.match(appScript, /populateCloudConfigEditor/);
    assert.match(appScript, /spec_source/);
    assert.match(appScript, /api\/templates\/instantiate/);
    assert.match(appScript, /api\/templates\/publish/);
    assert.match(appScript, /api\/templates\/promote/);
    assert.match(appScript, /api\/templates\/rollback/);
    assert.match(appScript, /api\/templates\/deprecate/);
    assert.match(appScript, /api\/lifecycle\/start/);
    assert.match(appScript, /api\/lifecycle\/detail/);
    assert.match(appScript, /api\/lifecycle\/recover/);
    assert.match(appScript, /renderApprovalSignal/);
    assert.match(app, /id="approval-signal"/);
    assert.match(appScript, /renderLifecycles/);
    assert.match(appScript, /loadLifecycleDetail/);
    assert.match(appScript, /renderLifecycleDetail/);
    assert.match(appScript, /Lifecycle Recovery/);
    assert.match(appScript, /Task DAG Readiness/);
    assert.match(appScript, /Task Runtime/);
    assert.match(appScript, /data-lifecycle-recover/);
    assert.match(appScript, /parseJsonObjectTextarea/);
    assert.match(appScript, /Template v/);
    assert.match(appScript, /renderTemplateChannels/);
    assert.match(appScript, /api\/instances\/wizard/);
    assert.match(appScript, /renderTemplates/);
    assert.match(app, /发布 Package/);
    assert.match(app, /name="spec_json"/);
    assert.match(app, /安装 Package/);
    assert.match(app, /name="package_id"/);
    assert.match(app, /启动 Run/);
    assert.match(app, /name="instance_id"/);
    assert.match(app, /Run 操作/);
    assert.match(app, /name="run_id"/);
    assert.match(appScript, /data-run-action="validate"/);
    assert.match(appScript, /data-run-action="recover"/);
    assert.match(appScript, /runInlineAction/);
    assert.match(appScript, /data-prefill-evidence/);
    assert.match(appScript, /prefillEvidenceFromRun/);
    assert.match(app, /Resume Stage/);
    assert.match(app, /Resume Auto Driver/);
    assert.match(app, /Queue Auto Driver/);
    assert.match(app, /Run Auto Worker/);
    assert.match(app, /Renew Auto Lease/);
    assert.match(appScript, /api\/runs\/resume-stage/);
    assert.match(appScript, /api\/runs\/resume-auto-driver/);
    assert.match(appScript, /api\/runs\/queue-auto-driver/);
    assert.match(appScript, /api\/runs\/auto-driver-worker/);
    assert.match(appScript, /api\/runs\/renew-auto-driver-lease/);
    assert.match(appScript, /Auto Scheduler/);
    assert.match(app, /Stage 图谱/);
    assert.match(app, /id="stage-graphs"/);
    assert.match(app, /id="governance-audit"/);
    assert.match(app, /Provider 管理/);
    assert.match(app, /id="provider-management"/);
    assert.match(app, /id="audit-report-form"/);
    assert.match(app, /id="audit-report-anchor-form"/);
    assert.match(app, /Provider URL/);
    assert.match(app, /id="audit-report-detail"/);
    assert.match(app, /生成审计报告/);
    assert.match(app, /id="context-lifecycle"/);
    assert.match(app, /id="context-detail"/);
    assert.match(app, /id="context-action-form"/);
    assert.match(appScript, /api\/contexts\/detail/);
    assert.match(appScript, /api\/contexts\/distill/);
    assert.match(appScript, /api\/contexts\/unload/);
    assert.match(appScript, /api\/contexts\/promote/);
    assert.match(appScript, /api\/contexts\/validate-drift/);
    assert.match(appScript, /api\/contexts\/govern/);
    assert.match(appScript, /api\/audit\/report/);
    assert.match(appScript, /api\/audit\/report\/anchor/);
    assert.match(appScript, /api\/audit\/report\/detail/);
    assert.match(appScript, /loadAuditReportDetail/);
    assert.match(appScript, /receipt verified registry\/report/);
    assert.match(appScript, /data-audit-finding-id/);
    assert.match(appScript, /Governance Audit Report/);
    assert.match(appScript, /renderGovernanceAudit/);
    assert.match(appScript, /renderProviderManagement/);
    assert.match(appScript, /Provider Trust Summary/);
    assert.match(appScript, /Provider Pin Policy/);
    assert.match(appScript, /api\/trust\/jwks-pin-policy/);
    assert.match(appScript, /Provider Refresh Recovery/);
    assert.match(appScript, /api\/trust\/jwks-refresh-recovery/);
    assert.match(appScript, /Provider Key Status/);
    assert.match(appScript, /Provider X\.509 Verification/);
    assert.match(appScript, /Receipt Online Verification/);
    assert.match(appScript, /api\/audit\/receipt\/verify/);
    assert.match(appScript, /receipt-online-verification-form/);
    assert.match(appScript, /receipt_verification/);
    assert.match(appScript, /provider_recovery/);
    assert.match(appScript, /audit_finding/);
    assert.match(appScript, /api\/evolution\/extract-governance/);
    assert.match(appScript, /evolution-governance-extract-form/);
    assert.match(appScript, /api\/evolution\/draft-review/);
    assert.match(appScript, /api\/evolution\/draft-apply/);
    assert.match(appScript, /evolution-draft-review-form/);
    assert.match(appScript, /evolution-draft-apply-form/);
    assert.match(appScript, /Formalized Evolution Governance/);
    assert.match(appScript, /Lifecycle Recovery Governance/);
    assert.match(appScript, /Task Scheduler Governance/);
    assert.match(appScript, /Task Queue/);
    assert.match(appScript, /Task Lease/);
    assert.match(appScript, /formalized_evolution/);
    assert.match(appScript, /renderContextLifecycle/);
    assert.match(appScript, /loadContextDetail/);
    assert.match(appScript, /renderContextDetail/);
    assert.match(appScript, /data-context-id/);
    assert.match(appScript, /Instance Policy Violations/);
    assert.match(app, /提交命令 Evidence/);
    assert.match(app, /提交文件 Evidence/);
    assert.match(app, /name="artifact_path"/);
    assert.match(app, /Evidence 浏览器/);
    assert.match(app, /Recovery 恢复中心/);
    assert.match(app, /restore_artifact_snapshots/);
    assert.match(app, /设计工作台/);
    assert.match(app, /name="change_id"/);
    assert.match(app, /发布变更 Package/);
    assert.match(app, /发布前审查/);
    assert.match(app, /Evolution 收件箱/);
    assert.match(app, /Trace 中心/);
    assert.match(app, /Adapter 注册表/);
    assert.equal(snapshotResponse.status, 200);
    assert.equal(snapshot.templates.some((template) => template.template_id === 'frontend-feature-delivery'), true);
    assert.equal(snapshot.packages[0].package_id, 'workbench-flow');
    assert.equal(snapshot.governance.audit.registry_event_log.status, 'empty');
    assert.equal(snapshot.governance.audit.anchor_providers.provider_count, 0);
    assert.equal(snapshot.governance.audit.provider_jwks_pin_policies.rule_count, 0);
    assert.equal(snapshot.governance.audit.provider_key_refreshes.refresh_count, 0);
    assert.equal(snapshot.governance.audit.provider_key_refresh_recoveries.recovery_count, 0);
    assert.equal(snapshot.governance.audit.provider_key_statuses.status_change_count, 0);
    assert.equal(snapshot.governance.audit.provider_x509_verifications.verification_count, 0);
    assert.equal(snapshot.governance.audit.anchor_receipt_verifications.verification_count, 0);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_count, 0);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_key_status_change_count, 0);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_x509_verification_count, 0);
    assert.equal(snapshot.governance.audit.coverage.anchor_receipt_online_verification_count, 0);
    assert.equal(snapshot.governance.audit.policy_snapshots[0].package_id, 'workbench-flow');
    assert.equal(snapshot.governance.audit.coverage.package_policy_count, 1);
    assert.deepEqual(snapshot.contexts, []);
    assert.equal(snapshot.adapters.length >= 1, true);
    assert.deepEqual(
      snapshot.adapters.map((adapter) => adapter.adapter_id),
      ['ci', 'codeagentcli', 'git', 'human_approval', 'mcp']
    );
    const codeagentcliAdapter = snapshot.adapters.find((adapter) => adapter.adapter_id === 'codeagentcli');
    assert.equal(codeagentcliAdapter.coverage.enforced, 2);
    assert.equal(codeagentcliAdapter.coverage.observed, 2);
    assert.deepEqual(snapshot.changes, []);
    assert.deepEqual(snapshot.evolution.candidates, []);
    assert.deepEqual(snapshot.traces, []);
    assert.deepEqual(snapshot.lifecycles, []);
  } finally {
    await close(server);
  }
});

test('workbench snapshot exposes pending approval signals for stage and auto driver', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-approval-signal-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-approval-signal',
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
            effect: 'allow',
            enforceability: 'enforced'
          },
          {
            capability: 'ci.run_check',
            resource_scope: 'repo',
            effect: 'require_approval',
            enforceability: 'enforced',
            reason: 'ci requires approval'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'approval signal instance'
  });
  for (const runId of ['run-stage-approval-signal', 'run-auto-approval-signal']) {
    await startRun({
      root,
      runId,
      request: 'approval signal run',
      packageLockPath: compiled.packageLockPath,
      instanceLockPath: instance.instanceLockPath,
      runRequest: {
        request: 'approval signal run',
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
  }
  const stageExecution = await executeCurrentStage({
    root,
    runId: 'run-stage-approval-signal',
    actor: 'workbench-stage'
  });
  const autoDriver = await executeRunAutoDriver({
    root,
    runId: 'run-auto-approval-signal',
    actor: 'workbench-auto'
  });

  const snapshot = await buildWorkbenchSnapshot({ root });
  const stageApproval = snapshot.approvals.pending.find((approval) => approval.run_id === 'run-stage-approval-signal');
  const autoApproval = snapshot.approvals.pending.find((approval) => approval.run_id === 'run-auto-approval-signal');

  assert.equal(stageExecution.status, 'approval_required');
  assert.equal(autoDriver.status, 'paused');
  assert.equal(snapshot.approvals.pending_count, 2);
  assert.equal(stageApproval.approval_id, stageExecution.capabilities[0].approval_id);
  assert.equal(stageApproval.source, 'stage_execution');
  assert.equal(autoApproval.approval_id, autoDriver.pause.approval_id);
  assert.equal(autoApproval.source, 'auto_driver');
  assert.equal(snapshot.approvals.latest_pending.approval_id, autoDriver.pause.approval_id);
  assert.equal(snapshot.runs.find((run) => run.run_id === 'run-auto-approval-signal').approvals.latest_pending.source, 'auto_driver');
});

test('workbench lifecycle orchestrator starts package instance and run facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-lifecycle-'));
  await mkdir(join(root, 'src'), { recursive: true });
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const spec = {
      package_id: 'workbench-lifecycle-api',
      version: '1.0.0',
      evolution: { candidate_types: ['pattern', 'pitfall'] },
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
    };
    const response = await fetch(`http://127.0.0.1:${port}/api/lifecycle/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lifecycle_id: 'lc-workbench-api',
        run_id: 'run-workbench-api',
        request: 'workbench starts full lifecycle',
        actor: 'workbench-test',
        spec_json: JSON.stringify(spec),
        instance_config_json: JSON.stringify({
          repo_set: [{ repo_id: 'primary', root: '.', branch: 'main', role: 'primary' }],
          target_paths: ['src'],
          permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
          adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local', operations: ['execute'] }],
          secret_profile: { profile_id: 'none', required: false },
          delivery_settings: { mode: 'manual', auto_advance: false }
        })
      })
    });
    const lifecycle = await response.json();
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/command-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-api',
        subject: 'npm test',
        exit_code: 0,
        stdout: 'ok',
        stderr: ''
      })
    });
    const advanceResponse = await fetch(`http://127.0.0.1:${port}/api/runs/advance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-workbench-api' })
    });
    const extractResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/extract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-workbench-api' })
    });
    const detailResponse = await fetch(
      `http://127.0.0.1:${port}/api/lifecycle/detail?lifecycle_id=${encodeURIComponent('lc-workbench-api')}`
    );
    const detail = await detailResponse.json();
    const lifecycleRecoverResponse = await fetch(`http://127.0.0.1:${port}/api/lifecycle/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lifecycle_id: 'lc-workbench-api',
        actor: 'workbench-test'
      })
    });
    const lifecycleRecovery = await lifecycleRecoverResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(response.status, 201);
    assert.equal(evidenceResponse.status, 201);
    assert.equal(advanceResponse.status, 200);
    assert.equal(extractResponse.status, 200);
    assert.equal(detailResponse.status, 200);
    assert.equal(lifecycleRecoverResponse.status, 200);
    assert.equal(lifecycle.lifecycle_id, 'lc-workbench-api');
    assert.equal(lifecycle.package.package_id, 'workbench-lifecycle-api');
    assert.equal(lifecycle.package.published, true);
    assert.equal(lifecycle.instance.instance_id, snapshot.instances[0].instance_id);
    assert.equal(lifecycle.run.run_id, 'run-workbench-api');
    assert.equal(snapshot.lifecycles[0].lifecycle_id, 'lc-workbench-api');
    assert.equal(snapshot.lifecycles[0].event_log.status, 'valid');
    assert.equal(snapshot.lifecycles[0].event_log.event_count >= 5, true);
    assert.equal(snapshot.packages[0].package_id, 'workbench-lifecycle-api');
    assert.equal(snapshot.instances[0].registry_ref.version ?? snapshot.instances[0].registry_ref.resolved_version, '1.0.0');
    assert.equal(snapshot.instances[0].target_paths[0], 'src');
    assert.equal(snapshot.runs[0].run_id, 'run-workbench-api');
    assert.equal(snapshot.runs[0].status, 'completed');
    assert.equal(detail.lifecycle.lifecycle_id, 'lc-workbench-api');
    assert.equal(detail.lifecycle.event_log.status, 'valid');
    assert.equal(detail.lifecycle_events.length, 5);
    assert.equal(detail.run.run_id, 'run-workbench-api');
    assert.equal(detail.run.status, 'completed');
    assert.equal(detail.lifecycle_recovery.status, 'completed');
    assert.equal(detail.lifecycle_recovery.phase_count, 4);
    assert.equal(detail.lifecycle_recovery.phases.some((phase) => phase.phase_id === 'auto_driver_scheduler'), true);
    assert.equal(lifecycleRecovery.lifecycle_id, 'lc-workbench-api');
    assert.equal(lifecycleRecovery.status, 'completed');
    assert.equal(lifecycleRecovery.actions.length, 0);
    assert.equal(detail.evidence.length, 1);
    assert.equal(detail.evidence[0].subject, 'npm test');
    assert.equal(detail.run_events.some((event) => event.type === 'evidence.created'), true);
    assert.equal(detail.evolution.candidates.length >= 1, true);
  } finally {
    await close(server);
  }
});

test('workbench lifecycle detail summarizes Auto Driver scheduler recovery phases', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-lifecycle-recovery-'));
  await startLifecycleRun({
    root,
    lifecycleId: 'lc-auto-recovery',
    runId: 'run-auto-recovery',
    request: 'lifecycle recovery phase visibility',
    actor: 'recovery-test'
  });
  const job = await enqueueRunAutoDriver({
    root,
    runId: 'run-auto-recovery',
    actor: 'recovery-test'
  });
  const queuePath = join(root, '.harness', 'runs', 'run-auto-recovery', 'executions', 'auto', 'queue', `${job.job_id}.json`);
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
    actor: 'recovery-scheduler',
    staleJobMs: 1,
    retryLimit: 1
  });

  const detail = await buildLifecycleDetail({ root, lifecycleId: 'lc-auto-recovery' });
  const queuePhase = detail.lifecycle_recovery.phases.find((phase) => phase.phase_id === 'auto_driver_queue');
  const schedulerPhase = detail.lifecycle_recovery.phases.find((phase) => phase.phase_id === 'auto_driver_scheduler');

  assert.equal(detail.lifecycle_recovery.status, 'needs_recovery');
  assert.equal(queuePhase.status, 'failed');
  assert.equal(queuePhase.failed_count, 1);
  assert.equal(queuePhase.stale_failure_count, 1);
  assert.equal(schedulerPhase.failed_stale_count, 1);
  assert.equal(detail.lifecycle_recovery.recommended_actions.includes('review_auto_driver_stale_failure'), true);
});

test('workbench lifecycle detail exposes task queue and lease drilldown', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-task-runtime-detail-'));
  await startLifecycleRun({
    root,
    lifecycleId: 'lc-task-runtime-detail',
    runId: 'run-task-runtime-detail',
    request: 'task runtime detail visibility',
    actor: 'workbench-task-detail'
  });
  const runDir = join(root, '.harness', 'runs', 'run-task-runtime-detail');
  const queueDir = join(runDir, 'executions', 'tasks', 'queue');
  const leaseDir = join(runDir, 'executions', 'tasks', 'leases');
  await mkdir(queueDir, { recursive: true });
  await mkdir(leaseDir, { recursive: true });
  const now = new Date().toISOString();
  await writeFile(join(queueDir, 'tdj-detail-pending.json'), `${JSON.stringify({
    schema_version: 1,
    job_id: 'tdj-detail-pending',
    run_id: 'run-task-runtime-detail',
    stage_id: 'implementation',
    task_id: 'run-tests',
    status: 'pending',
    actor: 'workbench-task-detail',
    queued_at: now,
    updated_at: now
  }, null, 2)}\n`, 'utf8');
  await writeFile(join(queueDir, 'tdj-detail-conflict.json'), `${JSON.stringify({
    schema_version: 1,
    job_id: 'tdj-detail-conflict',
    run_id: 'run-task-runtime-detail',
    stage_id: 'implementation',
    task_id: 'run-tests',
    status: 'blocked',
    reason: 'task_active_lease_exists',
    conflicting_lease_id: 'tdl-detail-active',
    conflicting_worker: 'worker-a',
    attempt_count: 1,
    queued_at: now,
    updated_at: now
  }, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'tdl-detail-active.json'), `${JSON.stringify({
    schema_version: 1,
    lease_id: 'tdl-detail-active',
    run_id: 'run-task-runtime-detail',
    stage_id: 'implementation',
    task_id: 'run-tests',
    status: 'active',
    job_id: 'tdj-detail-running',
    acquired_by: 'worker-a',
    acquired_at: now,
    expires_at: now
  }, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'tdl-detail-expired.json'), `${JSON.stringify({
    schema_version: 1,
    lease_id: 'tdl-detail-expired',
    run_id: 'run-task-runtime-detail',
    stage_id: 'implementation',
    task_id: 'run-tests',
    status: 'expired',
    job_id: 'tdj-detail-expired',
    acquired_by: 'worker-b',
    acquired_at: now,
    expires_at: now,
    expired_at: now
  }, null, 2)}\n`, 'utf8');

  const detail = await buildLifecycleDetail({ root, lifecycleId: 'lc-task-runtime-detail' });

  assert.equal(detail.task_runtime.queue_count, 2);
  assert.equal(detail.task_runtime.pending_count, 1);
  assert.equal(detail.task_runtime.blocked_count, 1);
  assert.equal(detail.task_runtime.lease_count, 2);
  assert.equal(detail.task_runtime.active_lease_count, 1);
  assert.equal(detail.task_runtime.expired_lease_count, 1);
  assert.equal(detail.task_runtime.lease_conflict_count, 1);
  const conflictJob = detail.task_runtime.queue.find((job) => job.job_id === 'tdj-detail-conflict');
  assert.equal(conflictJob.conflicting_lease_id, 'tdl-detail-active');
  assert.equal(detail.task_runtime.leases[0].lease_id, 'tdl-detail-active');
});

test('workbench lifecycle detail exposes task DAG readiness and acceptance failures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-task-dag-readiness-'));
  await startLifecycleRun({
    root,
    lifecycleId: 'lc-task-dag-readiness',
    runId: 'run-task-dag-readiness',
    request: 'task DAG readiness detail',
    actor: 'workbench-task-dag',
    spec: {
      package_id: 'task-dag-readiness-flow',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['dag-readiness-gate'],
          tasks: [
            {
              task_id: 'validate',
              capabilities: ['ci.validate'],
              acceptance: [{ expression: 'file_exists', path: 'accepted.md' }]
            },
            {
              task_id: 'ship',
              previous_tasks: ['validate'],
              capabilities: ['ci.ship']
            }
          ]
        }
      ],
      gates: [
        {
          gate_id: 'dag-readiness-gate',
          required_evidence: [
            { kind: 'adapter_result', subject: 'ci.validate' },
            { kind: 'adapter_result', subject: 'ci.ship' }
          ]
        }
      ],
      capability_bindings: [
        { capability_id: 'ci.validate', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' },
        { capability_id: 'ci.ship', adapter_id: 'ci', operation: 'run_check', enforceability: 'observed' }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.validate', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' },
          { capability: 'ci.ship', resource_scope: 'repo', effect: 'allow_observed', enforceability: 'observed' }
        ]
      }
    }
  });
  await executeCurrentStage({
    root,
    runId: 'run-task-dag-readiness',
    actor: 'workbench-task-dag',
    inputs: {
      'ci.validate': {
        check: 'validate',
        command: process.execPath,
        args: ['-e', 'console.log("validate")']
      },
      'ci.ship': {
        check: 'ship',
        command: process.execPath,
        args: ['-e', 'console.log("ship")']
      }
    }
  });

  const detail = await buildLifecycleDetail({ root, lifecycleId: 'lc-task-dag-readiness' });
  const stage = detail.task_graph.stages.find((item) => item.stage_id === 'implementation');
  const validateTask = stage.tasks.find((task) => task.task_id === 'validate');
  const shipTask = stage.tasks.find((task) => task.task_id === 'ship');

  assert.equal(detail.task_graph.latest_execution_status, 'blocked');
  assert.equal(stage.failed_count, 1);
  assert.equal(validateTask.status, 'failed');
  assert.equal(validateTask.reason, 'acceptance_not_satisfied');
  assert.equal(validateTask.acceptance[0].reason, 'file_missing');
  assert.equal(shipTask.status, 'pending');
  assert.deepEqual(shipTask.unmet_previous_tasks, ['validate']);
});

test('workbench governance audit surfaces lifecycle recovery phase coverage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-lifecycle-recovery-audit-'));
  await startLifecycleRun({
    root,
    lifecycleId: 'lc-workbench-recovery-audit',
    runId: 'run-workbench-recovery-audit',
    request: 'lifecycle recovery governance workbench',
    actor: 'workbench-audit'
  });
  const job = await enqueueRunAutoDriver({
    root,
    runId: 'run-workbench-recovery-audit',
    actor: 'workbench-audit'
  });
  const queuePath = join(root, '.harness', 'runs', 'run-workbench-recovery-audit', 'executions', 'auto', 'queue', `${job.job_id}.json`);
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
    actor: 'workbench-scheduler',
    staleJobMs: 1,
    retryLimit: 1
  });
  await generateGovernanceAuditReport({ root, actor: 'workbench-audit' });

  const snapshot = await buildWorkbenchSnapshot({ root });
  const report = snapshot.governance.audit.latest_report;
  const lifecycleRecoveries = report.lifecycle_recoveries;
  const lifecycle = lifecycleRecoveries.records[0];

  assert.equal(report.coverage.lifecycle_recovery_count, 1);
  assert.equal(report.coverage.lifecycle_recovery_phase_count, 4);
  assert.equal(report.coverage.lifecycle_recovery_needs_recovery_count, 1);
  assert.equal(report.coverage.lifecycle_recovery_failed_phase_count, 1);
  assert.equal(lifecycle.lifecycle_id, 'lc-workbench-recovery-audit');
  assert.equal(lifecycle.status, 'needs_recovery');
  assert.equal(lifecycle.phases.some((phase) => phase.phase_id === 'auto_driver_queue' && phase.status === 'failed'), true);
  assert.equal(lifecycle.recommended_actions.includes('review_auto_driver_stale_failure'), true);
});

test('workbench governance audit surfaces task scheduler runtime coverage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-task-runtime-audit-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-task-runtime-audit',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['task-runtime-gate'],
          tasks: [{ task_id: 'run-ci', capabilities: ['ci.run_check'] }]
        }
      ],
      gates: [{ gate_id: 'task-runtime-gate', required_evidence: [{ kind: 'adapter_result', subject: 'ci audit' }] }],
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
    request: 'workbench task runtime audit'
  });
  await startRun({
    root,
    runId: 'run-workbench-task-runtime-audit',
    request: 'workbench task runtime audit',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const runDir = join(root, '.harness', 'runs', 'run-workbench-task-runtime-audit');
  const queueDir = join(runDir, 'executions', 'tasks', 'queue');
  const leaseDir = join(runDir, 'executions', 'tasks', 'leases');
  await mkdir(queueDir, { recursive: true });
  await mkdir(leaseDir, { recursive: true });
  const now = new Date().toISOString();
  await writeFile(join(queueDir, 'tdj-stale.json'), `${JSON.stringify({
    schema_version: 1,
    job_id: 'tdj-stale',
    run_id: 'run-workbench-task-runtime-audit',
    stage_id: 'implementation',
    task_id: 'run-ci',
    status: 'failed',
    error: 'stale_worker_heartbeat_retry_exhausted',
    queued_at: now,
    updated_at: now
  }, null, 2)}\n`, 'utf8');
  await writeFile(join(queueDir, 'tdj-conflict.json'), `${JSON.stringify({
    schema_version: 1,
    job_id: 'tdj-conflict',
    run_id: 'run-workbench-task-runtime-audit',
    stage_id: 'implementation',
    task_id: 'run-ci',
    status: 'blocked',
    reason: 'task_active_lease_exists',
    conflicting_lease_id: 'tdl-conflict',
    conflicting_worker: 'worker-a',
    queued_at: now,
    updated_at: now
  }, null, 2)}\n`, 'utf8');
  await writeFile(join(queueDir, 'tdj-skip.json'), `${JSON.stringify({
    schema_version: 1,
    job_id: 'tdj-skip',
    run_id: 'run-workbench-task-runtime-audit',
    stage_id: 'implementation',
    task_id: 'run-ci',
    status: 'skipped',
    reason: 'task_already_completed',
    queued_at: now,
    updated_at: now
  }, null, 2)}\n`, 'utf8');
  await writeFile(join(leaseDir, 'tdl-expired.json'), `${JSON.stringify({
    schema_version: 1,
    lease_id: 'tdl-expired',
    run_id: 'run-workbench-task-runtime-audit',
    stage_id: 'implementation',
    task_id: 'run-ci',
    status: 'expired',
    job_id: 'tdj-expired',
    acquired_by: 'worker-b',
    acquired_at: now,
    expires_at: now,
    expired_at: now
  }, null, 2)}\n`, 'utf8');
  const daemonDir = join(root, '.harness', 'scheduler', 'tasks', 'daemon');
  await mkdir(daemonDir, { recursive: true });
  await writeFile(join(daemonDir, 'latest.json'), `${JSON.stringify({
    schema_version: 1,
    daemon_id: 'tdd-workbench-failed',
    status: 'failed',
    actor: 'workbench-task-daemon',
    started_at: now,
    failed_at: now,
    error: 'task daemon crashed',
    tick_count: 1
  }, null, 2)}\n`, 'utf8');

  await generateGovernanceAuditReport({ root, actor: 'workbench-test' });
  const snapshot = await buildWorkbenchSnapshot({ root });
  const report = snapshot.governance.audit.latest_report;
  const run = snapshot.runs.find((item) => item.run_id === 'run-workbench-task-runtime-audit');
  const reasons = new Set(report.findings.map((finding) => finding.reason));

  assert.equal(snapshot.governance.audit.coverage.task_scheduler_daemon_failed_count, 1);
  assert.equal(report.coverage.task_scheduler_stale_failed_job_count, 1);
  assert.equal(report.coverage.task_lease_conflict_count, 1);
  assert.equal(report.coverage.task_lease_expired_count, 1);
  assert.equal(report.coverage.task_duplicate_skip_count, 1);
  assert.equal(report.task_scheduler.daemon.status, 'failed');
  assert.equal(report.task_runtime_runs[0].task_runtime.lease_conflict_count, 1);
  assert.equal(run.task_runtime.queue_count, 3);
  assert.equal(run.task_runtime.lease_conflict_count, 1);
  assert.equal(run.task_runtime.expired_lease_count, 1);
  assert.equal(run.task_runtime.duplicate_skip_count, 1);
  assert.equal(reasons.has('task_scheduler_daemon_failed'), true);
  assert.equal(reasons.has('task_scheduler_stale_job_failed'), true);
  assert.equal(reasons.has('task_worker_lease_conflict'), true);
});

test('workbench lifecycle orchestrator can start from the saved cloud HarnessSpec draft', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-lifecycle-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const center = await (await fetch(`http://127.0.0.1:${port}/api/cloud-config`)).json();
    const baseSpec = center.entries.find((entry) => entry.config_type === 'harness_spec').config;
    await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'harness_spec',
        actor: 'workbench-test',
        config: {
          ...baseSpec,
          package_id: 'cloud-lifecycle-flow',
          version: '1.0.0'
        }
      })
    });
    const lifecycleResponse = await fetch(`http://127.0.0.1:${port}/api/lifecycle/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        lifecycle_id: 'lc-cloud-config',
        run_id: 'run-cloud-config',
        request: '从云端 HarnessSpec 草稿启动',
        spec_source: 'cloud_config'
      })
    });
    const lifecycle = await lifecycleResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(lifecycleResponse.status, 201);
    assert.equal(lifecycle.package.package_id, 'cloud-lifecycle-flow');
    assert.equal(lifecycle.run.run_id, 'run-cloud-config');
    assert.equal(snapshot.lifecycles[0].lifecycle_id, 'lc-cloud-config');
    assert.equal(snapshot.runs[0].stage_graph.entry_stage, 'design');
  } finally {
    await close(server);
  }
});

test('workbench snapshot surfaces provider trust and key refresh governance', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-provider-governance-'));
  const { publicKey } = generateKeyPairSync('ed25519');
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'workbench-provider-key' };
  let jwksRequests = 0;
  let port = null;
  const remote = createServer((request, response) => {
    if (request.method === 'GET' && request.url.startsWith('/jwks')) {
      jwksRequests += 1;
      sendJson(response, 200, { keys: [publicJwk] });
      return;
    }
    sendJson(response, 404, { error: 'not found' });
  });
  await listen(remote);
  try {
    port = remote.address().port;
    const pinHash = sha256Hex(canonicalJson(publicJwk));
    const pinPolicy = await runCli([
      'trust',
      'pin-policy',
      '--root',
      root,
      '--provider-id',
      'workbench-provider',
      '--key-id',
      'workbench-provider-key',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--public-key-pin-sha256',
      pinHash,
      '--reason',
      'workbench team security baseline',
      '--actor',
      'security-admin'
    ]);
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'workbench-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'workbench-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'workbench-provider-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks?token=secret-token`,
      '--public-key-jwks-max-age-days',
      '7',
      '--actor',
      'security-admin'
    ]);
    await assert.rejects(
      () =>
        runCli([
          'trust',
          'provider-add',
          '--root',
          root,
          '--provider-id',
          'workbench-provider',
          '--endpoint-origin',
          `http://127.0.0.1:${port}`,
          '--signer',
          'workbench-provider',
          '--algorithm',
          'ed25519-remote-receipt',
          '--key-id',
          'workbench-provider-key',
          '--public-key-jwks-url',
          `http://127.0.0.1:${port}/jwks?token=secret-token`,
          '--public-key-pin-sha256',
          'wrong-pin-hash',
          '--public-key-jwks-max-age-days',
          '7',
          '--actor',
          'security-admin'
        ]),
      /JWKS pin policy mismatch/
    );
    const statusChange = await runCli([
      'trust',
      'key-status',
      '--root',
      root,
      '--provider-id',
      'workbench-provider',
      '--key-id',
      'workbench-provider-key',
      '--status',
      'suspended',
      '--reason',
      'browser governance review',
      '--actor',
      'security-admin'
    ]);
    const recovery = await runCli([
      'trust',
      'recover-jwks-refresh',
      '--root',
      root,
      '--provider-id',
      'workbench-provider',
      '--key-id',
      'workbench-provider-key',
      '--actor',
      'security-admin'
    ]);

    const snapshot = await buildWorkbenchSnapshot({ root });
    const providers = snapshot.governance.audit.anchor_providers;
    const provider = providers.providers[0];
    const key = provider.keys[0];
    const pinPolicies = snapshot.governance.audit.provider_jwks_pin_policies;
    const refreshes = snapshot.governance.audit.provider_key_refreshes;
    const recoveries = snapshot.governance.audit.provider_key_refresh_recoveries;
    const statuses = snapshot.governance.audit.provider_key_statuses;

    assert.equal(jwksRequests, 1);
    assert.match(statusChange.status_event_hash, /^[a-f0-9]{64}$/);
    assert.equal(providers.provider_count, 1);
    assert.equal(providers.trusted_provider_count, 1);
    assert.equal(providers.key_count, 1);
    assert.equal(providers.remote_jwks_key_count, 1);
    assert.equal(provider.provider_id, 'workbench-provider');
    assert.equal(provider.endpoint_origin, `http://127.0.0.1:${port}`);
    assert.equal(provider.key_count, 1);
    assert.equal(key.key_id, 'workbench-provider-key');
    assert.equal(key.public_key_source.kind, 'remote_jwks');
    assert.equal(key.public_key_source.endpoint_origin, `http://127.0.0.1:${port}`);
    assert.equal(key.public_key_source.endpoint_path, '/jwks');
    assert.equal(key.public_key_source.selected_kid, 'workbench-provider-key');
    assert.equal(key.public_key_source.pin_hash, pinHash);
    assert.equal(key.public_key_source.pin_policy_ref.rule_hash, pinPolicy.rule_hash);
    assert.equal(key.status, 'suspended');
    assert.equal(key.status_reason, 'browser governance review');
    assert.equal(refreshes.event_log.status, 'valid');
    assert.equal(refreshes.refresh_count, 2);
    assert.equal(refreshes.refreshed_count, 1);
    assert.equal(refreshes.failed_count, 1);
    assert.equal(refreshes.failures[0].reason, 'jwks_pin_policy_mismatch');
    assert.equal(pinPolicies.event_log.status, 'valid');
    assert.equal(pinPolicies.rule_count, 1);
    assert.equal(pinPolicies.active_rule_count, 1);
    assert.equal(pinPolicies.rules[0].rule_hash, pinPolicy.rule_hash);
    assert.equal(recovery.unresolved_failure_count, 1);
    assert.equal(recovery.executable_action_count, 0);
    assert.equal(recovery.actions[0].action, 'security_review_pin_policy');
    assert.equal(recoveries.event_log.status, 'valid');
    assert.equal(recoveries.recovery_count, 1);
    assert.equal(recoveries.planned_count, 1);
    assert.equal(recoveries.latest_plan.plan_id, recovery.plan_id);
    assert.equal(statuses.event_log.status, 'valid');
    assert.equal(statuses.status_change_count, 1);
    assert.equal(statuses.suspended_count, 1);
    assert.equal(statuses.changes[0].provider_id, 'workbench-provider');
    assert.equal(statuses.changes[0].key_id, 'workbench-provider-key');
    assert.equal(statuses.changes[0].status, 'suspended');
    assert.equal(statuses.changes[0].reason, 'browser governance review');
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_count, 1);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_jwks_pin_policy_rule_count, 1);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_jwks_pin_policy_change_count, 1);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_key_refresh_failed_count, 1);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_key_refresh_recovery_planned_count, 1);
    assert.equal(snapshot.governance.audit.coverage.anchor_provider_key_status_change_count, 1);
    const governanceGraph = snapshot.trace_graphs.find((graph) => graph.graph_kind === 'governance');
    assert.equal(governanceGraph.run_id, 'governance');
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'provider' && node.ref === 'workbench-provider'), true);
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'provider_key' && node.ref === 'workbench-provider-key'), true);
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'pin_policy' && node.ref === pinPolicy.rule_id), true);
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'provider_refresh' && node.status === 'failed'), true);
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'provider_recovery' && node.ref === recovery.plan_id), true);
    assert.equal(governanceGraph.edges.some((edge) => edge.kind === 'governs_provider'), true);
    assert.equal(governanceGraph.edges.some((edge) => edge.kind === 'pin_policy'), true);
    assert.equal(governanceGraph.edges.some((edge) => edge.kind === 'provider_refresh_recovery'), true);
    assert.equal(JSON.stringify(snapshot).includes('secret-token'), false);
    const server = createWorkbenchServer({ root });
    await listen(server);
    try {
      const apiResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/trust/jwks-refresh-recovery`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider_id: 'workbench-provider',
          key_id: 'workbench-provider-key',
          actor: 'workbench'
        })
      });
      const apiResult = await apiResponse.json();
      assert.equal(apiResponse.status, 200);
      assert.equal(apiResult.unresolved_failure_count, 1);
      assert.equal(apiResult.actions[0].action, 'security_review_pin_policy');
      const pinApiResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/trust/jwks-pin-policy`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          provider_id: 'workbench-provider',
          key_id: 'workbench-provider-key',
          endpoint_origin: `http://127.0.0.1:${port}`,
          public_key_pin_hash: pinHash,
          reason: 'workbench api update',
          actor: 'workbench'
        })
      });
      const pinApiResult = await pinApiResponse.json();
      assert.equal(pinApiResponse.status, 200);
      assert.equal(pinApiResult.rule_id, pinPolicy.rule_id);
    } finally {
      await close(server);
    }
  } finally {
    await close(remote);
  }
});

test('workbench governance trace graph includes receipt online verification facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-receipt-graph-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-receipt-graph',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-receipt-graph',
    '--version',
    'latest',
    '--request',
    'install package for receipt graph'
  ]);
  const receipts = new Map();
  const remote = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (request.method === 'GET') {
      const receipt = receipts.get(url.searchParams.get('receipt_id'));
      sendJson(response, receipt ? 200 : 404, receipt ? {
        receipt,
        inclusion_proof: singleReceiptInclusionProof(receipt)
      } : { error: 'not found' });
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    const endpointOrigin = `http://127.0.0.1:${remote.address().port}`;
    const responseBody = {
      receipt_id: 'workbench-receipt-graph-1',
      anchor_hash: payload.anchor_hash,
      log_index: 0,
      committed_at: '2026-06-15T06:10:00.000Z'
    };
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: endpointOrigin,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${remote.address().port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: 0,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signature = {
      status: 'signed',
      algorithm: 'sha256-remote-receipt',
      signer: 'remote-anchor-provider',
      payload_hash: receiptHash,
      signature_hash: sha256Hex({ algorithm: 'sha256-remote-receipt', payload_hash: receiptHash, signer: 'remote-anchor-provider' }),
      signed_at: responseBody.committed_at
    };
    receipts.set(responseBody.receipt_id, { ...receiptBody, receipt_hash: receiptHash, signature });
    sendJson(response, 200, { ...responseBody, receipt_hash: receiptHash, signature });
  });
  await listen(remote);
  try {
    const port = remote.address().port;
    const anchored = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors?token=publish-secret`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const verified = await runCli([
      'audit',
      'verify-receipt',
      '--root',
      root,
      '--anchor-kind',
      'registry_audit_log',
      '--anchor-id',
      anchored.anchor_id,
      '--provider-url',
      `http://127.0.0.1:${port}/receipts?token=verify-secret`,
      '--actor',
      'auditor'
    ]);
    const snapshot = await buildWorkbenchSnapshot({ root });
    const governanceGraph = snapshot.trace_graphs.find((graph) => graph.graph_kind === 'governance');
    const ledgerText = await readFile(join(root, '.harness', 'governance', 'anchor-receipt-verifications.jsonl'), 'utf8');

    assert.equal(verified.status, 'verified');
    assert.equal(snapshot.governance.audit.anchor_receipt_verifications.verification_count, 1);
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'receipt_verification' && node.ref === 'workbench-receipt-graph-1'), true);
    assert.equal(governanceGraph.edges.some((edge) => edge.kind === 'online_receipt_verification'), true);
    assert.equal(JSON.stringify(snapshot).includes('publish-secret'), false);
    assert.equal(JSON.stringify(snapshot).includes('verify-secret'), false);
    assert.equal(ledgerText.includes('publish-secret'), false);
    assert.equal(ledgerText.includes('verify-secret'), false);
  } finally {
    await close(remote);
  }
});

test('workbench anchors governance audit report hashes with an append-only chain', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-report-anchor-'));
  await runCli(['run', 'start', '--root', root, '--run-id', 'run-report-anchor', '--request', 'report anchor flow']);
  const report = await runCli([
    'audit',
    'report',
    '--root',
    root,
    '--run-id',
    'run-report-anchor',
    '--actor',
    'report-anchor-test'
  ]);
  const remoteRequests = [];
  const remote = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    remoteRequests.push(payload);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      receipt_id: `remote-report-${remoteRequests.length}`,
      anchor_hash: payload.anchor_hash,
      log_index: remoteRequests.length - 1,
      committed_at: '2026-06-14T12:10:00.000Z'
    }));
  });
  await listen(remote);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  const remotePort = remote.address().port;
  try {
    const anchorResponse = await fetch(`http://127.0.0.1:${port}/api/audit/report/anchor`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        report_id: 'latest',
        provider: 'remote_append_only_http',
        provider_url: `http://127.0.0.1:${remotePort}/anchors`
      })
    });
    const anchor = await anchorResponse.json();
    const secondAnchor = await runCli([
      'audit',
      'anchor-report',
      '--root',
      root,
      '--report-id',
      report.report_id,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${remotePort}/anchors`,
      '--actor',
      'cli-anchor-test'
    ]);
    const reportFile = JSON.parse(await readFile(report.report_path, 'utf8'));
    const latest = JSON.parse(await readFile(join(root, '.harness', 'reports', 'governance-audit', 'latest.json'), 'utf8'));
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-006-anchored-report',
        title: '已锁定审计报告发布',
        intent: '验证发布前审查识别 report anchor',
        package_id: 'anchored-report-flow',
        version: '1.0.0'
      })
    });
    await fetch(`http://127.0.0.1:${port}/api/changes/contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-006-anchored-report',
        package_id: 'anchored-report-flow',
        version: '1.0.0',
        entry_stage: 'design',
        stages: 'design|设计||',
        gates: '',
        capability_bindings: '',
        policy_json: JSON.stringify({
          rules: [
            {
              capability: 'bash_command',
              resource_scope: 'repo',
              effect: 'allow',
              enforceability: 'enforced'
            }
          ]
        })
      })
    });
    const reviewResponse = await fetch(`http://127.0.0.1:${port}/api/changes/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ change_id: 'us-006-anchored-report' })
    });
    const review = await reviewResponse.json();

    assert.equal(anchorResponse.status, 200);
    assert.equal(anchor.status, 'anchored');
    assert.equal(anchor.report_id, report.report_id);
    assert.equal(anchor.report_hash, report.report_hash);
    assert.match(anchor.anchor_id, /^gara-[a-f0-9]{16}$/);
    assert.equal(remoteRequests.length, 2);
    assert.equal(remoteRequests[0].anchor_kind, 'governance_audit_report');
    assert.equal(remoteRequests[0].anchor_id, anchor.anchor_id);
    assert.equal(remoteRequests[1].anchor_id, secondAnchor.anchor_id);
    assert.equal(anchor.remote_receipt.receipt_id, 'remote-report-1');
    assert.equal(secondAnchor.remote_receipt.receipt_id, 'remote-report-2');
    assert.equal(secondAnchor.previous_anchor_hash, anchor.anchor_hash);
    assert.equal(reportFile.anchors.latest.anchor_id, secondAnchor.anchor_id);
    assert.equal(reportFile.anchors.anchor_count, 2);
    assert.equal(reportFile.anchors.latest.remote_receipt.receipt_id, 'remote-report-2');
    assert.equal(latest.latest_anchor.anchor_id, secondAnchor.anchor_id);
    assert.equal(latest.latest_anchor.remote_receipt.receipt_id, 'remote-report-2');
    assert.equal(snapshot.governance.audit.latest_report.latest_anchor.anchor_id, secondAnchor.anchor_id);
    assert.equal(snapshot.governance.audit.latest_report.latest_anchor.report_hash, report.report_hash);
    assert.equal(snapshot.governance.audit.latest_report.latest_anchor.remote_receipt.receipt_id, 'remote-report-2');
    assert.equal(snapshot.governance.audit.report_anchor_chain.length, 2);
    assert.equal(snapshot.governance.audit.coverage.report_anchor_count, 2);
    assert.equal(reviewResponse.status, 200);
    assert.equal(review.checks.audit_report.latest_anchor.anchor_id, secondAnchor.anchor_id);
    assert.equal(review.checks.audit_report.latest_anchor.remote_receipt.receipt_id, 'remote-report-2');
    assert.equal(review.findings.some((finding) => finding.reason === 'audit_report_anchor_missing'), false);
    const verificationReport = await runCli(['audit', 'report', '--root', root, '--actor', 'report-anchor-verifier']);
    const verificationReportFile = JSON.parse(await readFile(verificationReport.report_path, 'utf8'));
    assert.equal(verificationReport.coverage.report_anchor_receipt_verified_count, 2);
    assert.equal(verificationReport.coverage.report_anchor_receipt_failed_count, 0);
    assert.equal(verificationReportFile.findings.some((finding) => finding.reason === 'report_anchor_receipt_invalid'), false);
  } finally {
    await close(server);
    await close(remote);
  }
});

test('workbench context lifecycle actions distill unload and promote run context', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-context-actions-'));
  await mkdir(join(root, 'docs'), { recursive: true });
  await writeFile(join(root, 'docs', 'design.md'), '# Design\n\nWorkbench context action source.\n', 'utf8');
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-context-actions',
      version: '1.0.0',
      entry_stage: 'design',
      stages: [{ stage_id: 'design', title: '设计', gates: ['context-source'], capabilities: [] }],
      gates: [{ gate_id: 'context-source', required_evidence: [{ kind: 'file_artifact', subject: 'design-context' }] }],
      capability_bindings: [],
      context: {
        items: [
          {
            context_id: 'design-context',
            source: 'repo_file',
            path: 'docs/design.md',
            required: true,
            lifecycle: ['load', 'inject', 'distill', 'unload', 'freeze', 'promote'],
            stage_refs: ['design']
          }
        ]
      }
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const install = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-context-actions',
    '--version',
    'latest',
    '--request',
    'install context action package'
  ]);
  await startRun({
    root,
    runId: 'run-workbench-context-actions',
    request: 'context action run',
    instanceLockPath: install.instanceLockPath
  });
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const validationResponse = await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-workbench-context-actions' })
    });
    const validation = await validationResponse.json();
    const recoveryResponse = await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-workbench-context-actions' })
    });
    const recovery = await recoveryResponse.json();
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/file-artifact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        subject: 'design-context',
        path: join(root, 'docs', 'design.md')
      })
    });
    const evidence = await evidenceResponse.json();
    const tracePath = join(root, 'context-trace.jsonl');
    await writeFile(
      tracePath,
      `${JSON.stringify({
        id: 'context-trace-record-1',
        session_id: 'session-context-detail',
        agent: 'codeagentcli',
        protocol: 'anthropic',
        timestamp: 1781315070000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', context_id: 'design-context' }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 11, output_tokens: 5 } }),
        duration_ms: 64,
        model: 'claude-sonnet-4',
        tokens_input: 11,
        tokens_output: 5,
        call_kind: 'main_agent',
        call_label: 'design-context'
      })}\n`,
      'utf8'
    );
    const importedTrace = await runCli([
      'trace',
      'import',
      '--root',
      root,
      '--run-id',
      'run-workbench-context-actions',
      '--provider',
      'ccrt',
      '--path',
      tracePath,
      '--label',
      'Context detail trace'
    ]);
    const distillResponse = await fetch(`http://127.0.0.1:${port}/api/contexts/distill`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        context_id: 'design-context',
        summary: 'Workbench promoted context summary.'
      })
    });
    const unloadResponse = await fetch(`http://127.0.0.1:${port}/api/contexts/unload`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        context_id: 'design-context',
        reason: 'context action verified'
      })
    });
    const promoteResponse = await fetch(`http://127.0.0.1:${port}/api/contexts/promote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        context_id: 'design-context',
        target: '.harness/specs/references/design-context.md'
      })
    });
    const distilled = await distillResponse.json();
    const unloaded = await unloadResponse.json();
    const promoted = await promoteResponse.json();
    const passDriftResponse = await fetch(`http://127.0.0.1:${port}/api/contexts/validate-drift`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        context_id: 'design-context'
      })
    });
    const passDrift = await passDriftResponse.json();
    const governResponse = await fetch(`http://127.0.0.1:${port}/api/contexts/govern`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        context_id: 'design-context',
        decision: 'approve',
        reviewer: 'architect',
        reason: 'approved for team preference',
        target_kind: 'preference'
      })
    });
    const governed = await governResponse.json();
    await writeFile(join(root, 'docs', 'design.md'), '# Design\n\nWorkbench context drifted.\n', 'utf8');
    await writeFile(promoted.target_path, '# Drifted promoted context\n', 'utf8');
    const failDriftResponse = await fetch(`http://127.0.0.1:${port}/api/contexts/validate-drift`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions',
        context_id: 'design-context'
      })
    });
    const failDrift = await failDriftResponse.json();
    const auditReportResponse = await fetch(`http://127.0.0.1:${port}/api/audit/report`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-workbench-context-actions'
      })
    });
    const auditReport = await auditReportResponse.json();
    const auditDetailResponse = await fetch(
      `http://127.0.0.1:${port}/api/audit/report/detail?report_id=${encodeURIComponent(auditReport.report_id)}`
    );
    const auditDetail = await auditDetailResponse.json();
    const driftFinding = auditDetail.findings.find((finding) => finding.reason === 'context_drift_failed');
    const selectedAuditDetailResponse = await fetch(
      `http://127.0.0.1:${port}/api/audit/report/detail?report_id=${encodeURIComponent(auditReport.report_id)}&finding_id=${encodeURIComponent(driftFinding.finding_id)}`
    );
    const selectedAuditDetail = await selectedAuditDetailResponse.json();
    const invalidAuditDetailResponse = await fetch(
      `http://127.0.0.1:${port}/api/audit/report/detail?report_id=${encodeURIComponent(auditReport.report_id)}&finding_index=-1`
    );
    const contextDetailResponse = await fetch(
      `http://127.0.0.1:${port}/api/contexts/detail?run_id=run-workbench-context-actions&context_id=design-context`
    );
    const contextDetail = await contextDetailResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const promotedMarkdown = await readFile(join(root, '.harness', 'specs', 'references', 'design-context.md'), 'utf8');
    const governedMarkdown = await readFile(join(root, '.harness', 'rules', 'preference', 'design-context.md'), 'utf8');
    const context = snapshot.contexts[0];
    const item = context.items[0];

    assert.equal(distillResponse.status, 200);
    assert.equal(validationResponse.status, 200);
    assert.equal(validation.status, 'fail');
    assert.equal(recoveryResponse.status, 200);
    assert.equal(recovery.plan.recovery_id, 'recovery-run-workbench-context-actions');
    assert.equal(evidenceResponse.status, 201);
    assert.equal(evidence.record.subject, 'design-context');
    assert.match(importedTrace.trace_id, /^trace-/);
    assert.equal(unloadResponse.status, 200);
    assert.equal(promoteResponse.status, 200);
    assert.equal(passDriftResponse.status, 200);
    assert.equal(governResponse.status, 200);
    assert.equal(failDriftResponse.status, 200);
    assert.equal(auditReportResponse.status, 200);
    assert.equal(auditDetailResponse.status, 200);
    assert.equal(selectedAuditDetailResponse.status, 200);
    assert.equal(invalidAuditDetailResponse.status, 400);
    assert.equal(contextDetailResponse.status, 200);
    assert.equal(distilled.status, 'distilled');
    assert.equal(unloaded.status, 'unloaded');
    assert.equal(promoted.status, 'promoted');
    assert.equal(passDrift.status, 'pass');
    assert.equal(governed.decision, 'approved');
    assert.equal(governed.target_kind, 'preference');
    assert.match(governed.target_hash, /^[a-f0-9]{64}$/);
    assert.equal(failDrift.status, 'fail');
    assert.equal(auditReport.status, 'fail');
    assert.equal(auditReport.coverage.context_drift_failure_count, 4);
    assert.equal(auditReport.coverage.context_governance_approved_count, 1);
    assert.equal(auditDetail.report.report_id, auditReport.report_id);
    assert.match(driftFinding.finding_id, /^gaf-[a-f0-9]{16}$/);
    assert.equal(driftFinding.refs.drift_failure_count, 4);
    assert.equal(selectedAuditDetail.selected_finding.finding_id, driftFinding.finding_id);
    assert.equal(selectedAuditDetail.related_run.run_id, 'run-workbench-context-actions');
    assert.equal(selectedAuditDetail.related.context.drift_failures.length, 4);
    assert.equal(contextDetail.context_id, 'design-context');
    assert.equal(contextDetail.lifecycle_events.some((event) => event.type === 'context.governed'), true);
    assert.equal(contextDetail.related_evidence[0].evidence_id, evidence.record.evidence_id);
    assert.equal(contextDetail.related_traces[0].trace_id, importedTrace.trace_id);
    assert.equal(contextDetail.related_recovery.plan.recovery_id, recovery.plan.recovery_id);
    assert.equal(contextDetail.audit_findings.some((finding) => finding.finding_id === driftFinding.finding_id), true);
    assert.equal(snapshot.governance.audit.latest_report.status, 'fail');
    assert.equal(snapshot.governance.audit.latest_report.coverage.context_drift_failure_count, 4);
    assert.equal(failDrift.failures.some((failure) => failure.surface === 'promoted_target'), true);
    assert.match(promotedMarkdown, /Drifted promoted context/);
    assert.match(governedMarkdown, /Governed Context: design-context/);
    assert.equal(context.distilled_count, 1);
    assert.equal(context.unloaded_count, 1);
    assert.equal(context.promoted_count, 1);
    assert.equal(context.governed_count, 1);
    assert.equal(context.governance_approved_count, 1);
    assert.equal(context.drift_validation_count, 2);
    assert.equal(context.drift_status, 'fail');
    assert.equal(context.drift_failure_count >= 1, true);
    assert.equal(item.status, 'approved');
    assert.equal(item.summary, 'Workbench promoted context summary.');
    assert.equal(item.reason, 'context action verified');
    assert.equal(item.governance.decision, 'approved');
    assert.equal(item.governance.reviewer, 'architect');
    assert.equal(item.drift.status, 'fail');
    assert.equal(item.drift.failure_count >= 1, true);
    assert.equal(item.events.distilled.type, 'context.distilled');
    assert.equal(item.events.unloaded.type, 'context.unloaded');
    assert.equal(item.events.promoted.type, 'context.promoted');
    assert.equal(item.events.governed.type, 'context.governed');
  } finally {
    await close(server);
  }
});

test('workbench governance audit surfaces instance policy violation evidence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-policy-violation-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-policy-violation',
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-policy-violation',
    '--version',
    'latest',
    '--request',
    'install policy violation package',
    '--instance-config-json',
    JSON.stringify({
      target_paths: ['src'],
      permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }]
    })
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-policy-violation',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'policy violation flow'
  ]);
  await runCli([
    'evidence',
    'command-result',
    '--root',
    root,
    '--run-id',
    'latest',
    '--subject',
    'npm test',
    '--exit-code',
    '0',
    '--target-path',
    'docs/readme.md'
  ]);
  const report = await runCli([
    'audit',
    'report',
    '--root',
    root,
    '--run-id',
    'latest',
    '--actor',
    'workbench-test'
  ]);

  const snapshot = await buildWorkbenchSnapshot({ root });
  const violation = snapshot.governance.audit.policy_violations[0];
  const reportJson = JSON.parse(await readFile(report.report_path, 'utf8'));
  const policyFinding = reportJson.findings.find((finding) => finding.subject === 'policy_violation');
  const reportDetail = await buildGovernanceAuditReportDetail({
    root,
    reportId: report.report_id,
    findingId: policyFinding.finding_id
  });

  assert.equal(report.status, 'fail');
  assert.equal(report.coverage.policy_violation_count, 1);
  assert.equal(Boolean(policyFinding), true);
  assert.match(policyFinding.finding_id, /^gaf-[a-f0-9]{16}$/);
  assert.equal(policyFinding.refs.evidence_id, violation.evidence_id);
  assert.equal(reportDetail.selected_finding.finding_id, policyFinding.finding_id);
  assert.equal(reportDetail.related.evidence[0].evidence_id, violation.evidence_id);
  assert.equal(reportDetail.related.policy_violations[0].target_path, 'docs/readme.md');
  assert.equal(snapshot.governance.audit.coverage.policy_violation_count, 1);
  assert.equal(snapshot.governance.audit.latest_report.status, 'fail');
  assert.equal(violation.run_id, 'run-policy-violation');
  assert.equal(violation.capability, 'bash_command');
  assert.equal(violation.target_path, 'docs/readme.md');
  assert.equal(violation.violations[0].reason, 'instance_target_path_out_of_scope');
});

test('workbench design studio creates change workspace files and exposes them in the snapshot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-design-studio-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const createResponse = await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-001-refactor-flow',
        title: '重构主流程',
        intent: '把需求设计、实现、验证沉淀成 Harness 运行包',
        package_id: 'design-studio-flow',
        version: '1.0.0'
      })
    });
    const change = await createResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const spec = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-001-refactor-flow', 'package.spec.json'), 'utf8'));
    const design = await readFile(join(root, '.harness', 'changes', 'us-001-refactor-flow', 'design.md'), 'utf8');
    const tasks = await readFile(join(root, '.harness', 'changes', 'us-001-refactor-flow', 'tasks.md'), 'utf8');

    assert.equal(createResponse.status, 201);
    assert.equal(change.status, 'created');
    assert.equal(change.change_id, 'us-001-refactor-flow');
    assert.match(change.change_dir, /us-001-refactor-flow$/);
    assert.equal(spec.package_id, 'design-studio-flow');
    assert.equal(spec.entry_stage, 'design');
    assert.deepEqual(spec.evolution, { candidate_types: ['pattern', 'pitfall'] });
    assert.equal(spec.gates.some((gate) => gate.gate_id === 'design-doc'), true);
    assert.match(design, /把需求设计、实现、验证沉淀成 Harness 运行包/);
    assert.match(tasks, /设计确认/);
    assert.equal(snapshot.changes.length, 1);
    assert.equal(snapshot.changes[0].change_id, 'us-001-refactor-flow');
    assert.equal(snapshot.changes[0].title, '重构主流程');
    assert.equal(snapshot.changes[0].package_id, 'design-studio-flow');
    assert.equal(snapshot.changes[0].spec_status, 'ready');
  } finally {
    await close(server);
  }
});

test('workbench template center creates templates and instantiates change workspaces', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-template-center-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const initialSnapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    assert.equal(initialSnapshot.templates.some((template) => template.template_id === 'frontend-feature-delivery'), true);

    const customSpec = {
      package_id: 'custom-template-flow',
      version: '1.0.0',
      entry_stage: 'design',
      stages: [
        { stage_id: 'design', title: 'Design', gates: ['design-doc'] },
        { stage_id: 'implementation', title: 'Implementation', gates: ['tests'], capabilities: ['bash_command'] }
      ],
      transitions: [{ from: 'design', to: 'implementation', condition: 'design-doc.pass' }],
      gates: [
        { gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] },
        { gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: '{{test_command}}' }] }
      ],
      capability_bindings: [
        { capability_id: 'bash_command', adapter_id: 'codeagentcli', operation: 'execute', enforceability: 'enforced' }
      ]
    };
    const createResponse = await fetch(`http://127.0.0.1:${port}/api/templates/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        template_id: 'custom-template',
        name: 'Custom Template',
        description: 'team template',
        category: 'delivery',
        tags: ['custom', 'governance'],
        template_version: '1.2.0',
        parameter_schema: {
          schema_version: 1,
          fields: [
            { name: 'test_command', type: 'string', required: false, default: 'npm test' }
          ]
        },
        parameter_defaults: {
          test_command: 'npm test'
        },
        spec: customSpec
      })
    });
    const created = await createResponse.json();
    assert.equal(createResponse.status, 201);
    assert.equal(created.status, 'template_created');
    assert.equal(created.validation.stage_count, 2);

    const publishTemplateResponse = await fetch(`http://127.0.0.1:${port}/api/templates/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        template_id: 'custom-template',
        channel: 'latest'
      })
    });
    const publishedTemplate = await publishTemplateResponse.json();
    assert.equal(publishTemplateResponse.status, 201);
    assert.equal(publishedTemplate.status, 'template_published');
    assert.equal(publishedTemplate.template_version, '1.2.0');

    const promoteTemplateResponse = await fetch(`http://127.0.0.1:${port}/api/templates/promote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        template_id: 'custom-template',
        template_version: '1.2.0',
        from_channel: 'latest',
        to_channel: 'stable',
        reason: 'workbench governance promotion'
      })
    });
    const promotedTemplate = await promoteTemplateResponse.json();
    assert.equal(promoteTemplateResponse.status, 200);
    assert.equal(promotedTemplate.status, 'promoted');
    assert.equal(promotedTemplate.to_channel, 'stable');

    const instantiateResponse = await fetch(`http://127.0.0.1:${port}/api/templates/instantiate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        template_id: 'custom-template',
        template_version: 'latest',
        change_id: 'us-007-template-flow',
        package_id: 'template-feature-flow',
        version: '1.0.0',
        parameters: {
          test_command: 'pnpm test'
        },
        title: '模板驱动交付',
        intent: '从模板生成完整 Harness Package 变更'
      })
    });
    const instantiated = await instantiateResponse.json();
    assert.equal(instantiateResponse.status, 201);
    assert.equal(instantiated.status, 'template_instantiated');
    assert.equal(instantiated.change_id, 'us-007-template-flow');

    const wizardResponse = await fetch(`http://127.0.0.1:${port}/api/instances/wizard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-007-template-flow',
        request: 'instance from template change',
        environment: 'dev',
        actor: 'architect',
        approver: 'lead',
        instance_config: {
          repo_set: [{ repo_id: 'primary', root: '.', branch: 'main', role: 'primary' }],
          target_paths: ['.'],
          permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }],
          adapter_bindings: [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local', operations: ['execute'] }],
          secret_profile: { profile_id: 'none', required: false },
          delivery_settings: { mode: 'manual', auto_advance: false }
        }
      })
    });
    const wizard = await wizardResponse.json();
    assert.equal(wizardResponse.status, 201);
    assert.equal(wizard.status, 'instance_wizard_completed');
    assert.equal(wizard.change_id, 'us-007-template-flow');

    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const customTemplate = snapshot.templates.find((template) => template.template_id === 'custom-template');
    const change = snapshot.changes.find((item) => item.change_id === 'us-007-template-flow');
    const instance = snapshot.instances.find((item) => item.instance_id === wizard.instanceId);
    const spec = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-007-template-flow', 'package.spec.json'), 'utf8'));
    const preview = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-007-template-flow', 'contract.preview.json'), 'utf8'));
    const instantiation = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-007-template-flow', 'template.instantiation.json'), 'utf8'));
    const wizardRecord = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-007-template-flow', 'instance.wizard.json'), 'utf8'));

    assert.equal(customTemplate.source, 'workspace');
    assert.equal(customTemplate.template_version, '1.2.0');
    assert.equal(customTemplate.parameter_count, 1);
    assert.equal(customTemplate.registry.latest, '1.2.0');
    assert.equal(customTemplate.registry.channel_count, 2);
    assert.equal(customTemplate.registry.channels.some((channel) => channel.channel === 'stable' && channel.template_version === '1.2.0'), true);
    assert.equal(customTemplate.spec.stage_count, 2);
    assert.equal(change.template_ref.template_id, 'custom-template');
    assert.equal(change.template_ref.source, 'registry');
    assert.equal(change.template_ref.requested_version, 'latest');
    assert.equal(change.template_ref.resolved_version, '1.2.0');
    assert.equal(change.template_ref.channel, 'latest');
    assert.match(change.template_ref.parameter_hash, /^[a-f0-9]{64}$/);
    assert.equal(change.template_instantiation.status, 'template_instantiated');
    assert.equal(change.contract.stage_count, 2);
    assert.equal(spec.metadata.template_id, 'custom-template');
    assert.equal(spec.metadata.template_version, '1.2.0');
    assert.equal(spec.gates.find((gate) => gate.gate_id === 'tests').required_evidence[0].subject, 'pnpm test');
    assert.equal(preview.runtime_plan.stages.length, 2);
    assert.equal(instantiation.template_ref.source, 'registry');
    assert.equal(instantiation.template_ref.resolved_version, '1.2.0');
    assert.equal(instantiation.parameters.values.test_command, 'pnpm test');
    assert.equal(instantiation.package_ref.package_id, 'template-feature-flow');
    assert.equal(instance.wizard.status, 'instance_wizard_completed');
    assert.equal(instance.source_ref.change_id, 'us-007-template-flow');
    assert.equal(instance.source_ref.template_ref.template_id, 'custom-template');
    assert.equal(instance.permissions[0].enforceability, 'enforced');
    assert.equal(wizardRecord.instance_id, wizard.instanceId);
  } finally {
    await close(server);
  }
});

test('workbench design studio publishes a package from a change workspace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-change-publish-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-002-publish-flow',
        title: '发布设计流程',
        intent: '从变更工作区发布 Harness Package',
        package_id: 'change-publish-flow',
        version: '1.0.0'
      })
    });

    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/changes/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-002-publish-flow',
        channel: 'latest'
      })
    });
    const published = await publishResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(publishResponse.status, 201);
    assert.equal(published.status, 'published');
    assert.equal(published.package_id, 'change-publish-flow');
    assert.match(published.packageLockPath, /package\.lock\.json$/);
    assert.equal(snapshot.packages.length, 1);
    assert.equal(snapshot.packages[0].package_id, 'change-publish-flow');
    assert.equal(snapshot.changes[0].package_status, 'published');
    assert.equal(snapshot.changes[0].published_package_hash, published.package_hash);
  } finally {
    await close(server);
  }
});

test('workbench contract editor saves structured lifecycle contracts and previews compiled package', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-contract-editor-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-003-contract-flow',
        title: '契约编辑流程',
        intent: '用结构化契约定义完整工程生命周期',
        package_id: 'contract-editor-flow',
        version: '1.0.0'
      })
    });

    const baseContractPayload = {
      change_id: 'us-003-contract-flow',
      package_id: 'contract-editor-flow',
      version: '1.1.0',
      entry_stage: 'design',
      stages: [
        'design|设计|design-doc|',
        'implementation|实现|tests|bash_command',
        'validation|验收||'
      ].join('\n'),
      transitions: ['design|implementation|design-doc.pass', 'implementation|validation|tests.pass'].join('\n'),
      gates: ['design-doc|file_artifact|design.md', 'tests|command_result|npm test'].join('\n'),
      capability_bindings: 'bash_command|codeagentcli|execute|enforced',
      trace_provider: 'ccrt',
      trace_required: false,
      evolution_types: 'pattern,pitfall'
    };
    const firstContractResponse = await fetch(`http://127.0.0.1:${port}/api/changes/contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...baseContractPayload,
        policy_json: JSON.stringify({
          rules: [
            {
              capability: 'bash_command',
              resource_scope: 'repo',
              effect: 'allow',
              enforceability: 'enforced'
            }
          ]
        })
      })
    });
    const firstContract = await firstContractResponse.json();
    const policyContractResponse = await fetch(`http://127.0.0.1:${port}/api/changes/contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...baseContractPayload,
        policy_json: JSON.stringify({
          rules: [
            {
              capability: 'bash_command',
              resource_scope: 'repo',
              effect: 'require_approval',
              enforceability: 'enforced',
              reason: 'contract_policy_review'
            }
          ]
        })
      })
    });
    const policyContract = await policyContractResponse.json();
    const contractResponse = await fetch(`http://127.0.0.1:${port}/api/changes/contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...baseContractPayload,
        stages: [
          'design|设计|design-doc||revise_spec',
          'implementation|实现|tests|bash_command|collect_required_evidence,rerun_validation',
          'validation|验收||'
        ].join('\n'),
        policy_json: JSON.stringify({
          rules: [
            {
              capability: 'bash_command',
              resource_scope: 'repo',
              effect: 'require_approval',
              enforceability: 'enforced',
              reason: 'contract_policy_review'
            }
          ]
        })
      })
    });
    const contract = await contractResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const spec = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-003-contract-flow', 'package.spec.json'), 'utf8'));
    const preview = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-003-contract-flow', 'contract.preview.json'), 'utf8'));
    const reviewResponse = await fetch(`http://127.0.0.1:${port}/api/changes/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ change_id: 'us-003-contract-flow', channel: 'latest' })
    });
    const review = await reviewResponse.json();
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/changes/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ change_id: 'us-003-contract-flow', channel: 'latest' })
    });
    const published = await publishResponse.json();
    const persistedReview = JSON.parse(await readFile(join(root, '.harness', 'changes', 'us-003-contract-flow', 'publish.review.json'), 'utf8'));
    const postPublishSnapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(contractResponse.status, 200);
    assert.equal(firstContractResponse.status, 200);
    assert.equal(policyContractResponse.status, 200);
    assert.match(app, /契约编辑器/);
    assert.match(app, /name="stages"/);
    assert.match(app, /name="policy_json"/);
    assert.match(appScript, /api\/changes\/contract/);
    assert.match(appScript, /api\/changes\/review/);
    assert.match(appScript, /renderChangeDiffDetails/);
    assert.match(appScript, /loadAuditReportDetailFromElement/);
    assert.match(appScript, /PackageLock Diff/);
    assert.equal(contract.status, 'contract_saved');
    assert.equal(contract.preview.package_id, 'contract-editor-flow');
    assert.equal(contract.preview.version, '1.1.0');
    assert.equal(firstContract.preview.diff.status, 'created');
    assert.equal(policyContract.preview.diff.status, 'changed');
    assert.equal(policyContract.preview.diff.previous_package_hash, firstContract.preview.package_hash);
    assert.equal(policyContract.preview.diff.next_package_hash, policyContract.preview.package_hash);
    assert.equal(policyContract.preview.diff.sections.policy_bundle.changed, true);
    assert.equal(policyContract.preview.diff.sections.policy_bundle.fields.some((field) => field.field === 'rules' && field.changed), true);
    assert.equal(policyContract.preview.diff.changed_sections.includes('policy_bundle'), true);
    assert.equal(contract.preview.diff.status, 'changed');
    assert.equal(contract.preview.diff.previous_package_hash, policyContract.preview.package_hash);
    assert.equal(contract.preview.diff.next_package_hash, contract.preview.package_hash);
    assert.equal(contract.preview.diff.sections.recovery_plan.changed, true);
    assert.equal(contract.preview.diff.sections.recovery_plan.fields.some((field) => field.field === 'stages' && field.changed), true);
    assert.equal(contract.preview.diff.changed_sections.includes('recovery_plan'), true);
    assert.equal(contract.preview.runtime_plan.stages.length, 3);
    assert.equal(contract.preview.runtime_plan.transitions[0].condition, 'design-doc.pass');
    assert.equal(contract.preview.evidence_contract.gates.length, 2);
    assert.equal(contract.preview.capability_plan.bash_command.adapter_id, 'codeagentcli');
    assert.equal(contract.preview.policy_bundle.rules[0].effect, 'require_approval');
    assert.equal(spec.version, '1.1.0');
    assert.equal(spec.stages[1].capabilities[0], 'bash_command');
    assert.equal(spec.stages[0].recovery.routes[0], 'revise_spec');
    assert.equal(spec.policy.rules[0].reason, 'contract_policy_review');
    assert.equal(spec.trace.provider, 'ccrt');
    assert.equal(preview.package_hash, contract.preview.package_hash);
    assert.equal(preview.diff.status, 'changed');
    assert.equal(snapshot.changes[0].contract.stage_count, 3);
    assert.equal(snapshot.changes[0].contract.transition_count, 2);
    assert.equal(snapshot.changes[0].contract.gate_count, 2);
    assert.equal(snapshot.changes[0].contract.capability_count, 1);
    assert.equal(snapshot.changes[0].contract.policy_rule_count, 1);
    assert.equal(snapshot.changes[0].contract.diff_status, 'changed');
    assert.equal(snapshot.changes[0].contract.diff_changed_sections.includes('recovery_plan'), true);
    assert.equal(snapshot.changes[0].contract.diff_sections.some((section) => section.section === 'recovery_plan' && section.changed), true);
    assert.equal(
      snapshot.changes[0].contract.diff_sections
        .find((section) => section.section === 'recovery_plan')
        .fields.some((field) => field.field === 'stages' && field.changed),
      true
    );
    assert.equal(reviewResponse.status, 200);
    assert.equal(review.status, 'warn');
    assert.equal(review.publish_allowed, true);
    assert.equal(review.checks.package_lock_diff.status, 'changed');
    assert.equal(review.checks.package_lock_diff.changed_sections.includes('recovery_plan'), true);
    assert.equal(review.checks.package_lock_diff.sections.recovery_plan.fields.some((field) => field.field === 'stages' && field.changed), true);
    assert.equal(review.checks.policy.rule_count, 1);
    assert.equal(review.findings.some((finding) => finding.reason === 'audit_report_missing'), true);
    assert.equal(publishResponse.status, 201);
    assert.equal(published.package_id, 'contract-editor-flow');
    assert.equal(published.version, '1.1.0');
    assert.equal(published.publish_review.status, 'warn');
    assert.match(published.publish_review.review_id, /^cpr-[a-f0-9]{16}$/);
    assert.equal(persistedReview.review_id, published.publish_review.review_id);
    assert.equal(persistedReview.status, 'warn');
    assert.equal(postPublishSnapshot.changes[0].publish_review.status, 'warn');
    assert.equal(postPublishSnapshot.changes[0].publish_review.publish_allowed, true);
    assert.equal(postPublishSnapshot.changes[0].publish_review.diff_sections.some((section) => section.section === 'recovery_plan'), true);
    assert.equal(postPublishSnapshot.changes[0].publication_review_status, 'warn');
  } finally {
    await close(server);
  }
});

test('workbench contract publication governance review blocks failed audit state', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-contract-review-block-'));
  await mkdir(join(root, 'docs'), { recursive: true });
  await writeFile(join(root, 'docs', 'readme.md'), '# Review Block\n\nOut-of-scope evidence target.\n', 'utf8');
  const auditCompiled = await compilePackage({
    root,
    spec: {
      package_id: 'review-audit-source',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', auditCompiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'review-audit-source',
    '--version',
    'latest',
    '--request',
    'install audit source',
    '--instance-config-json',
    JSON.stringify({
      target_paths: ['src'],
      permissions: [{ capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }]
    })
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-review-audit-fail',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'audit fail'
  ]);
  await runCli([
    'evidence',
    'command-result',
    '--root',
    root,
    '--run-id',
    'latest',
    '--subject',
    'npm test',
    '--exit-code',
    '0',
    '--target-path',
    'docs/readme.md'
  ]);
  const cloudConfigDir = join(root, '.harness', 'cloud-config');
  await mkdir(cloudConfigDir, { recursive: true });
  await writeFile(
    join(cloudConfigDir, 'project-profile.json'),
    `${JSON.stringify({
      schema_version: 1,
      config_type: 'project_profile',
      config_hash: 'invalid',
      saved_at: new Date().toISOString(),
      actor: 'workbench-test',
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
  const auditReport = await runCli([
    'audit',
    'report',
    '--root',
    root,
    '--run-id',
    'latest',
    '--actor',
    'workbench-test'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-005-review-block',
        title: '鍙戝竷瀹℃煡闃绘柇',
        intent: '澶辫触瀹℃煡鎶ュ憡搴旈樆鏂彂甯?',
        package_id: 'review-block-flow',
        version: '1.0.0'
      })
    });
    await fetch(`http://127.0.0.1:${port}/api/changes/contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-005-review-block',
        package_id: 'review-block-flow',
        version: '1.0.0',
        entry_stage: 'design',
        stages: 'design|璁捐|design-doc|bash_command',
        gates: 'design-doc|file_artifact|design.md',
        capability_bindings: 'bash_command|codeagentcli|execute|enforced',
        policy_json: JSON.stringify({
          rules: [
            {
              capability: 'bash_command',
              resource_scope: 'repo',
              effect: 'allow',
              enforceability: 'enforced'
            }
          ]
        })
      })
    });

    const reviewResponse = await fetch(`http://127.0.0.1:${port}/api/changes/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ change_id: 'us-005-review-block', channel: 'latest' })
    });
    const review = await reviewResponse.json();
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/changes/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ change_id: 'us-005-review-block', channel: 'latest' })
    });
    const blocked = await publishResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(auditReport.status, 'fail');
    assert.equal(reviewResponse.status, 200);
    assert.equal(review.status, 'fail');
    assert.equal(review.publish_allowed, false);
    assert.equal(review.checks.audit_report.report_id, auditReport.report_id);
    assert.equal(review.checks.audit_findings.some((finding) => finding.finding_id && finding.subject === 'policy_violation'), true);
    assert.equal(review.checks.audit_findings.some((finding) => finding.finding_id && finding.subject === 'cloud_config.project_profile'), true);
    assert.equal(snapshot.governance.audit.latest_report.coverage.cloud_config_invalid_count, 1);
    assert.equal(snapshot.governance.audit.latest_report.coverage.cloud_config_count, 4);
    assert.equal(snapshot.governance.audit.latest_report.findings.some((finding) => finding.subject === 'cloud_config.project_profile'), true);
    assert.equal(review.findings.some((finding) => finding.reason === 'audit_report_anchor_missing'), true);
    assert.equal(review.findings.some((finding) => finding.reason === 'audit_report_failed'), true);
    assert.equal(publishResponse.status, 400);
    assert.match(blocked.error, /blocked by governance review/);
    assert.equal(blocked.review.status, 'fail');
    assert.equal(blocked.review.publish_allowed, false);
    assert.equal(snapshot.changes[0].publish_review.status, 'fail');
    assert.equal(snapshot.changes[0].publish_review.publish_allowed, false);
    assert.equal(snapshot.changes[0].publish_review.audit_findings.some((finding) => finding.finding_id && finding.subject === 'policy_violation'), true);
    assert.equal(snapshot.changes[0].publish_review.audit_findings.some((finding) => finding.finding_id && finding.subject === 'cloud_config.project_profile'), true);
    assert.equal(snapshot.packages.some((pkg) => pkg.package_id === 'review-block-flow'), false);
  } finally {
    await close(server);
  }
});

test('workbench contract editor rejects invalid policy json contracts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-contract-policy-invalid-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-004-invalid-policy',
        title: '策略契约校验',
        intent: '显式策略必须是结构化规则集合',
        package_id: 'invalid-policy-flow',
        version: '1.0.0'
      })
    });

    const response = await fetch(`http://127.0.0.1:${port}/api/changes/contract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-004-invalid-policy',
        package_id: 'invalid-policy-flow',
        version: '1.0.0',
        entry_stage: 'design',
        stages: 'design|设计|design-doc|',
        gates: 'design-doc|file_artifact|design.md',
        policy_json: '{}'
      })
    });
    const result = await response.json();

    assert.equal(response.status, 400);
    assert.match(result.error, /Policy JSON must include rules array/);
  } finally {
    await close(server);
  }
});

test('workbench design studio protects reserved and existing change workspaces', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-change-safety-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const reservedResponse = await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'archive',
        title: '保留目录',
        intent: '不应写入归档目录',
        package_id: 'archive-change',
        version: '1.0.0'
      })
    });
    const reserved = await reservedResponse.json();

    const firstResponse = await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-003-safe-change',
        title: '安全变更',
        intent: '初始设计事实',
        package_id: 'safe-change-flow',
        version: '1.0.0'
      })
    });
    const designPath = join(root, '.harness', 'changes', 'us-003-safe-change', 'design.md');
    await writeFile(designPath, '# 手工调整后的设计\n', 'utf8');

    const duplicateResponse = await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: 'us-003-safe-change',
        title: '重复变更',
        intent: '不应覆盖已有设计事实',
        package_id: 'safe-change-flow',
        version: '1.0.0'
      })
    });
    const duplicate = await duplicateResponse.json();
    const designAfterDuplicate = await readFile(designPath, 'utf8');

    assert.equal(reservedResponse.status, 400);
    assert.match(reserved.error, /reserved change id/);
    assert.equal(firstResponse.status, 201);
    assert.equal(duplicateResponse.status, 400);
    assert.match(duplicate.error, /already exists/);
    assert.equal(designAfterDuplicate, '# 手工调整后的设计\n');
  } finally {
    await close(server);
  }
});

test('workbench design studio package runs through instance runtime and evidence gates', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-design-runtime-'));
  const changeId = 'us-004-runtime-flow';
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    await fetch(`http://127.0.0.1:${port}/api/changes/create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        change_id: changeId,
        title: '运行闭环变更',
        intent: '证明 Design Studio 产物可以进入 Runtime 验收闭环',
        package_id: 'design-runtime-flow',
        version: '1.0.0'
      })
    });
    await fetch(`http://127.0.0.1:${port}/api/changes/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ change_id: changeId, channel: 'latest' })
    });
    const install = await (await fetch(`http://127.0.0.1:${port}/api/packages/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        package_id: 'design-runtime-flow',
        version: 'latest',
        runtime_schema_version: 1,
        request: 'install design runtime flow'
      })
    })).json();
    const runResponse = await fetch(`http://127.0.0.1:${port}/api/runs/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        instance_id: install.instanceId,
        run_id: 'run-design-runtime',
        request: 'run design runtime flow'
      })
    });
    const designEvidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/file-artifact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-design-runtime',
        subject: 'design.md',
        path: join(root, '.harness', 'changes', changeId, 'design.md')
      })
    });
    const designValidation = await (await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-design-runtime' })
    })).json();
    const designAdvance = await (await fetch(`http://127.0.0.1:${port}/api/runs/advance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-design-runtime' })
    })).json();
    const testEvidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/command-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-design-runtime',
        subject: 'npm test',
        exit_code: 0,
        stdout: 'tests pass'
      })
    });
    const implementationValidation = await (await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-design-runtime' })
    })).json();
    const implementationAdvance = await (await fetch(`http://127.0.0.1:${port}/api/runs/advance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-design-runtime' })
    })).json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(runResponse.status, 201);
    assert.equal(designEvidenceResponse.status, 201);
    assert.equal(designValidation.status, 'pass');
    assert.equal(designAdvance.status, 'advanced');
    assert.equal(designAdvance.to_stage, 'implementation');
    assert.equal(testEvidenceResponse.status, 201);
    assert.equal(implementationValidation.status, 'pass');
    assert.equal(implementationAdvance.status, 'advanced');
    assert.equal(implementationAdvance.to_stage, 'validation');
    assert.equal(snapshot.runs[0].run_id, 'run-design-runtime');
    assert.equal(snapshot.runs[0].current_stage, 'validation');
    assert.equal(snapshot.runs[0].evidence_count, 2);
  } finally {
    await close(server);
  }
});

test('workbench server compiles and publishes a package spec through the runtime api', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-publish-api-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        channel: 'latest',
        spec: {
          package_id: 'workbench-publish',
          version: '1.0.0',
          entry_stage: 'design',
          stages: [{ stage_id: 'design', gates: ['design-doc'] }],
          gates: [{ gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] }]
        }
      })
    });
    const published = await publishResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(publishResponse.status, 201);
    assert.equal(published.status, 'published');
    assert.equal(published.package_id, 'workbench-publish');
    assert.equal(published.version, '1.0.0');
    assert.equal(published.channel, 'latest');
    assert.match(published.package_lock_path, /package\.lock\.json$/);
    assert.equal(snapshot.packages.length, 1);
    assert.equal(snapshot.packages[0].package_id, 'workbench-publish');
    assert.equal(snapshot.packages[0].latest, '1.0.0');
  } finally {
    await close(server);
  }
});

test('workbench server publishes a package from the saved cloud HarnessSpec draft', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-spec-publish-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const center = await (await fetch(`http://127.0.0.1:${port}/api/cloud-config`)).json();
    const baseSpec = center.entries.find((entry) => entry.config_type === 'harness_spec').config;
    const saveResponse = await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'harness_spec',
        actor: 'workbench-test',
        config: {
          ...baseSpec,
          package_id: 'cloud-config-publish',
          version: '1.0.0'
        }
      })
    });
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        channel: 'latest',
        source: 'cloud-config-test',
        spec_source: 'cloud_config'
      })
    });
    const saved = await saveResponse.json();
    const published = await publishResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(saveResponse.status, 201);
    assert.equal(saved.status, 'saved');
    assert.equal(publishResponse.status, 201);
    assert.equal(published.status, 'published');
    assert.equal(published.package_id, 'cloud-config-publish');
    assert.equal(snapshot.packages[0].package_id, 'cloud-config-publish');
    assert.equal(snapshot.cloud_configs.event_log.event_count, 1);
  } finally {
    await close(server);
  }
});

test('workbench snapshot links ProjectProfile default policy set audit findings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-policy-set-finding-'));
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
          enforceability: 'observed'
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
      actor: 'workbench-test',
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
  await runCli(['audit', 'report', '--root', root, '--actor', 'workbench-test']);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const policySets = snapshot.governance.audit.latest_report.cloud_configs.default_policy_sets;

    assert.equal(policySets.requested_count, 2);
    assert.equal(policySets.resolved_count, 1);
    assert.equal(policySets.unresolved_count, 1);
    assert.equal(policySets.resolution_sources[0].source_label, 'Formalized Evolution Policy');
    assert.equal(policySets.resolution_sources[0].source_ref.policy_id, 'org-default');
    assert.deepEqual(policySets.unresolved_policy_set_ids, ['missing-policy']);
    const finding = snapshot.governance.audit.latest_report.findings.find((item) =>
      item.reason === 'project_profile_default_policy_set_unresolved' &&
      item.subject === 'cloud_config.project_profile.default_policy_set_ids'
    );
    assert.equal(Boolean(finding), true);
    const detailResponse = await fetch(
      `http://127.0.0.1:${port}/api/audit/report/detail?report_id=${encodeURIComponent(snapshot.governance.audit.latest_report.report_id)}&finding_id=${encodeURIComponent(finding.finding_id)}`
    );
    const detail = await detailResponse.json();

    assert.equal(detailResponse.status, 200);
    assert.equal(detail.selected_finding.finding_id, finding.finding_id);
    assert.equal(detail.selected_finding.refs.resolution_sources[0].source_label, 'Formalized Evolution Policy');
    assert.match(appScript, /renderCloudConfigGovernanceSummary/);
    assert.match(appScript, /default policy sets/);
    assert.match(appScript, /resolution_sources/);
    assert.match(appScript, /source_label/);
    assert.match(appScript, /data-policy-set-id/);
    assert.match(appScript, /data-policy-source/);
  } finally {
    await close(server);
  }
});

test('workbench instance wizard can use the saved cloud InstanceConfig draft', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-instance-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        channel: 'latest',
        spec: {
          package_id: 'cloud-instance-flow',
          version: '1.0.0',
          entry_stage: 'implementation',
          stages: [
            {
              stage_id: 'implementation',
              title: 'Implementation',
              gates: ['tests'],
              capabilities: ['codeagentcli.execute']
            }
          ],
          gates: [
            { gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }
          ],
          capability_bindings: [
            {
              capability_id: 'codeagentcli.execute',
              adapter_id: 'codeagentcli',
              operation: 'execute',
              enforceability: 'observed'
            }
          ],
          policy: {
            rules: [
              {
                capability: 'codeagentcli.execute',
                resource_scope: 'repo',
                effect: 'allow_observed',
                enforceability: 'observed'
              }
            ]
          }
        }
      })
    });
    const published = await publishResponse.json();
    const center = await (await fetch(`http://127.0.0.1:${port}/api/cloud-config`)).json();
    const baseInstance = center.entries.find((entry) => entry.config_type === 'instance_config').config;
    const saveResponse = await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'instance_config',
        actor: 'workbench-test',
        config: {
          ...baseInstance,
          repo_set: [{ repo_id: 'primary', path: '.' }],
          target_paths: ['src'],
          delivery_settings: { mode: 'supervised', auto_advance: true }
        }
      })
    });
    const wizardResponse = await fetch(`http://127.0.0.1:${port}/api/instances/wizard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        package_lock_path: published.package_lock_path,
        request: '使用云端 InstanceConfig 草稿实例化',
        instance_config_source: 'cloud_config'
      })
    });
    const saved = await saveResponse.json();
    const wizard = await wizardResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(publishResponse.status, 201);
    assert.equal(saveResponse.status, 201);
    assert.equal(saved.status, 'saved');
    assert.equal(wizardResponse.status, 201);
    assert.equal(wizard.status, 'instance_wizard_completed');
    assert.equal(snapshot.instances[0].instance_id, wizard.instanceId);
    assert.deepEqual(snapshot.instances[0].target_paths, ['src']);
    assert.equal(snapshot.instances[0].delivery_settings.mode, 'supervised');
    assert.equal(snapshot.instances[0].delivery_settings.auto_advance, true);
  } finally {
    await close(server);
  }
});

test('workbench run start can use the saved cloud RunRequest draft', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-run-request-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'cloud-run-request-flow',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  const instance = await runCli([
    'instance',
    'create',
    '--root',
    root,
    '--package-lock',
    compiled.packageLockPath,
    '--request',
    'cloud run request instance'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const center = await (await fetch(`http://127.0.0.1:${port}/api/cloud-config`)).json();
    const baseRunRequest = center.entries.find((entry) => entry.config_type === 'run_request').config;
    const saveResponse = await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'run_request',
        actor: 'workbench-test',
        config: {
          ...baseRunRequest,
          request: '使用云端 RunRequest 草稿启动',
          spec_ref: {
            package_id: 'cloud-run-request-flow',
            version: '1.0.0'
          },
          instance_ref: instance.instanceId,
          inputs: {
            request: '使用云端 RunRequest 草稿启动',
            'ci.run_check': { check: 'unit' }
          },
          execution: {
            mode: 'supervised',
            auto_advance: true,
            require_approval_on_risky_action: true
          },
          trace: { provider: 'ccrt', required: false }
        }
      })
    });
    const runResponse = await fetch(`http://127.0.0.1:${port}/api/runs/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-cloud-request',
        run_request_source: 'cloud_config'
      })
    });
    const saved = await saveResponse.json();
    const run = await runResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(saveResponse.status, 201);
    assert.equal(saved.status, 'saved');
    assert.equal(runResponse.status, 201);
    assert.equal(run.runId, 'run-cloud-request');
    assert.equal(snapshot.runs[0].run_id, 'run-cloud-request');
    assert.equal(snapshot.runs[0].request, '使用云端 RunRequest 草稿启动');
    assert.match(snapshot.runs[0].run_request.run_request_hash, /^[a-f0-9]{64}$/);
    assert.deepEqual(snapshot.runs[0].run_request.input_keys, ['ci.run_check', 'request']);
    assert.equal(snapshot.runs[0].run_request.execution.mode, 'supervised');
    assert.equal(snapshot.runs[0].run_request.execution.auto_advance, true);
    assert.equal(snapshot.runs[0].run_request.trace.provider, 'ccrt');
  } finally {
    await close(server);
  }
});

test('workbench execute stage uses saved cloud RunRequest inputs and execution defaults', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-run-execute-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        spec: {
          package_id: 'cloud-run-execute-flow',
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
      })
    });
    const published = await publishResponse.json();
    const wizardResponse = await fetch(`http://127.0.0.1:${port}/api/instances/wizard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        package_lock_path: published.package_lock_path,
        request: 'cloud run execute instance'
      })
    });
    const wizard = await wizardResponse.json();
    const center = await (await fetch(`http://127.0.0.1:${port}/api/cloud-config`)).json();
    const baseRunRequest = center.entries.find((entry) => entry.config_type === 'run_request').config;
    await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'run_request',
        actor: 'workbench-test',
        config: {
          ...baseRunRequest,
          request: '使用云端 RunRequest 默认输入执行 Stage',
          spec_ref: {
            package_id: 'cloud-run-execute-flow',
            version: '1.0.0'
          },
          instance_ref: wizard.instanceId,
          inputs: {
            'ci.run_check': {
              check: 'unit',
              command: process.execPath,
              args: ['-e', 'console.log("cloud-run-execute-ok")']
            }
          },
          execution: {
            mode: 'supervised',
            auto_advance: false
          },
          trace: { provider: 'ccrt', required: false }
        }
      })
    });
    await fetch(`http://127.0.0.1:${port}/api/runs/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-cloud-execute',
        run_request_source: 'cloud_config'
      })
    });
    const executeResponse = await fetch(`http://127.0.0.1:${port}/api/runs/execute-stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-cloud-execute' })
    });
    const execution = await executeResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(executeResponse.status, 200);
    assert.equal(execution.status, 'validated');
    assert.equal(execution.auto_advance, false);
    assert.equal(execution.capabilities[0].status, 'valid');
    assert.deepEqual(execution.input_source.run_request_input_keys, ['ci.run_check']);
    assert.deepEqual(execution.input_source.explicit_input_keys, []);
    assert.equal(snapshot.runs[0].current_stage, 'implementation');
    assert.equal(snapshot.runs[0].run_request.execution.auto_advance, false);
  } finally {
    await close(server);
  }
});

test('workbench run start auto-drives automatic cloud RunRequest stages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-cloud-auto-driver-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const publishResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        spec: {
          package_id: 'cloud-auto-driver-flow',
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
      })
    });
    const published = await publishResponse.json();
    const wizardResponse = await fetch(`http://127.0.0.1:${port}/api/instances/wizard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        package_lock_path: published.package_lock_path,
        request: 'cloud automatic instance'
      })
    });
    const wizard = await wizardResponse.json();
    const center = await (await fetch(`http://127.0.0.1:${port}/api/cloud-config`)).json();
    const baseRunRequest = center.entries.find((entry) => entry.config_type === 'run_request').config;
    await fetch(`http://127.0.0.1:${port}/api/cloud-config/save`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config_type: 'run_request',
        actor: 'workbench-test',
        config: {
          ...baseRunRequest,
          request: '自动模式从 RunRequest 直接执行',
          spec_ref: {
            package_id: 'cloud-auto-driver-flow',
            version: '1.0.0'
          },
          instance_ref: wizard.instanceId,
          inputs: {
            'ci.run_check': {
              check: 'unit',
              command: process.execPath,
              args: ['-e', 'console.log("cloud-auto-driver-ok")']
            }
          },
          execution: {
            mode: 'automatic',
            auto_advance: true
          },
          trace: { provider: 'ccrt', required: false }
        }
      })
    });
    const runResponse = await fetch(`http://127.0.0.1:${port}/api/runs/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-cloud-auto-driver',
        run_request_source: 'cloud_config'
      })
    });
    const run = await runResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(runResponse.status, 201);
    assert.equal(run.auto_driver.status, 'completed');
    assert.equal(run.auto_driver.executions.length, 2);
    assert.equal(snapshot.runs[0].run_id, 'run-cloud-auto-driver');
    assert.equal(snapshot.runs[0].status, 'completed');
    assert.equal(snapshot.runs[0].run_request.execution.mode, 'automatic');
    assert.equal(snapshot.runs[0].auto_driver.latest_lease.status, 'released');
    assert.equal(snapshot.runs[0].auto_driver.records[0].status, 'completed');
  } finally {
    await close(server);
  }
});

test('workbench package publish failure does not drift the published package lock', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-publish-atomic-'));
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const firstResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        spec: {
          package_id: 'workbench-atomic',
          version: '1.0.0',
          gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
        }
      })
    });
    const first = await firstResponse.json();
    const secondResponse = await fetch(`http://127.0.0.1:${port}/api/packages/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        spec: {
          package_id: 'workbench-atomic',
          version: '1.0.0',
          gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
          trace: { provider: 'ccrt', required: true }
        }
      })
    });
    const second = await secondResponse.json();
    const resolved = await runCli([
      'package',
      'resolve',
      '--root',
      root,
      '--package-id',
      'workbench-atomic',
      '--version',
      'latest'
    ]);

    assert.equal(firstResponse.status, 201);
    assert.equal(secondResponse.status, 400);
    assert.match(second.error, /Package version is immutable/);
    assert.equal(resolved.package_hash, first.package_hash);
    assert.equal(resolved.resolved_version, '1.0.0');
  } finally {
    await close(server);
  }
});

test('workbench server installs a package through the runtime api', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-install-api-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-flow',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const installResponse = await fetch(`http://127.0.0.1:${port}/api/packages/install`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        package_id: 'workbench-flow',
        version: 'latest',
        runtime_schema_version: 1,
        request: 'install from workbench'
      })
    });
    const install = await installResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(installResponse.status, 201);
    assert.equal(install.status, 'installed');
    assert.equal(install.package_id, 'workbench-flow');
    assert.equal(snapshot.instances.length, 1);
    assert.equal(snapshot.instances[0].registry_ref.package_id, 'workbench-flow');
  } finally {
    await close(server);
  }
});

test('workbench server starts a run from an installed instance', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-run-api-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-run',
      version: '1.0.0',
      entry_stage: 'design',
      stages: [{ stage_id: 'design', gates: ['design-doc'] }],
      gates: [{ gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-run',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1',
    '--request',
    'install for run console'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const startResponse = await fetch(`http://127.0.0.1:${port}/api/runs/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        instance_id: installed.instanceId,
        run_id: 'run-from-workbench',
        request: 'start from workbench'
      })
    });
    const run = await startResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(startResponse.status, 201);
    assert.equal(run.runId, 'run-from-workbench');
    assert.equal(snapshot.runs.length, 1);
    assert.equal(snapshot.runs[0].run_id, 'run-from-workbench');
    assert.equal(snapshot.runs[0].current_stage, 'design');
    assert.equal(snapshot.runs[0].registry_ref.package_id, 'workbench-run');
  } finally {
    await close(server);
  }
});

test('workbench server validates a run and refreshes blocked state', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-run-actions-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-actions',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-actions',
    '--version',
    'latest',
    '--request',
    'install for run actions'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-actions',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'validate from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const validateResponse = await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-actions' })
    });
    const report = await validateResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(validateResponse.status, 200);
    assert.equal(report.status, 'fail');
    assert.equal(report.failures[0].reason, 'missing_required_evidence');
    assert.equal(snapshot.runs[0].run_id, 'run-actions');
    assert.equal(snapshot.runs[0].status, 'blocked');
    assert.equal(snapshot.runs[0].blocked_reason, 'missing_required_evidence');
  } finally {
    await close(server);
  }
});

test('workbench snapshot exposes Hook Gateway audit coverage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-hook-gateway-'));
  await runCli(['run', 'start', '--root', root, '--run-id', 'run-hook-gateway', '--request', 'hook gateway snapshot']);
  await runHookBridge({
    stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });

  const snapshot = await buildWorkbenchSnapshot({ root });
  const run = snapshot.runs.find((item) => item.run_id === 'run-hook-gateway');

  assert.equal(run.hook_gateway.record_count, 1);
  assert.equal(run.hook_gateway.blocked_count, 0);
  assert.equal(run.hook_gateway.latest[0].internal_slot, 'before_tool');
  assert.equal(snapshot.governance.audit.coverage.hook_gateway_record_count, 1);
  assert.equal(snapshot.governance.audit.coverage.hook_gateway_blocked_count, 0);
});

test('workbench server executes the current stage through runtime stage executor', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-stage-executor-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-stage-executor',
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-stage-executor',
    '--version',
    'latest',
    '--request',
    'install for stage executor'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-stage-executor',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'execute from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/runs/execute-stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-stage-executor',
        inputs: {
          'ci.run_check': {
            check: 'unit',
            command: process.execPath,
            args: ['-e', 'console.log("workbench-stage-ok")']
          }
        }
      })
    });
    const execution = await response.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(response.status, 200);
    assert.equal(execution.status, 'completed');
    assert.equal(execution.validation.status, 'pass');
    assert.equal(execution.capabilities[0].status, 'valid');
    assert.deepEqual(execution.hooks.map((hook) => hook.internal_slot), [
      'before_stage',
      'before_capability',
      'after_capability',
      'after_stage'
    ]);
    assert.equal(snapshot.runs[0].run_id, 'run-stage-executor');
    assert.equal(snapshot.runs[0].status, 'completed');
  } finally {
    await close(server);
  }
});

test('workbench server resumes a blocked stage execution after evidence is supplied', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-stage-resume-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-stage-resume',
      version: '1.0.0',
      stages: [
        {
          stage_id: 'implementation',
          gates: ['tests'],
          capabilities: []
        }
      ],
      gates: [
        {
          gate_id: 'tests',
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-stage-resume',
    '--version',
    'latest',
    '--request',
    'install for stage resume'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-stage-resume',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'resume from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const blockedResponse = await fetch(`http://127.0.0.1:${port}/api/runs/execute-stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-stage-resume' })
    });
    const blocked = await blockedResponse.json();
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/command-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-stage-resume',
        subject: 'tests',
        command: 'npm test',
        exit_code: 0,
        stdout: 'resume evidence ok'
      })
    });
    const resumeResponse = await fetch(`http://127.0.0.1:${port}/api/runs/resume-stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-stage-resume' })
    });
    const resumed = await resumeResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(blockedResponse.status, 200);
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.validation.status, 'fail');
    assert.equal(evidenceResponse.status, 201);
    assert.equal(resumeResponse.status, 200);
    assert.equal(resumed.resumed_from.execution_id, blocked.execution_id);
    assert.equal(resumed.validation.status, 'pass');
    assert.equal(resumed.status, 'completed');
    assert.equal(snapshot.runs[0].status, 'completed');
  } finally {
    await close(server);
  }
});

test('workbench server records command evidence and exposes it in the snapshot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-evidence-'));
  await runCli(['run', 'start', '--root', root, '--run-id', 'run-evidence', '--request', 'evidence from workbench']);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/command-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-evidence',
        subject: 'npm test',
        exit_code: 0,
        stdout: 'ok',
        stderr: ''
      })
    });
    const evidence = await evidenceResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(evidenceResponse.status, 201);
    assert.equal(evidence.record.kind, 'command_result');
    assert.equal(evidence.record.subject, 'npm test');
    assert.equal(evidence.record.validation_status, 'valid');
    assert.equal(snapshot.runs[0].run_id, 'run-evidence');
    assert.equal(snapshot.runs[0].evidence_count, 1);
    assert.equal(snapshot.evidence[0].run_id, 'run-evidence');
    assert.equal(snapshot.evidence[0].records[0].subject, 'npm test');
  } finally {
    await close(server);
  }
});

test('workbench server records file artifact evidence and can advance the run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-file-evidence-'));
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Design\n', 'utf8');
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-file-evidence',
      version: '1.0.0',
      entry_stage: 'design',
      stages: [
        { stage_id: 'design', gates: ['design-doc'] },
        { stage_id: 'implementation', gates: [] }
      ],
      transitions: [{ from: 'design', to: 'implementation', condition: 'design-doc.pass' }],
      gates: [{ gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-file-evidence',
    '--version',
    'latest',
    '--request',
    'install for file evidence'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-file-evidence',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'file evidence from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/file-artifact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-file-evidence',
        subject: 'design.md',
        path: designPath
      })
    });
    const evidence = await evidenceResponse.json();
    const validation = await (await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-file-evidence' })
    })).json();
    const advance = await (await fetch(`http://127.0.0.1:${port}/api/runs/advance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-file-evidence' })
    })).json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(evidenceResponse.status, 201);
    assert.equal(evidence.record.kind, 'file_artifact');
    assert.equal(evidence.record.subject, 'design.md');
    assert.equal(evidence.record.validation_status, 'valid');
    assert.equal(evidence.record.artifact_refs.length, 1);
    assert.equal(validation.status, 'pass');
    assert.equal(advance.status, 'advanced');
    assert.equal(advance.to_stage, 'implementation');
    assert.equal(snapshot.runs[0].current_stage, 'implementation');
    assert.equal(snapshot.runs[0].evidence_count, 1);
    assert.equal(snapshot.evidence[0].records[0].artifact_refs.length, 1);
  } finally {
    await close(server);
  }
});

test('workbench snapshot exposes recovery plans and executions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-recovery-center-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-recovery',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-recovery',
    '--version',
    'latest',
    '--request',
    'install for recovery center'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-recovery-center',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'recover from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const payload = { run_id: 'run-recovery-center' };
    await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const recoveryResponse = await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const recovery = await recoveryResponse.json();
    const executionResponse = await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, execute: true })
    });
    const execution = await executionResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(recoveryResponse.status, 200);
    assert.equal(executionResponse.status, 200);
    assert.equal(recovery.plan.recovery_id, 'recovery-run-recovery-center');
    assert.equal(execution.recovery_id, recovery.plan.recovery_id);
    assert.equal(snapshot.recovery.length, 1);
    assert.equal(snapshot.recovery[0].run_id, 'run-recovery-center');
    assert.equal(snapshot.recovery[0].plan.failure_code, 'missing_required_evidence');
    assert.equal(snapshot.recovery[0].plan.checkpoint_replay.candidates[0].status, 'verified');
    assert.equal(snapshot.recovery[0].plan.affected_artifacts.length, 0);
    assert.equal(snapshot.recovery[0].executions.length, 1);
    assert.equal(snapshot.recovery[0].executions[0].execution_id, execution.execution_id);
    assert.equal(snapshot.recovery[0].executions[0].status, 'blocked');
    assert.equal(
      snapshot.recovery[0].executions[0].actions.some((action) => action.action === 'replay_checkpoint_state'),
      true
    );
  } finally {
    await close(server);
  }
});

test('workbench recovery center surfaces approval required recovery plans', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-recovery-approval-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-recovery-approval',
      version: '1.0.0',
      entry_stage: 'design',
      stages: [{ stage_id: 'design', gates: ['design-doc'] }],
      gates: [{ gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-recovery-approval',
    '--version',
    'latest',
    '--request',
    'install recovery approval'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-recovery-approval',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'recovery approval from workbench'
  ]);
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Recovery Approval Design\n', 'utf8');
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/file-artifact`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-recovery-approval',
        subject: 'design.md',
        path: designPath
      })
    });
    const evidence = await evidenceResponse.json();
    await writeFile(
      join(root, '.harness', 'runs', 'run-recovery-approval', evidence.record.artifact_refs[0].path),
      '# Drifted Recovery Approval Snapshot\n',
      'utf8'
    );
    await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-recovery-approval' })
    });
    const recoveryResponse = await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-recovery-approval' })
    });
    const recovery = await recoveryResponse.json();
    const executionResponse = await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-recovery-approval', execute: true })
    });
    const execution = await executionResponse.json();
    const pendingSnapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const decisionResponse = await fetch(`http://127.0.0.1:${port}/api/approvals/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-recovery-approval',
        approval_id: execution.approval.approval_id,
        decision: 'approve',
        approver: 'recovery-owner',
        reason: 'approved in workbench'
      })
    });
    const decision = await decisionResponse.json();
    const approvedExecutionResponse = await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-recovery-approval', execute: true })
    });
    const approvedExecution = await approvedExecutionResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(evidenceResponse.status, 201);
    assert.equal(recoveryResponse.status, 200);
    assert.equal(executionResponse.status, 200);
    assert.equal(decisionResponse.status, 200);
    assert.equal(approvedExecutionResponse.status, 200);
    assert.equal(recovery.plan.required_approval, true);
    assert.equal(execution.status, 'approval_required');
    assert.match(execution.approval.approval_id, /^ap-/);
    assert.equal(pendingSnapshot.approvals.latest_pending.approval_id, execution.approval.approval_id);
    assert.equal(pendingSnapshot.approvals.latest_pending.source, 'recovery');
    assert.equal(pendingSnapshot.approvals.pending_count, 1);
    assert.equal(decision.status, 'approved');
    assert.equal(approvedExecution.status, 'recovered');
    assert.equal(approvedExecution.approval_id, execution.approval.approval_id);
    assert.equal(snapshot.recovery[0].plan.required_approval, true);
    assert.equal(snapshot.recovery[0].plan.approval.status, 'approved');
    assert.equal(snapshot.recovery[0].plan.approval.approval_id, execution.approval.approval_id);
    assert.match(appScript, /data-approval-id/);
    assert.match(appScript, /审批：需要/);
    assert.match(appScript, /recovery_approval_required/);
    assert.match(app, /审批决策/);
    assert.match(app, /id="approval-decision-form"/);
    assert.match(appScript, /api\/approvals\/decide/);
  } finally {
    await close(server);
  }
});

test('workbench evolution inbox extracts reviews and promotes lessons', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-evolution-inbox-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-evolution',
      version: '1.0.0',
      evolution: { candidate_types: ['pattern', 'pitfall'] },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-evolution',
    '--version',
    'latest',
    '--request',
    'install for evolution inbox'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-evolution-inbox',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'evolution inbox flow'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    await fetch(`http://127.0.0.1:${port}/api/evidence/command-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-evolution-inbox',
        subject: 'npm test',
        exit_code: 0,
        stdout: 'pass'
      })
    });
    await fetch(`http://127.0.0.1:${port}/api/runs/advance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-evolution-inbox' })
    });

    const extractResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/extract`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-evolution-inbox' })
    });
    const extraction = await extractResponse.json();
    const candidate = extraction.candidates[0];
    const reviewResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        candidate_id: candidate.candidate_id,
        decision: 'accept',
        reviewer: 'architect',
        reason: '稳定通过的测试闭环'
      })
    });
    const review = await reviewResponse.json();
    const promoteResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/promote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ candidate_id: candidate.candidate_id })
    });
    const promotion = await promoteResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(extractResponse.status, 200);
    assert.equal(candidate.type, 'pattern');
    assert.equal(reviewResponse.status, 200);
    assert.equal(review.status, 'accepted');
    assert.equal(promoteResponse.status, 200);
    assert.equal(promotion.status, 'promoted');
    assert.equal(snapshot.evolution.candidates.length, 1);
    assert.equal(snapshot.evolution.candidates[0].candidate_id, candidate.candidate_id);
    assert.equal(snapshot.evolution.candidates[0].status, 'promoted');
    assert.equal(snapshot.evolution.reviewed.length, 1);
    assert.equal(snapshot.evolution.promoted.length, 1);
    assert.equal(snapshot.evolution.patterns[0].candidate_id, candidate.candidate_id);
  } finally {
    await close(server);
  }
});

test('workbench evolution inbox extracts governance audit candidates', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-governance-evolution-'));
  await mkdir(join(root, '.harness', 'reports', 'governance-audit'), { recursive: true });
  const reportPath = join(root, '.harness', 'reports', 'governance-audit', 'gar-workbench-governance-evolution.json');
  const report = {
    schema_version: 1,
    report_type: 'governance_audit',
    report_id: 'gar-workbench-governance-evolution',
    report_hash: 'hash-workbench-governance-evolution',
    coverage: { status: 'failed' },
    findings: [
      {
        finding_id: 'af-pin-1',
        severity: 'critical',
        subject: 'anchor_provider_key_refresh',
        reason: 'jwks_pin_mismatch',
        detail: 'pin mismatch',
        refs: {
          provider_id: 'provider-a',
          key_id: 'key-a',
          endpoint_hash: 'endpoint-a',
          pin_hash: 'pin-a'
        }
      },
      {
        finding_id: 'af-pin-2',
        severity: 'critical',
        subject: 'anchor_provider_key_refresh',
        reason: 'jwks_pin_mismatch',
        detail: 'pin mismatch again',
        refs: {
          provider_id: 'provider-a',
          key_id: 'key-a',
          endpoint_hash: 'endpoint-a',
          pin_hash: 'pin-a'
        }
      }
    ]
  };
  await writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
  await writeFile(
    join(root, '.harness', 'reports', 'governance-audit', 'latest.json'),
    JSON.stringify({
      schema_version: 1,
      report_id: report.report_id,
      report_hash: report.report_hash,
      report_path: reportPath,
      status: 'failed',
      finding_count: 2
    }, null, 2),
    'utf8'
  );
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const extractResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/extract-governance`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ report_id: 'latest', min_occurrences: 2 })
    });
    const extraction = await extractResponse.json();
    const candidate = extraction.candidates[0];
    const reviewResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        candidate_id: candidate.candidate_id,
        decision: 'accept',
        reviewer: 'security-architect',
        reason: 'reviewed for policy draft'
      })
    });
    const promoteResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/promote`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ candidate_id: candidate.candidate_id, target: 'policy_drafts' })
    });
    const promotion = await promoteResponse.json();
    const draftReviewResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/draft-review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        candidate_id: candidate.candidate_id,
        draft_kind: 'policies',
        decision: 'accept',
        reviewer: 'policy-board',
        reason: 'formalize reviewed policy draft'
      })
    });
    const draftReview = await draftReviewResponse.json();
    const draftApplyResponse = await fetch(`http://127.0.0.1:${port}/api/evolution/draft-apply`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        candidate_id: candidate.candidate_id,
        draft_kind: 'policies',
        actor: 'policy-board'
      })
    });
    const applied = await draftApplyResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(extractResponse.status, 200);
    assert.equal(extraction.candidate_count, 1);
    assert.equal(candidate.type, 'governance');
    assert.equal(candidate.failure.reason, 'jwks_pin_mismatch');
    assert.equal(reviewResponse.status, 200);
    assert.equal(promoteResponse.status, 200);
    assert.equal(promotion.target, 'policy_drafts');
    assert.equal(promotion.draft_kind, 'policies');
    assert.equal(draftReviewResponse.status, 200);
    assert.equal(draftReview.status, 'accepted');
    assert.equal(draftApplyResponse.status, 200);
    assert.equal(applied.status, 'applied');
    assert.match(applied.target_path, /rules[\\/]policy[\\/]evolution[\\/]evo-policy-/);
    assert.equal(snapshot.evolution.candidates.length, 1);
    assert.equal(snapshot.evolution.candidates[0].source.kind, 'governance_audit');
    assert.equal(snapshot.evolution.candidates[0].finding_refs.length, 2);
    assert.match(snapshot.evolution.candidates[0].recommendation, /pin policy/);
    assert.equal(snapshot.evolution.promoted[0].target, 'policy_drafts');
    assert.equal(snapshot.evolution.promoted[0].draft_kind, 'policies');
    assert.equal(snapshot.evolution.promoted[0].formalization_status, 'applied');
    assert.equal(snapshot.evolution.policy_drafts[0].candidate_id, candidate.candidate_id);
    assert.equal(snapshot.evolution.policy_drafts[0].formalized_target_path, applied.target_path);
    assert.equal(snapshot.governance.audit.coverage.formalized_evolution_policy_count, 1);
    assert.equal(snapshot.governance.audit.coverage.formalized_evolution_policy_rule_count, 1);
    assert.equal(snapshot.governance.audit.formalized_evolution_governance.records[0].source_candidate_id, candidate.candidate_id);
    const governanceGraph = snapshot.trace_graphs.find((graph) => graph.graph_kind === 'governance');
    assert.equal(governanceGraph.nodes.some((node) => node.type === 'formalized_evolution' && node.ref === `evo-policy-${candidate.candidate_id}`), true);
    assert.equal(governanceGraph.edges.some((edge) => edge.kind === 'formalized_evolution_governance'), true);
  } finally {
    await close(server);
  }
});

test('workbench trace center pulls ccrt REST traces and exposes trace summaries', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-trace-center-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-trace-center',
      version: '1.0.0',
      trace: { provider: 'ccrt', required: true },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-trace-center',
    '--version',
    'latest',
    '--request',
    'install trace center package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-trace-center',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'trace center flow'
  ]);
  const ccrtServer = createWorkbenchCcrtRestServer();
  await listen(ccrtServer);
  const baseUrl = `http://127.0.0.1:${ccrtServer.address().port}`;
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const pullResponse = await fetch(`http://127.0.0.1:${port}/api/traces/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-trace-center',
        provider: 'ccrt',
        from: 'rest',
        base_url: baseUrl,
        session_id: 'session-workbench',
        label: 'Workbench trace pull'
      })
    });
    const pulled = await pullResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.equal(pullResponse.status, 200);
    assert.equal(pulled.status, 'pulled');
    assert.equal(snapshot.traces.length, 1);
    assert.equal(snapshot.traces[0].run_id, 'run-trace-center');
    assert.equal(snapshot.traces[0].bundles.length, 1);
    assert.equal(snapshot.traces[0].bundles[0].trace_id, pulled.trace_id);
    assert.equal(snapshot.traces[0].bundles[0].source.kind, 'ccrt_rest');
    assert.equal(snapshot.traces[0].bundles[0].stats.record_count, 2);
    assert.equal(snapshot.traces[0].bundles[0].stats.tokens_input, 15);
    assert.equal(snapshot.traces[0].bundles[0].stats.tokens_output, 6);
    assert.equal(JSON.stringify(snapshot.traces).includes(baseUrl), false);
    assert.equal(JSON.stringify(snapshot.traces).includes('workbench raw prompt'), false);
    assert.equal(JSON.stringify(snapshot.traces).includes('workbench raw answer'), false);
  } finally {
    await close(server);
    await close(ccrtServer);
  }
});

test('workbench exposes evidence and trace detail correlation for a run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-detail-correlation-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-detail-correlation',
      version: '1.0.0',
      trace: { provider: 'ccrt', required: true },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-detail-correlation',
    '--version',
    'latest',
    '--request',
    'install detail correlation package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-detail-correlation',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'detail correlation flow'
  ]);
  const ccrtServer = createWorkbenchCcrtRestServer();
  await listen(ccrtServer);
  const baseUrl = `http://127.0.0.1:${ccrtServer.address().port}`;
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    const evidenceResponse = await fetch(`http://127.0.0.1:${port}/api/evidence/command-result`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-detail-correlation',
        subject: 'npm test',
        exit_code: 0,
        stdout: 'pass'
      })
    });
    const evidence = await evidenceResponse.json();
    const pullResponse = await fetch(`http://127.0.0.1:${port}/api/traces/pull`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-detail-correlation',
        provider: 'ccrt',
        from: 'rest',
        base_url: baseUrl,
        session_id: 'session-workbench',
        label: 'Detail trace pull'
      })
    });
    const pulled = await pullResponse.json();
    const evidenceDetailResponse = await fetch(
      `http://127.0.0.1:${port}/api/evidence/detail?run_id=run-detail-correlation&evidence_id=${encodeURIComponent(evidence.record.evidence_id)}`
    );
    const evidenceDetail = await evidenceDetailResponse.json();
    const traceDetailResponse = await fetch(
      `http://127.0.0.1:${port}/api/traces/detail?run_id=run-detail-correlation&trace_id=${encodeURIComponent(pulled.trace_id)}`
    );
    const traceDetail = await traceDetailResponse.json();

    assert.match(app, /Evidence 详情/);
    assert.match(app, /Trace 详情/);
    assert.match(appScript, /data-evidence-id/);
    assert.match(appScript, /data-trace-id/);
    assert.match(appScript, /loadEvidenceDetail/);
    assert.match(appScript, /loadTraceDetail/);
    assert.equal(evidenceDetailResponse.status, 200);
    assert.equal(evidenceDetail.record.evidence_id, evidence.record.evidence_id);
    assert.equal(evidenceDetail.producer_event.event_hash, evidence.record.producer_event_id);
    assert.equal(evidenceDetail.producer_event.type, 'command.completed');
    assert.equal(evidenceDetail.created_event.type, 'evidence.created');
    assert.equal(evidenceDetail.related_traces[0].trace_id, pulled.trace_id);
    assert.equal(traceDetailResponse.status, 200);
    assert.equal(traceDetail.trace.trace_id, pulled.trace_id);
    assert.equal(traceDetail.related_events[0].type, 'trace.pulled');
    assert.equal(traceDetail.related_events[0].trace_refs[0], pulled.trace_id);
    assert.equal(traceDetail.trace.records[0].source_id, 'workbench-trace-1');
    assert.equal(JSON.stringify(evidenceDetail).includes('workbench raw prompt'), false);
    assert.equal(JSON.stringify(traceDetail).includes('workbench raw answer'), false);
  } finally {
    await close(server);
    await close(ccrtServer);
  }
});

test('workbench adapter registry invokes adapters through the runtime api', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-adapter-invoke-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-adapter-invoke',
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-adapter-invoke',
    '--version',
    'latest',
    '--request',
    'install adapter invoke'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-adapter-invoke',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'adapter invoke from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const invokeResponse = await fetch(`http://127.0.0.1:${port}/api/adapters/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-adapter-invoke',
        adapter_id: 'ci',
        operation: 'run_check',
        capability: 'ci.run_check',
        subject: 'ci check',
        status: 'success',
        output: { check: 'unit', conclusion: 'success' }
      })
    });
    const invoked = await invokeResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.match(app, /name="adapter_id"/);
    assert.equal(invokeResponse.status, 201);
    assert.equal(invoked.record.kind, 'adapter_result');
    assert.equal(invoked.record.payload.normalized_result.kind, 'ci_check');
    assert.equal(invoked.record.payload.normalized_result.summary, 'unit');
    assert.equal(invoked.record.payload.normalized_result.refs[0].value, 'success');
    assert.equal(snapshot.runs[0].evidence_count, 1);
    assert.equal(snapshot.evidence[0].records[0].kind, 'adapter_result');
  } finally {
    await close(server);
  }
});

test('workbench evidence detail renders normalized adapter result fields', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-adapter-detail-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-adapter-detail',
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-adapter-detail',
    '--version',
    'latest',
    '--request',
    'install adapter detail package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-adapter-detail',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'adapter detail flow'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    const invokeResponse = await fetch(`http://127.0.0.1:${port}/api/adapters/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-adapter-detail',
        adapter_id: 'ci',
        operation: 'run_check',
        capability: 'ci.run_check',
        subject: 'ci check',
        status: 'success',
        output: { check: 'unit', conclusion: 'success' }
      })
    });
    const invoked = await invokeResponse.json();
    const evidenceDetail = await (
      await fetch(
        `http://127.0.0.1:${port}/api/evidence/detail?run_id=run-adapter-detail&evidence_id=${encodeURIComponent(invoked.record.evidence_id)}`
      )
    ).json();

    assert.equal(invokeResponse.status, 201);
    assert.equal(evidenceDetail.record.payload.normalized_result.kind, 'ci_check');
    assert.equal(evidenceDetail.record.payload.normalized_result.summary, 'unit');
    assert.equal(evidenceDetail.record.payload.normalized_result.refs[0].kind, 'ci_conclusion');
    assert.equal(evidenceDetail.record.payload.correlation.adapter_id, 'ci');
    assert.match(appScript, /normalized_result/);
    assert.match(appScript, /Adapter 结果：/);
    assert.match(appScript, /引用：/);
    assert.match(appScript, /指标：/);
    assert.match(appScript, /关联：/);
  } finally {
    await close(server);
  }
});

test('workbench adapter registry can execute adapters with input json', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-adapter-execute-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-adapter-execute',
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-adapter-execute',
    '--version',
    'latest',
    '--request',
    'install adapter execute'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-adapter-execute',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'adapter execute from workbench'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const invokeResponse = await fetch(`http://127.0.0.1:${port}/api/adapters/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-adapter-execute',
        adapter_id: 'ci',
        operation: 'run_check',
        capability: 'ci.run_check',
        subject: 'ci check',
        execute_adapter: true,
        input: {
          check: 'unit',
          command: 'node',
          args: ['-e', 'console.log("workbench-ci-ok")']
        }
      })
    });
    const invoked = await invokeResponse.json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();

    assert.match(app, /name="execute_adapter"/);
    assert.match(app, /name="input_json"/);
    assert.equal(invokeResponse.status, 201);
    assert.equal(invoked.status, 'valid');
    assert.equal(invoked.record.payload.normalized_result.kind, 'ci_check');
    assert.equal(invoked.record.payload.normalized_result.summary, 'unit');
    assert.equal(invoked.record.payload.normalized_result.refs[0].value, 'success');
    assert.equal(Number.isFinite(invoked.record.payload.normalized_result.metrics.duration_ms), true);
    assert.equal(snapshot.runs[0].evidence_count, 1);
  } finally {
    await close(server);
  }
});

test('workbench correlates adapter evidence with trace records by correlation id', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-adapter-trace-correlation-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-adapter-trace-correlation',
      version: '1.0.0',
      trace: { provider: 'ccrt', required: true },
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
          required_evidence: [{ kind: 'adapter_result', subject: 'unit check' }]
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
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-adapter-trace-correlation',
    '--version',
    'latest',
    '--request',
    'install adapter trace correlation package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-adapter-trace-correlation',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'adapter trace correlation flow'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    const invokeResponse = await fetch(`http://127.0.0.1:${port}/api/adapters/invoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        run_id: 'run-adapter-trace-correlation',
        adapter_id: 'ci',
        operation: 'run_check',
        capability: 'ci.run_check',
        subject: 'unit check',
        execute_adapter: true,
        input: {
          check: 'unit',
          command: 'node',
          args: ['-e', 'console.log("adapter-trace-ok")']
        }
      })
    });
    const invoked = await invokeResponse.json();
    const correlationId = invoked.record.payload.correlation.correlation_id;
    const tracePath = join(root, 'adapter-trace.jsonl');
    await writeFile(
      tracePath,
      `${JSON.stringify({
        id: 'adapter-trace-record-1',
        session_id: 'session-adapter-correlation',
        agent: 'codeagentcli',
        protocol: 'anthropic',
        timestamp: 1781315070000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', tools: [{ name: 'Bash' }], correlation_id: correlationId }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 7, output_tokens: 3 } }),
        duration_ms: 88,
        model: 'claude-sonnet-4',
        tokens_input: 7,
        tokens_output: 3,
        call_kind: 'main_agent',
        call_label: 'Main',
        correlation_id: correlationId,
        adapter_id: 'ci',
        operation: 'run_check',
        capability: 'ci.run_check',
        subject: 'unit check'
      })}\n`,
      'utf8'
    );
    const imported = await runCli([
      'trace',
      'import',
      '--root',
      root,
      '--run-id',
      'run-adapter-trace-correlation',
      '--provider',
      'ccrt',
      '--path',
      tracePath,
      '--label',
      'Adapter trace correlation'
    ]);
    const evidenceDetail = await (
      await fetch(
        `http://127.0.0.1:${port}/api/evidence/detail?run_id=run-adapter-trace-correlation&evidence_id=${encodeURIComponent(invoked.record.evidence_id)}`
      )
    ).json();
    const traceDetail = await (
      await fetch(
        `http://127.0.0.1:${port}/api/traces/detail?run_id=run-adapter-trace-correlation&trace_id=${encodeURIComponent(imported.trace_id)}`
      )
    ).json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const traceGraph = snapshot.trace_graphs.find((graph) => graph.run_id === 'run-adapter-trace-correlation');

    assert.equal(invokeResponse.status, 201);
    assert.match(correlationId, /^corr-[a-f0-9]{16}$/);
    assert.equal(invoked.record.payload.correlation.adapter_id, 'ci');
    assert.match(app, /Trace 图谱/);
    assert.match(app, /Trace 图谱节点/);
    assert.match(app, /Event 详情/);
    assert.match(app, /id="trace-graphs"/);
    assert.match(appScript, /renderTraceGraphs/);
    assert.match(appScript, /loadTraceGraphNodeDetail/);
    assert.match(appScript, /loadEventDetail/);
    assert.match(appScript, /data-node-type/);
    assert.match(appScript, /data-trace-id/);
    assert.match(appScript, /data-event-hash/);
    assert.equal(traceGraph.nodes.some((node) => node.type === 'trace_record' && node.ref === 'adapter-trace-record-1'), true);
    assert.equal(
      traceGraph.nodes.some((node) => node.type === 'trace_record' && node.ref === 'adapter-trace-record-1' && node.trace_id === imported.trace_id),
      true
    );
    assert.equal(traceGraph.nodes.some((node) => node.type === 'evidence' && node.ref === invoked.record.evidence_id), true);
    assert.equal(traceGraph.nodes.some((node) => node.type === 'event' && node.ref), true);
    assert.equal(traceGraph.edges.some((edge) => edge.kind === 'correlates' && edge.correlation_id === correlationId), true);
    assert.equal(traceGraph.edges.some((edge) => edge.kind === 'event_trace_ref' && edge.to === `trace:${imported.trace_id}`), true);
    assert.equal(evidenceDetail.related_trace_records[0].trace_id, imported.trace_id);
    assert.equal(evidenceDetail.related_trace_records[0].record.source_id, 'adapter-trace-record-1');
    assert.equal(evidenceDetail.related_trace_records[0].record.correlation.correlation_id, correlationId);
    assert.equal(traceDetail.related_evidence[0].evidence_id, invoked.record.evidence_id);
    assert.equal(traceDetail.related_evidence[0].payload.correlation.correlation_id, correlationId);
    assert.equal(
      traceDetail.related_events.some((event) => event.type === 'adapter.invocation.completed'),
      true
    );
    assert.equal(JSON.stringify(traceDetail).includes('adapter-trace-ok'), false);
  } finally {
    await close(server);
  }
});

test('workbench trace graph links event detail and recovery action nodes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-trace-event-recovery-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-trace-event-recovery',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-trace-event-recovery',
    '--version',
    'latest',
    '--request',
    'install trace event recovery package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-trace-event-recovery',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'trace event recovery flow'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();
    await fetch(`http://127.0.0.1:${port}/api/runs/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-trace-event-recovery' })
    });
    await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ run_id: 'run-trace-event-recovery' })
    });
    const execution = await (
      await fetch(`http://127.0.0.1:${port}/api/runs/recover`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ run_id: 'run-trace-event-recovery', execute: true })
      })
    ).json();
    const snapshot = await (await fetch(`http://127.0.0.1:${port}/api/snapshot`)).json();
    const graph = snapshot.trace_graphs.find((item) => item.run_id === 'run-trace-event-recovery');
    const eventNode = graph.nodes.find((node) => node.type === 'event' && node.label === 'recovery.executed');
    const recoveryActionNode = graph.nodes.find((node) => node.type === 'recovery_action' && node.action === 'replay_checkpoint_state');
    const eventDetail = await (
      await fetch(
        `http://127.0.0.1:${port}/api/events/detail?run_id=run-trace-event-recovery&event_hash=${encodeURIComponent(eventNode.ref)}`
      )
    ).json();

    assert.match(app, /Event 详情/);
    assert.match(appScript, /api\/events\/detail/);
    assert.match(appScript, /recovery_action/);
    assert.equal(execution.actions.some((action) => action.action === 'replay_checkpoint_state'), true);
    assert.equal(graph.nodes.some((node) => node.type === 'event' && node.label === 'recovery.executed'), true);
    assert.equal(recoveryActionNode.action, 'replay_checkpoint_state');
    assert.equal(recoveryActionNode.execution_id, execution.execution_id);
    assert.equal(graph.edges.some((edge) => edge.kind === 'recovery_action'), true);
    assert.equal(eventDetail.event.type, 'recovery.executed');
    assert.equal(eventDetail.recovery.execution_id, execution.execution_id);
  } finally {
    await close(server);
  }
});

test('workbench trace graph keeps duplicate record refs from different trace bundles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-trace-record-collision-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-trace-record-collision',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-trace-record-collision',
    '--version',
    'latest',
    '--request',
    'install trace collision package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-trace-record-collision',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'trace collision flow'
  ]);
  const tracePathA = join(root, 'trace-a.jsonl');
  const tracePathB = join(root, 'trace-b.jsonl');
  await writeFile(
    tracePathA,
    JSON.stringify({
      id: 'shared-record',
      session_id: 'session-a',
      agent: 'codeagent_cli',
      timestamp: 1781315055006,
      response_status: 200,
      model: 'model-a',
      tokens_input: 1,
      tokens_output: 1
    }) + '\n',
    'utf8'
  );
  await writeFile(
    tracePathB,
    JSON.stringify({
      id: 'shared-record',
      session_id: 'session-b',
      agent: 'codeagent_cli',
      timestamp: 1781315056006,
      response_status: 200,
      model: 'model-b',
      tokens_input: 2,
      tokens_output: 2
    }) + '\n',
    'utf8'
  );
  const importedA = await runCli([
    'trace',
    'import',
    '--root',
    root,
    '--run-id',
    'run-trace-record-collision',
    '--provider',
    'ccrt',
    '--path',
    tracePathA,
    '--label',
    'trace collision a'
  ]);
  const importedB = await runCli([
    'trace',
    'import',
    '--root',
    root,
    '--run-id',
    'run-trace-record-collision',
    '--provider',
    'ccrt',
    '--path',
    tracePathB,
    '--label',
    'trace collision b'
  ]);
  const snapshot = await buildWorkbenchSnapshot({ root });
  const graph = snapshot.trace_graphs.find((item) => item.run_id === 'run-trace-record-collision');
  const recordNodes = graph.nodes.filter((node) => node.type === 'trace_record' && node.ref === 'shared-record');

  assert.equal(recordNodes.length, 2);
  assert.equal(recordNodes.some((node) => node.id === `trace_record:${importedA.trace_id}:shared-record`), true);
  assert.equal(recordNodes.some((node) => node.id === `trace_record:${importedB.trace_id}:shared-record`), true);
  assert.equal(graph.edges.some((edge) => edge.kind === 'trace_record' && edge.from === `trace:${importedA.trace_id}` && edge.to === `trace_record:${importedA.trace_id}:shared-record`), true);
  assert.equal(graph.edges.some((edge) => edge.kind === 'trace_record' && edge.from === `trace:${importedB.trace_id}` && edge.to === `trace_record:${importedB.trace_id}:shared-record`), true);
});

test('workbench trace graph exposes view controls for filtering collapse and zoom', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-trace-view-controls-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-trace-view-controls',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'workbench-trace-view-controls',
    '--version',
    'latest',
    '--request',
    'install trace graph controls package'
  ]);
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-trace-view-controls',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'trace graph controls flow'
  ]);
  const server = createWorkbenchServer({ root });
  await listen(server);
  const port = server.address().port;
  try {
    const app = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    const appScript = await (await fetch(`http://127.0.0.1:${port}/app.js`)).text();

    assert.match(app, /Trace 图谱视图/);
    assert.match(app, /name="trace_node_type"/);
    assert.match(app, /id="trace-graph-show-edges"/);
    assert.match(app, /id="trace-graph-expanded"/);
    assert.match(app, /id="trace-graph-zoom"/);
    assert.match(appScript, /TRACE_GRAPH_NODE_TYPES/);
    assert.match(appScript, /applyTraceGraphControls/);
    assert.match(appScript, /data-visible-node-count/);
    assert.match(appScript, /data-visible-edge-count/);
    assert.match(appScript, /trace-edge-list/);
    assert.match(appScript, /trace-node-extra/);
  } finally {
    await close(server);
  }
});

test('package scripts expose the workbench server command', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));

  assert.equal(pkg.scripts.workbench, 'node scripts/workbench-server.mjs');
});

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function singleReceiptInclusionProof(receipt) {
  const leafHash = sha256Hex({ receipt_hash: receipt.receipt_hash });
  return {
    tree_size: 1,
    leaf_index: receipt.log_index ?? 0,
    leaf_hash: leafHash,
    root_hash: leafHash,
    audit_path: []
  };
}

function createWorkbenchCcrtRestServer() {
  return createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    const traces = {
      'workbench-trace-1': {
        id: 'workbench-trace-1',
        session_id: 'session-workbench',
        agent: 'codeagentcli',
        protocol: 'anthropic',
        timestamp: 1781315061000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', tools: [{ name: 'Bash' }], messages: [{ role: 'user', content: 'workbench raw prompt' }] }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 10, output_tokens: 4 }, content: [{ type: 'text', text: 'workbench raw answer' }] }),
        duration_ms: 222,
        model: 'claude-sonnet-4',
        tokens_input: 10,
        tokens_output: 4,
        call_kind: 'main_agent',
        call_label: 'Main'
      },
      'workbench-trace-2': {
        id: 'workbench-trace-2',
        session_id: 'session-workbench',
        agent: 'codeagentcli',
        protocol: 'anthropic',
        timestamp: 1781315062000,
        request_method: 'POST',
        request_path: '/v1/messages',
        request_body: JSON.stringify({ model: 'claude-sonnet-4', system: 'generate a concise title', messages: [{ role: 'user', content: 'workbench raw prompt 2' }] }),
        response_status: 200,
        response_body: JSON.stringify({ model: 'claude-sonnet-4', usage: { input_tokens: 5, output_tokens: 2 }, content: [{ type: 'text', text: 'workbench raw answer 2' }] }),
        duration_ms: 100,
        model: 'claude-sonnet-4',
        tokens_input: 5,
        tokens_output: 2,
        call_kind: 'utility',
        call_label: 'Title'
      }
    };
    if (url.pathname === '/api/sessions/session-workbench/traces') {
      sendJson(response, 200, Object.values(traces).map(({ request_body, response_body, ...summary }) => summary));
      return;
    }
    const match = url.pathname.match(/^\/api\/traces\/([^/]+)$/);
    if (match && traces[match[1]]) {
      sendJson(response, 200, traces[match[1]]);
      return;
    }
    sendJson(response, 404, { error: 'not found' });
  });
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}
