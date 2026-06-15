import { createServer } from 'node:http';
import { access, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { ensureDir, readJsonFile, writeJsonFile } from '../core/fs.mjs';
import { sha256Hex } from '../core/hash.mjs';
import { buildCloudConfigCenter, loadCloudConfig, saveCloudConfigDraft } from '../runtime/cloud-config.mjs';
import { runCloudConfigPull } from '../../scripts/cloud-config-pull.mjs';
import { releaseCloudConfig } from '../../scripts/cloud-config-release.mjs';
import { runCloudSyncRun } from '../../scripts/cloud-sync-run.mjs';
import {
  buildContextDetail,
  buildEventDetail,
  buildEvidenceDetail,
  buildGovernanceAuditReportDetail,
  buildLifecycleDetail,
  buildTraceDetail,
  buildWorkbenchSnapshot
} from './model.mjs';
import {
  advanceRun,
  compilePackage,
  createTemplate,
  createInstanceWizard,
  distillContext,
  executeCurrentStage,
  executeRunAutoDriver,
  executeRecovery,
  extractEvolutionCandidates,
  extractGovernanceEvolutionCandidates,
  applyEvolutionDraft,
  anchorGovernanceAuditReport,
  generateGovernanceAuditReport,
  governPromotedContext,
  installPackage,
  initWorkspace,
  deprecateTemplate,
  rollbackTemplate,
  promoteTemplate,
  promoteEvolutionCandidate,
  promoteContext,
  publishPackage,
  publishTemplate,
  planAnchorProviderKeyRefreshRecovery,
  upsertProviderJwksPinPolicy,
  verifyRemoteAnchorReceipt,
  pullTraceProvider,
  recordAdapterInvocation,
  recordApprovalDecision,
  recordCommandEvidence,
  recordFileArtifactEvidence,
  recoverRun,
  recoverLifecycleRun,
  resumeCurrentStageExecution,
  resumeRunAutoDriver,
  renewRunAutoDriverLease,
  enqueueRunAutoDriver,
  runAutoDriverWorker,
  reviewEvolutionCandidate,
  reviewEvolutionDraft,
  startLifecycleRun,
  startRun,
  instantiateTemplate,
  resolveTemplate,
  unloadContext,
  validateContextDrift,
  validateRunById
} from '../runtime/kernel.mjs';

export function createWorkbenchServer({ root }) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      if (url.pathname === '/') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        sendHtml(response, appHtml());
        return;
      }
      if (url.pathname === '/styles.css') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        sendCss(response, appCss());
        return;
      }
      if (url.pathname === '/app.js') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        sendJs(response, appJs());
        return;
      }
      if (url.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.pathname === '/api/snapshot') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        sendJson(response, 200, await buildWorkbenchSnapshot({ root }));
        return;
      }
      if (url.pathname === '/api/cloud-config') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        sendJson(response, 200, await buildCloudConfigCenter({ root }));
        return;
      }
      if (url.pathname === '/api/cloud-config/save') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const configType = safeSegment(body.config_type, 'cloud config type');
        const config = parseOptionalJsonField(body.config, body.config_json, null);
        if (!config) {
          throw new Error('Cloud config body is required');
        }
        sendJson(response, 201, await saveCloudConfigDraft({
          root,
          configType,
          config,
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/cloud-config/pull') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await runCloudConfigPull({
          root,
          projectId: body.project_id || 'local',
          endpoint: body.endpoint || undefined,
          token: body.token || undefined,
          payloadPath: body.payload_path || undefined,
          configTypes: body.config_type ? [body.config_type] : undefined,
          actor: body.actor || 'workbench',
          dryRun: body.dry_run === true,
          force: body.force === true
        }));
        return;
      }
      if (url.pathname === '/api/cloud-config/release') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await releaseCloudConfig({
          root,
          releaseId: body.release_id || undefined,
          channel: body.channel || 'latest',
          actor: body.actor || 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/cloud-sync/run') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await runCloudSyncRun({
          root,
          runId: body.run_id || 'latest',
          projectId: body.project_id || 'local',
          endpoint: body.endpoint,
          token: body.token || undefined,
          dryRun: body.dry_run !== false,
          payloadPath: body.payload_path || undefined
        }));
        return;
      }
      if (url.pathname === '/api/lifecycle/start') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const spec = body.package_lock_path
          ? null
          : await resolveHarnessSpecInput({ root, body });
        sendJson(response, 201, await startLifecycleRun({
          root,
          spec,
          packageLockPath: body.package_lock_path ?? null,
          publish: String(body.publish ?? 'true') !== 'false',
          channel: body.channel ?? 'latest',
          source: body.source ?? 'workbench_lifecycle',
          request: body.request ?? 'Workbench lifecycle run',
          runId: body.run_id || null,
          lifecycleId: body.lifecycle_id || null,
          environment: body.environment ?? 'local',
          actor: body.actor ?? 'workbench',
          approver: body.approver ?? 'human',
          instanceConfig: parseInstanceWizardConfig(body)
        }));
        return;
      }
      if (url.pathname === '/api/lifecycle/detail') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const lifecycleId = safeSegment(url.searchParams.get('lifecycle_id') ?? 'latest', 'lifecycle id');
        sendJson(response, 200, await buildLifecycleDetail({ root, lifecycleId }));
        return;
      }
      if (url.pathname === '/api/lifecycle/recover') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await recoverLifecycleRun({
          root,
          lifecycleId: body.lifecycle_id || 'latest',
          actor: body.actor ?? 'workbench',
          execute: body.execute === true || String(body.execute ?? 'false') === 'true',
          retryStale: String(body.retry_stale ?? 'true') !== 'false'
        }));
        return;
      }
      if (url.pathname === '/api/packages/publish') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const spec = await resolveHarnessSpecInput({ root, body });
        const compiled = await compilePackage({
          root,
          spec
        });
        const published = await publishPackage({
          root,
          packageLockPath: compiled.packageLockPath,
          channel: body.channel ?? 'latest',
          source: body.source ?? 'workbench'
        });
        sendJson(response, 201, {
          ...published,
          packageLockPath: compiled.packageLockPath
        });
        return;
      }
      if (url.pathname === '/api/templates/create') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const spec = await resolveHarnessSpecInput({ root, body });
        sendJson(response, 201, await createTemplate({
          root,
          templateId: body.template_id,
          name: body.name,
          description: body.description ?? '',
          category: body.category ?? 'custom',
          tags: normalizeTags(body.tags),
          templateVersion: body.template_version ?? '1.0.0',
          parameterSchema: parseOptionalJsonField(body.parameter_schema, body.parameter_schema_json, null),
          parameterDefaults: parseOptionalJsonField(body.parameter_defaults, body.parameter_defaults_json, {}),
          spec,
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/templates/publish') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await publishTemplate({
          root,
          templateId: body.template_id,
          channel: body.channel ?? 'latest',
          source: body.source ?? 'workbench',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/templates/resolve') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await resolveTemplate({
          root,
          templateId: body.template_id,
          version: body.template_version ?? body.version ?? 'latest'
        }));
        return;
      }
      if (url.pathname === '/api/templates/deprecate') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await deprecateTemplate({
          root,
          templateId: body.template_id,
          version: body.template_version ?? body.version,
          reason: body.reason ?? '',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/templates/rollback') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await rollbackTemplate({
          root,
          templateId: body.template_id,
          version: body.template_version ?? body.version,
          channel: body.channel ?? 'latest',
          reason: body.reason ?? '',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/templates/promote') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await promoteTemplate({
          root,
          templateId: body.template_id,
          version: body.template_version ?? body.version,
          fromChannel: body.from_channel ?? null,
          toChannel: body.to_channel ?? 'stable',
          reason: body.reason ?? '',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/templates/instantiate') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await instantiateTemplate({
          root,
          templateId: body.template_id,
          templateVersion: body.template_version ?? null,
          changeId: body.change_id,
          packageId: body.package_id ?? null,
          version: body.version ?? '1.0.0',
          title: body.title ?? null,
          intent: body.intent ?? null,
          parameters: parseOptionalJsonField(body.parameters, body.parameters_json, {}),
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/changes/create') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await createChangeWorkspace({ root, body }));
        return;
      }
      if (url.pathname === '/api/changes/publish') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await publishChangeWorkspace({ root, body }));
        return;
      }
      if (url.pathname === '/api/changes/review') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await reviewChangeWorkspacePublication({ root, body }));
        return;
      }
      if (url.pathname === '/api/changes/contract') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await saveChangeContract({ root, body }));
        return;
      }
      if (url.pathname === '/api/packages/install') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const install = await installPackage({
          root,
          packageId: body.package_id,
          version: body.version ?? 'latest',
          scope: body.scope ?? null,
          runtimeSchemaVersion: body.runtime_schema_version ?? 1,
          request: body.request ?? 'Workbench package install',
          instanceConfig: await resolveInstanceConfigInput({ root, body })
        });
        sendJson(response, 201, install);
        return;
      }
      if (url.pathname === '/api/instances/wizard') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 201, await createInstanceWizard({
          root,
          changeId: body.change_id ?? null,
          packageLockPath: body.package_lock_path ?? null,
          request: body.request ?? null,
          environment: body.environment ?? 'local',
          actor: body.actor ?? 'workbench',
          approver: body.approver ?? 'human',
          instanceConfig: await resolveInstanceConfigInput({ root, body })
        }));
        return;
      }
      if (url.pathname === '/api/runs/start') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const runRequest = await resolveRunRequestInput({ root, body });
        const instanceId = safeSegment(runRequest?.instance_ref ?? body.instance_id, 'instance id');
        const run = await startRun({
          root,
          runId: body.run_id || undefined,
          request: runRequest?.request ?? body.request ?? 'Workbench run',
          instanceLockPath: join(root, '.harness', 'instances', instanceId, 'instance.lock.json'),
          runRequest
        });
        const autoDriver = runRequest?.execution?.mode === 'automatic' && runRequest?.execution?.auto_advance === true
          ? await executeRunAutoDriver({ root, runId: run.runId, actor: body.actor ?? 'workbench' })
          : null;
        sendJson(response, 201, { ...run, auto_driver: autoDriver });
        return;
      }
      if (url.pathname === '/api/runs/validate') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await validateRunById({ root, runId: body.run_id ?? 'latest' }));
        return;
      }
      if (url.pathname === '/api/runs/advance') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await advanceRun({ root, runId: body.run_id ?? 'latest' }));
        return;
      }
      if (url.pathname === '/api/runs/execute-stage') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await executeCurrentStage({
          root,
          runId: body.run_id ?? 'latest',
          inputs: body.inputs ?? {},
          autoAdvance: Object.hasOwn(body, 'auto_advance') ? body.auto_advance !== false : null,
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/runs/resume-stage') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await resumeCurrentStageExecution({
          root,
          runId: body.run_id ?? 'latest',
          executionId: body.execution_id ?? 'latest',
          inputs: body.inputs ?? {},
          autoAdvance: Object.hasOwn(body, 'auto_advance') ? body.auto_advance !== false : null,
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/runs/resume-auto-driver') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await resumeRunAutoDriver({
          root,
          runId: body.run_id ?? 'latest',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/runs/queue-auto-driver') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await enqueueRunAutoDriver({
          root,
          runId: body.run_id ?? 'latest',
          mode: body.mode ?? 'auto-driver',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/runs/auto-driver-worker') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await runAutoDriverWorker({
          root,
          runId: body.run_id ?? 'latest',
          actor: body.actor ?? 'workbench-worker',
          maxJobs: body.max_jobs ?? 1
        }));
        return;
      }
      if (url.pathname === '/api/runs/renew-auto-driver-lease') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await renewRunAutoDriverLease({
          root,
          runId: body.run_id ?? 'latest',
          leaseId: body.lease_id ?? 'latest',
          actor: body.actor ?? 'workbench'
        }));
        return;
      }
      if (url.pathname === '/api/runs/recover') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const result = body.execute
          ? await executeRecovery({ root, runId: body.run_id ?? 'latest' })
          : await recoverRun({ root, runId: body.run_id ?? 'latest' });
        sendJson(response, 200, result);
        return;
      }
      if (url.pathname === '/api/approvals/decide') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await recordApprovalDecision({
            root,
            runId: body.run_id ?? 'latest',
            approvalId: body.approval_id,
            decision: body.decision,
            approver: body.approver ?? 'reviewer',
            reason: body.reason ?? ''
          })
        );
        return;
      }
      if (url.pathname === '/api/contexts/distill') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await distillContext({
            root,
            runId: body.run_id ?? 'latest',
            contextId: body.context_id,
            summary: body.summary ?? null,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/contexts/unload') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await unloadContext({
            root,
            runId: body.run_id ?? 'latest',
            contextId: body.context_id,
            reason: body.reason ?? '',
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/contexts/promote') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await promoteContext({
            root,
            runId: body.run_id ?? 'latest',
            contextId: body.context_id,
            target: body.target ?? null,
            summary: body.summary ?? null,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/contexts/validate-drift') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await validateContextDrift({
            root,
            runId: body.run_id ?? 'latest',
            contextId: body.context_id ?? null,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/contexts/govern') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await governPromotedContext({
            root,
            runId: body.run_id ?? 'latest',
            contextId: body.context_id,
            decision: body.decision ?? 'approve',
            reviewer: body.reviewer ?? 'reviewer',
            reason: body.reason ?? '',
            targetKind: body.target_kind ?? 'preference',
            target: body.target ?? null,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/audit/report') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await generateGovernanceAuditReport({
            root,
            runId: body.run_id && body.run_id !== 'all' ? body.run_id : null,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/audit/report/anchor') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await anchorGovernanceAuditReport({
            root,
            reportId: body.report_id ?? 'latest',
            provider: body.provider ?? 'local_append_only',
            providerUrl: body.provider_url ?? null,
            subject: body.subject ?? 'governance.audit_report',
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/audit/report/detail') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const reportId = safeSegment(url.searchParams.get('report_id') ?? 'latest', 'report id');
        const rawFindingIndex = url.searchParams.get('finding_index');
        const findingId = url.searchParams.get('finding_id');
        const findingIndex = rawFindingIndex == null || rawFindingIndex === ''
          ? null
          : Number(rawFindingIndex);
        if (findingIndex != null && (!Number.isInteger(findingIndex) || findingIndex < 0)) {
          sendJson(response, 400, { error: 'Invalid finding index' });
          return;
        }
        sendJson(
          response,
          200,
          await buildGovernanceAuditReportDetail({ root, reportId, findingIndex, findingId })
        );
        return;
      }
      if (url.pathname === '/api/audit/receipt/verify') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await verifyRemoteAnchorReceipt({
            root,
            anchorKind: body.anchor_kind ?? 'registry_audit_log',
            anchorId: body.anchor_id ?? 'latest',
            providerUrl: body.provider_url,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/trust/jwks-refresh-recovery') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await planAnchorProviderKeyRefreshRecovery({
            root,
            providerId: body.provider_id ?? null,
            keyId: body.key_id ?? null,
            publicKeyJwksUrl: body.public_key_jwks_url ?? null,
            execute: Boolean(body.execute),
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/trust/jwks-pin-policy') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await upsertProviderJwksPinPolicy({
            root,
            providerId: body.provider_id,
            keyId: body.key_id,
            endpointOrigin: body.endpoint_origin ?? null,
            publicKeyPinHash: body.public_key_pin_hash,
            status: body.status ?? 'active',
            reason: body.reason ?? '',
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/evolution/extract') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(response, 200, await extractEvolutionCandidates({ root, runId: body.run_id ?? 'latest' }));
        return;
      }
      if (url.pathname === '/api/evolution/extract-governance') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await extractGovernanceEvolutionCandidates({
            root,
            reportId: body.report_id ?? 'latest',
            minOccurrences: body.min_occurrences ?? 2,
            reasons: Array.isArray(body.reasons) ? body.reasons : parseCsv(body.reasons)
          })
        );
        return;
      }
      if (url.pathname === '/api/evolution/review') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await reviewEvolutionCandidate({
            root,
            candidateId: body.candidate_id,
            decision: body.decision,
            reviewer: body.reviewer ?? 'reviewer',
            reason: body.reason ?? ''
          })
        );
        return;
      }
      if (url.pathname === '/api/evolution/promote') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await promoteEvolutionCandidate({
            root,
            candidateId: body.candidate_id,
            target: body.target ?? null
          })
        );
        return;
      }
      if (url.pathname === '/api/evolution/draft-review') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await reviewEvolutionDraft({
            root,
            candidateId: body.candidate_id,
            draftKind: body.draft_kind,
            decision: body.decision,
            reviewer: body.reviewer ?? 'reviewer',
            reason: body.reason ?? ''
          })
        );
        return;
      }
      if (url.pathname === '/api/evolution/draft-apply') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await applyEvolutionDraft({
            root,
            candidateId: body.candidate_id,
            draftKind: body.draft_kind,
            actor: body.actor ?? 'workbench'
          })
        );
        return;
      }
      if (url.pathname === '/api/traces/pull') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          200,
          await pullTraceProvider({
            root,
            runId: body.run_id ?? 'latest',
            provider: body.provider ?? 'ccrt',
            from: body.from,
            dbPath: body.db_path ?? null,
            baseUrl: body.base_url ?? null,
            sessionId: body.session_id ?? null,
            traceId: body.trace_id ?? null,
            limit: body.limit ?? 200,
            label: body.label ?? 'Workbench trace pull'
          })
        );
        return;
      }
      if (url.pathname === '/api/evidence/detail') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const runId = safeSegment(url.searchParams.get('run_id') ?? 'latest', 'run id');
        const evidenceId = safeSegment(url.searchParams.get('evidence_id'), 'evidence id');
        sendJson(response, 200, await buildEvidenceDetail({ root, runId, evidenceId }));
        return;
      }
      if (url.pathname === '/api/contexts/detail') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const runId = safeSegment(url.searchParams.get('run_id') ?? 'latest', 'run id');
        const contextId = safeSegment(url.searchParams.get('context_id'), 'context id');
        sendJson(response, 200, await buildContextDetail({ root, runId, contextId }));
        return;
      }
      if (url.pathname === '/api/events/detail') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const runId = safeSegment(url.searchParams.get('run_id') ?? 'latest', 'run id');
        const eventHash = safeSegment(url.searchParams.get('event_hash'), 'event hash');
        sendJson(response, 200, await buildEventDetail({ root, runId, eventHash }));
        return;
      }
      if (url.pathname === '/api/traces/detail') {
        if (request.method !== 'GET') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const runId = safeSegment(url.searchParams.get('run_id') ?? 'latest', 'run id');
        const traceId = safeSegment(url.searchParams.get('trace_id'), 'trace id');
        sendJson(response, 200, await buildTraceDetail({ root, runId, traceId }));
        return;
      }
      if (url.pathname === '/api/evidence/command-result') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const evidence = await recordCommandEvidence({
          root,
          runId: body.run_id ?? 'latest',
          subject: body.subject,
          exitCode: Number(body.exit_code),
          stdout: body.stdout ?? '',
          stderr: body.stderr ?? '',
          approvalId: body.approval_id ?? null,
          targetPath: body.target_path ?? null,
          secretProfileId: body.secret_profile_id ?? null
        });
        sendJson(response, 201, evidence);
        return;
      }
      if (url.pathname === '/api/adapters/invoke') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        sendJson(
          response,
          201,
          await recordAdapterInvocation({
            root,
            runId: body.run_id ?? 'latest',
            adapterId: body.adapter_id,
            operation: body.operation,
            capability: body.capability,
            subject: body.subject,
            status: body.status,
            output: body.output ?? {},
            error: body.error ?? null,
            executeAdapter: body.execute_adapter === true,
            input: body.input ?? {},
            targetPath: body.target_path ?? null,
            secretProfileId: body.secret_profile_id ?? null
          })
        );
        return;
      }
      if (url.pathname === '/api/evidence/file-artifact') {
        if (request.method !== 'POST') {
          sendJson(response, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readRequestJson(request);
        const evidence = await recordFileArtifactEvidence({
          root,
          runId: body.run_id ?? 'latest',
          subject: body.subject,
          path: resolveWorkspaceFilePath(root, body.path)
        });
        sendJson(response, 201, evidence);
        return;
      }
      sendJson(response, 404, { error: 'Not found' });
    } catch (error) {
      sendJson(response, 400, {
        error: error.message,
        review: error.review,
        stack: process.env.NODE_ENV === 'test' ? error.stack : undefined
      });
    }
  });
}

function appHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Harness_Next Workbench</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body data-snapshot-path="/api/snapshot">
  <header class="topbar">
    <div class="brand-mark" aria-hidden="true">HN</div>
    <div>
      <h1>Harness_Next Workbench</h1>
      <p id="workspace-root">正在加载工作区</p>
    </div>
    <button id="refresh" class="icon-button" type="button" title="刷新数据" aria-label="刷新数据">↻</button>
  </header>

  <main class="layout">
    <section class="summary-band" aria-label="运行总览">
      <div class="metric"><span id="package-count">0</span><small>Package 包</small></div>
      <div class="metric"><span id="instance-count">0</span><small>Instance 实例</small></div>
      <div class="metric"><span id="run-count">0</span><small>Run 执行</small></div>
      <div class="metric"><span id="latest-run">none</span><small>最新 Run</small></div>
    </section>

    <section class="grid">
      <div class="panel wide">
        <div class="panel-title"><h2>云端配置契约</h2></div>
        <form id="cloud-config-form" class="form-grid">
          <label>配置对象
            <select name="config_type">
              <option value="project_profile">ProjectProfile</option>
              <option value="harness_spec">HarnessSpec</option>
              <option value="instance_config">InstanceConfig</option>
              <option value="run_request">RunRequest</option>
            </select>
          </label>
          <label>Actor<input name="actor" value="workbench" autocomplete="off"></label>
          <label class="full">配置 JSON<textarea name="config_json" rows="14" spellcheck="false">{}</textarea></label>
          <button class="primary-button" type="submit">保存配置草稿</button>
          <p id="cloud-config-status" class="muted full" role="status"></p>
        </form>
        <form id="cloud-config-pull-form" class="form-grid compact">
          <label>Project ID<input name="project_id" value="local" autocomplete="off" required></label>
          <label>配置对象
            <select name="config_type">
              <option value="">全部</option>
              <option value="project_profile">ProjectProfile</option>
              <option value="harness_spec">HarnessSpec</option>
              <option value="instance_config">InstanceConfig</option>
              <option value="run_request">RunRequest</option>
            </select>
          </label>
          <label class="full">Endpoint<input name="endpoint" value="" placeholder="https://cloud.example.com/projects/{project_id}/harness/configs" autocomplete="off"></label>
          <label class="full">Payload Path<input name="payload_path" value="" autocomplete="off"></label>
          <label class="full">Bearer Token<input name="token" value="" autocomplete="off"></label>
          <label>Actor<input name="actor" value="workbench" autocomplete="off"></label>
          <label class="checkbox-row"><input name="dry_run" type="checkbox" checked> Dry Run</label>
          <label class="checkbox-row"><input name="force" type="checkbox"> Force</label>
          <button class="secondary-button" type="submit">拉取云端配置</button>
          <p id="cloud-config-pull-status" class="muted full" role="status"></p>
        </form>
        <form id="cloud-config-release-form" class="form-grid compact">
          <label>Release ID<input name="release_id" value="" placeholder="auto" autocomplete="off"></label>
          <label>Channel<input name="channel" value="latest" autocomplete="off"></label>
          <label>Actor<input name="actor" value="workbench" autocomplete="off"></label>
          <button class="secondary-button" type="submit">发布配置 Release</button>
          <p id="cloud-config-release-status" class="muted full" role="status"></p>
        </form>
        <div id="cloud-configs" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>模板中心</h2></div>
        <form id="template-instantiate-form" class="form-grid">
          <label>Template ID<input name="template_id" value="frontend-feature-delivery" autocomplete="off" required></label>
          <label>Template Version / Channel<input name="template_version" value="" placeholder="latest / stable / 1.0.0" autocomplete="off"></label>
          <label>变更 ID<input name="change_id" value="us-001-template-flow" autocomplete="off" required></label>
          <label>Package ID<input name="package_id" value="template-feature-flow" autocomplete="off" required></label>
          <label>版本<input name="version" value="1.0.0" autocomplete="off"></label>
          <label class="full">标题<input name="title" value="模板驱动交付流程" autocomplete="off" required></label>
          <label class="full">意图<textarea name="intent" rows="3" spellcheck="false">从模板实例化变更工作区，生成可编译、可发布、可治理的 Harness Package。</textarea></label>
          <label class="full">参数 JSON<textarea name="parameters_json" rows="5" spellcheck="false">{
  "test_command": "npm test",
  "trace_provider": "ccrt",
  "trace_required": false
}</textarea></label>
          <button class="primary-button" type="submit">实例化模板</button>
          <p id="template-instantiate-status" class="muted full" role="status"></p>
        </form>
        <form id="template-create-form" class="form-grid compact">
          <label>Template ID<input name="template_id" value="custom-delivery-template" autocomplete="off" required></label>
          <label>名称<input name="name" value="Custom Delivery Template" autocomplete="off" required></label>
          <label>Template Version<input name="template_version" value="1.0.0" autocomplete="off"></label>
          <label>分类<input name="category" value="custom" autocomplete="off"></label>
          <label>标签<input name="tags" value="delivery,governance" autocomplete="off"></label>
          <label class="full">描述<input name="description" value="面向团队实践沉淀的可复用 Harness Package 模板" autocomplete="off"></label>
          <label class="full">参数 Schema JSON<textarea name="parameter_schema_json" rows="6" spellcheck="false">{
  "schema_version": 1,
  "fields": [
    { "name": "test_command", "type": "string", "required": false, "default": "npm test" }
  ]
}</textarea></label>
          <label class="full">参数默认值 JSON<textarea name="parameter_defaults_json" rows="4" spellcheck="false">{
  "test_command": "npm test"
}</textarea></label>
          <label class="full">Spec JSON<textarea name="spec_json" rows="8" spellcheck="false" required>{
  "package_id": "custom-delivery-flow",
  "version": "1.0.0",
  "entry_stage": "design",
  "stages": [
    {
      "stage_id": "design",
      "title": "Design",
      "gates": [
        "design-doc"
      ]
    },
    {
      "stage_id": "implementation",
      "title": "Implementation",
      "gates": [
        "tests"
      ],
      "capabilities": [
        "bash_command"
      ]
    }
  ],
  "transitions": [
    {
      "from": "design",
      "to": "implementation",
      "condition": "design-doc.pass"
    }
  ],
  "gates": [
    {
      "gate_id": "design-doc",
      "required_evidence": [
        {
          "kind": "file_artifact",
          "subject": "design.md"
        }
      ]
    },
    {
      "gate_id": "tests",
      "required_evidence": [
        {
          "kind": "command_result",
          "subject": "npm test"
        }
      ]
    }
  ],
  "capability_bindings": [
    {
      "capability_id": "bash_command",
      "adapter_id": "codeagentcli",
      "operation": "execute",
      "enforceability": "enforced"
    }
  ]
}</textarea></label>
          <button class="secondary-button" type="submit">保存模板</button>
          <p id="template-create-status" class="muted full" role="status"></p>
        </form>
        <form id="template-publish-form" class="form-grid compact">
          <label>Template ID<input name="template_id" value="custom-delivery-template" autocomplete="off" required></label>
          <label>发布通道<input name="channel" value="latest" autocomplete="off"></label>
          <button class="secondary-button" type="submit">发布模板</button>
          <p id="template-publish-status" class="muted full" role="status"></p>
        </form>
        <form id="template-govern-form" class="form-grid compact">
          <label>Template ID<input name="template_id" value="custom-delivery-template" autocomplete="off" required></label>
          <label>版本 / 通道<input name="template_version" value="latest" autocomplete="off" required></label>
          <label>目标通道<input name="to_channel" value="stable" autocomplete="off"></label>
          <label>治理理由<input name="reason" value="govern template release" autocomplete="off"></label>
          <button class="secondary-button" name="action" value="promote" type="submit">提升模板</button>
          <button class="secondary-button" name="action" value="rollback" type="submit">回滚通道</button>
          <button class="secondary-button" name="action" value="deprecate" type="submit">废弃版本</button>
          <p id="template-govern-status" class="muted full" role="status"></p>
        </form>
        <div id="templates" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>设计工作台</h2></div>
        <form id="change-form" class="form-grid">
          <label>变更 ID<input name="change_id" value="us-001-harness-change" autocomplete="off" required></label>
          <label>Package ID<input name="package_id" value="harness-change-flow" autocomplete="off" required></label>
          <label>版本<input name="version" value="1.0.0" autocomplete="off"></label>
          <label>标题<input name="title" value="Harness 生命周期变更" autocomplete="off" required></label>
          <label class="full">意图<textarea name="intent" rows="4" spellcheck="false" required>把工程流程意图沉淀成 Harness Package，并进入 Runtime 验收闭环。</textarea></label>
          <button class="primary-button" type="submit">创建变更</button>
          <p id="change-status" class="muted full" role="status"></p>
        </form>
        <form id="change-publish-form" class="form-grid compact">
          <label>变更 ID<input name="change_id" value="us-001-harness-change" autocomplete="off" required></label>
          <label>发布通道<input name="channel" value="latest" autocomplete="off"></label>
          <button class="secondary-button" name="action" value="review" type="submit">发布前审查</button>
          <button class="secondary-button" type="submit">发布变更 Package</button>
          <p id="change-publish-status" class="muted full" role="status"></p>
        </form>
        <div id="changes" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>契约编辑器</h2></div>
        <form id="contract-form" class="form-grid">
          <label>变更 ID<input name="change_id" value="us-001-harness-change" autocomplete="off" required></label>
          <label>Package ID<input name="package_id" value="harness-change-flow" autocomplete="off" required></label>
          <label>版本<input name="version" value="1.0.0" autocomplete="off" required></label>
          <label>入口 Stage<input name="entry_stage" value="design" autocomplete="off" required></label>
          <label class="full">Stage 契约<textarea name="stages" rows="4" spellcheck="false" required>design|设计|design-doc|
implementation|实现|tests|bash_command
validation|验收||</textarea></label>
          <label class="full">Transition 契约<textarea name="transitions" rows="3" spellcheck="false">design|implementation|design-doc.pass
implementation|validation|tests.pass</textarea></label>
          <label class="full">Gate 契约<textarea name="gates" rows="3" spellcheck="false" required>design-doc|file_artifact|design.md
tests|command_result|npm test</textarea></label>
          <label class="full">能力绑定<textarea name="capability_bindings" rows="2" spellcheck="false">bash_command|codeagentcli|execute|enforced</textarea></label>
          <label class="full">Policy JSON<textarea name="policy_json" rows="5" spellcheck="false">{
  "rules": [
    {
      "capability": "bash_command",
      "resource_scope": "repo",
      "effect": "allow",
      "enforceability": "enforced"
    }
  ]
}</textarea></label>
          <label>Trace Provider<input name="trace_provider" value="ccrt" autocomplete="off"></label>
          <label>Trace Required<input name="trace_required" value="false" autocomplete="off"></label>
          <label class="full">Evolution 类型<input name="evolution_types" value="pattern,pitfall" autocomplete="off"></label>
          <button class="primary-button" type="submit">保存并预览契约</button>
          <p id="contract-status" class="muted full" role="status"></p>
        </form>
        <div id="contract-preview" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>发布 Package</h2></div>
        <form id="publish-form" class="form-grid">
          <label>发布通道<input name="channel" value="latest" autocomplete="off"></label>
          <label>来源<input name="source" value="workbench" autocomplete="off"></label>
          <label class="full">Spec JSON<textarea name="spec_json" rows="8" spellcheck="false" required>{
  "package_id": "workbench-publish",
  "version": "1.0.0",
  "gates": [
    {
      "gate_id": "tests",
      "required_evidence": [
        {
          "kind": "command_result",
          "subject": "npm test"
        }
      ]
    }
  ]
}</textarea></label>
          <button class="primary-button" name="action" value="publish-json" type="submit">发布</button>
          <button class="secondary-button" name="action" value="publish-cloud-config" type="submit">使用 HarnessSpec 草稿发布</button>
          <p id="publish-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>安装 Package</h2></div>
        <form id="install-form" class="form-grid">
          <label>Package ID<input name="package_id" autocomplete="off" required></label>
          <label>版本<input name="version" value="latest" autocomplete="off"></label>
          <label>作用域<input name="scope" value="project" autocomplete="off"></label>
          <label>Runtime Schema<input name="runtime_schema_version" value="1" inputmode="numeric"></label>
          <label class="full">请求说明<input name="request" value="Workbench package install" autocomplete="off"></label>
          <button class="primary-button" type="submit">安装</button>
          <p id="install-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Instance Wizard</h2></div>
        <form id="instance-wizard-form" class="form-grid">
          <label>变更 ID<input name="change_id" value="us-001-template-flow" autocomplete="off"></label>
          <label class="full">PackageLock 路径<input name="package_lock_path" autocomplete="off" placeholder="留空时从变更工作区解析"></label>
          <label>环境<input name="environment" value="local" autocomplete="off"></label>
          <label>Actor<input name="actor" value="workbench" autocomplete="off"></label>
          <label>Approver<input name="approver" value="human" autocomplete="off"></label>
          <label class="full">请求说明<input name="request" value="Instance Wizard from Workbench" autocomplete="off"></label>
          <label class="full">Repo Set<textarea name="repo_set" rows="2" spellcheck="false">primary|.|current|primary</textarea></label>
          <label class="full">Target Paths<input name="target_paths" value="." autocomplete="off"></label>
          <label class="full">Permissions<textarea name="permissions" rows="2" spellcheck="false">bash_command|repo|allow|enforced</textarea></label>
          <label class="full">Adapter Bindings<textarea name="adapter_bindings" rows="2" spellcheck="false">codeagentcli|runtime_host|local|execute</textarea></label>
          <label>Secret Profile<input name="secret_profile_id" value="none" autocomplete="off"></label>
          <label>Secret Required<input name="secret_required" value="false" autocomplete="off"></label>
          <label>Delivery Mode<input name="delivery_mode" value="manual" autocomplete="off"></label>
          <label>Auto Advance<input name="auto_advance" value="false" autocomplete="off"></label>
          <button class="primary-button" name="action" value="instance-form" type="submit">生成 Instance</button>
          <button class="secondary-button" name="action" value="instance-cloud-config" type="submit">使用 InstanceConfig 草稿生成</button>
          <p id="instance-wizard-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>启动 Run</h2></div>
        <form id="run-form" class="form-grid">
          <label>Instance ID<input name="instance_id" autocomplete="off" required></label>
          <label>Run ID<input name="run_id" autocomplete="off" placeholder="auto"></label>
          <label class="full">请求说明<input name="request" value="Workbench run" autocomplete="off"></label>
          <button class="primary-button" name="action" value="run-form" type="submit">启动</button>
          <button class="secondary-button" name="action" value="run-cloud-config" type="submit">使用 RunRequest 草稿启动</button>
          <p id="run-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>Run 操作</h2></div>
        <form id="run-actions-form" class="form-grid">
          <label class="full">Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label class="full">Stage Inputs JSON<textarea name="stage_inputs_json" rows="4">{}</textarea></label>
          <label>Auto Advance<input name="stage_auto_advance" value="true" autocomplete="off"></label>
          <button class="secondary-button" name="action" value="execute-stage" type="submit">Execute Stage</button>
          <button class="secondary-button" name="action" value="resume-stage" type="submit">Resume Stage</button>
          <button class="secondary-button" name="action" value="resume-auto-driver" type="submit">Resume Auto Driver</button>
          <button class="secondary-button" name="action" value="queue-auto-driver" type="submit">Queue Auto Driver</button>
          <button class="secondary-button" name="action" value="auto-driver-worker" type="submit">Run Auto Worker</button>
          <button class="secondary-button" name="action" value="renew-auto-driver-lease" type="submit">Renew Auto Lease</button>
          <button class="primary-button" name="action" value="validate" type="submit">校验</button>
          <button class="secondary-button" name="action" value="advance" type="submit">推进</button>
          <button class="secondary-button" name="action" value="recover" type="submit">生成恢复计划</button>
          <button class="secondary-button" name="action" value="recover-execute" type="submit">执行恢复</button>
          <p id="run-action-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>Cloud Sync</h2></div>
        <form id="cloud-sync-form" class="form-grid">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>Project ID<input name="project_id" value="local" autocomplete="off" required></label>
          <label class="full">Endpoint<input name="endpoint" value="http://127.0.0.1:8787/projects/{project_id}/harness/runs/{run_id}/sync" autocomplete="off"></label>
          <label class="full">Bearer Token<input name="token" value="" autocomplete="off"></label>
          <label class="full">Payload Path<input name="payload_path" value="" autocomplete="off"></label>
          <label class="full checkbox-row"><input name="dry_run" type="checkbox" checked> Dry Run</label>
          <button class="primary-button" type="submit">同步 Run</button>
          <p id="cloud-sync-status" class="muted full" role="status"></p>
        </form>
        <div id="cloud-sync-detail" class="stack"></div>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>审批决策</h2></div>
        <form id="approval-decision-form" class="form-grid">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>Approval ID<input name="approval_id" autocomplete="off" required></label>
          <label>决策<input name="decision" value="approve" autocomplete="off" required></label>
          <label>审批人<input name="approver" value="reviewer" autocomplete="off" required></label>
          <label class="full">理由<input name="reason" value="Workbench 审批通过" autocomplete="off"></label>
          <button class="primary-button" type="submit">记录决策</button>
          <p id="approval-signal" class="muted full" role="status"></p>
          <p id="approval-decision-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>提交命令 Evidence</h2></div>
        <form id="evidence-form" class="form-grid">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>主题<input name="subject" value="npm test" autocomplete="off" required></label>
          <label>退出码<input name="exit_code" value="0" inputmode="numeric" required></label>
          <label class="full">Stdout<input name="stdout" value="" autocomplete="off"></label>
          <label class="full">Stderr<input name="stderr" value="" autocomplete="off"></label>
          <label class="full checkbox-row"><input name="validate_after_submit" type="checkbox"> 提交后校验</label>
          <button class="primary-button" type="submit">提交</button>
          <p id="evidence-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>提交文件 Evidence</h2></div>
        <form id="file-evidence-form" class="form-grid">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>主题<input name="subject" value="design.md" autocomplete="off" required></label>
          <label class="full">产物路径<input name="artifact_path" value="design.md" autocomplete="off" required></label>
          <label class="full checkbox-row"><input name="validate_after_submit" type="checkbox"> 提交后校验</label>
          <button class="primary-button" type="submit">提交文件</button>
          <p id="file-evidence-status" class="muted full" role="status"></p>
        </form>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Lifecycle Orchestrator</h2></div>
        <form id="lifecycle-start-form" class="form-grid compact">
          <label>Lifecycle ID<input name="lifecycle_id" value="lc-workbench-flow" autocomplete="off"></label>
          <label>Run ID<input name="run_id" value="run-workbench-flow" autocomplete="off"></label>
          <label>Channel<input name="channel" value="latest" autocomplete="off"></label>
          <label>Actor<input name="actor" value="workbench" autocomplete="off"></label>
          <label class="full">Request<input name="request" value="Workbench lifecycle run" autocomplete="off" required></label>
          <label class="full">Spec JSON<textarea name="spec_json" rows="8" spellcheck="false" required>{
  "package_id": "workbench-lifecycle-flow",
  "version": "1.0.0",
  "entry_stage": "implementation",
  "stages": [
    {
      "stage_id": "implementation",
      "title": "Implementation",
      "gates": [
        "tests"
      ],
      "capabilities": [
        "bash_command"
      ]
    }
  ],
  "gates": [
    {
      "gate_id": "tests",
      "required_evidence": [
        {
          "kind": "command_result",
          "subject": "npm test"
        }
      ]
    }
  ],
  "capability_bindings": [
    {
      "capability_id": "bash_command",
      "adapter_id": "codeagentcli",
      "operation": "execute",
      "enforceability": "enforced"
    }
  ]
}</textarea></label>
          <button class="primary-button" name="action" value="start-json" type="submit">启动 Lifecycle</button>
          <button class="secondary-button" name="action" value="start-cloud-config" type="submit">使用 HarnessSpec 草稿启动</button>
          <p id="lifecycle-start-status" class="muted full" role="status"></p>
        </form>
        <div id="lifecycles" class="stack"></div>
        <div id="lifecycle-detail" class="stack"></div>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>Package 注册表</h2></div>
        <div id="packages" class="stack"></div>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>Adapter 注册表</h2></div>
        <form id="adapter-invoke-form" class="form-grid compact">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>Adapter ID<input name="adapter_id" value="ci" autocomplete="off" required></label>
          <label>操作<input name="operation" value="run_check" autocomplete="off" required></label>
          <label>能力<input name="capability" value="ci.run_check" autocomplete="off" required></label>
          <label>主题<input name="subject" value="ci check" autocomplete="off" required></label>
          <label>状态<input name="status" value="success" autocomplete="off" required></label>
          <label class="full checkbox-row"><input name="execute_adapter" type="checkbox"> 执行 Adapter</label>
          <label class="full">Input JSON<textarea name="input_json" rows="3" spellcheck="false">{}</textarea></label>
          <label class="full">Output JSON<textarea name="output_json" rows="3" spellcheck="false">{}</textarea></label>
          <label class="full checkbox-row"><input name="validate_after_submit" type="checkbox"> 提交后校验</label>
          <button class="primary-button" type="submit">调用 Adapter</button>
          <p id="adapter-invoke-status" class="muted full" role="status"></p>
        </form>
        <div id="adapters" class="stack"></div>
      </div>
      <div class="panel">
        <div class="panel-title"><h2>Instance 实例</h2></div>
        <div id="instances" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>治理审计</h2></div>
        <form id="audit-report-form" class="form-grid compact">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off"></label>
          <button class="primary-button" type="submit">生成审计报告</button>
          <p id="audit-report-status" class="muted full" role="status"></p>
        </form>
        <form id="audit-report-anchor-form" class="form-grid compact">
          <label>Report ID<input name="report_id" value="latest" autocomplete="off"></label>
          <label>Provider<input name="provider" value="local_append_only" autocomplete="off"></label>
          <label>Provider URL<input name="provider_url" placeholder="http://127.0.0.1:9000/anchors" autocomplete="off"></label>
          <button class="secondary-button" type="submit">锁定报告 hash</button>
          <p id="audit-report-anchor-status" class="muted full" role="status"></p>
        </form>
        <div id="governance-audit" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Provider 管理</h2></div>
        <div id="provider-management" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>审计报告详情</h2></div>
        <div id="audit-report-detail" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Context 生命周期</h2></div>
        <form id="context-action-form" class="form-grid compact">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>Context ID<input name="context_id" autocomplete="off" required></label>
          <label>动作<input name="action" value="validate-drift" autocomplete="off" required></label>
          <label>决策<input name="decision" value="approve" autocomplete="off"></label>
          <label>Reviewer<input name="reviewer" value="architect" autocomplete="off"></label>
          <label>目标类型<input name="target_kind" value="preference" autocomplete="off"></label>
          <label>目标<input name="target" autocomplete="off" placeholder="按目标类型自动生成"></label>
          <label class="full">摘要<textarea name="summary" rows="3" spellcheck="false"></textarea></label>
          <label class="full">原因<input name="reason" value="context lifecycle action" autocomplete="off"></label>
          <button class="primary-button" type="submit">执行 Context 动作</button>
          <p id="context-action-status" class="muted full" role="status"></p>
        </form>
        <div id="context-lifecycle" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Context 详情</h2></div>
        <div id="context-detail" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Run 执行记录</h2></div>
        <div id="runs" class="run-table"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Stage 图谱</h2></div>
        <div id="stage-graphs" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Evidence 浏览器</h2></div>
        <div id="evidence" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Evidence 详情</h2></div>
        <div id="evidence-detail" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Recovery 恢复中心</h2></div>
        <div id="recovery" class="stack" data-actions="replay_checkpoint_state restore_artifact_snapshots"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Evolution 收件箱</h2></div>
        <form id="evolution-extract-form" class="form-grid compact">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <button class="primary-button" type="submit">提取经验</button>
          <p id="evolution-extract-status" class="muted full" role="status"></p>
        </form>
        <form id="evolution-governance-extract-form" class="form-grid compact">
          <label>Governance Report<input name="report_id" value="latest" autocomplete="off" required></label>
          <label>连续次数<input name="min_occurrences" value="2" inputmode="numeric"></label>
          <label class="full">Finding Reasons<input name="reasons" autocomplete="off" placeholder="auto"></label>
          <button class="secondary-button" type="submit">提取治理候选</button>
          <p id="evolution-governance-extract-status" class="muted full" role="status"></p>
        </form>
        <form id="evolution-review-form" class="form-grid compact">
          <label>候选 ID<input name="candidate_id" autocomplete="off" required></label>
          <label>决策<input name="decision" value="accept" autocomplete="off" required></label>
          <label>评审人<input name="reviewer" value="architect" autocomplete="off"></label>
          <label>理由<input name="reason" value="reviewed for promotion" autocomplete="off"></label>
          <button class="secondary-button" type="submit">评审候选</button>
          <p id="evolution-review-status" class="muted full" role="status"></p>
        </form>
        <form id="evolution-promote-form" class="form-grid compact">
          <label>候选 ID<input name="candidate_id" autocomplete="off" required></label>
          <label>目标<input name="target" autocomplete="off" placeholder="auto"></label>
          <button class="secondary-button" type="submit">提升经验</button>
          <p id="evolution-promote-status" class="muted full" role="status"></p>
        </form>
        <form id="evolution-draft-review-form" class="form-grid compact">
          <label>候选 ID<input name="candidate_id" autocomplete="off" required></label>
          <label>草案类型<input name="draft_kind" value="policies" autocomplete="off" required></label>
          <label>决策<input name="decision" value="accept" autocomplete="off" required></label>
          <label>评审人<input name="reviewer" value="architect" autocomplete="off"></label>
          <label class="full">理由<input name="reason" value="formalization reviewed" autocomplete="off"></label>
          <button class="secondary-button" type="submit">评审草案</button>
          <p id="evolution-draft-review-status" class="muted full" role="status"></p>
        </form>
        <form id="evolution-draft-apply-form" class="form-grid compact">
          <label>候选 ID<input name="candidate_id" autocomplete="off" required></label>
          <label>草案类型<input name="draft_kind" value="policies" autocomplete="off" required></label>
          <label>执行人<input name="actor" value="workbench" autocomplete="off"></label>
          <button class="secondary-button" type="submit">应用草案</button>
          <p id="evolution-draft-apply-status" class="muted full" role="status"></p>
        </form>
        <div id="evolution" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Trace 中心</h2></div>
        <form id="trace-pull-form" class="form-grid compact">
          <label>Run ID<input name="run_id" value="latest" autocomplete="off" required></label>
          <label>Provider<input name="provider" value="ccrt" autocomplete="off" required></label>
          <label>来源<input name="from" value="rest" autocomplete="off" required></label>
          <label>Base URL<input name="base_url" value="http://127.0.0.1:3001" autocomplete="off"></label>
          <label class="full">SQLite DB Path<input name="db_path" autocomplete="off"></label>
          <label>Session ID<input name="session_id" autocomplete="off"></label>
          <label>Trace ID<input name="trace_id" autocomplete="off"></label>
          <label>数量上限<input name="limit" value="200" inputmode="numeric"></label>
          <label class="full">标签<input name="label" value="Workbench trace pull" autocomplete="off"></label>
          <button class="primary-button" type="submit">拉取 Trace</button>
          <p id="trace-pull-status" class="muted full" role="status"></p>
        </form>
        <div id="traces" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Trace 图谱</h2></div>
        <div id="trace-graph-controls" class="trace-graph-toolbar" aria-label="Trace 图谱视图">
          <div class="trace-filter-group" aria-label="节点类型筛选">
            <label><input type="checkbox" name="trace_node_type" value="run" checked> Run</label>
            <label><input type="checkbox" name="trace_node_type" value="event" checked> Event</label>
            <label><input type="checkbox" name="trace_node_type" value="evidence" checked> Evidence</label>
            <label><input type="checkbox" name="trace_node_type" value="trace" checked> Trace</label>
            <label><input type="checkbox" name="trace_node_type" value="trace_record" checked> Record</label>
            <label><input type="checkbox" name="trace_node_type" value="recovery_execution" checked> Recovery Execution</label>
            <label><input type="checkbox" name="trace_node_type" value="recovery_action" checked> Recovery Action</label>
            <label><input type="checkbox" name="trace_node_type" value="governance" checked> Governance</label>
            <label><input type="checkbox" name="trace_node_type" value="provider" checked> Provider</label>
            <label><input type="checkbox" name="trace_node_type" value="provider_key" checked> Provider Key</label>
            <label><input type="checkbox" name="trace_node_type" value="receipt_verification" checked> Receipt Verification</label>
            <label><input type="checkbox" name="trace_node_type" value="x509_verification" checked> X.509</label>
            <label><input type="checkbox" name="trace_node_type" value="pin_policy" checked> Pin Policy</label>
            <label><input type="checkbox" name="trace_node_type" value="formalized_evolution" checked> Evolution Governance</label>
            <label><input type="checkbox" name="trace_node_type" value="provider_refresh" checked> Provider Refresh</label>
            <label><input type="checkbox" name="trace_node_type" value="provider_recovery" checked> Provider Recovery</label>
            <label><input type="checkbox" name="trace_node_type" value="audit_finding" checked> Audit Finding</label>
          </div>
          <label class="switch-control"><input id="trace-graph-show-edges" type="checkbox" checked> 显示边关系</label>
          <label class="switch-control"><input id="trace-graph-expanded" type="checkbox" checked> 展开节点摘要</label>
          <label class="range-control">缩放<input id="trace-graph-zoom" type="range" min="80" max="140" step="10" value="100"><span id="trace-graph-zoom-value">100%</span></label>
        </div>
        <div id="trace-graphs" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Trace 图谱节点</h2></div>
        <div id="trace-graph-node-detail" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Event 详情</h2></div>
        <div id="event-detail" class="stack"></div>
      </div>
      <div class="panel wide">
        <div class="panel-title"><h2>Trace 详情</h2></div>
        <div id="trace-detail" class="stack"></div>
      </div>
    </section>
  </main>
  <script src="/app.js" type="module"></script>
</body>
</html>`;
}

async function createChangeWorkspace({ root, body }) {
  await initWorkspace({ root });
  const changeId = safeSegment(body.change_id, 'change id');
  if (changeId.toLowerCase() === 'archive') {
    throw new Error('Invalid reserved change id: archive');
  }
  const packageId = safeSegment(body.package_id, 'package id');
  const version = safeSegment(body.version ?? '1.0.0', 'package version');
  const title = stringOrDefault(body.title, changeId);
  const intent = stringOrDefault(body.intent, 'Harness_Next lifecycle change');
  const changeDir = join(root, '.harness', 'changes', changeId);
  if (await pathExists(changeDir)) {
    throw new Error(`Change workspace already exists: ${changeId}`);
  }
  const spec = createDesignStudioSpec({ packageId, version, title });
  const createdAt = new Date().toISOString();
  await ensureDir(changeDir);
  await writeJsonFile(join(changeDir, 'change.json'), {
    schema_version: 1,
    change_id: changeId,
    title,
    intent,
    package_id: packageId,
    version,
    status: 'draft',
    created_at: createdAt,
    updated_at: createdAt
  });
  await writeTextFile(
    join(changeDir, 'spec.md'),
    [
      `# ${title}`,
      '',
      '## 意图',
      intent,
      '',
      '## 生命周期链路',
      'Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution',
      ''
    ].join('\n')
  );
  await writeTextFile(
    join(changeDir, 'design.md'),
    [
      `# ${title} 设计`,
      '',
      '## 目标',
      intent,
      '',
      '## 控制面能力',
      '- Context、Policy、Hook Gateway、Checkpoint、Evidence、Recovery、Trace、Evolution 必须保留运行事实。',
      '- Workbench 负责把变更意图沉淀为可编译 Package Spec。',
      ''
    ].join('\n')
  );
  await writeTextFile(
    join(changeDir, 'test.md'),
    [
      `# ${title} 测试方案`,
      '',
      '- 设计文档以 file_artifact evidence 进入 design gate。',
      '- 实现阶段以 npm test command_result evidence 进入 tests gate。',
      '- validation、advance、recovery 必须通过 Runtime API 留下事件事实。',
      ''
    ].join('\n')
  );
  await writeTextFile(
    join(changeDir, 'proposal.md'),
    [
      `# ${title} 变更提案`,
      '',
      `Package: ${packageId}@${version}`,
      '',
      '该变更由 Design Studio 生成，可直接编译为 Harness Package。',
      ''
    ].join('\n')
  );
  await writeTextFile(
    join(changeDir, 'tasks.md'),
    [
      `# ${title} 执行任务`,
      '',
      '- [ ] 设计确认',
      '- [ ] Package 发布',
      '- [ ] Instance 安装',
      '- [ ] Runtime Run 启动',
      '- [ ] Evidence 验收',
      '- [ ] Evolution 沉淀',
      ''
    ].join('\n')
  );
  await writeJsonFile(join(changeDir, 'package.spec.json'), spec);
  return {
    status: 'created',
    change_id: changeId,
    change_dir: changeDir,
    package_id: packageId,
    version,
    spec_path: join(changeDir, 'package.spec.json')
  };
}

async function publishChangeWorkspace({ root, body }) {
  await initWorkspace({ root });
  const changeId = safeSegment(body.change_id, 'change id');
  const changeDir = join(root, '.harness', 'changes', changeId);
  const specPath = join(changeDir, 'package.spec.json');
  const spec = await readJsonFile(specPath, null);
  if (!spec) {
    throw new Error(`Change package spec is missing: ${changeId}`);
  }
  const review = await reviewChangeWorkspacePublication({ root, body: { ...body, actor: body.actor ?? 'workbench' }, spec });
  if (!review.publish_allowed) {
    const error = new Error(`Change publication blocked by governance review: ${review.review_id}`);
    error.review = review;
    throw error;
  }
  const published = await publishPackage({
    root,
    packageLockPath: review.package_lock_path,
    channel: body.channel ?? 'latest',
    source: `change:${changeId}`
  });
  const publication = {
    schema_version: 1,
    change_id: changeId,
    status: published.status,
    package_id: published.package_id,
    version: published.version,
    package_hash: published.package_hash,
    channel: published.channel,
    package_lock_path: published.package_lock_path,
    source_package_lock_path: published.source_package_lock_path,
    review_id: review.review_id,
    review_status: review.status,
    review_path: review.review_path,
    published_at: new Date().toISOString()
  };
  await writeJsonFile(join(changeDir, 'publish.json'), publication);
  return {
    ...published,
    change_id: changeId,
    packageLockPath: review.package_lock_path,
    publish_review: review
  };
}

async function reviewChangeWorkspacePublication({ root, body, spec: providedSpec = null }) {
  await initWorkspace({ root });
  const changeId = safeSegment(body.change_id, 'change id');
  const changeDir = join(root, '.harness', 'changes', changeId);
  const specPath = join(changeDir, 'package.spec.json');
  const spec = providedSpec ?? await readJsonFile(specPath, null);
  if (!spec) {
    throw new Error(`Change package spec is missing: ${changeId}`);
  }
  const compiled = await compilePackage({ root, spec });
  const preview = await readJsonFile(join(changeDir, 'contract.preview.json'), null);
  const diff = await readJsonFile(join(changeDir, 'contract.diff.json'), null);
  const latestAudit = await readLatestAuditReportForReview(root);
  const review = buildChangePublishReview({
    changeId,
    changeDir,
    specPath,
    compiled,
    preview,
    diff,
    latestAudit,
    actor: body.actor ?? 'workbench'
  });
  await writeJsonFile(join(changeDir, 'publish.review.json'), review);
  return {
    ...review,
    packageLockPath: compiled.packageLockPath
  };
}

async function readLatestAuditReportForReview(root) {
  const latest = await readJsonFile(join(root, '.harness', 'reports', 'governance-audit', 'latest.json'), null);
  if (!latest?.report_path) {
    return { summary: latest, report: null };
  }
  return {
    summary: latest,
    report: await readJsonFile(latest.report_path, null)
  };
}

function buildChangePublishReview({ changeId, changeDir, specPath, compiled, preview, diff, latestAudit, actor }) {
  const findings = [];
  const policyRules = compiled.lock.policy_bundle?.rules ?? [];
  const contextItems = compiled.lock.context_plan?.items ?? [];
  const changedSections = diff?.changed_sections ?? preview?.diff?.changed_sections ?? [];
  const auditSummary = latestAudit?.summary ?? null;
  const auditReport = latestAudit?.report ?? null;

  if (!preview) {
    findings.push({
      severity: 'warning',
      subject: 'contract.preview',
      reason: 'contract_preview_missing',
      detail: 'Change has not been saved through Contract Editor before publication.',
      refs: { spec_path: specPath }
    });
  } else if (preview.package_hash !== compiled.lock.package_hash) {
    findings.push({
      severity: 'error',
      subject: 'contract.preview',
      reason: 'contract_preview_drift',
      detail: 'Package spec no longer matches the latest Contract Editor preview.',
      refs: {
        preview_package_hash: preview.package_hash,
        compiled_package_hash: compiled.lock.package_hash,
        preview_path: join(changeDir, 'contract.preview.json')
      }
    });
  }

  if (policyRules.length === 0) {
    findings.push({
      severity: 'warning',
      subject: 'policy_bundle',
      reason: 'policy_rules_missing',
      detail: 'Package has no explicit policy rules.',
      refs: { package_hash: compiled.lock.package_hash }
    });
  }

  if (contextItems.length > 0 && !auditSummary) {
    findings.push({
      severity: 'warning',
      subject: 'context.governance',
      reason: 'context_audit_report_missing',
      detail: 'Package declares context items but no Governance Audit Report is available for review.',
      refs: { context_count: contextItems.length }
    });
  }

  if (!auditSummary) {
    findings.push({
      severity: 'warning',
      subject: 'governance.audit_report',
      reason: 'audit_report_missing',
      detail: 'No latest Governance Audit Report is available before publication.',
      refs: {}
    });
  } else {
    const auditStatus = auditSummary.status ?? auditSummary.coverage?.status ?? 'unknown';
    const auditAnchor = auditSummary.latest_anchor ?? auditReport?.anchors?.latest ?? null;
    if (!auditAnchor) {
      findings.push({
        severity: 'warning',
        subject: 'governance.audit_report',
        reason: 'audit_report_anchor_missing',
        detail: 'Latest Governance Audit Report hash has not been locked by an append-only anchor.',
        refs: {
          report_id: auditSummary.report_id,
          report_hash: auditSummary.report_hash,
          report_path: auditSummary.report_path
        }
      });
    } else if (auditAnchor.report_hash !== auditSummary.report_hash) {
      findings.push({
        severity: 'error',
        subject: 'governance.audit_report',
        reason: 'audit_report_anchor_mismatch',
        detail: 'Latest Governance Audit Report anchor does not match the latest report hash.',
        refs: {
          report_id: auditSummary.report_id,
          report_hash: auditSummary.report_hash,
          anchor_id: auditAnchor.anchor_id,
          anchor_report_hash: auditAnchor.report_hash
        }
      });
    }
    if (auditStatus === 'fail') {
      findings.push({
        severity: 'error',
        subject: 'governance.audit_report',
        reason: 'audit_report_failed',
        detail: `Latest Governance Audit Report is ${auditStatus}.`,
        refs: {
          report_id: auditSummary.report_id,
          report_hash: auditSummary.report_hash,
          report_path: auditSummary.report_path
        }
      });
    } else if (auditStatus === 'warn') {
      findings.push({
        severity: 'warning',
        subject: 'governance.audit_report',
        reason: 'audit_report_warned',
        detail: 'Latest Governance Audit Report contains warnings.',
        refs: {
          report_id: auditSummary.report_id,
          report_hash: auditSummary.report_hash,
          report_path: auditSummary.report_path
        }
      });
    }
    const coverage = auditSummary.coverage ?? {};
    if ((coverage.unreviewed_promoted_context_count ?? 0) > 0 || (coverage.context_governance_rejected_count ?? 0) > 0) {
      findings.push({
        severity: 'warning',
        subject: 'context.governance',
        reason: 'context_governance_not_clean',
        detail: 'Latest Governance Audit Report contains unreviewed or rejected promoted context.',
        refs: {
          report_id: auditSummary.report_id,
          unreviewed_promoted_context_count: coverage.unreviewed_promoted_context_count ?? 0,
          context_governance_rejected_count: coverage.context_governance_rejected_count ?? 0
        }
      });
    }
  }

  const status = findings.some((finding) => finding.severity === 'critical' || finding.severity === 'error')
    ? 'fail'
    : findings.some((finding) => finding.severity === 'warning')
      ? 'warn'
      : 'pass';
  const generatedAt = new Date().toISOString();
  const body = {
    schema_version: 1,
    review_type: 'change_publication',
    change_id: changeId,
    generated_at: generatedAt,
    actor,
    status,
    publish_allowed: status !== 'fail',
    package_id: compiled.lock.package_id,
    version: compiled.lock.version,
    package_hash: compiled.lock.package_hash,
    package_lock_path: compiled.packageLockPath,
    spec_path: specPath,
    checks: {
      package_lock_diff: {
        status: diff?.status ?? preview?.diff?.status ?? (preview ? 'unknown' : 'missing'),
        changed_sections: changedSections,
        sections: diff?.sections ?? preview?.diff?.sections ?? {},
        previous_package_hash: diff?.previous_package_hash ?? preview?.diff?.previous_package_hash ?? null,
        next_package_hash: diff?.next_package_hash ?? preview?.diff?.next_package_hash ?? compiled.lock.package_hash
      },
      policy: {
        rule_count: policyRules.length,
        effects: policyRules.map((rule) => rule.effect ?? 'unknown')
      },
      context: {
        item_count: contextItems.length,
        promoted_lifecycle_count: contextItems.filter((item) => (item.lifecycle ?? []).includes('promote')).length,
        latest_audit_context_governance: auditSummary?.coverage
          ? {
              approved: auditSummary.coverage.context_governance_approved_count ?? 0,
              rejected: auditSummary.coverage.context_governance_rejected_count ?? 0,
              unreviewed: auditSummary.coverage.unreviewed_promoted_context_count ?? 0
            }
          : null
      },
      audit_report: auditSummary
        ? {
            report_id: auditSummary.report_id,
            report_hash: auditSummary.report_hash,
            status: auditSummary.status ?? auditSummary.coverage?.status ?? null,
            finding_count: auditSummary.finding_count ?? auditSummary.coverage?.finding_count ?? 0,
            report_path: auditSummary.report_path,
            latest_anchor: auditSummary.latest_anchor ?? auditReport?.anchors?.latest ?? null
          }
        : null,
      audit_findings: (auditReport?.findings ?? []).slice(0, 20).map((finding) => ({
        finding_id: finding.finding_id ?? null,
        severity: finding.severity,
        subject: finding.subject,
        reason: finding.reason,
        run_id: finding.run_id ?? null,
        refs: finding.refs ?? {}
      }))
    },
    findings
  };
  const reviewId = `cpr-${sha256Hex(body).slice(0, 16)}`;
  return {
    ...body,
    review_id: reviewId,
    review_hash: sha256Hex({ ...body, review_id: reviewId }),
    review_path: join(changeDir, 'publish.review.json')
  };
}

async function saveChangeContract({ root, body }) {
  await initWorkspace({ root });
  const changeId = safeSegment(body.change_id, 'change id');
  const changeDir = join(root, '.harness', 'changes', changeId);
  if (!(await pathExists(changeDir))) {
    throw new Error(`Change workspace not found: ${changeId}`);
  }
  const previousPreview = await readJsonFile(join(changeDir, 'contract.preview.json'), null);
  const spec = createContractEditorSpec(body);
  const compiled = await compilePackage({ root, spec });
  const preview = {
    schema_version: 1,
    status: 'compiled',
    package_id: compiled.lock.package_id,
    version: compiled.lock.version,
    package_hash: compiled.lock.package_hash,
    spec_hash: compiled.lock.spec_hash,
    spec_snapshot: compiled.lock.spec_snapshot,
    runtime_plan: compiled.lock.runtime_plan,
    stage_contracts: compiled.lock.stage_contracts,
    capability_plan: compiled.lock.capability_plan,
    evidence_contract: compiled.lock.evidence_contract,
    policy_bundle: compiled.lock.policy_bundle,
    checkpoint_plan: compiled.lock.checkpoint_plan,
    recovery_plan: compiled.lock.recovery_plan,
    context_plan: compiled.lock.context_plan,
    trace_plan: compiled.lock.trace_plan,
    evolution_plan: compiled.lock.evolution_plan,
    dependencies: compiled.lock.dependencies,
    gates: compiled.lock.gates,
    generated_at: new Date().toISOString()
  };
  const diff = summarizeContractPreviewDiff(previousPreview, preview);
  const previewWithDiff = {
    ...preview,
    diff
  };
  await writeJsonFile(join(changeDir, 'package.spec.json'), spec);
  await writeJsonFile(join(changeDir, 'contract.preview.json'), previewWithDiff);
  await writeJsonFile(join(changeDir, 'contract.diff.json'), diff);
  const metadata = await readJsonFile(join(changeDir, 'change.json'), {});
  await writeJsonFile(join(changeDir, 'change.json'), {
    ...metadata,
    package_id: spec.package_id,
    version: spec.version,
    entry_stage: spec.entry_stage,
    updated_at: new Date().toISOString()
  });
  return {
    status: 'contract_saved',
    change_id: changeId,
    spec_path: join(changeDir, 'package.spec.json'),
    preview_path: join(changeDir, 'contract.preview.json'),
    diff_path: join(changeDir, 'contract.diff.json'),
    packageLockPath: compiled.packageLockPath,
    preview: previewWithDiff,
    diff
  };
}

function createContractEditorSpec(body) {
  const packageId = safeSegment(body.package_id, 'package id');
  const version = safeSegment(body.version ?? '1.0.0', 'package version');
  const stages = parseContractStages(body.stages);
  const entryStage = safeSegment(body.entry_stage ?? stages[0]?.stage_id, 'entry stage');
  return {
    schema_version: 1,
    package_id: packageId,
    version,
    entry_stage: entryStage,
    stages,
    transitions: parseContractTransitions(body.transitions),
    gates: parseContractGates(body.gates),
    capability_bindings: parseCapabilityBindings(body.capability_bindings),
    policy: parseContractPolicy(body),
    trace: {
      provider: stringOrDefault(body.trace_provider, 'manual'),
      required: parseBoolean(body.trace_required)
    },
    evolution: {
      candidate_types: parseCsv(body.evolution_types)
    },
    metadata: {
      generated_by: 'workbench-contract-editor'
    }
  };
}

function parseContractStages(value) {
  const rows = parseContractRows(value, 'stages');
  return rows.map((parts) => {
    if (parts.length < 1 || parts[0] === '') {
      throw new Error('Stage contract row requires stage_id');
    }
    const stageId = safeSegment(parts[0], 'stage id');
    return {
      stage_id: stageId,
      title: parts[1] || stageId,
      gates: parseCsv(parts[2]),
      capabilities: parseCsv(parts[3]),
      checkpoint: { trigger: 'stage.entered' },
      recovery: { routes: parseCsv(parts[4], ['collect_required_evidence', 'rerun_validation']) }
    };
  });
}

function parseContractTransitions(value) {
  return parseContractRows(value, 'transitions', { allowEmpty: true }).map((parts) => {
    if (parts.length < 2) {
      throw new Error('Transition contract row requires from and to');
    }
    return {
      from: safeSegment(parts[0], 'transition source stage'),
      to: safeSegment(parts[1], 'transition target stage'),
      condition: parts[2] || 'always'
    };
  });
}

function parseContractGates(value) {
  const byGate = new Map();
  for (const parts of parseContractRows(value, 'gates')) {
    if (parts.length < 3) {
      throw new Error('Gate contract row requires gate_id, evidence kind and subject');
    }
    const gateId = safeSegment(parts[0], 'gate id');
    if (!byGate.has(gateId)) {
      byGate.set(gateId, {
        gate_id: gateId,
        required_evidence: []
      });
    }
    byGate.get(gateId).required_evidence.push({
      kind: parts[1],
      subject: parts[2]
    });
  }
  return Array.from(byGate.values());
}

function parseCapabilityBindings(value) {
  return parseContractRows(value, 'capability bindings', { allowEmpty: true }).map((parts) => {
    if (parts.length < 3) {
      throw new Error('Capability binding row requires capability_id, adapter_id and operation');
    }
    return {
      capability_id: safeSegment(parts[0], 'capability id'),
      adapter_id: safeSegment(parts[1], 'adapter id'),
      operation: safeSegment(parts[2], 'adapter operation'),
      enforceability: parts[3] || 'unsupported'
    };
  });
}

function parseContractPolicy(body) {
  if (typeof body.policy_json === 'string' && body.policy_json.trim() !== '') {
    return validateContractPolicy(JSON.parse(body.policy_json));
  }
  return {
    rules: parseCapabilityBindings(body.capability_bindings).map((binding) => ({
      capability: binding.capability_id,
      resource_scope: 'repo',
      effect: binding.enforceability === 'observed' ? 'allow_observed' : 'allow',
      enforceability: binding.enforceability
    }))
  };
}

function validateContractPolicy(policy) {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    throw new Error('Policy JSON must be an object');
  }
  if (!Array.isArray(policy.rules)) {
    throw new Error('Policy JSON must include rules array');
  }
  for (const [index, rule] of policy.rules.entries()) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      throw new Error(`Policy rule ${index} must be an object`);
    }
    for (const field of ['capability', 'effect', 'enforceability']) {
      if (typeof rule[field] !== 'string' || rule[field].trim() === '') {
        throw new Error(`Policy rule ${index} requires ${field}`);
      }
    }
  }
  return policy;
}

function summarizeContractPreviewDiff(previousPreview, nextPreview) {
  const sections = [
    'spec_snapshot',
    'runtime_plan',
    'stage_contracts',
    'capability_plan',
    'evidence_contract',
    'policy_bundle',
    'checkpoint_plan',
    'recovery_plan',
    'context_plan',
    'trace_plan',
    'evolution_plan',
    'dependencies',
    'gates'
  ];
  const sectionDiffs = Object.fromEntries(
    sections.map((section) => [section, summarizeDiffSection(previousPreview?.[section], nextPreview[section])])
  );
  const changedSections = Object.entries(sectionDiffs)
    .filter(([, value]) => value.changed)
    .map(([section]) => section);
  const previousHash = previousPreview?.package_hash ?? null;
  const nextHash = nextPreview.package_hash;
  return {
    schema_version: 1,
    status: previousPreview ? previousHash === nextHash ? 'unchanged' : 'changed' : 'created',
    previous_package_hash: previousHash,
    next_package_hash: nextHash,
    changed: previousPreview ? previousHash !== nextHash : true,
    changed_sections: changedSections,
    sections: sectionDiffs,
    generated_at: new Date().toISOString()
  };
}

function summarizeDiffSection(previousValue, nextValue) {
  const previousHash = previousValue == null ? null : sha256Hex(previousValue);
  const nextHash = nextValue == null ? null : sha256Hex(nextValue);
  return {
    previous_hash: previousHash,
    next_hash: nextHash,
    changed: previousHash !== nextHash,
    previous_count: countDiffItems(previousValue),
    next_count: countDiffItems(nextValue),
    fields: summarizeDiffFields(previousValue, nextValue)
  };
}

function summarizeDiffFields(previousValue, nextValue) {
  if (isPlainObject(previousValue) || isPlainObject(nextValue)) {
    const keys = new Set([
      ...Object.keys(isPlainObject(previousValue) ? previousValue : {}),
      ...Object.keys(isPlainObject(nextValue) ? nextValue : {})
    ]);
    return Array.from(keys).sort().map((key) => summarizeNamedDiffField(key, previousValue?.[key], nextValue?.[key]));
  }
  if (Array.isArray(previousValue) || Array.isArray(nextValue)) {
    const previousItems = indexDiffArray(previousValue);
    const nextItems = indexDiffArray(nextValue);
    const keys = new Set([...previousItems.keys(), ...nextItems.keys()]);
    return Array.from(keys).sort().map((key) => summarizeNamedDiffField(key, previousItems.get(key), nextItems.get(key)));
  }
  return [];
}

function summarizeNamedDiffField(field, previousValue, nextValue) {
  const previousHash = previousValue == null ? null : sha256Hex(previousValue);
  const nextHash = nextValue == null ? null : sha256Hex(nextValue);
  return {
    field,
    previous_hash: previousHash,
    next_hash: nextHash,
    changed: previousHash !== nextHash,
    previous_count: countDiffItems(previousValue),
    next_count: countDiffItems(nextValue)
  };
}

function indexDiffArray(value) {
  const items = new Map();
  for (const [index, item] of (Array.isArray(value) ? value : []).entries()) {
    items.set(stableDiffItemKey(item, index), item);
  }
  return items;
}

function stableDiffItemKey(item, index) {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    for (const key of ['stage_id', 'gate_id', 'capability_id', 'context_id', 'package_id', 'name', 'id']) {
      if (item[key] != null) {
        return String(item[key]);
      }
    }
    if (item.from != null && item.to != null) {
      return `${item.from}->${item.to}`;
    }
  }
  return `#${index}`;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function countDiffItems(value) {
  if (Array.isArray(value)) {
    return value.length;
  }
  if (value && typeof value === 'object') {
    return Object.keys(value).length;
  }
  return value == null ? 0 : 1;
}

function parseContractRows(value, label, { allowEmpty = false } = {}) {
  const text = typeof value === 'string' ? value : '';
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => line.split('|').map((part) => part.trim()));
  if (!allowEmpty && rows.length === 0) {
    throw new Error(`Contract ${label} are required`);
  }
  return rows;
}

function parseCsv(value, fallback = []) {
  if (typeof value !== 'string' || value.trim() === '') {
    return [...fallback];
  }
  return value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function parseBoolean(value) {
  if (typeof value === 'boolean') {
    return value;
  }
  return String(value ?? '').toLowerCase() === 'true';
}

function createDesignStudioSpec({ packageId, version, title }) {
  return {
    schema_version: 1,
    package_id: packageId,
    version,
    entry_stage: 'design',
    stages: [
      {
        stage_id: 'design',
        title: 'Design',
        gates: ['design-doc'],
        capabilities: [],
        checkpoint: { trigger: 'stage.entered' },
        recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
      },
      {
        stage_id: 'implementation',
        title: 'Implementation',
        gates: ['tests'],
        capabilities: ['bash_command'],
        checkpoint: { trigger: 'stage.entered' },
        recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
      },
      {
        stage_id: 'validation',
        title: 'Validation',
        gates: [],
        capabilities: [],
        checkpoint: { trigger: 'stage.entered' },
        recovery: { routes: ['rerun_validation'] }
      }
    ],
    transitions: [
      { from: 'design', to: 'implementation', condition: 'design-doc.pass' },
      { from: 'implementation', to: 'validation', condition: 'tests.pass' }
    ],
    gates: [
      {
        gate_id: 'design-doc',
        required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }]
      },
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
    trace: { provider: 'ccrt', required: false },
    evolution: { candidate_types: ['pattern', 'pitfall'] },
    metadata: {
      title,
      generated_by: 'workbench-design-studio'
    }
  };
}

function appCss() {
  return `:root {
  color-scheme: light;
  --bg: #f6f7f9;
  --ink: #17202a;
  --muted: #5d6776;
  --line: #d9dee7;
  --panel: #ffffff;
  --green: #176b53;
  --blue: #2458a6;
  --amber: #91610a;
  --red: #a33b32;
}

* { box-sizing: border-box; }
body {
  margin: 0;
  min-width: 320px;
  background: var(--bg);
  color: var(--ink);
  font: 14px/1.45 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.topbar {
  min-height: 72px;
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 40px;
  align-items: center;
  gap: 14px;
  padding: 14px 22px;
  border-bottom: 1px solid var(--line);
  background: #ffffff;
}
.brand-mark {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid #aeb7c5;
  background: #17202a;
  color: #ffffff;
  font-weight: 700;
  border-radius: 8px;
}
h1, h2, p { margin: 0; }
h1 { font-size: 18px; letter-spacing: 0; }
h2 { font-size: 15px; letter-spacing: 0; }
.topbar p { margin-top: 2px; color: var(--muted); overflow-wrap: anywhere; }
.icon-button {
  width: 36px;
  height: 36px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fdfefe;
  color: var(--ink);
  font-size: 20px;
  cursor: pointer;
}
.layout {
  width: min(1280px, 100%);
  margin: 0 auto;
  padding: 18px 22px 28px;
}
.summary-band {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1px;
  border: 1px solid var(--line);
  background: var(--line);
}
.metric {
  min-height: 74px;
  display: grid;
  align-content: center;
  gap: 4px;
  padding: 12px;
  background: #ffffff;
}
.metric span { font-size: 22px; font-weight: 700; overflow-wrap: anywhere; }
.metric small { color: var(--muted); }
.grid {
  margin-top: 18px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 18px;
}
.panel {
  min-width: 0;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 8px;
}
.panel.wide { grid-column: 1 / -1; }
.panel-title {
  min-height: 48px;
  display: flex;
  align-items: center;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  padding: 12px;
}
.form-grid label {
  display: grid;
  gap: 5px;
  color: var(--muted);
  font-size: 12px;
}
.form-grid input,
.form-grid textarea {
  width: 100%;
  min-height: 36px;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 7px 9px;
  color: var(--ink);
  font: inherit;
}
.form-grid textarea {
  min-height: 164px;
  resize: vertical;
  font-family: ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  line-height: 1.45;
}
.form-grid .full { grid-column: 1 / -1; }
.primary-button {
  min-height: 36px;
  border: 1px solid #194f40;
  border-radius: 8px;
  background: var(--green);
  color: #ffffff;
  font-weight: 700;
  cursor: pointer;
}
.secondary-button {
  min-height: 36px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #ffffff;
  color: var(--ink);
  font-weight: 700;
  cursor: pointer;
}
.compact-button {
  min-height: 30px;
  padding: 4px 8px;
  font-size: 12px;
}
.link-button {
  border: 0;
  background: transparent;
  color: var(--green);
  cursor: pointer;
  font: inherit;
  font-weight: 700;
  padding: 0;
}
.run-actions-inline {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
}
.stack { display: grid; gap: 10px; padding: 12px; }
.item-card {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 12px;
  display: grid;
  gap: 8px;
}
.detail-link {
  cursor: pointer;
}
.detail-link:hover,
.detail-link:focus {
  border-color: #9bb2dc;
  box-shadow: 0 0 0 3px rgba(57, 101, 167, 0.12);
  outline: none;
}
.item-head { display: flex; justify-content: space-between; gap: 10px; }
.item-title { font-weight: 700; overflow-wrap: anywhere; }
.muted { color: var(--muted); overflow-wrap: anywhere; }
.badge {
  min-width: 72px;
  text-align: center;
  align-self: start;
  border-radius: 999px;
  border: 1px solid var(--line);
  padding: 2px 8px;
  font-size: 12px;
}
.badge.running { color: var(--blue); border-color: #9bb2dc; background: #eef4ff; }
.badge.current { color: var(--blue); border-color: #9bb2dc; background: #eef4ff; }
.badge.blocked, .badge.deprecated { color: var(--red); border-color: #ddb0aa; background: #fff1ef; }
.badge.published, .badge.completed { color: var(--green); border-color: #9fcbbc; background: #edf8f4; }
.badge.unknown { color: var(--amber); border-color: #dbc28c; background: #fff8e8; }
.run-table { display: grid; padding: 12px; gap: 1px; background: var(--line); }
.run-row {
  min-height: 44px;
  display: grid;
  grid-template-columns: minmax(160px, 1fr) 110px 140px minmax(180px, 1.2fr);
  gap: 12px;
  align-items: center;
  padding: 10px 12px;
  background: #ffffff;
}
.stage-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px;
}
.stage-node {
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 10px;
  display: grid;
  gap: 6px;
}
.stage-node.current { border-color: #9bb2dc; background: #eef4ff; }
.stage-node.completed { border-color: #9fcbbc; background: #edf8f4; }
.transition-list { display: grid; gap: 4px; }
.trace-graph-toolbar {
  display: grid;
  gap: 10px;
  padding: 10px 0;
}
.trace-filter-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.trace-filter-group label,
.switch-control,
.range-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  color: var(--muted);
}
.range-control input {
  width: min(220px, 52vw);
}
.trace-graph-view {
  --trace-zoom: 1;
  display: grid;
  gap: 10px;
}
.trace-graph-view .stage-node {
  font-size: calc(0.92rem * var(--trace-zoom));
}
.trace-graph-view[data-expanded="false"] .trace-node-extra {
  display: none;
}
.trace-graph-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.trace-edge-list[data-visible="false"] {
  display: none;
}
.empty {
  color: var(--muted);
  padding: 14px;
}
@media (max-width: 760px) {
  .topbar { padding: 12px; grid-template-columns: 40px minmax(0, 1fr) 36px; }
  .layout { padding: 12px; }
  .summary-band, .grid { grid-template-columns: 1fr; }
  .form-grid { grid-template-columns: 1fr; }
  .panel.wide { grid-column: auto; }
  .run-row { grid-template-columns: 1fr; gap: 4px; }
}`;
}

function appJs() {
  return `const TRACE_GRAPH_NODE_TYPES = ['run', 'event', 'evidence', 'trace', 'trace_record', 'recovery_execution', 'recovery_action', 'governance', 'provider', 'provider_key', 'receipt_verification', 'x509_verification', 'pin_policy', 'formalized_evolution', 'provider_refresh', 'provider_recovery', 'audit_finding'];
const state = {
  snapshot: null,
  traceGraphFilters: {
    nodeTypes: new Set(TRACE_GRAPH_NODE_TYPES),
    showEdges: true,
    expanded: true,
    zoom: 1
  }
};

async function load() {
  const response = await fetch('/api/snapshot');
  state.snapshot = await response.json();
  render(state.snapshot);
}

function render(snapshot) {
  document.getElementById('workspace-root').textContent = snapshot.workspace.root;
  document.getElementById('package-count').textContent = snapshot.packages.length;
  document.getElementById('instance-count').textContent = snapshot.instances.length;
  document.getElementById('run-count').textContent = snapshot.runs.length;
  document.getElementById('latest-run').textContent = snapshot.latest_run?.run_id ?? 'none';
  renderTemplates(snapshot.templates ?? []);
  renderChanges(snapshot.changes ?? []);
  renderAdapters(snapshot.adapters ?? []);
  renderLifecycles(snapshot.lifecycles ?? []);
  renderApprovalSignal(snapshot.approvals ?? null);
  renderPackages(snapshot.packages);
  renderInstances(snapshot.instances);
  renderGovernanceAudit(snapshot.governance?.audit ?? null);
  renderProviderManagement(snapshot.governance?.audit ?? null);
  renderContextLifecycle(snapshot.contexts ?? []);
  attachContextDetailLinks(snapshot.contexts ?? []);
  renderRuns(snapshot.runs, snapshot.auto_driver_scheduler ?? null, snapshot.task_scheduler ?? null);
  renderStageGraphs(snapshot.runs);
  renderEvidence(snapshot.evidence);
  renderTraces(snapshot.traces);
  renderTraceGraphs(snapshot.trace_graphs ?? []);
  renderRecovery(snapshot.recovery);
  renderEvolution(snapshot.evolution);
  renderCloudConfigs(snapshot.cloud_configs);
}

function renderApprovalSignal(approvals) {
  const form = document.getElementById('approval-decision-form');
  const status = document.getElementById('approval-signal');
  const latest = approvals?.latest_pending ?? null;
  if (!form || !status) {
    return;
  }
  if (!latest) {
    status.textContent = '暂无待审批信号';
    return;
  }
  form.elements.run_id.value = latest.run_id ?? 'latest';
  form.elements.approval_id.value = latest.approval_id ?? '';
  form.elements.reason.value = latest.reason
    ? 'Workbench 审批通过：' + latest.reason
    : 'Workbench 审批通过';
  status.textContent = '已载入待审批 ' + (latest.approval_id ?? '') + ' · ' + (latest.source ?? 'approval') + ' · ' + (latest.stage_id ?? 'unknown stage');
}

function renderCloudConfigs(center) {
  const target = document.getElementById('cloud-configs');
  if (!target) {
    return;
  }
  const entries = center?.entries ?? [];
  if (entries.length === 0) {
    target.innerHTML = '<div class="empty">暂无云端配置契约</div>';
    return;
  }
  const latestPull = center?.pulls?.latest
    ? '<article class="item-card"><div class="item-head"><div><div class="item-title">Cloud Config Pull</div><div class="muted">' + escapeHtml(center.pulls.latest.pulled_at ?? '') + '</div></div><span class="badge ' + className(center.pulls.latest.conflict_count > 0 || center.pulls.latest.invalid_count > 0 ? 'blocked' : 'valid') + '">' + escapeHtml(center.pulls.latest.dry_run ? 'dry-run' : 'saved') + '</span></div><div class="muted">saved ' + escapeHtml(center.pulls.latest.saved_count ?? 0) + ' · conflicts ' + escapeHtml(center.pulls.latest.conflict_count ?? 0) + ' · invalid ' + escapeHtml(center.pulls.latest.invalid_count ?? 0) + ' · results ' + escapeHtml(center.pulls.latest.result_count ?? 0) + '</div><div class="muted">' + escapeHtml(center.pulls.latest.source?.endpoint ?? center.pulls.latest.source?.payload_path ?? 'local') + '</div></article>'
    : '';
  const latestRelease = center?.releases?.latest
    ? '<article class="item-card"><div class="item-head"><div><div class="item-title">Cloud Config Release</div><div class="muted">' + escapeHtml(center.releases.latest.release_id ?? '') + ' · ' + escapeHtml(center.releases.latest.released_at ?? '') + '</div></div><span class="badge valid">' + escapeHtml(center.releases.latest.channel ?? 'latest') + '</span></div><div class="muted">configs ' + escapeHtml(center.releases.latest.config_count ?? 0) + ' · hash ' + escapeHtml(shortHash(center.releases.latest.release_hash)) + ' · actor ' + escapeHtml(center.releases.latest.actor ?? 'unknown') + '</div></article>'
    : '';
  target.innerHTML = latestPull + latestRelease + entries.map((entry) => {
    const status = entry.validation?.ok ? 'valid' : 'invalid';
    const failures = (entry.validation?.failures ?? []).slice(0, 4).map((failure) => '<div class="muted">' + escapeHtml(failure) + '</div>').join('');
    const governance = renderCloudConfigGovernanceSummary(entry);
    return '<article class="item-card detail-link" tabindex="0" data-cloud-config-type="' + escapeHtml(entry.config_type) + '"><div class="item-head"><div><div class="item-title">' + escapeHtml(entry.title) + '</div><div class="muted">' + escapeHtml(entry.schema_file) + '</div></div><span class="badge ' + className(status) + '">' + escapeHtml(status) + '</span></div><div class="muted">hash ' + escapeHtml(shortHash(entry.config_hash)) + ' · saved ' + escapeHtml(entry.draft_saved_at ?? 'default') + ' · actor ' + escapeHtml(entry.draft_actor ?? 'none') + '</div>' + failures + governance + '</article>';
  }).join('');
  const log = center?.event_log;
  if (log) {
    target.insertAdjacentHTML('beforeend', '<article class="item-card"><div class="item-title">配置事件账本</div><div class="muted">status ' + escapeHtml(log.status) + ' · events ' + escapeHtml(log.event_count) + ' · latest ' + escapeHtml(shortHash(log.latest_event_hash)) + '</div></article>');
  }
  populateCloudConfigEditor();
}

function renderCloudConfigGovernanceSummary(entry) {
  const report = state.snapshot?.governance?.audit?.latest_report;
  if (!report) {
    return '';
  }
  const findings = (report.findings ?? []).filter((finding) => {
    const subject = String(finding.subject ?? '');
    return finding.refs?.config_type === entry.config_type ||
      subject === 'cloud_config.' + entry.config_type ||
      subject.startsWith('cloud_config.' + entry.config_type + '.');
  });
  const findingItems = findings.slice(0, 4).map((finding) => {
    const attrs = report.report_id && finding.finding_id
      ? ' detail-link" tabindex="0" data-audit-report-id="' + escapeHtml(report.report_id) + '" data-audit-finding-id="' + escapeHtml(finding.finding_id)
      : '';
    return '<div class="stage-node' + attrs + '"><div class="item-head"><strong>' + escapeHtml(finding.reason ?? 'cloud_config_finding') + '</strong><span class="badge ' + className(finding.severity) + '">' + escapeHtml(finding.severity ?? 'unknown') + '</span></div><div class="muted">' + escapeHtml(finding.subject ?? '') + '</div><div class="muted">' + escapeHtml(finding.detail ?? '') + '</div></div>';
  }).join('');
  const policySets = entry.config_type === 'project_profile'
    ? report.cloud_configs?.default_policy_sets
    : null;
  const defaultPolicySetFinding = findings.find((finding) =>
    finding.reason === 'project_profile_default_policy_set_unresolved'
  ) ?? null;
  const policySetFindingClass = report.report_id && defaultPolicySetFinding?.finding_id ? ' detail-link' : '';
  const policySetFindingAttrs = report.report_id && defaultPolicySetFinding?.finding_id
    ? ' tabindex="0" data-audit-report-id="' + escapeHtml(report.report_id) + '" data-audit-finding-id="' + escapeHtml(defaultPolicySetFinding.finding_id) + '"'
    : '';
  const policySetSources = (policySets?.resolution_sources ?? []).slice(0, 6).map((item) => {
    const ref = item.source_ref ?? {};
    const eventHash = ref.latest_registry_event_hash ?? ref.registry_events?.at?.(-1)?.event_hash ?? null;
    const anchorRef = ref.registry_anchor_ref ?? null;
    const packageRefText = [ref.package_id, ref.version, shortHash(ref.package_hash), eventHash ? 'event ' + shortHash(eventHash) : null, anchorRef?.anchor_id ? 'anchor ' + anchorRef.anchor_id + ' ' + (anchorRef.status ?? 'unknown') : null].filter(Boolean).join(' · ');
    const refText = ref.kind === 'package_policy_snapshot'
      ? packageRefText
      : [ref.policy_id, shortHash(ref.target_hash), ref.applied_by].filter(Boolean).join(' · ');
    return '<div class="stage-node' + policySetFindingClass + '"' + policySetFindingAttrs + ' data-policy-set-id="' + escapeHtml(item.policy_set_id ?? '') + '" data-policy-source="' + escapeHtml(item.source ?? 'unknown') + '"><div class="item-head"><strong>' + escapeHtml(item.policy_set_id ?? '') + '</strong><span class="badge event">' + escapeHtml(item.source_label ?? item.source ?? 'unknown') + '</span></div><div class="muted">status ' + escapeHtml(item.status ?? 'unknown') + ' · rules ' + escapeHtml(item.policy_rule_count ?? 0) + '</div><div class="muted">source ' + escapeHtml(refText || item.source || 'unknown') + '</div></div>';
  }).join('');
  const unresolvedPolicySetItems = (policySets?.unresolved_policy_set_ids ?? []).slice(0, 6).map((policySetId) => {
    return '<div class="stage-node' + policySetFindingClass + '"' + policySetFindingAttrs + ' data-policy-set-id="' + escapeHtml(policySetId) + '" data-policy-source="unresolved"><div class="item-head"><strong>' + escapeHtml(policySetId) + '</strong><span class="badge error">unresolved</span></div><div class="muted">source not found · open governance finding</div></div>';
  }).join('');
  const policySetLine = policySets && (policySets.requested_count ?? 0) > 0
    ? '<div class="muted">default policy sets ' + escapeHtml(policySets.requested_count ?? 0) + ' - resolved ' + escapeHtml(policySets.resolved_count ?? 0) + ' - unresolved ' + escapeHtml(policySets.unresolved_count ?? 0) + '</div><div class="muted">resolved ' + escapeHtml((policySets.resolved_policy_set_ids ?? []).join(', ') || 'none') + ' - unresolved ' + escapeHtml((policySets.unresolved_policy_set_ids ?? []).join(', ') || 'none') + '</div>' + policySetSources + unresolvedPolicySetItems
    : '';
  if (!policySetLine && !findingItems) {
    return '';
  }
  return '<div class="stage-list">' + policySetLine + (findingItems || '<div class="empty">No Cloud Config governance findings</div>') + '</div>';
}

function populateCloudConfigEditor(configType) {
  const form = document.getElementById('cloud-config-form');
  if (!form || !state.snapshot?.cloud_configs) {
    return;
  }
  const select = form.querySelector('[name="config_type"]');
  const textarea = form.querySelector('[name="config_json"]');
  const targetType = configType ?? select.value;
  const entry = (state.snapshot.cloud_configs.entries ?? []).find((item) => item.config_type === targetType);
  if (!entry) {
    return;
  }
  select.value = entry.config_type;
  textarea.value = JSON.stringify(entry.config, null, 2);
}

function renderTemplates(templates) {
  const target = document.getElementById('templates');
  if (templates.length === 0) {
    target.innerHTML = '<div class="empty">暂无模板</div>';
    return;
  }
  target.innerHTML = templates.map((template) => {
    const spec = template.spec ?? {};
    const validation = template.validation ?? {};
    const tags = (template.tags ?? []).map((tag) => '<span class="badge event">' + escapeHtml(tag) + '</span>').join(' ');
    const parameters = (template.parameters ?? []).slice(0, 6).map((field) => {
      const required = field.required ? ' required' : '';
      return '<span class="badge event">' + escapeHtml(field.name) + ':' + escapeHtml(field.type) + required + '</span>';
    }).join(' ');
    const registry = template.registry
      ? '<div class="muted">Registry latest ' + escapeHtml(template.registry.latest ?? 'none') + ' / versions ' + escapeHtml(template.registry.version_count ?? 0) + ' / channels ' + escapeHtml(template.registry.channel_count ?? 0) + '</div>' + renderTemplateChannels(template.registry.channels ?? [])
      : '';
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(template.template_id) + '</div><div class="muted">' + escapeHtml(template.name ?? '') + '</div></div><span class="badge ' + className(template.source) + '">' + escapeHtml(template.source ?? 'workspace') + '</span></div><div class="muted">' + escapeHtml(template.description ?? '') + '</div><div class="muted">Template v' + escapeHtml(template.template_version ?? '1.0.0') + ' / Parameters ' + escapeHtml(template.parameter_count ?? 0) + ' / Required ' + escapeHtml(template.required_parameter_count ?? 0) + '</div>' + registry + '<div class="muted">Package ' + escapeHtml(spec.package_id ?? 'none') + '@' + escapeHtml(spec.version ?? 'none') + ' / Entry ' + escapeHtml(spec.entry_stage ?? 'none') + '</div><div class="muted">Stage ' + escapeHtml(spec.stage_count ?? validation.stage_count ?? 0) + ' / Gate ' + escapeHtml(spec.gate_count ?? validation.gate_count ?? 0) + ' / Capability ' + escapeHtml(spec.capability_count ?? validation.capability_count ?? 0) + ' / Hash ' + escapeHtml(shortHash(template.template_hash)) + '</div><div>' + tags + (tags && parameters ? ' ' : '') + parameters + '</div></article>';
  }).join('');
}

function renderTemplateChannels(channels) {
  if (!channels || channels.length === 0) {
    return '';
  }
  return '<div class="stage-list">' + channels.slice(0, 6).map((channel) => {
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(channel.channel) + '</strong><span class="badge event">' + escapeHtml(channel.template_version ?? 'none') + '</span></div><div class="muted">上一版本 ' + escapeHtml(channel.previous_version ?? 'none') + ' / 历史 ' + escapeHtml(channel.history_count ?? 0) + '</div></div>';
  }).join('') + '</div>';
}

function renderChanges(changes) {
  const target = document.getElementById('changes');
  if (changes.length === 0) {
    target.innerHTML = '<div class="empty">暂无设计变更</div>';
    return;
  }
  target.innerHTML = changes.map((change) => {
    const pkg = change.package_id ? change.package_id + '@' + change.version : '暂无 Package Spec';
    const contract = change.contract ?? {};
    const review = change.publish_review;
    const contractLine = 'Stage ' + escapeHtml(contract.stage_count ?? 0) + ' · Transition ' + escapeHtml(contract.transition_count ?? 0) + ' · Gate ' + escapeHtml(contract.gate_count ?? 0) + ' · Capability ' + escapeHtml(contract.capability_count ?? 0) + ' · Policy ' + escapeHtml(contract.policy_rule_count ?? 0) + ' · Diff ' + escapeHtml(contract.diff_status ?? 'none');
    const templateLine = change.template_ref
      ? '<div class="muted">Template ' + escapeHtml(change.template_ref.template_id) + ' / ' + escapeHtml(change.template_ref.source ?? 'workspace') + ' / requested ' + escapeHtml(change.template_ref.requested_version ?? change.template_ref.template_version ?? 'none') + ' / resolved ' + escapeHtml(change.template_ref.resolved_version ?? change.template_ref.template_version ?? 'none') + ' / channel ' + escapeHtml(change.template_ref.channel ?? 'none') + ' / ' + escapeHtml(shortHash(change.template_ref.template_hash)) + '</div>'
      : '';
    const diffSections = (contract.diff_changed_sections ?? []).map((section) => '<span class="badge ' + className(section) + '">' + escapeHtml(section) + '</span>').join(' ');
    const diffLine = diffSections ? '<div>' + diffSections + '</div>' : '';
    const diffDetails = renderChangeDiffDetails(contract.diff_sections ?? []);
    const reviewLine = review
      ? '<div class="muted">发布前审查 ' + escapeHtml(review.status) + ' · allowed ' + escapeHtml(review.publish_allowed) + ' · findings ' + escapeHtml(review.finding_count) + ' · blocking ' + escapeHtml(review.blocking_count) + ' · warnings ' + escapeHtml(review.warning_count) + '</div><div class="muted">review ' + escapeHtml(review.review_id) + ' · audit ' + escapeHtml(review.audit_report?.report_id ?? 'none') + '</div>'
      : '<div class="muted">发布前审查 none</div>';
    const reviewDetails = renderChangeReviewDetails(review);
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(change.change_id) + '</div><div class="muted">' + escapeHtml(change.title) + '</div></div><span class="badge ' + className(change.package_status) + '">' + escapeHtml(change.package_status) + '</span></div><div class="muted">' + escapeHtml(pkg) + ' · Spec ' + escapeHtml(change.spec_status) + '</div>' + templateLine + '<div class="muted">' + contractLine + '</div>' + diffLine + diffDetails + reviewLine + reviewDetails + '<div class="muted">' + escapeHtml(change.intent) + '</div></article>';
  }).join('');
}

function renderChangeDiffDetails(sections) {
  const changed = (sections ?? []).filter((section) => section.changed);
  if (changed.length === 0) {
    return '';
  }
  const rows = changed.map((section) => {
    const fields = (section.fields ?? []).filter((field) => field.changed).slice(0, 8).map((field) => {
      return '<div class="muted">field ' + escapeHtml(field.field) + ' · count ' + escapeHtml(field.previous_count) + ' -> ' + escapeHtml(field.next_count) + ' · hash ' + escapeHtml(shortHash(field.previous_hash)) + ' -> ' + escapeHtml(shortHash(field.next_hash)) + '</div>';
    }).join('');
    const fieldBlock = fields || '<div class="muted">section changed as a whole</div>';
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(section.section) + '</strong><span class="badge changed">changed</span></div><div class="muted">count ' + escapeHtml(section.previous_count) + ' -> ' + escapeHtml(section.next_count) + ' · hash ' + escapeHtml(shortHash(section.previous_hash)) + ' -> ' + escapeHtml(shortHash(section.next_hash)) + '</div>' + fieldBlock + '</div>';
  }).join('');
  return '<div class="stage-list">' + rows + '</div>';
}

function renderChangeReviewDetails(review) {
  if (!review) {
    return '';
  }
  const reviewFindings = (review.findings ?? []).slice(0, 8).map((finding) => {
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(finding.reason) + '</strong><span class="badge ' + className(finding.severity) + '">' + escapeHtml(finding.severity) + '</span></div><div class="muted">' + escapeHtml(finding.subject) + '</div><div class="muted">' + escapeHtml(finding.detail ?? '') + '</div></div>';
  }).join('');
  const auditReportId = review.audit_report?.report_id;
  const auditFindings = (review.audit_findings ?? []).filter((finding) => finding.finding_id && auditReportId).slice(0, 8).map((finding) => {
    const run = finding.run_id ? ' · Run ' + escapeHtml(finding.run_id) : '';
    return '<div class="stage-node detail-link" tabindex="0" data-audit-report-id="' + escapeHtml(auditReportId) + '" data-audit-finding-id="' + escapeHtml(finding.finding_id) + '"><div class="item-head"><strong>' + escapeHtml(finding.reason) + '</strong><span class="badge ' + className(finding.severity) + '">' + escapeHtml(finding.severity) + '</span></div><div class="muted">' + escapeHtml(finding.subject) + run + '</div><div class="muted">audit finding ' + escapeHtml(finding.finding_id) + '</div></div>';
  }).join('');
  if (!reviewFindings && !auditFindings) {
    return '';
  }
  return '<div class="stage-list">' + reviewFindings + auditFindings + '</div>';
}

function renderContractPreview(preview) {
  const target = document.getElementById('contract-preview');
  if (!preview) {
    target.innerHTML = '';
    return;
  }
  const runtime = preview.runtime_plan ?? {};
  const evidence = preview.evidence_contract ?? {};
  const capabilities = preview.capability_plan ?? {};
  const policy = preview.policy_bundle ?? {};
  const diff = preview.diff ?? {};
  const changedSections = (diff.changed_sections ?? []).map((section) => '<span class="badge ' + className(section) + '">' + escapeHtml(section) + '</span>').join(' ');
  const diffLine = diff.status
    ? '<div class="muted">PackageLock Diff：' + escapeHtml(diff.status) + ' · changed ' + escapeHtml((diff.changed_sections ?? []).length) + '</div><div>' + changedSections + '</div>'
    : '';
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(preview.package_id) + '@' + escapeHtml(preview.version) + '</div><div class="muted">' + escapeHtml(preview.package_hash) + '</div></div><span class="badge published">已编译</span></div><div class="muted">入口：' + escapeHtml(runtime.entry_stage ?? 'none') + ' · Stage ' + escapeHtml((runtime.stages ?? []).length) + ' · Transition ' + escapeHtml((runtime.transitions ?? []).length) + '</div><div class="muted">Gate ' + escapeHtml((evidence.gates ?? []).length) + ' · Capability ' + escapeHtml(Object.keys(capabilities).length) + ' · Policy ' + escapeHtml((policy.rules ?? []).length) + '</div>' + diffLine + '</article>';
}

function renderLifecycles(lifecycles) {
  const target = document.getElementById('lifecycles');
  if (!target) {
    return;
  }
  if ((lifecycles ?? []).length === 0) {
    target.innerHTML = '<div class="empty">暂无 Lifecycle 记录</div>';
    return;
  }
  target.innerHTML = lifecycles.map((lifecycle) => {
    const pkg = lifecycle.package
      ? lifecycle.package.package_id + '@' + lifecycle.package.version
      : 'no package';
    const phases = (lifecycle.phases ?? []).map((phase) => {
      return '<div class="muted">seq ' + escapeHtml(phase.seq) + ' - ' + escapeHtml(phase.type) + ' - ' + escapeHtml(phase.status ?? 'unknown') + '</div>';
    }).join('');
    return '<article class="item-card detail-link" tabindex="0" data-lifecycle-id="' + escapeHtml(lifecycle.lifecycle_id) + '"><div class="item-head"><div><div class="item-title">' + escapeHtml(lifecycle.lifecycle_id) + '</div><div class="muted">' + escapeHtml(pkg) + ' - run ' + escapeHtml(lifecycle.run?.run_id ?? 'none') + '</div></div><span class="badge ' + className(lifecycle.status) + '">' + escapeHtml(lifecycle.status) + '</span></div><div class="muted">' + escapeHtml(lifecycle.request ?? '') + '</div><div class="muted">instance ' + escapeHtml(lifecycle.instance?.instance_id ?? 'none') + ' - events ' + escapeHtml(lifecycle.event_log?.event_count ?? 0) + ' - log ' + escapeHtml(lifecycle.event_log?.status ?? 'unknown') + '</div><div class="transition-list">' + phases + '</div></article>';
  }).join('');
}

async function loadLifecycleDetail(lifecycleId) {
  const target = document.getElementById('lifecycle-detail');
  target.innerHTML = '<div class="empty">正在加载 Lifecycle 详情</div>';
  const response = await fetch('/api/lifecycle/detail?lifecycle_id=' + encodeURIComponent(lifecycleId));
  const detail = await response.json();
  if (!response.ok) {
    target.innerHTML = '<div class="empty">' + escapeHtml(detail.error ?? 'Lifecycle 详情加载失败') + '</div>';
    return;
  }
  renderLifecycleDetail(detail);
}

async function recoverLifecycle(lifecycleId, execute) {
  const status = document.getElementById('lifecycle-recovery-status');
  if (status) {
    status.textContent = execute ? '执行恢复中' : '生成恢复计划中';
  }
  const response = await fetch('/api/lifecycle/recover', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      lifecycle_id: lifecycleId,
      execute
    })
  });
  const result = await response.json();
  if (status) {
    status.textContent = response.ok
      ? 'Lifecycle recovery ' + result.status + ' / ' + result.recovery_id
      : 'Lifecycle recovery failed: ' + (result.error ?? response.status);
  }
  await load();
  await loadLifecycleDetail(lifecycleId);
}

function renderLifecycleDetail(detail) {
  const target = document.getElementById('lifecycle-detail');
  const lifecycle = detail.lifecycle ?? {};
  const run = detail.run ?? {};
  const lifecycleEvents = (detail.lifecycle_events ?? []).map((event) => {
    return '<div class="muted">Lifecycle event #' + escapeHtml(event.seq) + ' - ' + escapeHtml(event.type) + ' - ' + escapeHtml(event.result?.status ?? 'unknown') + '</div>';
  }).join('');
  const runEvents = (detail.run_events ?? []).slice(-8).map((event) => {
    return '<div class="muted detail-link" tabindex="0" data-run-id="' + escapeHtml(run.run_id ?? lifecycle.run?.run_id ?? '') + '" data-event-hash="' + escapeHtml(event.event_hash) + '">Run event #' + escapeHtml(event.seq) + ' - ' + escapeHtml(event.type) + ' - ' + escapeHtml(event.event_hash) + '</div>';
  }).join('');
  const evidence = (detail.evidence ?? []).map((record) => {
    return '<div class="muted detail-link" tabindex="0" data-run-id="' + escapeHtml(run.run_id ?? lifecycle.run?.run_id ?? '') + '" data-evidence-id="' + escapeHtml(record.evidence_id) + '">Evidence ' + escapeHtml(record.evidence_id) + ' - ' + escapeHtml(record.kind) + ' - ' + escapeHtml(record.subject) + ' - ' + escapeHtml(record.validation_status) + '</div>';
  }).join('');
  const traces = (detail.traces ?? []).map((trace) => {
    return '<div class="muted detail-link" tabindex="0" data-run-id="' + escapeHtml(run.run_id ?? lifecycle.run?.run_id ?? '') + '" data-trace-id="' + escapeHtml(trace.trace_id) + '">Trace ' + escapeHtml(trace.trace_id) + ' - ' + escapeHtml(trace.provider) + ' - records ' + escapeHtml(trace.stats?.record_count ?? 0) + '</div>';
  }).join('');
  const recoveryPlan = detail.recovery?.plan
    ? '<div class="muted">Recovery ' + escapeHtml(detail.recovery.plan.recovery_id) + ' - ' + escapeHtml(detail.recovery.plan.failure_code ?? 'unknown') + ' - actions ' + escapeHtml((detail.recovery.plan.next_actions ?? []).length) + '</div>'
    : '';
  const recoveryExecutions = (detail.recovery?.executions ?? []).map((execution) => {
    return '<div class="muted">Recovery Execution ' + escapeHtml(execution.execution_id) + ' - ' + escapeHtml(execution.status) + ' - validation ' + escapeHtml(execution.validation_status ?? 'none') + '</div>';
  }).join('');
  const lifecycleRecovery = detail.lifecycle_recovery ?? {};
  const lifecycleRecoveryPhases = (lifecycleRecovery.phases ?? []).map((phase) => {
    const counters = [
      phase.pending_count != null ? 'pending ' + escapeHtml(phase.pending_count) : null,
      phase.running_count != null ? 'running ' + escapeHtml(phase.running_count) : null,
      phase.failed_count != null ? 'failed ' + escapeHtml(phase.failed_count) : null,
      phase.requeued_count != null ? 'requeued ' + escapeHtml(phase.requeued_count) : null,
      phase.stale_failure_count != null ? 'stale failed ' + escapeHtml(phase.stale_failure_count) : null,
      phase.execution_count != null ? 'executions ' + escapeHtml(phase.execution_count) : null
    ].filter(Boolean).join(' - ');
    return '<div class="muted"><span class="badge ' + className(phase.status) + '">' + escapeHtml(phase.status ?? 'unknown') + '</span> ' + escapeHtml(phase.title ?? phase.phase_id) + (counters ? ' - ' + counters : '') + '</div>';
  }).join('');
  const lifecycleRecoveryActions = '<div class="button-row"><button class="secondary-button" type="button" data-lifecycle-recover="' + escapeHtml(lifecycle.lifecycle_id ?? 'latest') + '" data-execute="false">规划恢复</button><button class="secondary-button" type="button" data-lifecycle-recover="' + escapeHtml(lifecycle.lifecycle_id ?? 'latest') + '" data-execute="true">执行恢复</button></div><p id="lifecycle-recovery-status" class="muted" role="status"></p>';
  const lifecycleRecoveryLine = '<div class="muted">status ' + escapeHtml(lifecycleRecovery.status ?? 'unknown') + ' - phases ' + escapeHtml(lifecycleRecovery.phase_count ?? 0) + ' - actions ' + escapeHtml((lifecycleRecovery.recommended_actions ?? []).join(', ') || 'none') + '</div>' + lifecycleRecoveryPhases + lifecycleRecoveryActions;
  const taskRuntime = detail.task_runtime ?? run.task_runtime ?? null;
  const taskRuntimeJobs = (taskRuntime?.queue ?? []).map((job) => {
    const conflict = job.conflicting_lease_id
      ? ' - conflict ' + escapeHtml(job.conflicting_lease_id) + ' / ' + escapeHtml(job.conflicting_worker ?? 'unknown')
      : '';
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(job.job_id) + '</strong><span class="badge ' + className(job.status) + '">' + escapeHtml(job.status ?? 'unknown') + '</span></div><div class="muted">stage ' + escapeHtml(job.stage_id ?? 'none') + ' - task ' + escapeHtml(job.task_id ?? 'none') + ' - attempts ' + escapeHtml(job.attempt_count ?? 0) + '</div><div class="muted">worker ' + escapeHtml(job.worker ?? job.actor ?? 'none') + ' - reason ' + escapeHtml(job.reason ?? 'none') + conflict + '</div></div>';
  }).join('');
  const taskRuntimeLeases = (taskRuntime?.leases ?? []).map((lease) => {
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(lease.lease_id) + '</strong><span class="badge ' + className(lease.status) + '">' + escapeHtml(lease.status ?? 'unknown') + '</span></div><div class="muted">job ' + escapeHtml(lease.job_id ?? 'none') + ' - stage ' + escapeHtml(lease.stage_id ?? 'none') + ' - task ' + escapeHtml(lease.task_id ?? 'none') + '</div><div class="muted">worker ' + escapeHtml(lease.acquired_by ?? 'none') + ' - expires ' + escapeHtml(lease.expires_at ?? 'none') + ' - released ' + escapeHtml(lease.released_at ?? lease.expired_at ?? 'none') + '</div></div>';
  }).join('');
  const taskRuntimeLine = taskRuntime
    ? '<div class="muted">Task Queue ' + escapeHtml(taskRuntime.pending_count ?? 0) + '/' + escapeHtml(taskRuntime.queue_count ?? 0) + ' - running ' + escapeHtml(taskRuntime.running_count ?? 0) + ' - failed ' + escapeHtml(taskRuntime.failed_count ?? 0) + ' - stale ' + escapeHtml(taskRuntime.stale_failed_count ?? 0) + ' - blocked ' + escapeHtml(taskRuntime.blocked_count ?? 0) + ' - skipped ' + escapeHtml(taskRuntime.skipped_count ?? 0) + '</div><div class="muted">Task Lease ' + escapeHtml(taskRuntime.active_lease_count ?? 0) + '/' + escapeHtml(taskRuntime.lease_count ?? 0) + ' - released ' + escapeHtml(taskRuntime.released_lease_count ?? 0) + ' - conflicts ' + escapeHtml(taskRuntime.lease_conflict_count ?? 0) + ' - expired ' + escapeHtml(taskRuntime.expired_lease_count ?? 0) + ' - duplicate skips ' + escapeHtml(taskRuntime.duplicate_skip_count ?? 0) + '</div><div class="muted">Queue 明细</div><div class="stage-list">' + (taskRuntimeJobs || '<div class="empty">暂无 Task Queue job</div>') + '</div><div class="muted">Lease 明细</div><div class="stage-list">' + (taskRuntimeLeases || '<div class="empty">暂无 Task Lease</div>') + '</div>'
    : '<div class="empty">暂无 Task Runtime</div>';
  const taskGraph = detail.task_graph ?? run.task_graph ?? null;
  const taskGraphStages = (taskGraph?.stages ?? []).map((stage) => {
    const tasks = (stage.tasks ?? []).map((task) => {
      const deps = (task.previous_tasks ?? []).join(', ') || 'root';
      const missing = (task.unmet_previous_tasks ?? []).join(', ') || 'none';
      const capabilities = (task.capability_refs ?? []).join(', ') || 'none';
      const failedConstraints = (task.constraints ?? []).filter((check) => check.status !== 'pass' && check.status !== 'planned');
      const failedAcceptance = (task.acceptance ?? []).filter((check) => check.status !== 'pass' && check.status !== 'planned');
      const constraintLine = failedConstraints.length > 0
        ? '<div class="muted">Constraint：' + escapeHtml(failedConstraints.map((check) => check.expression + ':' + (check.reason ?? check.status)).join(', ')) + '</div>'
        : '';
      const acceptanceLine = failedAcceptance.length > 0
        ? '<div class="muted">Acceptance：' + escapeHtml(failedAcceptance.map((check) => check.expression + ':' + (check.reason ?? check.status)).join(', ')) + '</div>'
        : '';
      return '<div class="stage-node ' + className(task.status) + '"><div class="item-head"><strong>' + escapeHtml(task.task_id) + '</strong><span class="badge ' + className(task.status) + '">' + escapeHtml(task.status ?? 'unknown') + '</span></div><div class="muted">' + escapeHtml(task.title ?? task.task_id) + '</div><div class="muted">deps ' + escapeHtml(deps) + ' - unmet ' + escapeHtml(missing) + '</div><div class="muted">capabilities ' + escapeHtml(capabilities) + ' - queue ' + escapeHtml((task.queue ?? []).length) + ' - leases ' + escapeHtml((task.leases ?? []).length) + '</div>' + constraintLine + acceptanceLine + (task.reason ? '<div class="muted">reason ' + escapeHtml(task.reason) + '</div>' : '') + '</div>';
    }).join('');
    return '<div class="muted">Stage ' + escapeHtml(stage.stage_id) + ' - ready ' + escapeHtml(stage.ready_count ?? 0) + ' - completed ' + escapeHtml(stage.completed_count ?? 0) + ' - blocked ' + escapeHtml(stage.blocked_count ?? 0) + ' - failed ' + escapeHtml(stage.failed_count ?? 0) + '</div><div class="stage-list">' + (tasks || '<div class="empty">暂无 Task DAG 节点</div>') + '</div>';
  }).join('');
  const taskGraphLine = taskGraph
    ? '<div class="muted">latest execution ' + escapeHtml(taskGraph.latest_execution_id ?? 'none') + ' - status ' + escapeHtml(taskGraph.latest_execution_status ?? 'none') + ' - tasks ' + escapeHtml(taskGraph.task_count ?? 0) + ' - ready ' + escapeHtml(taskGraph.ready_count ?? 0) + ' - blocked ' + escapeHtml(taskGraph.blocked_count ?? 0) + ' - failed ' + escapeHtml(taskGraph.failed_count ?? 0) + '</div>' + taskGraphStages
    : '<div class="empty">暂无 Task DAG Readiness</div>';
  const evolution = detail.evolution ?? {};
  const evolutionLine = '<div class="muted">Candidates ' + escapeHtml((evolution.candidates ?? []).length) + ' - Reviewed ' + escapeHtml((evolution.reviewed ?? []).length) + ' - Promoted ' + escapeHtml((evolution.promoted ?? []).length) + ' - Drafts ' + escapeHtml((evolution.rule_drafts ?? []).length + (evolution.template_drafts ?? []).length + (evolution.policy_drafts ?? []).length) + '</div>';
  const auditFindings = (detail.audit_findings ?? []).map((finding) => {
    return '<div class="muted detail-link" tabindex="0" data-audit-report-id="' + escapeHtml(detail.audit_report?.report_id ?? 'latest') + '" data-audit-finding-id="' + escapeHtml(finding.finding_id ?? '') + '">Audit ' + escapeHtml(finding.severity) + ' - ' + escapeHtml(finding.reason) + ' - ' + escapeHtml(finding.finding_id ?? finding.index) + '</div>';
  }).join('');
  const contextLine = detail.context
    ? '<div class="muted">Context items ' + escapeHtml(detail.context.item_count ?? 0) + ' - drift ' + escapeHtml(detail.context.drift_status ?? 'none') + ' - promoted ' + escapeHtml(detail.context.promoted_count ?? 0) + ' - governed ' + escapeHtml(detail.context.governance_review_count ?? 0) + '</div>'
    : '<div class="empty">暂无 Context 汇总</div>';
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">Lifecycle Detail ' + escapeHtml(lifecycle.lifecycle_id ?? '') + '</div><div class="muted">' + escapeHtml(lifecycle.package?.package_id ?? 'no package') + '@' + escapeHtml(lifecycle.package?.version ?? 'none') + ' - run ' + escapeHtml(lifecycle.run?.run_id ?? 'none') + '</div></div><span class="badge ' + className(lifecycle.status) + '">' + escapeHtml(lifecycle.status ?? 'unknown') + '</span></div><div class="muted">' + escapeHtml(lifecycle.request ?? '') + '</div><div class="muted">event log ' + escapeHtml(lifecycle.event_log?.status ?? 'unknown') + ' - lifecycle events ' + escapeHtml(lifecycle.event_log?.event_count ?? 0) + ' - run events ' + escapeHtml((detail.run_events ?? []).length) + '</div><div class="muted">run status ' + escapeHtml(run.status ?? 'none') + ' - stage ' + escapeHtml(run.current_stage ?? 'none') + ' - evidence ' + escapeHtml((detail.evidence ?? []).length) + ' - trace ' + escapeHtml((detail.traces ?? []).length) + '</div><h3>Lifecycle Recovery</h3>' + lifecycleRecoveryLine + '<h3>Task DAG Readiness</h3>' + taskGraphLine + '<h3>Task Runtime</h3>' + taskRuntimeLine + '<h3>Lifecycle Events</h3>' + (lifecycleEvents || '<div class="empty">暂无 Lifecycle event</div>') + '<h3>Run Events</h3>' + (runEvents || '<div class="empty">暂无 Run event</div>') + '<h3>Evidence</h3>' + (evidence || '<div class="empty">暂无 Evidence</div>') + '<h3>Trace</h3>' + (traces || '<div class="empty">暂无 Trace</div>') + '<h3>Context</h3>' + contextLine + '<h3>Recovery</h3>' + (recoveryPlan + recoveryExecutions || '<div class="empty">暂无 Recovery</div>') + '<h3>Evolution</h3>' + evolutionLine + '<h3>Audit</h3>' + (auditFindings || '<div class="empty">暂无 Audit finding</div>') + '</article>';
}

function renderPackages(packages) {
  const target = document.getElementById('packages');
  if (packages.length === 0) {
    target.innerHTML = '<div class="empty">暂无已发布 Package</div>';
    return;
  }
  target.innerHTML = packages.map((pkg) => {
    const versions = pkg.versions.map((version) => '<span class="badge ' + className(version.status) + '">' + escapeHtml(version.version) + ' ' + escapeHtml(version.status) + '</span>').join(' ');
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(pkg.package_id) + '</div><div class="muted">最新版本：' + escapeHtml(pkg.latest ?? 'none') + '</div></div><span class="badge published">' + pkg.versions.length + ' 个版本</span></div><div>' + versions + '</div></article>';
  }).join('');
}

function renderAdapters(adapters) {
  const target = document.getElementById('adapters');
  if (adapters.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Adapter 注册</div>';
    return;
  }
  target.innerHTML = adapters.map((adapter) => {
    const coverage = adapter.coverage ?? {};
    const counts = ['enforced', 'observed', 'unsupported'].map((status) => {
      return '<span class="badge ' + className(status) + '">' + escapeHtml(status) + ' ' + escapeHtml(coverage[status] ?? 0) + '</span>';
    }).join(' ');
    const capabilities = (adapter.capabilities ?? []).map((capability) => {
      return '<span class="badge ' + className(capability.enforceability) + '">' + escapeHtml(capability.operation) + '</span>';
    }).join(' ');
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(adapter.adapter_id) + '</div><div class="muted">' + escapeHtml(adapter.kind ?? 'unknown') + ' / ' + escapeHtml(adapter.trust_level ?? 'unknown') + '</div></div></div><div>' + counts + '</div><div>' + capabilities + '</div></article>';
  }).join('');
}

function renderInstances(instances) {
  const target = document.getElementById('instances');
  if (instances.length === 0) {
    target.innerHTML = '<div class="empty">暂无已安装 Instance</div>';
    return;
  }
  target.innerHTML = instances.map((instance) => {
    const registry = instance.registry_ref ? instance.registry_ref.package_id + '@' + instance.registry_ref.resolved_version : '直接 Package Lock';
    const repos = (instance.repo_set ?? []).map((repo) => repo.repo_id + ':' + repo.role).join(', ') || '无 repo';
    const targets = (instance.target_paths ?? []).join(', ') || '.';
    const permissions = (instance.permissions ?? []).map((permission) => permission.capability + ':' + permission.effect).join(', ') || '无权限声明';
    const adapters = (instance.adapter_bindings ?? []).map((binding) => binding.adapter_id + ':' + binding.kind).join(', ') || '无 Adapter';
    const source = instance.source_ref?.change_id
      ? '<div class="muted">Source：Change ' + escapeHtml(instance.source_ref.change_id) + ' · Template ' + escapeHtml(instance.source_ref.template_ref?.template_id ?? 'none') + '</div>'
      : '';
    const wizard = instance.wizard ? '<div class="muted">Wizard：' + escapeHtml(instance.wizard.status) + ' · ' + escapeHtml(instance.wizard.created_by ?? 'unknown') + '</div>' : '';
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(instance.instance_id) + '</div><div class="muted">' + escapeHtml(registry) + '</div></div><span class="badge ' + className(instance.compatibility?.compatible ? 'published' : 'unknown') + '">' + (instance.compatibility?.compatible ? '兼容' : '未检查') + '</span></div><div class="muted">' + escapeHtml(instance.request ?? '') + '</div>' + source + wizard + '<div class="muted">Repo：' + escapeHtml(repos) + ' · Branch：' + escapeHtml(instance.branch ?? 'current') + ' · Target：' + escapeHtml(targets) + '</div><div class="muted">Permission：' + escapeHtml(permissions) + '</div><div class="muted">Adapter：' + escapeHtml(adapters) + ' · Secret：' + escapeHtml(instance.secret_profile?.profile_id ?? 'none') + '</div></article>';
  }).join('');
}

function renderGovernanceAudit(audit) {
  const target = document.getElementById('governance-audit');
  if (!audit) {
    target.innerHTML = '<div class="empty">暂无治理审计事实</div>';
    return;
  }
  const coverage = audit.coverage ?? {};
  const ledger = audit.registry_event_log ?? {};
  const latestAnchor = audit.latest_anchor;
  const anchorLine = latestAnchor
    ? '最新锚点：' + escapeHtml(latestAnchor.anchor_id) + ' · ' + escapeHtml(latestAnchor.provider) + ' · 事件 ' + escapeHtml(latestAnchor.event_count)
    : '最新锚点：无';
  const latestAnchorReceiptLine = latestAnchor?.remote_receipt
    ? '<div class="muted">remote receipt ' + escapeHtml(latestAnchor.remote_receipt.receipt_id) + ' · log ' + escapeHtml(latestAnchor.remote_receipt.log_index ?? 'n/a') + renderReceiptTrustSuffix(latestAnchor.remote_receipt) + '</div>'
    : '';
  const packageEvents = (audit.package_events ?? []).slice(-6).map((event) => {
    const targetPackage = event.package_id ? event.package_id + '@' + (event.resolved_version ?? event.requested_version ?? 'unknown') : 'unknown';
    const instance = event.instance_id ? ' · Instance ' + escapeHtml(event.instance_id) : '';
    const channel = event.to_channel ? ' · ' + escapeHtml(event.from_channel ?? 'none') + ' -> ' + escapeHtml(event.to_channel) : '';
    return '<div class="muted">seq ' + escapeHtml(event.seq) + ' · ' + escapeHtml(event.type) + ' · ' + escapeHtml(targetPackage) + instance + channel + '</div>';
  }).join('');
  const policies = (audit.policy_snapshots ?? []).slice(0, 6).map((policy) => {
    const dependency = policy.dependency_graph_policy ? ' · dependency policy' : '';
    return '<span class="badge ' + className(policy.signature_status) + '">' + escapeHtml(policy.package_id) + '@' + escapeHtml(policy.version) + ' rules ' + escapeHtml(policy.rule_count) + dependency + '</span>';
  }).join(' ');
  const formalizedGovernance = audit.formalized_evolution_governance ?? {};
  const formalizedGovernanceItems = (formalizedGovernance.records ?? []).slice(-6).map((record) => {
    return '<div class="muted">' + escapeHtml(record.kind) + ' - ' + escapeHtml(record.id) + ' - ' + escapeHtml(record.status) + ' - candidate ' + escapeHtml(record.source_candidate_id ?? 'none') + ' - findings ' + escapeHtml(record.finding_ref_count ?? 0) + '</div>';
  }).join('');
  const instances = (audit.instance_scopes ?? []).slice(0, 6).map((scope) => {
    return '<div class="muted">' + escapeHtml(scope.instance_id) + ' · target ' + escapeHtml((scope.target_paths ?? []).join(', ') || '.') + ' · permission ' + escapeHtml(scope.permission_count) + ' · adapter ' + escapeHtml(scope.adapter_count) + ' · secret ' + escapeHtml(scope.secret_profile_id) + '</div>';
  }).join('');
  const violations = (audit.policy_violations ?? []).slice(0, 6).map((violation) => {
    const reasons = (violation.violations ?? []).map((item) => item.reason).join(', ') || violation.reason || 'unknown';
    const target = violation.target_path ? ' · target ' + escapeHtml(violation.target_path) : '';
    const adapter = violation.adapter_id ? ' · adapter ' + escapeHtml(violation.adapter_id + ':' + (violation.operation ?? '')) : '';
    return '<div class="muted">' + escapeHtml(violation.run_id) + ' · ' + escapeHtml(violation.capability ?? 'unknown') + adapter + target + ' · ' + escapeHtml(reasons) + '</div>';
  }).join('');
  const receiptVerifications = audit.anchor_receipt_verifications ?? {};
  const receiptVerificationItems = (receiptVerifications.verifications ?? []).slice(-6).map(renderReceiptOnlineVerificationLine).join('');
  const report = audit.latest_report;
  const reportAttrs = report
    ? ' data-audit-report-id="' + escapeHtml(report.report_id) + '"'
    : '';
  const reportAnchor = report?.latest_anchor;
  const reportAnchorLine = reportAnchor
    ? '<div class="muted">report anchor ' + escapeHtml(reportAnchor.anchor_id) + ' · ' + escapeHtml(reportAnchor.provider) + ' · ' + escapeHtml(reportAnchor.anchor_hash?.slice(0, 16) ?? '') + '</div>'
    : '<div class="muted">report anchor 未锁定</div>';
  const reportAnchorReceiptLine = reportAnchor?.remote_receipt
    ? '<div class="muted">remote receipt ' + escapeHtml(reportAnchor.remote_receipt.receipt_id) + ' · log ' + escapeHtml(reportAnchor.remote_receipt.log_index ?? 'n/a') + renderReceiptTrustSuffix(reportAnchor.remote_receipt) + '</div>'
    : '';
  const reportReceiptVerificationLine = report
    ? '<div class="muted">receipt verified registry/report ' + escapeHtml(report.coverage?.registry_anchor_receipt_verified_count ?? 0) + '/' + escapeHtml(report.coverage?.report_anchor_receipt_verified_count ?? 0) + ' · trusted ' + escapeHtml(report.coverage?.registry_anchor_receipt_trusted_count ?? 0) + '/' + escapeHtml(report.coverage?.report_anchor_receipt_trusted_count ?? 0) + ' · untrusted ' + escapeHtml((report.coverage?.registry_anchor_receipt_untrusted_count ?? 0) + (report.coverage?.report_anchor_receipt_untrusted_count ?? 0)) + ' · failed ' + escapeHtml((report.coverage?.registry_anchor_receipt_failed_count ?? 0) + (report.coverage?.report_anchor_receipt_failed_count ?? 0)) + '</div>'
    : '';
  const reportCard = report
    ? '<article class="item-card detail-link" tabindex="0"' + reportAttrs + '><div class="item-head"><div><div class="item-title">Governance Audit Report</div><div class="muted">' + escapeHtml(report.report_id) + ' · ' + escapeHtml(report.report_hash?.slice(0, 16) ?? '') + '</div></div><span class="badge ' + className(report.status) + '">' + escapeHtml(report.status ?? 'unknown') + '</span></div><div class="muted">findings ' + escapeHtml(report.finding_count ?? 0) + ' · runs ' + escapeHtml(report.scope?.run_count ?? 0) + ' · evidence ' + escapeHtml(report.coverage?.evidence_count ?? 0) + ' · trace ' + escapeHtml(report.coverage?.trace_count ?? 0) + ' · context drift failures ' + escapeHtml(report.coverage?.context_drift_failure_count ?? 0) + '</div><div class="muted">context governance approved ' + escapeHtml(report.coverage?.context_governance_approved_count ?? 0) + ' · rejected ' + escapeHtml(report.coverage?.context_governance_rejected_count ?? 0) + ' · unreviewed ' + escapeHtml(report.coverage?.unreviewed_promoted_context_count ?? 0) + '</div>' + reportReceiptVerificationLine + reportAnchorLine + reportAnchorReceiptLine + '<div class="muted">' + escapeHtml(report.report_path ?? '') + '</div></article>'
    : '<article class="item-card"><div class="item-head"><div><div class="item-title">Governance Audit Report</div><div class="muted">尚未生成可持久化报告</div></div><span class="badge unknown">none</span></div></article>';
  const reportCoverage = report?.coverage ?? {};
  const cloudConfigFindings = (report?.findings ?? []).filter((finding) => String(finding.subject ?? '').startsWith('cloud_config.'));
  const cloudConfigFindingItems = cloudConfigFindings.slice(0, 6).map((finding) => {
    const findingAttrs = report?.report_id && finding.finding_id
      ? ' detail-link" tabindex="0" data-audit-report-id="' + escapeHtml(report.report_id) + '" data-audit-finding-id="' + escapeHtml(finding.finding_id)
      : '';
    return '<div class="stage-node' + findingAttrs + '"><div class="item-head"><strong>' + escapeHtml(finding.reason ?? 'cloud_config_schema_invalid') + '</strong><span class="badge ' + className(finding.severity) + '">' + escapeHtml(finding.severity ?? 'unknown') + '</span></div><div class="muted">' + escapeHtml(finding.subject ?? 'cloud_config.unknown') + '</div><div class="muted">' + escapeHtml(finding.detail ?? finding.finding_id ?? '') + '</div></div>';
  }).join('');
  const cloudConfigStatus = (reportCoverage.cloud_config_invalid_count ?? 0) > 0 || (report?.status === 'fail' && cloudConfigFindings.length > 0) ? 'fail' : 'pass';
  const cloudConfigCard = '<article class="item-card"><div class="item-head"><div><div class="item-title">Cloud Config Governance</div><div class="muted">ProjectProfile / HarnessSpec / InstanceConfig / RunRequest</div></div><span class="badge ' + className(cloudConfigStatus) + '">' + escapeHtml(reportCoverage.cloud_config_invalid_count ?? 0) + '</span></div><div class="muted">configs ' + escapeHtml(reportCoverage.cloud_config_count ?? 0) + ' - valid ' + escapeHtml(reportCoverage.cloud_config_valid_count ?? 0) + ' - invalid ' + escapeHtml(reportCoverage.cloud_config_invalid_count ?? 0) + ' - defaults ' + escapeHtml(reportCoverage.cloud_config_default_count ?? 0) + ' - drafts ' + escapeHtml(reportCoverage.cloud_config_draft_count ?? 0) + ' - events ' + escapeHtml(reportCoverage.cloud_config_event_count ?? 0) + '</div><div class="muted">default policy sets ' + escapeHtml(reportCoverage.project_profile_default_policy_set_count ?? 0) + ' - resolved ' + escapeHtml(reportCoverage.project_profile_default_policy_set_resolved_count ?? 0) + ' - unresolved ' + escapeHtml(reportCoverage.project_profile_default_policy_set_unresolved_count ?? 0) + '</div><div class="stage-list">' + (cloudConfigFindingItems || '<div class="empty">No Cloud Config findings</div>') + '</div></article>';
  const lifecycleRecoveries = report?.lifecycle_recoveries ?? {};
  const lifecycleRecoveryItems = (lifecycleRecoveries.records ?? []).slice(0, 6).map((record) => {
    const phases = (record.phases ?? []).map((phase) => phase.phase_id + ':' + phase.status).join(', ');
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(record.lifecycle_id) + '</strong><span class="badge ' + className(record.status) + '">' + escapeHtml(record.status ?? 'unknown') + '</span></div><div class="muted">run ' + escapeHtml(record.run_id ?? 'none') + ' - latest recovery ' + escapeHtml(record.latest_recovery_status ?? 'none') + '</div><div class="muted">actions ' + escapeHtml((record.recommended_actions ?? []).join(', ') || 'none') + '</div><div class="muted">' + escapeHtml(phases || 'no phases') + '</div></div>';
  }).join('');
  const lifecycleRecoveryStatus = (reportCoverage.lifecycle_recovery_needs_recovery_count ?? 0) > 0 || (reportCoverage.lifecycle_recovery_failed_phase_count ?? 0) > 0
    ? 'fail'
    : (reportCoverage.lifecycle_recovery_waiting_phase_count ?? 0) > 0
      ? 'warn'
      : 'pass';
  const lifecycleRecoveryCard = '<article class="item-card"><div class="item-head"><div><div class="item-title">Lifecycle Recovery Governance</div><div class="muted">phase coverage / recovery execution / recommended actions</div></div><span class="badge ' + className(lifecycleRecoveryStatus) + '">' + escapeHtml(reportCoverage.lifecycle_recovery_needs_recovery_count ?? 0) + '</span></div><div class="muted">lifecycles ' + escapeHtml(reportCoverage.lifecycle_recovery_count ?? 0) + ' - phases ' + escapeHtml(reportCoverage.lifecycle_recovery_phase_count ?? 0) + ' - completed ' + escapeHtml(reportCoverage.lifecycle_recovery_completed_count ?? 0) + ' - in progress ' + escapeHtml(reportCoverage.lifecycle_recovery_in_progress_count ?? 0) + '</div><div class="muted">failed phases ' + escapeHtml(reportCoverage.lifecycle_recovery_failed_phase_count ?? 0) + ' - waiting phases ' + escapeHtml(reportCoverage.lifecycle_recovery_waiting_phase_count ?? 0) + ' - latest executions ' + escapeHtml(reportCoverage.lifecycle_recovery_latest_execution_count ?? 0) + ' - recommended actions ' + escapeHtml(reportCoverage.lifecycle_recovery_recommended_action_count ?? 0) + '</div><div class="stage-list">' + (lifecycleRecoveryItems || '<div class="empty">No Lifecycle Recovery governance</div>') + '</div></article>';
  const taskSchedulerReport = report?.task_scheduler ?? {};
  const taskRuntimeRuns = report?.task_runtime_runs ?? [];
  const taskFindings = (report?.findings ?? []).filter((finding) =>
    String(finding.subject ?? '').startsWith('task_') || String(finding.reason ?? '').startsWith('task_')
  );
  const taskFindingItems = taskFindings.slice(0, 6).map((finding) => {
    const findingAttrs = report?.report_id && finding.finding_id
      ? ' detail-link" tabindex="0" data-audit-report-id="' + escapeHtml(report.report_id) + '" data-audit-finding-id="' + escapeHtml(finding.finding_id)
      : '';
    return '<div class="stage-node' + findingAttrs + '"><div class="item-head"><strong>' + escapeHtml(finding.reason ?? 'task_runtime_finding') + '</strong><span class="badge ' + className(finding.severity) + '">' + escapeHtml(finding.severity ?? 'unknown') + '</span></div><div class="muted">' + escapeHtml(finding.run_id ?? finding.subject ?? 'task scheduler') + '</div><div class="muted">' + escapeHtml(finding.detail ?? finding.finding_id ?? '') + '</div></div>';
  }).join('');
  const taskRuntimeItems = taskRuntimeRuns.filter((run) => run.task_runtime).slice(0, 6).map((run) => {
    const taskRuntime = run.task_runtime ?? {};
    return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(run.run_id) + '</strong><span class="badge ' + className(run.status) + '">' + escapeHtml(run.status ?? 'unknown') + '</span></div><div class="muted">queue ' + escapeHtml(taskRuntime.pending_count ?? 0) + '/' + escapeHtml(taskRuntime.queue_count ?? 0) + ' · failed ' + escapeHtml(taskRuntime.failed_count ?? 0) + ' · stale ' + escapeHtml(taskRuntime.stale_failed_count ?? 0) + '</div><div class="muted">leases ' + escapeHtml(taskRuntime.active_lease_count ?? 0) + '/' + escapeHtml(taskRuntime.lease_count ?? 0) + ' · conflicts ' + escapeHtml(taskRuntime.lease_conflict_count ?? 0) + ' · expired ' + escapeHtml(taskRuntime.expired_lease_count ?? 0) + ' · skipped ' + escapeHtml(taskRuntime.duplicate_skip_count ?? 0) + '</div></div>';
  }).join('');
  const taskSchedulerStatus = (reportCoverage.task_scheduler_daemon_failed_count ?? 0) > 0 || (reportCoverage.task_scheduler_stale_failed_job_count ?? 0) > 0
    ? 'fail'
    : (reportCoverage.task_lease_conflict_count ?? 0) > 0 || (reportCoverage.task_lease_expired_count ?? 0) > 0 || (reportCoverage.task_duplicate_skip_count ?? 0) > 0
      ? 'warn'
      : 'pass';
  const taskSchedulerCard = '<article class="item-card"><div class="item-head"><div><div class="item-title">Task Scheduler Governance</div><div class="muted">queue / lease / daemon / worker failure coverage</div></div><span class="badge ' + className(taskSchedulerStatus) + '">' + escapeHtml(reportCoverage.task_scheduler_stale_failed_job_count ?? 0) + '</span></div><div class="muted">ticks ' + escapeHtml(reportCoverage.task_scheduler_tick_count ?? 0) + ' - events ' + escapeHtml(reportCoverage.task_scheduler_event_count ?? 0) + ' - daemon ' + escapeHtml(reportCoverage.task_scheduler_daemon_status ?? taskSchedulerReport.daemon?.status ?? 'none') + ' - daemon failed ' + escapeHtml(reportCoverage.task_scheduler_daemon_failed_count ?? 0) + '</div><div class="muted">jobs ' + escapeHtml(reportCoverage.task_queue_job_count ?? 0) + ' - failed ' + escapeHtml(reportCoverage.task_queue_failed_count ?? 0) + ' - stale failed ' + escapeHtml(reportCoverage.task_scheduler_stale_failed_job_count ?? 0) + ' - auto enqueue ' + escapeHtml(reportCoverage.task_scheduler_latest_auto_enqueued_job_count ?? 0) + '</div><div class="muted">leases ' + escapeHtml(reportCoverage.task_lease_count ?? 0) + ' - active ' + escapeHtml(reportCoverage.task_lease_active_count ?? 0) + ' - conflicts ' + escapeHtml(reportCoverage.task_lease_conflict_count ?? 0) + ' - expired ' + escapeHtml(reportCoverage.task_lease_expired_count ?? 0) + ' - skipped duplicates ' + escapeHtml(reportCoverage.task_duplicate_skip_count ?? 0) + '</div><div class="stage-list">' + (taskFindingItems || taskRuntimeItems || '<div class="empty">No Task Scheduler governance findings</div>') + '</div></article>';
  const formalizedGovernanceCard = '<article class="item-card"><div class="item-head"><div><div class="item-title">Formalized Evolution Governance</div><div class="muted">rules / policies / templates applied from Evolution</div></div><span class="badge published">' + escapeHtml(coverage.formalized_evolution_governance_count ?? 0) + '</span></div><div class="muted">rules ' + escapeHtml(coverage.formalized_evolution_rule_count ?? 0) + ' - policies ' + escapeHtml(coverage.formalized_evolution_policy_count ?? 0) + ' - templates ' + escapeHtml(coverage.formalized_evolution_template_count ?? 0) + ' - policy rules ' + escapeHtml(coverage.formalized_evolution_policy_rule_count ?? 0) + ' - malformed ' + escapeHtml(coverage.formalized_evolution_malformed_count ?? 0) + '</div><div class="stage-list">' + (formalizedGovernanceItems || '<div class="empty">No formalized Evolution governance</div>') + '</div></article>';
  target.innerHTML =
    reportCard +
    cloudConfigCard +
    lifecycleRecoveryCard +
    taskSchedulerCard +
    formalizedGovernanceCard +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Receipt Online Verification</div><div class="muted">' + escapeHtml(receiptVerifications.event_log?.path ?? '') + '</div></div><span class="badge ' + className(receiptVerifications.event_log?.status) + '">' + escapeHtml(receiptVerifications.event_log?.status ?? 'unknown') + '</span></div><div class="muted">verifications ' + escapeHtml(receiptVerifications.verification_count ?? 0) + ' · verified ' + escapeHtml(receiptVerifications.verified_count ?? 0) + ' · failed ' + escapeHtml(receiptVerifications.failed_count ?? 0) + ' · inclusion ' + escapeHtml(receiptVerifications.inclusion_verified_count ?? 0) + '/' + escapeHtml(receiptVerifications.inclusion_failed_count ?? 0) + '</div><div class="stage-list">' + (receiptVerificationItems || '<div class="empty">暂无 Receipt online verification</div>') + '</div><form id="receipt-online-verification-form" class="form-grid compact"><label>Anchor Kind<input name="anchor_kind" value="registry_audit_log" autocomplete="off"></label><label>Anchor ID<input name="anchor_id" value="latest" autocomplete="off"></label><label class="full">Provider URL<input name="provider_url" autocomplete="off" required></label><button class="secondary-button" type="submit">在线重验 Receipt</button><p id="receipt-online-verification-status" class="muted full" role="status"></p></form></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Registry Ledger</div><div class="muted">' + escapeHtml(ledger.path ?? '') + '</div></div><span class="badge ' + className(ledger.status) + '">' + escapeHtml(ledger.status ?? 'unknown') + '</span></div><div class="muted">事件 ' + escapeHtml(coverage.registry_event_count ?? 0) + ' · 已锚定 ' + escapeHtml(coverage.anchored_event_count ?? 0) + ' · 锚点 ' + escapeHtml(coverage.anchor_count ?? 0) + '</div><div class="muted">' + anchorLine + '</div>' + latestAnchorReceiptLine + '</article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Package Audit Events</div><div class="muted">install / promote / policy graph</div></div><span class="badge event">' + escapeHtml((audit.package_events ?? []).length) + '</span></div>' + (packageEvents || '<div class="empty">暂无 Package 审计事件</div>') + '</article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Policy Snapshots</div><div class="muted">Package policy bundle 与依赖图策略</div></div><span class="badge published">' + escapeHtml(coverage.package_policy_count ?? 0) + '</span></div><div>' + (policies || '<span class="badge unknown">无策略快照</span>') + '</div></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Hook Gateway</div><div class="muted">host hook normalization / policy / evidence</div></div><span class="badge event">' + escapeHtml(coverage.hook_gateway_record_count ?? 0) + '</span></div><div class="muted">blocked ' + escapeHtml(coverage.hook_gateway_blocked_count ?? 0) + ' · observed ' + escapeHtml((coverage.hook_gateway_record_count ?? 0) - (coverage.hook_gateway_blocked_count ?? 0)) + '</div></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Instance / Run Scope</div><div class="muted">冻结边界与运行事实关联</div></div><span class="badge published">' + escapeHtml(coverage.instance_scope_count ?? 0) + '</span></div>' + (instances || '<div class="empty">暂无 Instance 范围</div>') + '</article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Instance Policy Violations</div><div class="muted">运行时边界拒绝与 violation evidence</div></div><span class="badge blocked">' + escapeHtml(coverage.policy_violation_count ?? 0) + '</span></div>' + (violations || '<div class="empty">暂无 Instance policy violation</div>') + '</article>';
}

function renderProviderManagement(audit) {
  const target = document.getElementById('provider-management');
  if (!target) {
    return;
  }
  if (!audit) {
    target.innerHTML = '<div class="empty">暂无 Provider 治理事实</div>';
    return;
  }
  const providers = audit.anchor_providers ?? {};
  const pinPolicies = audit.provider_jwks_pin_policies ?? {};
  const refreshes = audit.provider_key_refreshes ?? {};
  const recoveries = audit.provider_key_refresh_recoveries ?? {};
  const statuses = audit.provider_key_statuses ?? {};
  const x509Verifications = audit.provider_x509_verifications ?? {};
  const providerItems = (providers.providers ?? []).map((provider) => {
    const algorithms = (provider.algorithms ?? []).join(', ') || 'none';
    const keys = (provider.keys ?? []).map(renderProviderKeyLine).join('');
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(provider.provider_id ?? 'unknown-provider') + '</div><div class="muted">' + escapeHtml(provider.endpoint_origin ?? 'no endpoint') + ' · signer ' + escapeHtml(provider.signer ?? 'unknown') + '</div></div><span class="badge ' + className(provider.status) + '">' + escapeHtml(provider.status ?? 'unknown') + '</span></div><div class="muted">algorithm ' + escapeHtml(algorithms) + ' · active key ' + escapeHtml(provider.key_id ?? 'none') + ' · keys ' + escapeHtml(provider.key_count ?? 0) + ' · remote JWKS ' + escapeHtml(provider.remote_jwks_key_count ?? 0) + ' · stale ' + escapeHtml(provider.stale_key_count ?? 0) + '</div><div class="stage-list">' + (keys || '<div class="empty">暂无 Provider key</div>') + '</div></article>';
  }).join('');
  const pinRuleItems = (pinPolicies.rules ?? []).slice(-8).map(renderProviderPinPolicyRuleLine).join('');
  const pinChangeItems = (pinPolicies.changes ?? []).slice(-6).map(renderProviderPinPolicyChangeLine).join('');
  const failureItems = (refreshes.failures ?? []).slice(-5).map(renderProviderRefreshLine).join('');
  const recentRefreshItems = (refreshes.refreshes ?? []).slice(-6).map(renderProviderRefreshLine).join('');
  const recoveryItems = (recoveries.recoveries ?? []).slice(-6).map(renderProviderRefreshRecoveryLine).join('');
  const x509Items = (x509Verifications.verifications ?? []).slice(-6).map(renderProviderX509VerificationLine).join('');
  const latestPlan = recoveries.latest_plan;
  const latestPlanLine = latestPlan
    ? '<div class="muted">latest plan ' + escapeHtml(latestPlan.plan_id ?? 'unknown') + ' · ' + escapeHtml(latestPlan.status ?? 'unknown') + ' · actions ' + escapeHtml(latestPlan.action_count ?? 0) + ' · auto ' + escapeHtml(latestPlan.executable_action_count ?? 0) + ' · manual ' + escapeHtml(latestPlan.manual_action_count ?? 0) + '</div><div class="muted">' + escapeHtml(latestPlan.plan_path ?? '') + '</div>'
    : '<div class="empty">暂无 Provider refresh recovery plan</div>';
  const recentStatusItems = (statuses.changes ?? []).slice(-6).map(renderProviderStatusLine).join('');
  target.innerHTML =
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider Trust Summary</div><div class="muted">' + escapeHtml(providers.path ?? '') + '</div></div><span class="badge published">' + escapeHtml(providers.provider_count ?? 0) + '</span></div><div class="muted">trusted providers ' + escapeHtml(providers.trusted_provider_count ?? 0) + ' · keys ' + escapeHtml(providers.key_count ?? 0) + ' · trusted keys ' + escapeHtml(providers.trusted_key_count ?? 0) + ' · remote JWKS keys ' + escapeHtml(providers.remote_jwks_key_count ?? 0) + ' · X.509 keys ' + escapeHtml(providers.x509_key_count ?? 0) + ' · stale keys ' + escapeHtml(providers.stale_key_count ?? 0) + '</div><div class="muted">updated ' + escapeHtml(providers.updated_at ?? 'none') + ' · by ' + escapeHtml(providers.updated_by ?? 'unknown') + '</div></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider Pin Policy</div><div class="muted">' + escapeHtml(pinPolicies.policy_path ?? '') + '</div></div><span class="badge ' + className(pinPolicies.event_log?.status) + '">' + escapeHtml(pinPolicies.event_log?.status ?? 'unknown') + '</span></div><div class="muted">rules ' + escapeHtml(pinPolicies.rule_count ?? 0) + ' · active ' + escapeHtml(pinPolicies.active_rule_count ?? 0) + ' · disabled ' + escapeHtml(pinPolicies.disabled_rule_count ?? 0) + ' · changes ' + escapeHtml(pinPolicies.event_log?.event_count ?? 0) + ' · chain failures ' + escapeHtml(pinPolicies.event_log?.failure_count ?? 0) + '</div><div class="stage-list">' + (pinRuleItems || '<div class="empty">暂无 Provider pin policy rule</div>') + '</div>' + (pinChangeItems ? '<div class="muted">最近规则变更</div><div class="stage-list">' + pinChangeItems + '</div>' : '') + '<form id="provider-pin-policy-form" class="form-grid compact"><label>Provider ID<input name="provider_id" autocomplete="off" required></label><label>Key ID<input name="key_id" autocomplete="off" required></label><label>Endpoint Origin<input name="endpoint_origin" autocomplete="off"></label><label>Status<input name="status" value="active" autocomplete="off"></label><label class="full">Pin Hash<input name="public_key_pin_hash" autocomplete="off" required></label><label class="full">Reason<input name="reason" autocomplete="off"></label><button class="secondary-button" type="submit">保存 Pin Policy</button><p id="provider-pin-policy-status" class="muted full" role="status"></p></form></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider Key Refresh</div><div class="muted">' + escapeHtml(refreshes.event_log?.path ?? '') + '</div></div><span class="badge ' + className(refreshes.event_log?.status) + '">' + escapeHtml(refreshes.event_log?.status ?? 'unknown') + '</span></div><div class="muted">refreshes ' + escapeHtml(refreshes.refresh_count ?? 0) + ' · success ' + escapeHtml(refreshes.refreshed_count ?? 0) + ' · failed ' + escapeHtml(refreshes.failed_count ?? 0) + ' · chain failures ' + escapeHtml(refreshes.event_log?.failure_count ?? 0) + '</div>' + (failureItems ? '<div class="muted">失败记录</div><div class="stage-list">' + failureItems + '</div>' : '') + (recentRefreshItems ? '<div class="muted">最近刷新</div><div class="stage-list">' + recentRefreshItems + '</div>' : '<div class="empty">暂无 Provider key refresh</div>') + '</article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider Refresh Recovery</div><div class="muted">' + escapeHtml(recoveries.event_log?.path ?? '') + '</div></div><span class="badge ' + className(recoveries.event_log?.status) + '">' + escapeHtml(recoveries.event_log?.status ?? 'unknown') + '</span></div><div class="muted">plans ' + escapeHtml(recoveries.recovery_count ?? 0) + ' · planned ' + escapeHtml(recoveries.planned_count ?? 0) + ' · executed ' + escapeHtml(recoveries.executed_count ?? 0) + ' · waiting ' + escapeHtml(recoveries.waiting_for_human_count ?? 0) + ' · partial ' + escapeHtml(recoveries.execution_partial_count ?? 0) + ' · chain failures ' + escapeHtml(recoveries.event_log?.failure_count ?? 0) + '</div>' + latestPlanLine + '<div class="stage-list">' + (recoveryItems || '') + '</div><form id="provider-refresh-recovery-form" class="form-grid compact"><label>Provider ID<input name="provider_id" autocomplete="off"></label><label>Key ID<input name="key_id" autocomplete="off"></label><label class="full">JWKS URL<input name="public_key_jwks_url" autocomplete="off"></label><label class="full checkbox-row"><input name="execute" type="checkbox"> 执行自动恢复动作</label><button class="secondary-button" type="submit">生成恢复计划</button><p id="provider-refresh-recovery-status" class="muted full" role="status"></p></form></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider X.509 Verification</div><div class="muted">' + escapeHtml(x509Verifications.event_log?.path ?? '') + '</div></div><span class="badge ' + className(x509Verifications.event_log?.status) + '">' + escapeHtml(x509Verifications.event_log?.status ?? 'unknown') + '</span></div><div class="muted">verifications ' + escapeHtml(x509Verifications.verification_count ?? 0) + ' · verified ' + escapeHtml(x509Verifications.verified_count ?? 0) + ' · failed ' + escapeHtml(x509Verifications.failed_count ?? 0) + ' · chain failures ' + escapeHtml(x509Verifications.event_log?.failure_count ?? 0) + '</div><div class="stage-list">' + (x509Items || '<div class="empty">暂无 Provider X.509 verification</div>') + '</div></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider Key Status</div><div class="muted">' + escapeHtml(statuses.event_log?.path ?? '') + '</div></div><span class="badge ' + className(statuses.event_log?.status) + '">' + escapeHtml(statuses.event_log?.status ?? 'unknown') + '</span></div><div class="muted">changes ' + escapeHtml(statuses.status_change_count ?? 0) + ' · trusted ' + escapeHtml(statuses.trusted_count ?? 0) + ' · revoked ' + escapeHtml(statuses.revoked_count ?? 0) + ' · suspended ' + escapeHtml(statuses.suspended_count ?? 0) + ' · untrusted ' + escapeHtml(statuses.untrusted_count ?? 0) + ' · disabled ' + escapeHtml(statuses.disabled_count ?? 0) + ' · chain failures ' + escapeHtml(statuses.event_log?.failure_count ?? 0) + '</div>' + (recentStatusItems ? '<div class="muted">最近状态变更</div><div class="stage-list">' + recentStatusItems + '</div>' : '<div class="empty">暂无 Provider key status</div>') + '</article>' +
    (providerItems || '<article class="item-card"><div class="item-head"><div><div class="item-title">Provider Trust</div><div class="muted">暂无可信 Provider</div></div><span class="badge unknown">none</span></div></article>');
}

function renderProviderKeyLine(key) {
  const source = key.public_key_source ?? {};
  const pinPolicy = source.pin_policy_ref ?? {};
  const sourceParts = [
    source.kind,
    source.selected_kid ? 'kid ' + source.selected_kid : null,
    source.endpoint_origin,
    source.endpoint_path,
    source.pin_hash ? 'pin ' + shortHash(source.pin_hash) : null,
    pinPolicy.rule_hash ? 'policy ' + shortHash(pinPolicy.rule_hash) : null,
    source.kind === 'x509_certificate_chain' ? 'x509 ' + (source.verification?.status ?? 'unknown') : null,
    source.certificate_chain_hash ? 'chain ' + shortHash(source.certificate_chain_hash) : null,
    source.leaf_fingerprint_sha256 ? 'leaf ' + shortHash(source.leaf_fingerprint_sha256) : null,
    source.valid_until ? 'cert until ' + source.valid_until : null,
    source.stale_after ? 'stale after ' + source.stale_after : null
  ].filter(Boolean).join(' · ') || 'no source';
  return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(key.key_id ?? 'default-key') + '</strong><span class="badge ' + className(key.status) + '">' + escapeHtml(key.status ?? 'unknown') + '</span></div><div class="muted">algorithm ' + escapeHtml(key.algorithm ?? 'provider-default') + ' · hash ' + escapeHtml(shortHash(key.public_key_hash)) + '</div><div class="muted">' + escapeHtml(sourceParts) + '</div></div>';
}

function renderProviderPinPolicyRuleLine(rule) {
  return '<div class="stage-node"><div class="item-head"><strong>' + escapeHtml(rule.provider_id ?? 'unknown') + ' · ' + escapeHtml(rule.key_id ?? 'none') + '</strong><span class="badge ' + className(rule.status) + '">' + escapeHtml(rule.status ?? 'unknown') + '</span></div><div class="muted">endpoint ' + escapeHtml(rule.endpoint_origin ?? 'any') + ' · pin ' + escapeHtml(shortHash(rule.pin_hash)) + ' · rule ' + escapeHtml(shortHash(rule.rule_hash)) + '</div><div class="muted">' + escapeHtml(rule.reason ?? '') + '</div></div>';
}

function renderProviderPinPolicyChangeLine(change) {
  return '<div class="stage-node"><div class="item-head"><strong>seq ' + escapeHtml(change.seq ?? 'n/a') + ' · ' + escapeHtml(change.rule_id ?? 'unknown-rule') + '</strong><span class="badge ' + className(change.status) + '">' + escapeHtml(change.status ?? 'unknown') + '</span></div><div class="muted">' + escapeHtml(change.provider_id ?? 'unknown') + ' · key ' + escapeHtml(change.key_id ?? 'none') + ' · pin ' + escapeHtml(shortHash(change.pin_hash)) + ' · rule ' + escapeHtml(shortHash(change.rule_hash)) + '</div></div>';
}

function renderProviderRefreshLine(refresh) {
  const source = refresh.public_key_source ?? {};
  const pinPolicy = source.pin_policy_ref ?? {};
  const sourceParts = [
    source.kind,
    source.selected_kid ? 'kid ' + source.selected_kid : null,
    source.endpoint_origin,
    source.endpoint_path,
    source.pin_hash ? 'pin ' + shortHash(source.pin_hash) : null,
    pinPolicy.rule_hash ? 'policy ' + shortHash(pinPolicy.rule_hash) : null
  ].filter(Boolean).join(' · ') || 'no source';
  const reason = refresh.reason ? ' · ' + refresh.reason : '';
  return '<div class="stage-node"><div class="item-head"><strong>seq ' + escapeHtml(refresh.seq ?? 'n/a') + ' · ' + escapeHtml(refresh.provider_id ?? 'unknown') + '</strong><span class="badge ' + className(refresh.status) + '">' + escapeHtml(refresh.status ?? 'unknown') + '</span></div><div class="muted">key ' + escapeHtml(refresh.key_id ?? 'none') + reason + ' · hash ' + escapeHtml(shortHash(refresh.public_key_hash)) + '</div><div class="muted">' + escapeHtml(sourceParts) + '</div></div>';
}

function renderProviderRefreshRecoveryLine(recovery) {
  return '<div class="stage-node"><div class="item-head"><strong>seq ' + escapeHtml(recovery.seq ?? 'n/a') + ' · ' + escapeHtml(recovery.plan_id ?? 'unknown-plan') + '</strong><span class="badge ' + className(recovery.status) + '">' + escapeHtml(recovery.status ?? 'unknown') + '</span></div><div class="muted">actions ' + escapeHtml(recovery.action_count ?? 0) + ' · auto ' + escapeHtml(recovery.executable_action_count ?? 0) + ' · unresolved ' + escapeHtml(recovery.unresolved_failure_count ?? 0) + ' · executed ' + escapeHtml(recovery.executed_action_count ?? 0) + '</div><div class="muted">' + escapeHtml(recovery.detail ?? '') + '</div></div>';
}

function renderProviderX509VerificationLine(verification) {
  return '<div class="stage-node"><div class="item-head"><strong>seq ' + escapeHtml(verification.seq ?? 'n/a') + ' · ' + escapeHtml(verification.provider_id ?? 'unknown') + '</strong><span class="badge ' + className(verification.status) + '">' + escapeHtml(verification.status ?? 'unknown') + '</span></div><div class="muted">key ' + escapeHtml(verification.key_id ?? 'none') + ' · chain ' + escapeHtml(shortHash(verification.certificate_chain_hash)) + ' · leaf ' + escapeHtml(shortHash(verification.leaf_fingerprint_sha256)) + ' · root ' + escapeHtml(shortHash(verification.root_fingerprint_sha256)) + '</div><div class="muted">valid ' + escapeHtml(verification.valid_from ?? 'unknown') + ' -> ' + escapeHtml(verification.valid_until ?? 'unknown') + ' · public key ' + escapeHtml(shortHash(verification.public_key_hash)) + '</div></div>';
}

function renderReceiptOnlineVerificationLine(verification) {
  const endpoint = verification.endpoint ?? {};
  const proof = verification.inclusion_proof ?? {};
  return '<div class="stage-node"><div class="item-head"><strong>seq ' + escapeHtml(verification.seq ?? 'n/a') + ' · ' + escapeHtml(verification.anchor_kind ?? 'anchor') + '</strong><span class="badge ' + className(verification.status) + '">' + escapeHtml(verification.status ?? 'unknown') + '</span></div><div class="muted">anchor ' + escapeHtml(verification.anchor_id ?? 'unknown') + ' · receipt ' + escapeHtml(verification.receipt_id ?? 'unknown') + ' · inclusion ' + escapeHtml(proof.status ?? 'unknown') + '</div><div class="muted">' + escapeHtml(endpoint.endpoint_origin ?? 'no endpoint') + escapeHtml(endpoint.endpoint_path ? ' · ' + endpoint.endpoint_path : '') + ' · endpoint ' + escapeHtml(shortHash(endpoint.endpoint_hash)) + ' · root ' + escapeHtml(shortHash(proof.root_hash)) + '</div></div>';
}

function renderProviderStatusLine(change) {
  const reason = change.reason ? ' · ' + change.reason : '';
  return '<div class="stage-node"><div class="item-head"><strong>seq ' + escapeHtml(change.seq ?? 'n/a') + ' · ' + escapeHtml(change.provider_id ?? 'unknown') + '</strong><span class="badge ' + className(change.status) + '">' + escapeHtml(change.status ?? 'unknown') + '</span></div><div class="muted">key ' + escapeHtml(change.key_id ?? 'none') + ' · previous ' + escapeHtml(change.previous_status ?? 'unknown') + ' · active ' + escapeHtml(change.active_key_id ?? 'none') + reason + '</div><div class="muted">hash ' + escapeHtml(shortHash(change.public_key_hash)) + ' · ' + escapeHtml(change.timestamp ?? '') + '</div></div>';
}

async function loadAuditReportDetail(reportId, findingIndex = null, findingId = null) {
  const target = document.getElementById('audit-report-detail');
  target.innerHTML = '<div class="empty">正在加载审计报告详情</div>';
  const query = new URLSearchParams({ report_id: reportId || 'latest' });
  if (findingId) {
    query.set('finding_id', findingId);
  }
  if (findingIndex !== null && findingIndex !== undefined && findingIndex !== '') {
    query.set('finding_index', findingIndex);
  }
  const response = await fetch('/api/audit/report/detail?' + query.toString());
  const detail = await response.json();
  if (!response.ok) {
    target.innerHTML = '<div class="empty">' + escapeHtml(detail.error ?? '审计报告详情加载失败') + '</div>';
    return;
  }
  renderAuditReportDetail(detail);
}

function renderAuditReportDetail(detail) {
  const target = document.getElementById('audit-report-detail');
  const report = detail.report ?? {};
  const coverage = report.coverage ?? {};
  const reportAnchor = report.latest_anchor
    ? '<div class="muted">report anchor ' + escapeHtml(report.latest_anchor.anchor_id) + ' · ' + escapeHtml(report.latest_anchor.provider) + ' · ' + escapeHtml(report.latest_anchor.anchor_hash) + '</div>'
    : '<div class="muted">report anchor 未锁定</div>';
  const reportAnchorReceipt = report.latest_anchor?.remote_receipt
    ? '<div class="muted">remote receipt ' + escapeHtml(report.latest_anchor.remote_receipt.receipt_id) + ' · log ' + escapeHtml(report.latest_anchor.remote_receipt.log_index ?? 'n/a') + renderReceiptTrustSuffix(report.latest_anchor.remote_receipt) + ' · ' + escapeHtml(report.latest_anchor.remote_receipt.receipt_hash) + '</div>'
    : '';
  const findings = (detail.findings ?? []).map((finding) => {
    const selected = detail.selected_finding?.index === finding.index ? ' current' : '';
    const run = finding.run_id ? ' · Run ' + escapeHtml(finding.run_id) : ' · Registry';
    return '<div class="stage-node detail-link' + selected + '" tabindex="0" data-audit-report-id="' + escapeHtml(report.report_id) + '" data-audit-finding-index="' + escapeHtml(finding.index) + '" data-audit-finding-id="' + escapeHtml(finding.finding_id ?? '') + '"><div class="item-head"><strong>' + escapeHtml(finding.reason) + '</strong><span class="badge ' + className(finding.severity) + '">' + escapeHtml(finding.severity) + '</span></div><div class="muted">' + escapeHtml(finding.subject) + run + '</div><div class="muted">' + escapeHtml(finding.detail ?? '') + '</div></div>';
  }).join('');
  const selected = detail.selected_finding
    ? '<article class="item-card"><div class="item-head"><div><div class="item-title">Finding #' + escapeHtml(detail.selected_finding.index) + '</div><div class="muted">' + escapeHtml(detail.selected_finding.finding_id ?? '') + ' · ' + escapeHtml(detail.selected_finding.subject) + ' · ' + escapeHtml(detail.selected_finding.reason) + '</div></div><span class="badge ' + className(detail.selected_finding.severity) + '">' + escapeHtml(detail.selected_finding.severity) + '</span></div><div class="muted">' + escapeHtml(detail.selected_finding.detail ?? '') + '</div><div class="muted">refs ' + escapeHtml(JSON.stringify(detail.selected_finding.refs ?? {})) + '</div></article>'
    : '<article class="item-card"><div class="item-head"><div><div class="item-title">Finding Drilldown</div><div class="muted">选择一条 finding 查看关联事实</div></div><span class="badge unknown">ready</span></div></article>';
  const run = detail.related_run ? renderAuditRelatedRun(detail.related_run, detail.related) : '';
  const registry = detail.related_registry
    ? '<article class="item-card"><div class="item-head"><div><div class="item-title">Registry 关联事实</div><div class="muted">' + escapeHtml(detail.related_registry.event_log?.path ?? '') + '</div></div><span class="badge ' + className(detail.related_registry.event_log?.status) + '">' + escapeHtml(detail.related_registry.event_log?.status ?? 'unknown') + '</span></div><div class="muted">events ' + escapeHtml(detail.related_registry.event_log?.event_count ?? 0) + ' · anchors ' + escapeHtml(detail.related_registry.latest_anchor?.anchor_id ?? 'none') + ' · package policies ' + escapeHtml(detail.related_registry.package_policy_count ?? 0) + '</div></article>'
    : '';
  target.innerHTML =
    '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(report.report_id) + '</div><div class="muted">' + escapeHtml(report.report_hash) + '</div></div><span class="badge ' + className(report.status) + '">' + escapeHtml(report.status ?? 'unknown') + '</span></div><div class="muted">生成时间 ' + escapeHtml(report.generated_at ?? '') + ' · actor ' + escapeHtml(report.actor ?? 'unknown') + ' · runs ' + escapeHtml(report.scope?.run_count ?? 0) + '</div><div class="muted">coverage evidence ' + escapeHtml(coverage.evidence_count ?? 0) + ' · trace ' + escapeHtml(coverage.trace_count ?? 0) + ' · recovery ' + escapeHtml(coverage.recovery_plan_count ?? 0) + ' · findings ' + escapeHtml(report.finding_count ?? 0) + '</div><div class="muted">receipt verified registry/report ' + escapeHtml(coverage.registry_anchor_receipt_verified_count ?? 0) + '/' + escapeHtml(coverage.report_anchor_receipt_verified_count ?? 0) + ' · trusted ' + escapeHtml(coverage.registry_anchor_receipt_trusted_count ?? 0) + '/' + escapeHtml(coverage.report_anchor_receipt_trusted_count ?? 0) + ' · untrusted ' + escapeHtml((coverage.registry_anchor_receipt_untrusted_count ?? 0) + (coverage.report_anchor_receipt_untrusted_count ?? 0)) + ' · failed ' + escapeHtml((coverage.registry_anchor_receipt_failed_count ?? 0) + (coverage.report_anchor_receipt_failed_count ?? 0)) + ' · unsupported ' + escapeHtml((coverage.registry_anchor_receipt_unsupported_count ?? 0) + (coverage.report_anchor_receipt_unsupported_count ?? 0)) + '</div>' + reportAnchor + reportAnchorReceipt + '<div class="muted">' + escapeHtml(report.report_path ?? '') + '</div></article>' +
    '<article class="item-card"><div class="item-head"><div><div class="item-title">Finding 列表</div><div class="muted">按 finding 进入关联 Run / Registry 事实</div></div><span class="badge event">' + escapeHtml((detail.findings ?? []).length) + '</span></div><div class="stage-list">' + (findings || '<div class="empty">暂无 finding</div>') + '</div></article>' +
    selected +
    run +
    registry;
}

function renderAuditRelatedRun(run, related = null) {
  const evidence = (run.evidence?.records ?? []).slice(0, 6).map((record) => {
    return '<div class="muted">' + escapeHtml(record.evidence_id) + ' · ' + escapeHtml(record.kind) + ' · ' + escapeHtml(record.validation_status) + '</div>';
  }).join('');
  const context = run.context
    ? '<div class="muted">Context drift ' + escapeHtml(run.context.drift_status ?? 'none') + ' / ' + escapeHtml(run.context.drift_failure_count ?? 0) + ' · governed ' + escapeHtml(run.context.governance_review_count ?? 0) + ' · approved ' + escapeHtml(run.context.governance_approved_count ?? 0) + ' · rejected ' + escapeHtml(run.context.governance_rejected_count ?? 0) + ' · unreviewed ' + escapeHtml((run.context.unreviewed_promoted_contexts ?? []).join(', ') || 'none') + '</div>'
    : '';
  const recovery = run.recovery?.plan
    ? '<div class="muted">Recovery ' + escapeHtml(run.recovery.plan.recovery_id) + ' · approval ' + escapeHtml(run.recovery.plan.required_approval ? 'required' : 'not required') + ' · executions ' + escapeHtml(run.recovery.execution_count ?? 0) + '</div>'
    : '<div class="muted">Recovery none</div>';
  const violations = (run.policy_violations ?? []).slice(0, 6).map((violation) => {
    return '<div class="muted">' + escapeHtml(violation.evidence_id) + ' · ' + escapeHtml(violation.reason ?? 'policy_violation') + ' · ' + escapeHtml(violation.target_path ?? violation.subject ?? '') + '</div>';
  }).join('');
  const relatedEvidence = (related?.evidence ?? []).map((record) => {
    return '<div class="muted">' + escapeHtml(record.evidence_id) + ' · ' + escapeHtml(record.kind) + ' · ' + escapeHtml(record.validation_status) + '</div>';
  }).join('');
  const relatedContext = related?.context
    ? '<div class="muted">关联 Context drift ' + escapeHtml((related.context.drift_failures ?? []).length) + ' · governance ' + escapeHtml((related.context.governance ?? []).length) + ' · unreviewed ' + escapeHtml((related.context.unreviewed_promoted_contexts ?? []).join(', ') || 'none') + '</div>'
    : '';
  const relatedRecovery = related?.recovery
    ? '<div class="muted">关联 Recovery ' + escapeHtml(related.recovery.recovery_id) + ' · ' + escapeHtml(related.recovery.failure_code ?? '') + '</div>'
    : '';
  const relatedViolations = (related?.policy_violations ?? []).map((violation) => {
    return '<div class="muted">' + escapeHtml(violation.evidence_id) + ' · ' + escapeHtml(violation.reason ?? 'policy_violation') + '</div>';
  }).join('');
  const drilldown = related
    ? '<div class="muted">定向关联事实</div>' + relatedContext + relatedRecovery + (relatedEvidence || '') + (relatedViolations || '')
    : '';
  return '<article class="item-card"><div class="item-head"><div><div class="item-title">Run 关联事实：' + escapeHtml(run.run_id) + '</div><div class="muted">' + escapeHtml(run.status) + ' · stage ' + escapeHtml(run.current_stage ?? 'none') + '</div></div><span class="badge ' + className(run.status) + '">' + escapeHtml(run.status) + '</span></div><div class="muted">events ' + escapeHtml(run.event_log?.event_count ?? 0) + ' · evidence ' + escapeHtml(run.evidence?.count ?? 0) + ' · trace ' + escapeHtml(run.traces?.count ?? 0) + ' · approvals ' + escapeHtml(run.approvals?.count ?? 0) + '</div>' + drilldown + context + recovery + '<div>' + (evidence || '<div class="empty">暂无 evidence 摘要</div>') + '</div><div>' + (violations || '<div class="empty">暂无 policy violation</div>') + '</div></article>';
}

function renderContextLifecycle(contexts) {
  const target = document.getElementById('context-lifecycle');
  if (contexts.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Context 生命周期事实</div>';
    return;
  }
  target.innerHTML = contexts.map((group) => {
    const items = (group.items ?? []).map((item) => {
      const lifecycle = (item.lifecycle ?? []).join(', ') || 'none';
      const stages = (item.stage_refs ?? []).join(', ') || 'all';
      const events = ['loaded', 'injected', 'frozen', 'distilled', 'unloaded', 'promoted', 'governed'].map((name) => {
        const event = item.events?.[name];
        return '<span class="badge ' + className(event ? 'published' : 'unknown') + '">' + name + (event ? ' #' + escapeHtml(event.seq) : '') + '</span>';
      }).join(' ');
      const hash = item.context_hash ? item.context_hash.slice(0, 12) : 'none';
      const path = item.path ?? item.source_path ?? 'no source path';
      const reason = item.reason ? ' 路 ' + escapeHtml(item.reason) : '';
      const targetLine = item.target_path ? '<div class="muted">promoted target ' + escapeHtml(item.target_path) + '</div>' : '';
      const summaryLine = item.summary ? '<div class="muted">summary ' + escapeHtml(item.summary.slice(0, 160)) + '</div>' : '';
      const driftLine = item.drift ? '<div class="muted">drift ' + escapeHtml(item.drift.status) + ' 路 failures ' + escapeHtml(item.drift.failure_count ?? 0) + '</div>' : '';
      const governanceLine = item.governance ? '<div class="muted">governance ' + escapeHtml(item.governance.decision) + ' 路 ' + escapeHtml(item.governance.target_kind ?? 'none') + ' 路 reviewer ' + escapeHtml(item.governance.reviewer ?? 'unknown') + '</div><div class="muted">governed target ' + escapeHtml(item.governance.target_path ?? 'none') + '</div>' : '';
      return '<div class="stage-node ' + className(item.status) + '"><div class="item-head"><strong>' + escapeHtml(item.context_id) + '</strong><span class="badge ' + className(item.status) + '">' + escapeHtml(item.status) + '</span></div><div class="muted">' + escapeHtml(item.source) + ' 路 ' + escapeHtml(path) + '</div><div class="muted">lifecycle ' + escapeHtml(lifecycle) + ' 路 stage ' + escapeHtml(stages) + '</div><div class="muted">hash ' + escapeHtml(hash) + reason + '</div>' + summaryLine + targetLine + driftLine + governanceLine + '<div>' + events + '</div></div>';
    }).join('');
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(group.run_id) + '</div><div class="muted">Context items ' + escapeHtml(group.item_count) + ' 路 loaded ' + escapeHtml(group.loaded_count) + ' 路 injected ' + escapeHtml(group.injected_count) + ' 路 frozen ' + escapeHtml(group.frozen_count) + ' 路 distilled ' + escapeHtml(group.distilled_count ?? 0) + ' 路 unloaded ' + escapeHtml(group.unloaded_count ?? 0) + ' 路 promoted ' + escapeHtml(group.promoted_count ?? 0) + ' 路 governed ' + escapeHtml(group.governed_count ?? 0) + ' / approved ' + escapeHtml(group.governance_approved_count ?? 0) + ' / rejected ' + escapeHtml(group.governance_rejected_count ?? 0) + ' 路 drift ' + escapeHtml(group.drift_status ?? 'none') + ' / ' + escapeHtml(group.drift_failure_count ?? 0) + '</div></div><span class="badge published">' + escapeHtml(group.item_count) + '</span></div><div class="stage-list">' + items + '</div></article>';
  }).join('');
}

function attachContextDetailLinks(contexts) {
  const target = document.getElementById('context-lifecycle');
  Array.from(target.querySelectorAll('article.item-card')).forEach((card, groupIndex) => {
    const group = contexts[groupIndex];
    Array.from(card.querySelectorAll('.stage-list > .stage-node')).forEach((node, itemIndex) => {
      const item = group?.items?.[itemIndex];
      if (!group || !item) {
        return;
      }
      node.classList.add('detail-link');
      node.tabIndex = 0;
      node.dataset.runId = group.run_id;
      node.dataset.contextId = item.context_id;
    });
  });
}

async function loadContextDetail(runId, contextId) {
  const target = document.getElementById('context-detail');
  target.innerHTML = '<div class="empty">正在加载 Context 详情</div>';
  const response = await fetch('/api/contexts/detail?run_id=' + encodeURIComponent(runId) + '&context_id=' + encodeURIComponent(contextId));
  const detail = await response.json();
  if (!response.ok) {
    target.innerHTML = '<div class="empty">' + escapeHtml(detail.error ?? 'Context 详情加载失败') + '</div>';
    return;
  }
  renderContextDetail(detail);
}

function renderContextDetail(detail) {
  const target = document.getElementById('context-detail');
  const item = detail.item ?? {};
  const events = (detail.lifecycle_events ?? []).map((event) => {
    return '<div class="muted detail-link" tabindex="0" data-run-id="' + escapeHtml(detail.run_id) + '" data-event-hash="' + escapeHtml(event.event_hash) + '">事件 #' + escapeHtml(event.seq) + ' · ' + escapeHtml(event.type) + ' · ' + escapeHtml(event.event_hash) + '</div>';
  }).join('');
  const evidence = (detail.related_evidence ?? []).map((record) => {
    return '<div class="muted detail-link" tabindex="0" data-run-id="' + escapeHtml(detail.run_id) + '" data-evidence-id="' + escapeHtml(record.evidence_id) + '">Evidence ' + escapeHtml(record.evidence_id) + ' · ' + escapeHtml(record.kind) + ' · ' + escapeHtml(record.subject) + '</div>';
  }).join('');
  const traces = (detail.related_traces ?? []).map((trace) => {
    return '<div class="muted detail-link" tabindex="0" data-run-id="' + escapeHtml(detail.run_id) + '" data-trace-id="' + escapeHtml(trace.trace_id) + '">Trace ' + escapeHtml(trace.trace_id) + ' · ' + escapeHtml(trace.provider) + ' · 记录 ' + escapeHtml(trace.stats?.record_count ?? 0) + '</div>';
  }).join('');
  const findings = (detail.audit_findings ?? []).map((finding) => {
    return '<div class="muted detail-link" tabindex="0" data-audit-report-id="' + escapeHtml(detail.audit_report?.report_id ?? 'latest') + '" data-audit-finding-id="' + escapeHtml(finding.finding_id ?? '') + '">审计 ' + escapeHtml(finding.severity) + ' · ' + escapeHtml(finding.reason) + ' · ' + escapeHtml(finding.finding_id ?? finding.index) + '</div>';
  }).join('');
  const recoveryPlan = detail.related_recovery?.plan
    ? '<div class="muted">Recovery ' + escapeHtml(detail.related_recovery.plan.recovery_id) + ' · ' + escapeHtml(detail.related_recovery.plan.failure_code ?? 'unknown') + ' · 动作 ' + escapeHtml((detail.related_recovery.plan.next_actions ?? []).length) + '</div>'
    : '';
  const recoveryExecutions = (detail.related_recovery?.executions ?? []).map((execution) => {
    const actions = (execution.actions ?? []).map((action) => escapeHtml(action.action) + ':' + escapeHtml(action.status ?? 'unknown')).join(', ');
    return '<div class="muted">Recovery Execution ' + escapeHtml(execution.execution_id) + ' · ' + escapeHtml(execution.status) + ' · ' + actions + '</div>';
  }).join('');
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(detail.context_id) + '</div><div class="muted">' + escapeHtml(detail.run_id) + ' · ' + escapeHtml(item.source ?? 'unknown') + ' · ' + escapeHtml(item.path ?? item.source_path ?? 'no path') + '</div></div><span class="badge ' + className(item.status) + '">' + escapeHtml(item.status ?? 'unknown') + '</span></div><div class="muted">hash ' + escapeHtml(shortHash(item.context_hash)) + ' · stage ' + escapeHtml((item.stage_refs ?? []).join(', ') || 'all') + '</div><div class="muted">summary ' + escapeHtml(item.summary ?? '') + '</div><div class="muted">drift ' + escapeHtml(item.drift?.status ?? 'none') + ' · governance ' + escapeHtml(item.governance?.decision ?? 'none') + '</div><h3>生命周期事件</h3>' + (events || '<div class="empty">暂无生命周期事件</div>') + '<h3>关联 Evidence</h3>' + (evidence || '<div class="empty">暂无关联 Evidence</div>') + '<h3>关联 Trace</h3>' + (traces || '<div class="empty">暂无关联 Trace</div>') + '<h3>关联 Recovery</h3>' + (recoveryPlan + recoveryExecutions || '<div class="empty">暂无关联 Recovery</div>') + '<h3>关联审计</h3>' + (findings || '<div class="empty">暂无关联审计 finding</div>') + '</article>';
}

function renderRuns(runs, scheduler, taskScheduler) {
  const target = document.getElementById('runs');
  if (runs.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Run</div>';
    return;
  }
  const schedulerLine = scheduler?.latest
    ? ' · Auto Scheduler ' + escapeHtml(scheduler.latest.processed_job_count ?? 0) + ' jobs / requeued ' + escapeHtml(scheduler.latest.requeued_job_count ?? 0) + ' / failed stale ' + escapeHtml(scheduler.latest.failed_stale_job_count ?? 0)
    : '';
  const daemonLine = scheduler?.daemon
    ? ' · Daemon ' + escapeHtml(scheduler.daemon.status ?? 'unknown') + ' ticks ' + escapeHtml(scheduler.daemon.tick_count ?? 0) + ' interval ' + escapeHtml(scheduler.daemon.interval_ms ?? 'n/a') + ' max runs ' + escapeHtml(scheduler.daemon.max_runs ?? 'n/a')
    : '';
  const taskSchedulerLine = taskScheduler?.latest
    ? ' · Task Scheduler ' + escapeHtml(taskScheduler.latest.processed_job_count ?? 0) + ' jobs / auto ' + escapeHtml(taskScheduler.latest.auto_enqueued_job_count ?? 0) + ' / failed stale ' + escapeHtml(taskScheduler.latest.failed_stale_job_count ?? 0)
    : '';
  const taskDaemonLine = taskScheduler?.daemon
    ? ' · Task Daemon ' + escapeHtml(taskScheduler.daemon.status ?? 'unknown') + ' ticks ' + escapeHtml(taskScheduler.daemon.tick_count ?? 0)
    : '';
  target.innerHTML = runs.map((run) => {
    const pkg = run.package_ref ? run.package_ref.package_id + '@' + run.package_ref.version : '未知 Package';
    const autoDriver = run.auto_driver
      ? ' · Auto Queue ' + escapeHtml(run.auto_driver.pending_queue_count ?? 0) + '/' + escapeHtml(run.auto_driver.queue_count ?? 0)
      : '';
    const taskRuntime = run.task_runtime
      ? ' · Task Queue ' + escapeHtml(run.task_runtime.pending_count ?? 0) + '/' + escapeHtml(run.task_runtime.queue_count ?? 0) + ' · Task Lease ' + escapeHtml(run.task_runtime.active_lease_count ?? 0) + '/' + escapeHtml(run.task_runtime.lease_count ?? 0) + ' · conflicts ' + escapeHtml(run.task_runtime.lease_conflict_count ?? 0) + ' · expired ' + escapeHtml(run.task_runtime.expired_lease_count ?? 0) + ' · skipped ' + escapeHtml(run.task_runtime.duplicate_skip_count ?? 0)
      : '';
    const cloudSync = run.cloud_sync?.latest
      ? ' · <button class="link-button" type="button" data-cloud-sync-run-id="' + escapeHtml(run.run_id) + '">Cloud Sync ' + escapeHtml(run.cloud_sync.latest.status ?? 'unknown') + '/' + escapeHtml(run.cloud_sync.latest.response_status ?? 'local') + '</button>'
      : '';
    const blockedReason = run.blocked_reason ? '<span class="muted">阻塞：' + escapeHtml(run.blocked_reason) + '</span>' : '';
    const actionStrip = '<span class="run-actions-inline"><button class="secondary-button compact-button" type="button" data-run-action="validate" data-run-id="' + escapeHtml(run.run_id) + '">校验</button><button class="secondary-button compact-button" type="button" data-run-action="recover" data-run-id="' + escapeHtml(run.run_id) + '">恢复计划</button><button class="secondary-button compact-button" type="button" data-run-action="recover-execute" data-run-id="' + escapeHtml(run.run_id) + '">执行恢复</button></span>';
    const missingEvidence = renderRunMissingEvidence(run);
    return '<div class="run-row"><strong>' + escapeHtml(run.run_id) + '</strong><span class="badge ' + className(run.status) + '">' + escapeHtml(run.status) + '</span><span>' + escapeHtml(run.current_stage ?? 'none') + '</span><span class="muted">' + escapeHtml(pkg) + ' · Evidence ' + escapeHtml(run.evidence_count ?? 0) + ' · Hook Gateway ' + escapeHtml(run.hook_gateway?.record_count ?? 0) + '/' + escapeHtml(run.hook_gateway?.blocked_count ?? 0) + autoDriver + taskRuntime + cloudSync + schedulerLine + daemonLine + taskSchedulerLine + taskDaemonLine + '</span>' + blockedReason + actionStrip + missingEvidence + '</div>';
  }).join('');
}

function renderRunMissingEvidence(run) {
  const missing = run.validation?.missing_required_evidence ?? [];
  if (missing.length === 0) {
    return '';
  }
  const buttons = missing.map((failure) => {
    const required = failure.required ?? {};
    const kind = required.kind ?? '';
    const subject = required.subject ?? '';
    const status = required.status ?? '';
    const gate = failure.gate_id ?? '';
    const label = kind === 'command_result'
      ? '补命令 Evidence'
      : (kind === 'file_artifact'
        ? '补文件 Evidence'
        : (kind === 'adapter_result' ? '补 Adapter Evidence' : '补 Evidence'));
    return '<button class="secondary-button compact-button" type="button" data-prefill-evidence="true" data-run-id="' + escapeHtml(run.run_id) + '" data-evidence-kind="' + escapeHtml(kind) + '" data-evidence-subject="' + escapeHtml(subject) + '" data-evidence-status="' + escapeHtml(status) + '" data-gate-id="' + escapeHtml(gate) + '">' + escapeHtml(label) + '</button>';
  }).join('');
  return '<span class="run-actions-inline">' + buttons + '</span>';
}

function renderCloudSyncDetail(runId) {
  const target = document.getElementById('cloud-sync-detail');
  const run = (state.snapshot?.runs ?? []).find((item) => item.run_id === runId);
  if (!target || !run) {
    return;
  }
  const records = run.cloud_sync?.records ?? [];
  if (records.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Cloud Sync 回执</div>';
    return;
  }
  const rows = records.map((record) => {
    return '<div class="muted">status ' + escapeHtml(record.status ?? 'unknown') + ' · http ' + escapeHtml(record.response_status ?? 'local') + ' · ' + escapeHtml(record.synced_at ?? '') + ' · ' + escapeHtml(record.endpoint ?? '') + '</div>';
  }).join('');
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">Cloud Sync Detail</div><div class="muted">' + escapeHtml(runId) + '</div></div><span class="badge cloud-sync">' + escapeHtml(records.length) + '</span></div>' + rows + '</article>';
  target.scrollIntoView({ block: 'start' });
}

function renderStageGraphs(runs) {
  const target = document.getElementById('stage-graphs');
  const graphRuns = (runs ?? []).filter((run) => run.stage_graph && (run.stage_graph.stages ?? []).length > 0);
  if (graphRuns.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Stage 图谱</div>';
    return;
  }
  target.innerHTML = graphRuns.map((run) => {
    const graph = run.stage_graph;
    const stages = (graph.stages ?? []).map((stage) => {
      const outgoing = (stage.outgoing ?? []).map((transition) => {
        return '<div class="muted">' + escapeHtml(transition.to) + ' · ' + escapeHtml(transition.condition) + '</div>';
      }).join('');
      const gates = (stage.gates ?? []).join(', ') || '无 gate';
      const recovery = (stage.recovery?.routes ?? []).join(', ') || '无恢复路径';
      return '<div class="stage-node ' + className(stage.status) + '"><div class="item-head"><strong>' + escapeHtml(stage.stage_id) + '</strong><span class="badge ' + className(stage.status) + '">' + escapeHtml(stage.status) + '</span></div><div class="muted">' + escapeHtml(stage.title ?? stage.stage_id) + '</div><div class="muted">gate：' + escapeHtml(gates) + '</div><div class="muted">恢复：' + escapeHtml(recovery) + '</div><div class="transition-list">' + outgoing + '</div></div>';
    }).join('');
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(run.run_id) + '</div><div class="muted">入口 ' + escapeHtml(graph.entry_stage ?? 'none') + ' · 当前 ' + escapeHtml(graph.current_stage ?? 'none') + '</div></div><span class="badge ' + className(run.status) + '">' + escapeHtml(run.status) + '</span></div><div class="stage-list">' + stages + '</div></article>';
  }).join('');
}

function renderEvidence(evidenceGroups) {
  const target = document.getElementById('evidence');
  const groups = evidenceGroups.flatMap((group) => group.records.map((record) => ({ ...record, run_id: group.run_id })));
  if (groups.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Evidence</div>';
    return;
  }
  target.innerHTML = groups.map((record) => {
    const artifacts = (record.artifact_refs ?? []).map((artifact) => artifact.path).join(', ');
    const artifactLine = artifacts ? '<div class="muted">产物：' + escapeHtml(artifacts) + '</div>' : '';
    return '<article class="item-card detail-link" tabindex="0" data-run-id="' + escapeHtml(record.run_id) + '" data-evidence-id="' + escapeHtml(record.evidence_id) + '"><div class="item-head"><div><div class="item-title">' + escapeHtml(record.subject) + '</div><div class="muted">' + escapeHtml(record.run_id) + ' · ' + escapeHtml(record.kind) + '</div></div><span class="badge ' + className(record.validation_status) + '">' + escapeHtml(record.validation_status) + '</span></div><div class="muted">' + escapeHtml(record.evidence_id) + '</div>' + artifactLine + '</article>';
  }).join('');
}

function renderTraces(traceGroups) {
  const target = document.getElementById('traces');
  const groups = traceGroups ?? [];
  const bundles = groups.flatMap((group) => (group.bundles ?? []).map((bundle) => ({ ...bundle, run_id: group.run_id })));
  if (bundles.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Trace</div>';
    return;
  }
  target.innerHTML = bundles.map((bundle) => {
    const stats = bundle.stats ?? {};
    const source = bundle.source?.kind ? bundle.source.kind : '未知来源';
    const sessions = (stats.sessions ?? []).join(', ') || '无 session';
    const models = (stats.models ?? []).join(', ') || '无 model';
    return '<article class="item-card detail-link" tabindex="0" data-run-id="' + escapeHtml(bundle.run_id) + '" data-trace-id="' + escapeHtml(bundle.trace_id) + '"><div class="item-head"><div><div class="item-title">' + escapeHtml(bundle.trace_id) + '</div><div class="muted">' + escapeHtml(bundle.run_id) + ' · ' + escapeHtml(bundle.label ?? '') + '</div></div><span class="badge ' + className(bundle.provider) + '">' + escapeHtml(bundle.provider) + '</span></div><div class="muted">' + escapeHtml(source) + ' · 记录 ' + escapeHtml(stats.record_count ?? 0) + ' · tokens ' + escapeHtml(stats.tokens_input ?? 0) + '/' + escapeHtml(stats.tokens_output ?? 0) + '</div><div class="muted">' + escapeHtml(sessions) + ' · ' + escapeHtml(models) + '</div></article>';
  }).join('');
}

function renderTraceGraphs(traceGraphs) {
  const target = document.getElementById('trace-graphs');
  const graphs = traceGraphs ?? [];
  if (graphs.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Trace 图谱</div>';
    return;
  }
  const filters = state.traceGraphFilters;
  target.innerHTML = graphs.map((graph) => {
    const sourceNodes = graph.nodes ?? [];
    const visibleNodes = sourceNodes.filter((node) => filters.nodeTypes.has(node.type));
    const visibleNodeIds = new Set(visibleNodes.map((node) => node.id));
    const visibleEdges = (graph.edges ?? []).filter((edge) => visibleNodeIds.has(edge.from) && visibleNodeIds.has(edge.to));
    const renderedEdges = filters.showEdges ? visibleEdges : [];
    const nodes = visibleNodes.map((node) => {
      const correlation = node.correlation_id ? '<div class="muted trace-node-extra">关联：' + escapeHtml(node.correlation_id) + '</div>' : '';
      const traceId = node.trace_id ?? (node.type === 'trace' ? node.ref : '');
      const evidenceId = node.type === 'evidence' ? node.ref : '';
      const eventHash = node.type === 'event' ? node.ref : '';
      return '<div class="stage-node detail-link ' + className(node.type) + '" tabindex="0" data-trace-graph-node="' + escapeHtml(node.id) + '" data-run-id="' + escapeHtml(graph.run_id) + '" data-node-type="' + escapeHtml(node.type) + '" data-node-ref="' + escapeHtml(node.ref) + '" data-trace-id="' + escapeHtml(traceId) + '" data-evidence-id="' + escapeHtml(evidenceId) + '" data-event-hash="' + escapeHtml(eventHash) + '" data-execution-id="' + escapeHtml(node.execution_id ?? '') + '" data-recovery-id="' + escapeHtml(node.recovery_id ?? '') + '" data-recovery-action="' + escapeHtml(node.action ?? '') + '" data-node-status="' + escapeHtml(node.status ?? '') + '" data-node-summary="' + escapeHtml(node.summary ?? '') + '"><div class="item-head"><strong>' + escapeHtml(node.ref) + '</strong><span class="badge ' + className(node.type) + '">' + escapeHtml(node.type) + '</span></div><div class="muted">' + escapeHtml(node.label ?? node.ref) + '</div><div class="muted trace-node-extra">' + escapeHtml(node.summary ?? '') + '</div>' + correlation + '</div>';
    }).join('');
    const edges = renderedEdges.map((edge) => {
      const correlation = edge.correlation_id ? ' · ' + escapeHtml(edge.correlation_id) : '';
      return '<div class="muted" data-trace-graph-edge="' + escapeHtml(edge.kind) + '">' + escapeHtml(edge.kind) + ': ' + escapeHtml(edge.from) + ' -> ' + escapeHtml(edge.to) + correlation + '</div>';
    }).join('');
    const emptyNodes = visibleNodes.length === 0 ? '<div class="empty">当前筛选下暂无节点</div>' : '';
    const emptyEdges = filters.showEdges && renderedEdges.length === 0 ? '<div class="muted">当前视图暂无可见边关系</div>' : '';
    const metrics = '<div class="trace-graph-metrics"><span class="badge trace-graph">节点 ' + escapeHtml(visibleNodes.length) + '/' + escapeHtml(sourceNodes.length) + '</span><span class="badge trace-graph">边 ' + escapeHtml(renderedEdges.length) + '/' + escapeHtml((graph.edges ?? []).length) + '</span><span class="badge trace-graph">缩放 ' + escapeHtml(Math.round(filters.zoom * 100)) + '%</span></div>';
    return '<article class="item-card trace-graph-view" style="--trace-zoom:' + escapeHtml(filters.zoom) + '" data-expanded="' + escapeHtml(filters.expanded) + '" data-visible-node-count="' + escapeHtml(visibleNodes.length) + '" data-visible-edge-count="' + escapeHtml(renderedEdges.length) + '"><div class="item-head"><div><div class="item-title">' + escapeHtml(graph.run_id) + '</div><div class="muted">视图节点 ' + escapeHtml(visibleNodes.length) + ' · 视图边 ' + escapeHtml(renderedEdges.length) + '</div></div><span class="badge trace-graph">trace graph</span></div>' + metrics + '<div class="stage-list">' + nodes + emptyNodes + '</div><div class="transition-list trace-edge-list" data-visible="' + escapeHtml(filters.showEdges) + '">' + edges + emptyEdges + '</div></article>';
  }).join('');
}

function applyTraceGraphControls() {
  const controls = document.getElementById('trace-graph-controls');
  if (!controls) {
    return;
  }
  const checkedTypes = Array.from(controls.querySelectorAll('[name="trace_node_type"]:checked')).map((item) => item.value);
  state.traceGraphFilters.nodeTypes = new Set(checkedTypes);
  state.traceGraphFilters.showEdges = document.getElementById('trace-graph-show-edges').checked;
  state.traceGraphFilters.expanded = document.getElementById('trace-graph-expanded').checked;
  const zoom = Number(document.getElementById('trace-graph-zoom').value || 100);
  state.traceGraphFilters.zoom = Math.max(0.8, Math.min(1.4, zoom / 100));
  document.getElementById('trace-graph-zoom-value').textContent = String(Math.round(state.traceGraphFilters.zoom * 100)) + '%';
  renderTraceGraphs(state.snapshot?.trace_graphs ?? []);
}

function loadTraceGraphNodeDetail(item) {
  const node = {
    runId: item.dataset.runId,
    type: item.dataset.nodeType,
    ref: item.dataset.nodeRef,
    traceId: item.dataset.traceId,
    evidenceId: item.dataset.evidenceId,
    eventHash: item.dataset.eventHash,
    executionId: item.dataset.executionId,
    recoveryId: item.dataset.recoveryId,
    action: item.dataset.recoveryAction,
    status: item.dataset.nodeStatus,
    summary: item.dataset.nodeSummary
  };
  renderTraceGraphNodeDetail(node);
  if (node.type === 'evidence' && node.evidenceId) {
    loadEvidenceDetail(node.runId, node.evidenceId);
  }
  if ((node.type === 'trace' || node.type === 'trace_record') && node.traceId) {
    loadTraceDetail(node.runId, node.traceId);
  }
  if (node.type === 'event' && node.eventHash) {
    loadEventDetail(node.runId, node.eventHash);
  }
}

function renderTraceGraphNodeDetail(node) {
  const target = document.getElementById('trace-graph-node-detail');
  const routed = node.type === 'evidence'
    ? '已跳转到 Evidence 详情面板'
    : (node.type === 'trace' || node.type === 'trace_record'
      ? '已跳转到 Trace 详情面板'
      : (node.type === 'event' ? '已跳转到 Event 详情面板' : '节点摘要'));
  const recovery = node.type === 'recovery_action'
    ? '<div class="muted">Recovery：' + escapeHtml(node.recoveryId) + ' · Execution：' + escapeHtml(node.executionId) + ' · Action：' + escapeHtml(node.action) + ' · ' + escapeHtml(node.status) + '</div>'
    : '';
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(node.ref) + '</div><div class="muted">' + escapeHtml(node.runId) + ' · ' + escapeHtml(node.type) + '</div></div><span class="badge ' + className(node.type) + '">' + escapeHtml(node.type) + '</span></div><div class="muted">' + escapeHtml(node.summary ?? '') + '</div>' + recovery + '<div class="muted">' + escapeHtml(routed) + '</div></article>';
}

async function runInlineAction(runId, action) {
  const status = document.getElementById('run-action-status');
  const endpoint = action === 'recover' || action === 'recover-execute' ? '/api/runs/recover' : '/api/runs/validate';
  status.textContent = runId + ' · ' + action + ' 执行中';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      run_id: runId,
      execute: action === 'recover-execute'
    })
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || action + ' 失败';
    return;
  }
  status.textContent = runId + ' · ' + action + ' · ' + (result.status || result.plan?.recovery_id || result.recovery_id || 'ok');
  document.querySelector('#run-actions-form [name="run_id"]').value = runId;
  await load();
}

function prefillEvidenceFromRun(target) {
  const runId = target.dataset.runId || 'latest';
  const kind = target.dataset.evidenceKind || '';
  const subject = target.dataset.evidenceSubject || '';
  const requiredStatus = target.dataset.evidenceStatus || 'success';
  document.querySelector('#run-actions-form [name="run_id"]').value = runId;
  if (kind === 'command_result') {
    const form = document.getElementById('evidence-form');
    form.elements.run_id.value = runId;
    form.elements.subject.value = subject;
    form.elements.exit_code.value = requiredStatus === 'fail' ? '1' : '0';
    form.elements.stdout.value = subject ? subject + ' completed' : '';
    form.elements.stderr.value = '';
    document.getElementById('evidence-status').textContent = '已预填命令 Evidence，确认事实后提交';
    return;
  }
  if (kind === 'file_artifact') {
    const form = document.getElementById('file-evidence-form');
    form.elements.run_id.value = runId;
    form.elements.subject.value = subject;
    form.elements.artifact_path.value = subject;
    document.getElementById('file-evidence-status').textContent = '已预填文件 Evidence，确认路径后提交';
    return;
  }
  if (kind === 'adapter_result') {
    const form = document.getElementById('adapter-invoke-form');
    form.elements.run_id.value = runId;
    form.elements.subject.value = subject;
    form.elements.status.value = requiredStatus || 'success';
    document.getElementById('adapter-invoke-status').textContent = '已预填 Adapter Evidence，确认 adapter/operation 后提交';
    return;
  }
  document.getElementById('run-action-status').textContent = '暂不支持预填 evidence kind: ' + kind;
}

async function loadEventDetail(runId, eventHash) {
  const target = document.getElementById('event-detail');
  target.innerHTML = '<div class="empty">正在加载 Event 详情</div>';
  const response = await fetch('/api/events/detail?run_id=' + encodeURIComponent(runId) + '&event_hash=' + encodeURIComponent(eventHash));
  const detail = await response.json();
  if (!response.ok) {
    target.innerHTML = '<div class="empty">' + escapeHtml(detail.error ?? 'Event 详情加载失败') + '</div>';
    return;
  }
  renderEventDetail(detail);
  target.scrollIntoView({ block: 'start' });
}

function renderEventDetail(detail) {
  const target = document.getElementById('event-detail');
  const event = detail.event ?? {};
  const evidence = (detail.related_evidence ?? []).map((record) => {
    return '<div class="muted">' + escapeHtml(record.evidence_id) + ' · ' + escapeHtml(record.kind) + '</div>';
  }).join('');
  const traces = (detail.related_traces ?? []).map((trace) => {
    return '<div class="muted">' + escapeHtml(trace.trace_id) + ' · ' + escapeHtml(trace.provider) + '</div>';
  }).join('');
  const recovery = detail.recovery
    ? '<div class="muted">Recovery execution：' + escapeHtml(detail.recovery.execution_id) + ' · ' + escapeHtml(detail.recovery.status) + '</div>'
    : '';
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(event.type) + '</div><div class="muted">' + escapeHtml(detail.run_id) + ' · seq ' + escapeHtml(event.seq) + '</div></div><span class="badge event">event</span></div><div class="muted">' + escapeHtml(event.event_hash) + '</div><div class="muted">stage：' + escapeHtml(event.stage_id ?? 'none') + '</div>' + evidence + traces + recovery + '</article>';
}

async function loadEvidenceDetail(runId, evidenceId) {
  const target = document.getElementById('evidence-detail');
  target.innerHTML = '<div class="empty">正在加载 Evidence 详情</div>';
  const response = await fetch('/api/evidence/detail?run_id=' + encodeURIComponent(runId) + '&evidence_id=' + encodeURIComponent(evidenceId));
  const detail = await response.json();
  if (!response.ok) {
    target.innerHTML = '<div class="empty">' + escapeHtml(detail.error ?? 'Evidence 详情加载失败') + '</div>';
    return;
  }
  renderEvidenceDetail(detail);
  target.scrollIntoView({ block: 'start' });
}

function renderEvidenceDetail(detail) {
  const target = document.getElementById('evidence-detail');
  const record = detail.record ?? {};
  const related = (detail.related_trace_records ?? []).map((item) => {
    return '<div class="muted">' + escapeHtml(item.record_id) + ' · ' + escapeHtml(item.type ?? 'trace') + '</div>';
  }).join('');
  const adapterResult = renderNormalizedAdapterResult(record.payload);
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(record.evidence_id) + '</div><div class="muted">' + escapeHtml(detail.run_id) + ' · ' + escapeHtml(record.kind) + '</div></div><span class="badge ' + className(record.validation_status) + '">' + escapeHtml(record.validation_status) + '</span></div><div class="muted">生产事件：' + escapeHtml(detail.producer_event?.type ?? 'unknown') + '</div><div class="muted">创建事件：' + escapeHtml(detail.created_event?.type ?? 'unknown') + '</div>' + adapterResult + related + '</article>';
}

function renderNormalizedAdapterResult(payload) {
  const normalized_result = payload?.normalized_result;
  if (!normalized_result) {
    return '';
  }
  const refs = (normalized_result.refs ?? []).map((ref) => escapeHtml(ref.kind) + '=' + escapeHtml(ref.value)).join(', ') || '无';
  const metrics = Object.entries(normalized_result.metrics ?? {}).map(([key, value]) => escapeHtml(key) + '=' + escapeHtml(value)).join(', ') || '无';
  const diagnostics = (normalized_result.diagnostics ?? []).map((item) => escapeHtml(item.message ?? item.code ?? item)).join(', ') || '无';
  const correlation = payload?.correlation?.correlation_id
    ? payload.correlation.correlation_id + ' · ' + (payload.correlation.adapter_id ?? 'adapter')
    : '无';
  return '<div class="muted">Adapter 结果：' + escapeHtml(normalized_result.kind) + ' · ' + escapeHtml(normalized_result.status) + ' · ' + escapeHtml(normalized_result.summary ?? '') + '</div><div class="muted">引用：' + refs + '</div><div class="muted">指标：' + metrics + '</div><div class="muted">诊断：' + diagnostics + '</div><div class="muted">关联：' + escapeHtml(correlation) + '</div>';
}

async function loadTraceDetail(runId, traceId) {
  const target = document.getElementById('trace-detail');
  target.innerHTML = '<div class="empty">正在加载 Trace 详情</div>';
  const response = await fetch('/api/traces/detail?run_id=' + encodeURIComponent(runId) + '&trace_id=' + encodeURIComponent(traceId));
  const detail = await response.json();
  if (!response.ok) {
    target.innerHTML = '<div class="empty">' + escapeHtml(detail.error ?? 'Trace 详情加载失败') + '</div>';
    return;
  }
  renderTraceDetail(detail);
  target.scrollIntoView({ block: 'start' });
}

function renderTraceDetail(detail) {
  const target = document.getElementById('trace-detail');
  const trace = detail.trace ?? {};
  const stats = trace.stats ?? {};
  const events = (detail.related_events ?? []).map((event) => {
    return '<div class="muted">' + escapeHtml(event.seq) + ' · ' + escapeHtml(event.type) + '</div>';
  }).join('');
  const evidence = (detail.related_evidence ?? []).map((record) => {
    return '<div class="muted">' + escapeHtml(record.evidence_id) + ' · ' + escapeHtml(record.kind) + '</div>';
  }).join('');
  target.innerHTML = '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(trace.trace_id) + '</div><div class="muted">' + escapeHtml(detail.run_id) + ' · 记录 ' + escapeHtml(stats.record_count ?? 0) + '</div></div><span class="badge ' + className(trace.provider) + '">' + escapeHtml(trace.provider) + '</span></div>' + events + evidence + '</article>';
}

function renderRecovery(recoveryGroups) {
  const target = document.getElementById('recovery');
  const groups = recoveryGroups ?? [];
  if (groups.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Recovery 计划</div>';
    return;
  }
  target.innerHTML = groups.map((group) => {
    const plan = group.plan;
    const planLine = plan
      ? escapeHtml(plan.failure_code) + ' · ' + escapeHtml(plan.failed_stage ?? 'unknown stage') + ' · 动作 ' + escapeHtml((plan.next_actions ?? []).length)
      : '暂无计划';
    const checkpoint = plan?.checkpoint_replay?.candidates?.[0]
      ? '<div class="muted">checkpoint: ' + escapeHtml(plan.checkpoint_replay.candidates[0].checkpoint_id) + ' · ' + escapeHtml(plan.checkpoint_replay.candidates[0].status) + '</div>'
      : '';
    const approval = plan?.required_approval
      ? '<div class="muted" data-approval-id="' + escapeHtml(plan.approval?.approval_id ?? '') + '">审批：需要 · ' + escapeHtml(plan.approval?.status ?? 'missing') + ' · ' + escapeHtml(plan.approval?.approval_id ?? 'no approval') + ' · recovery_approval_required</div>'
      : '';
    const affected = (plan?.affected_artifacts ?? []).map((artifact) => {
      return '<div class="muted">产物：' + escapeHtml(artifact.evidence_id) + ' · ' + escapeHtml(artifact.reason ?? 'affected') + '</div>';
    }).join('');
    const executions = (group.executions ?? []).map((execution) => {
      const actions = (execution.actions ?? []).map((action) => {
        return '<div class="muted">' + escapeHtml(action.action) + ' · ' + escapeHtml(action.status ?? 'unknown') + '</div>';
      }).join('');
      return '<div class="muted">' + escapeHtml(execution.execution_id) + ' · ' + escapeHtml(execution.status) + ' · 校验 ' + escapeHtml(execution.validation_status ?? 'unknown') + '</div>' + actions;
    }).join('');
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(group.run_id) + '</div><div class="muted">' + planLine + '</div></div><span class="badge ' + className(group.executions?.[0]?.status ?? 'planned') + '">' + escapeHtml(group.executions?.[0]?.status ?? 'planned') + '</span></div>' + checkpoint + approval + affected + executions + '</article>';
  }).join('');
}

function renderEvolution(evolution) {
  const target = document.getElementById('evolution');
  const inbox = evolution ?? { candidates: [], reviewed: [], promoted: [], patterns: [], pitfalls: [] };
  if (inbox.candidates.length === 0 && inbox.promoted.length === 0) {
    target.innerHTML = '<div class="empty">暂无 Evolution 候选</div>';
    return;
  }
  const candidates = inbox.candidates.map((candidate) => {
    const source = evolutionSourceLabel(candidate.source);
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(candidate.candidate_id) + '</div><div class="muted">' + escapeHtml(candidate.summary) + '</div></div><span class="badge ' + className(candidate.status) + '">' + escapeHtml(candidate.status) + '</span></div><div class="muted">' + escapeHtml(candidate.type) + ' · ' + escapeHtml(source) + ' · Evidence ' + escapeHtml((candidate.evidence_refs ?? []).length) + '</div></article>';
  }).join('');
  const promoted = inbox.promoted.map((item) => {
    const draft = item.draft_kind ? '<div class="muted">Draft ' + escapeHtml(item.draft_kind) + ' · ' + escapeHtml(item.draft_path ?? '') + '</div>' : '';
    const formalized = item.formalization_status ? '<div class="muted">Formalization ' + escapeHtml(item.formalization_status) + ' · ' + escapeHtml(item.formalized_target_path ?? '') + '</div>' : '';
    return '<article class="item-card"><div class="item-head"><div><div class="item-title">' + escapeHtml(item.candidate_id) + '</div><div class="muted">' + escapeHtml(item.target) + ' · ' + escapeHtml(item.artifact_path) + '</div>' + draft + formalized + '</div><span class="badge promoted">已提升</span></div></article>';
  }).join('');
  target.innerHTML = candidates + promoted;
}

function evolutionSourceLabel(source) {
  if (!source) {
    return '未知来源';
  }
  if (source.kind === 'governance_audit') {
    return 'Governance Audit ' + (source.report_id ?? 'latest') + ' · ' + (source.finding_reason ?? source.status ?? 'unknown') + ' · ' + (source.finding_count ?? 0);
  }
  return (source.run_id ?? source.kind ?? 'unknown') + ' · ' + (source.status ?? 'unknown');
}

function className(value) {
  return String(value ?? 'unknown').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase();
}

function shortHash(value) {
  return value ? String(value).slice(0, 12) : 'none';
}

function renderReceiptTrustSuffix(receipt) {
  const trust = receipt?.provider_trust;
  if (!trust) {
    return '';
  }
  return ' · trust ' + escapeHtml(trust.status ?? 'unknown') + ' (' + escapeHtml(trust.reason ?? trust.provider_id ?? 'unknown') + ')';
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function parseCsv(value) {
  return String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
}

function parseJsonObjectTextarea(value, fallback = {}) {
  const text = String(value ?? '').trim();
  if (!text) {
    return fallback;
  }
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('JSON must be an object');
  }
  return parsed;
}

function parseRepoSetRows(value) {
  return String(value ?? '').split(/\\r?\\n/).map((row, index) => {
    const [repo_id, root, branch, role] = row.split('|').map((part) => part.trim());
    if (!repo_id && !root && !branch && !role) {
      return null;
    }
    return {
      repo_id: repo_id || (index === 0 ? 'primary' : 'repo-' + (index + 1)),
      root: root || '.',
      branch: branch || null,
      role: role || (index === 0 ? 'primary' : 'dependency')
    };
  }).filter(Boolean);
}

function parsePermissionRows(value) {
  return String(value ?? '').split(/\\r?\\n/).map((row) => {
    const [capability, resource_scope, effect, enforceability] = row.split('|').map((part) => part.trim());
    if (!capability && !resource_scope && !effect && !enforceability) {
      return null;
    }
    return {
      capability: capability || '*',
      resource_scope: resource_scope || 'repo',
      effect: effect || 'allow',
      enforceability: enforceability || 'observed'
    };
  }).filter(Boolean);
}

function parseAdapterBindingRows(value) {
  return String(value ?? '').split(/\\r?\\n/).map((row) => {
    const [adapter_id, kind, trust_level, operations] = row.split('|').map((part) => part.trim());
    if (!adapter_id && !kind && !trust_level && !operations) {
      return null;
    }
    return {
      adapter_id: adapter_id || 'codeagentcli',
      kind: kind || 'runtime_host',
      trust_level: trust_level || 'local',
      operations: parseCsv(operations || '')
    };
  }).filter(Boolean);
}

function loadAuditReportDetailFromElement(item) {
  loadAuditReportDetail(item.dataset.auditReportId, item.dataset.auditFindingIndex, item.dataset.auditFindingId);
  document.getElementById('audit-report-detail').scrollIntoView({ block: 'start' });
}

document.getElementById('refresh').addEventListener('click', load);
document.getElementById('cloud-configs').addEventListener('click', (event) => {
  const auditFinding = event.target.closest('[data-audit-report-id][data-audit-finding-id]');
  if (auditFinding) {
    loadAuditReportDetailFromElement(auditFinding);
    return;
  }
  const item = event.target.closest('[data-cloud-config-type]');
  if (item) {
    populateCloudConfigEditor(item.dataset.cloudConfigType);
  }
});
document.getElementById('cloud-configs').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const auditFinding = event.target.closest('[data-audit-report-id][data-audit-finding-id]');
  if (auditFinding) {
    loadAuditReportDetailFromElement(auditFinding);
    return;
  }
  const item = event.target.closest('[data-cloud-config-type]');
  if (item) {
    populateCloudConfigEditor(item.dataset.cloudConfigType);
  }
});
document.querySelector('#cloud-config-form [name="config_type"]').addEventListener('change', (event) => {
  populateCloudConfigEditor(event.target.value);
});
document.getElementById('cloud-config-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('cloud-config-status');
  const data = new FormData(event.currentTarget);
  let config;
  try {
    config = JSON.parse(data.get('config_json') || '{}');
  } catch (error) {
    status.textContent = '配置 JSON 无效：' + error.message;
    return;
  }
  const payload = {
    config_type: data.get('config_type'),
    actor: data.get('actor') || 'workbench',
    config
  };
  status.textContent = '保存配置草稿中';
  const response = await fetch('/api/cloud-config/save', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '配置草稿保存失败';
    return;
  }
  status.textContent = '已保存 ' + result.config_type + ' · ' + shortHash(result.config_hash);
  await load();
});
document.getElementById('cloud-config-pull-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('cloud-config-pull-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    project_id: data.get('project_id') || 'local',
    config_type: data.get('config_type') || undefined,
    endpoint: data.get('endpoint') || undefined,
    payload_path: data.get('payload_path') || undefined,
    token: data.get('token') || undefined,
    actor: data.get('actor') || 'workbench',
    dry_run: data.get('dry_run') === 'on',
    force: data.get('force') === 'on'
  };
  status.textContent = '拉取云端配置中';
  const response = await fetch('/api/cloud-config/pull', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '拉取云端配置失败';
    return;
  }
  status.textContent = 'Cloud Config Pull ' + result.status + ' · saved ' + result.saved_count + ' · conflicts ' + result.conflict_count + ' · invalid ' + result.invalid_count;
  await load();
});
document.getElementById('cloud-config-release-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('cloud-config-release-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    release_id: data.get('release_id') || undefined,
    channel: data.get('channel') || 'latest',
    actor: data.get('actor') || 'workbench'
  };
  status.textContent = '发布 Cloud Config Release 中';
  const response = await fetch('/api/cloud-config/release', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Cloud Config Release 发布失败';
    return;
  }
  status.textContent = '已发布 ' + result.release_id + ' · ' + shortHash(result.release_hash);
  await load();
});
document.getElementById('changes').addEventListener('click', (event) => {
  const item = event.target.closest('[data-audit-report-id]');
  if (item) {
    loadAuditReportDetailFromElement(item);
  }
});
document.getElementById('changes').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-audit-report-id]');
  if (item) {
    loadAuditReportDetailFromElement(item);
  }
});
document.getElementById('governance-audit').addEventListener('click', (event) => {
  const item = event.target.closest('[data-audit-report-id]');
  if (item) {
    loadAuditReportDetailFromElement(item);
  }
});
document.getElementById('governance-audit').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-audit-report-id]');
  if (item) {
    loadAuditReportDetailFromElement(item);
  }
});
document.getElementById('audit-report-detail').addEventListener('click', (event) => {
  const item = event.target.closest('[data-audit-report-id][data-audit-finding-index]');
  if (item) {
    loadAuditReportDetailFromElement(item);
  }
});
document.getElementById('audit-report-detail').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-audit-report-id][data-audit-finding-index]');
  if (item) {
    loadAuditReportDetailFromElement(item);
  }
});
document.getElementById('context-lifecycle').addEventListener('click', (event) => {
  const item = event.target.closest('[data-context-id]');
  if (item) {
    loadContextDetail(item.dataset.runId, item.dataset.contextId);
  }
});
document.getElementById('context-lifecycle').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-context-id]');
  if (item) {
    loadContextDetail(item.dataset.runId, item.dataset.contextId);
  }
});
document.getElementById('context-detail').addEventListener('click', (event) => {
  const evidence = event.target.closest('[data-evidence-id]');
  const trace = event.target.closest('[data-trace-id]');
  const lifecycleEvent = event.target.closest('[data-event-hash]');
  const auditFinding = event.target.closest('[data-audit-report-id][data-audit-finding-id]');
  if (evidence) {
    loadEvidenceDetail(evidence.dataset.runId, evidence.dataset.evidenceId);
  } else if (trace) {
    loadTraceDetail(trace.dataset.runId, trace.dataset.traceId);
  } else if (lifecycleEvent) {
    loadEventDetail(lifecycleEvent.dataset.runId, lifecycleEvent.dataset.eventHash);
  } else if (auditFinding) {
    loadAuditReportDetailFromElement(auditFinding);
  }
});
document.getElementById('context-detail').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const evidence = event.target.closest('[data-evidence-id]');
  const trace = event.target.closest('[data-trace-id]');
  const lifecycleEvent = event.target.closest('[data-event-hash]');
  const auditFinding = event.target.closest('[data-audit-report-id][data-audit-finding-id]');
  if (evidence) {
    loadEvidenceDetail(evidence.dataset.runId, evidence.dataset.evidenceId);
  } else if (trace) {
    loadTraceDetail(trace.dataset.runId, trace.dataset.traceId);
  } else if (lifecycleEvent) {
    loadEventDetail(lifecycleEvent.dataset.runId, lifecycleEvent.dataset.eventHash);
  } else if (auditFinding) {
    loadAuditReportDetailFromElement(auditFinding);
  }
});
document.getElementById('runs').addEventListener('click', async (event) => {
  const cloudSync = event.target.closest('[data-cloud-sync-run-id]');
  if (cloudSync) {
    renderCloudSyncDetail(cloudSync.dataset.cloudSyncRunId);
    return;
  }
  const prefill = event.target.closest('[data-prefill-evidence]');
  if (prefill) {
    prefillEvidenceFromRun(prefill);
    return;
  }
  const action = event.target.closest('[data-run-action]');
  if (action) {
    await runInlineAction(action.dataset.runId, action.dataset.runAction);
  }
});
document.getElementById('runs').addEventListener('keydown', async (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const cloudSync = event.target.closest('[data-cloud-sync-run-id]');
  if (cloudSync) {
    renderCloudSyncDetail(cloudSync.dataset.cloudSyncRunId);
    return;
  }
  const prefill = event.target.closest('[data-prefill-evidence]');
  if (prefill) {
    prefillEvidenceFromRun(prefill);
    return;
  }
  const action = event.target.closest('[data-run-action]');
  if (action) {
    await runInlineAction(action.dataset.runId, action.dataset.runAction);
  }
});
document.getElementById('evidence').addEventListener('click', (event) => {
  const item = event.target.closest('[data-evidence-id]');
  if (item) {
    loadEvidenceDetail(item.dataset.runId, item.dataset.evidenceId);
  }
});
document.getElementById('evidence').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-evidence-id]');
  if (item) {
    loadEvidenceDetail(item.dataset.runId, item.dataset.evidenceId);
  }
});
document.getElementById('traces').addEventListener('click', (event) => {
  const item = event.target.closest('[data-trace-id]');
  if (item) {
    loadTraceDetail(item.dataset.runId, item.dataset.traceId);
  }
});
document.getElementById('traces').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-trace-id]');
  if (item) {
    loadTraceDetail(item.dataset.runId, item.dataset.traceId);
  }
});
document.getElementById('trace-graphs').addEventListener('click', (event) => {
  const item = event.target.closest('[data-trace-graph-node]');
  if (item) {
    loadTraceGraphNodeDetail(item);
  }
});
document.getElementById('trace-graphs').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-trace-graph-node]');
  if (item) {
    loadTraceGraphNodeDetail(item);
  }
});
document.getElementById('lifecycles').addEventListener('click', (event) => {
  const item = event.target.closest('[data-lifecycle-id]');
  if (item) {
    loadLifecycleDetail(item.dataset.lifecycleId);
  }
});
document.getElementById('lifecycles').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const item = event.target.closest('[data-lifecycle-id]');
  if (item) {
    loadLifecycleDetail(item.dataset.lifecycleId);
  }
});
document.getElementById('lifecycle-detail').addEventListener('click', (event) => {
  const lifecycleRecover = event.target.closest('[data-lifecycle-recover]');
  const evidence = event.target.closest('[data-evidence-id]');
  const trace = event.target.closest('[data-trace-id]');
  const runEvent = event.target.closest('[data-event-hash]');
  const auditFinding = event.target.closest('[data-audit-report-id][data-audit-finding-id]');
  if (lifecycleRecover) {
    recoverLifecycle(lifecycleRecover.dataset.lifecycleRecover, lifecycleRecover.dataset.execute === 'true');
  } else if (evidence) {
    loadEvidenceDetail(evidence.dataset.runId, evidence.dataset.evidenceId);
  } else if (trace) {
    loadTraceDetail(trace.dataset.runId, trace.dataset.traceId);
  } else if (runEvent) {
    loadEventDetail(runEvent.dataset.runId, runEvent.dataset.eventHash);
  } else if (auditFinding) {
    loadAuditReportDetailFromElement(auditFinding);
  }
});
document.getElementById('lifecycle-detail').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') {
    return;
  }
  const evidence = event.target.closest('[data-evidence-id]');
  const trace = event.target.closest('[data-trace-id]');
  const runEvent = event.target.closest('[data-event-hash]');
  const auditFinding = event.target.closest('[data-audit-report-id][data-audit-finding-id]');
  const lifecycleRecover = event.target.closest('[data-lifecycle-recover]');
  if (lifecycleRecover) {
    recoverLifecycle(lifecycleRecover.dataset.lifecycleRecover, lifecycleRecover.dataset.execute === 'true');
  } else if (evidence) {
    loadEvidenceDetail(evidence.dataset.runId, evidence.dataset.evidenceId);
  } else if (trace) {
    loadTraceDetail(trace.dataset.runId, trace.dataset.traceId);
  } else if (runEvent) {
    loadEventDetail(runEvent.dataset.runId, runEvent.dataset.eventHash);
  } else if (auditFinding) {
    loadAuditReportDetailFromElement(auditFinding);
  }
});
document.getElementById('trace-graph-controls').addEventListener('change', applyTraceGraphControls);
document.getElementById('trace-graph-zoom').addEventListener('input', applyTraceGraphControls);
document.getElementById('template-instantiate-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('template-instantiate-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    template_id: data.get('template_id'),
    template_version: data.get('template_version') || undefined,
    change_id: data.get('change_id'),
    package_id: data.get('package_id') || undefined,
    version: data.get('version') || '1.0.0',
    title: data.get('title') || undefined,
    intent: data.get('intent') || undefined
  };
  try {
    payload.parameters = parseJsonObjectTextarea(data.get('parameters_json'), {});
  } catch (error) {
    status.textContent = '参数 JSON 无效: ' + error.message;
    return;
  }
  status.textContent = '实例化中';
  const response = await fetch('/api/templates/instantiate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '模板实例化失败';
    return;
  }
  status.textContent = '已实例化 ' + result.change_id + ' / ' + result.package_id + '@' + result.version;
  document.querySelector('#change-publish-form [name="change_id"]').value = result.change_id;
  document.querySelector('#contract-form [name="change_id"]').value = result.change_id;
  await load();
});
document.getElementById('template-create-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('template-create-status');
  const data = new FormData(event.currentTarget);
  let spec;
  let parameterSchema;
  let parameterDefaults;
  try {
    spec = JSON.parse(data.get('spec_json'));
    parameterSchema = parseJsonObjectTextarea(data.get('parameter_schema_json'), null);
    parameterDefaults = parseJsonObjectTextarea(data.get('parameter_defaults_json'), {});
  } catch (error) {
    status.textContent = 'JSON 无效: ' + error.message;
    return;
  }
  const payload = {
    template_id: data.get('template_id'),
    name: data.get('name'),
    template_version: data.get('template_version') || '1.0.0',
    description: data.get('description') || '',
    category: data.get('category') || 'custom',
    tags: (data.get('tags') || '').split(',').map((item) => item.trim()).filter(Boolean),
    parameter_schema: parameterSchema,
    parameter_defaults: parameterDefaults,
    spec
  };
  status.textContent = '保存模板中';
  const response = await fetch('/api/templates/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '模板保存失败';
    return;
  }
  status.textContent = '已保存模板 ' + result.template_id;
  document.querySelector('#template-instantiate-form [name="template_id"]').value = result.template_id;
  document.querySelector('#template-publish-form [name="template_id"]').value = result.template_id;
  document.querySelector('#template-govern-form [name="template_id"]').value = result.template_id;
  await load();
});
document.getElementById('template-publish-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('template-publish-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    template_id: data.get('template_id'),
    channel: data.get('channel') || 'latest'
  };
  status.textContent = '发布模板中';
  const response = await fetch('/api/templates/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '模板发布失败';
    return;
  }
  status.textContent = '已发布模板 ' + result.template_id + '@' + result.template_version + ' -> ' + result.channel;
  document.querySelector('#template-instantiate-form [name="template_id"]').value = result.template_id;
  document.querySelector('#template-instantiate-form [name="template_version"]').value = result.channel;
  document.querySelector('#template-govern-form [name="template_id"]').value = result.template_id;
  document.querySelector('#template-govern-form [name="template_version"]').value = result.template_version;
  await load();
});
document.getElementById('template-govern-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitter = event.submitter;
  const action = submitter?.value || 'promote';
  const status = document.getElementById('template-govern-status');
  const data = new FormData(event.currentTarget);
  const channel = data.get('to_channel') || 'stable';
  const payload = {
    template_id: data.get('template_id'),
    template_version: data.get('template_version'),
    reason: data.get('reason') || 'govern template release'
  };
  if (action === 'promote') {
    payload.to_channel = channel;
  } else if (action === 'rollback') {
    payload.channel = channel;
  }
  status.textContent = '模板治理执行中';
  const endpoints = {
    promote: '/api/templates/promote',
    rollback: '/api/templates/rollback',
    deprecate: '/api/templates/deprecate'
  };
  const response = await fetch(endpoints[action] || endpoints.promote, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '模板治理失败';
    return;
  }
  status.textContent = result.status + ' ' + result.template_id + '@' + (result.template_version || payload.template_version);
  await load();
});
document.getElementById('lifecycle-start-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('lifecycle-start-status');
  const data = new FormData(event.currentTarget);
  const useCloudConfig = event.submitter?.value === 'start-cloud-config';
  const payload = {
    lifecycle_id: data.get('lifecycle_id') || null,
    run_id: data.get('run_id') || null,
    channel: data.get('channel') || 'latest',
    actor: data.get('actor') || 'workbench',
    request: data.get('request') || 'Workbench lifecycle run',
    spec_source: useCloudConfig ? 'cloud_config' : undefined,
    spec_json: useCloudConfig ? undefined : data.get('spec_json') || ''
  };
  status.textContent = useCloudConfig ? '使用 HarnessSpec 草稿启动 Lifecycle' : 'Lifecycle 启动中';
  const response = await fetch('/api/lifecycle/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Lifecycle 启动失败';
    return;
  }
  status.textContent = '已启动 ' + result.lifecycle_id + ' / ' + result.run.run_id;
  await load();
});
document.getElementById('change-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('change-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    change_id: data.get('change_id'),
    package_id: data.get('package_id'),
    version: data.get('version') || '1.0.0',
    title: data.get('title'),
    intent: data.get('intent')
  };
  status.textContent = '创建中';
  const response = await fetch('/api/changes/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '创建变更失败';
    return;
  }
  status.textContent = '已创建 ' + result.change_id;
  document.querySelector('#change-publish-form [name="change_id"]').value = result.change_id;
  await load();
});
document.getElementById('change-publish-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const action = event.submitter?.value === 'review' ? 'review' : 'publish';
  const status = document.getElementById('change-publish-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    change_id: data.get('change_id'),
    channel: data.get('channel') || 'latest'
  };
  status.textContent = action === 'review' ? '审查中' : '发布中';
  const response = await fetch(action === 'review' ? '/api/changes/review' : '/api/changes/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || (action === 'review' ? '发布前审查失败' : '发布变更失败');
    return;
  }
  status.textContent = action === 'review'
    ? '审查 ' + result.status + ' · allowed ' + result.publish_allowed
    : '已发布 ' + result.package_id + '@' + result.version + ' · review ' + (result.publish_review?.status ?? 'unknown');
  await load();
});
document.getElementById('contract-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('contract-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    change_id: data.get('change_id'),
    package_id: data.get('package_id'),
    version: data.get('version') || '1.0.0',
    entry_stage: data.get('entry_stage') || 'design',
    stages: data.get('stages'),
    transitions: data.get('transitions'),
    gates: data.get('gates'),
    capability_bindings: data.get('capability_bindings'),
    policy_json: data.get('policy_json'),
    trace_provider: data.get('trace_provider') || 'manual',
    trace_required: data.get('trace_required') || 'false',
    evolution_types: data.get('evolution_types') || ''
  };
  status.textContent = '保存契约中';
  const response = await fetch('/api/changes/contract', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '契约保存失败';
    return;
  }
  status.textContent = '已保存并编译 ' + result.preview.package_id + '@' + result.preview.version;
  renderContractPreview(result.preview);
  await load();
});
document.getElementById('publish-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('publish-status');
  const data = new FormData(event.currentTarget);
  const useCloudConfig = event.submitter?.value === 'publish-cloud-config';
  let spec;
  if (!useCloudConfig) {
    try {
      spec = JSON.parse(data.get('spec_json'));
    } catch (error) {
      status.textContent = 'JSON 无效：' + error.message;
      return;
    }
  }
  const payload = {
    channel: data.get('channel') || 'latest',
    source: data.get('source') || 'workbench',
    spec_source: useCloudConfig ? 'cloud_config' : undefined,
    spec
  };
  status.textContent = useCloudConfig ? '使用 HarnessSpec 草稿发布中' : '发布中';
  const response = await fetch('/api/packages/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '发布失败';
    return;
  }
  status.textContent = '已发布 ' + result.package_id + '@' + result.version;
  await load();
});
document.getElementById('install-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('install-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    package_id: data.get('package_id'),
    version: data.get('version') || 'latest',
    scope: data.get('scope') || null,
    runtime_schema_version: Number(data.get('runtime_schema_version') || '1'),
    request: data.get('request') || 'Workbench package install'
  };
  status.textContent = '安装中';
  const response = await fetch('/api/packages/install', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '安装失败';
    return;
  }
  status.textContent = '已安装 ' + result.package_id + '@' + result.version;
  await load();
});
document.getElementById('instance-wizard-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('instance-wizard-status');
  const data = new FormData(event.currentTarget);
  const useCloudConfig = event.submitter?.value === 'instance-cloud-config';
  const payload = {
    change_id: data.get('change_id') || undefined,
    package_lock_path: data.get('package_lock_path') || undefined,
    request: data.get('request') || 'Instance Wizard from Workbench',
    environment: data.get('environment') || 'local',
    actor: data.get('actor') || 'workbench',
    approver: data.get('approver') || 'human',
    instance_config_source: useCloudConfig ? 'cloud_config' : undefined,
    instance_config: useCloudConfig ? undefined : {
      repo_set: parseRepoSetRows(data.get('repo_set')),
      target_paths: parseCsv(data.get('target_paths')),
      permissions: parsePermissionRows(data.get('permissions')),
      adapter_bindings: parseAdapterBindingRows(data.get('adapter_bindings')),
      secret_profile: {
        profile_id: data.get('secret_profile_id') || 'none',
        required: String(data.get('secret_required') || 'false').toLowerCase() === 'true',
        refs: []
      },
      delivery_settings: {
        mode: data.get('delivery_mode') || 'manual',
        auto_advance: String(data.get('auto_advance') || 'false').toLowerCase() === 'true'
      }
    }
  };
  status.textContent = useCloudConfig ? '使用 InstanceConfig 草稿生成 Instance' : '生成 Instance 中';
  const response = await fetch('/api/instances/wizard', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Instance Wizard 失败';
    return;
  }
  status.textContent = '已生成 Instance ' + result.instanceId;
  document.querySelector('#run-form [name="instance_id"]').value = result.instanceId;
  await load();
});
document.getElementById('run-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('run-status');
  const data = new FormData(event.currentTarget);
  const useCloudConfig = event.submitter?.value === 'run-cloud-config';
  const payload = {
    instance_id: useCloudConfig ? undefined : data.get('instance_id'),
    run_id: data.get('run_id') || undefined,
    request: useCloudConfig ? undefined : data.get('request') || 'Workbench run',
    run_request_source: useCloudConfig ? 'cloud_config' : undefined
  };
  status.textContent = useCloudConfig ? '使用 RunRequest 草稿启动 Run' : '启动中';
  const response = await fetch('/api/runs/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '启动 Run 失败';
    return;
  }
  status.textContent = '已启动 ' + result.runId;
  await load();
});
document.getElementById('run-actions-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const submitter = event.submitter;
  const action = submitter?.value ?? 'validate';
  const endpoint = action === 'recover-execute'
    ? '/api/runs/recover'
    : action === 'execute-stage'
      ? '/api/runs/execute-stage'
      : action === 'resume-stage'
        ? '/api/runs/resume-stage'
        : action === 'resume-auto-driver'
          ? '/api/runs/resume-auto-driver'
          : action === 'queue-auto-driver'
            ? '/api/runs/queue-auto-driver'
            : action === 'auto-driver-worker'
              ? '/api/runs/auto-driver-worker'
              : action === 'renew-auto-driver-lease'
                ? '/api/runs/renew-auto-driver-lease'
                : '/api/runs/' + action;
  const status = document.getElementById('run-action-status');
  const data = new FormData(event.currentTarget);
  let stageInputs = {};
  try {
    stageInputs = JSON.parse(data.get('stage_inputs_json') || '{}');
  } catch (error) {
    status.textContent = 'Stage inputs JSON invalid: ' + error.message;
    return;
  }
  const payload = {
    run_id: data.get('run_id') || 'latest',
    execute: action === 'recover-execute',
    inputs: stageInputs,
    auto_advance: data.get('stage_auto_advance') !== 'false'
  };
  status.textContent = action + ' 执行中';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || action + ' 失败';
    return;
  }
  status.textContent = action + ' ' + (result.status || result.plan?.status || result.run_id || 'ok');
  await load();
});
document.getElementById('cloud-sync-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('cloud-sync-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    run_id: data.get('run_id') || 'latest',
    project_id: data.get('project_id') || 'local',
    endpoint: data.get('endpoint') || undefined,
    token: data.get('token') || undefined,
    payload_path: data.get('payload_path') || undefined,
    dry_run: data.get('dry_run') === 'on'
  };
  status.textContent = 'Cloud Sync 执行中';
  const response = await fetch('/api/cloud-sync/run', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Cloud Sync 失败';
    return;
  }
  status.textContent = 'Cloud Sync ' + result.status + ' · ' + result.receipt_path;
  await load();
});
document.getElementById('audit-report-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('audit-report-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    run_id: data.get('run_id') || 'latest'
  };
  status.textContent = '生成中';
  const response = await fetch('/api/audit/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '审计报告生成失败';
    return;
  }
  status.textContent = '已生成 ' + result.report_id + ' · ' + result.status;
  await load();
  await loadAuditReportDetail(result.report_id);
});
document.getElementById('audit-report-anchor-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('audit-report-anchor-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    report_id: data.get('report_id') || 'latest',
    provider: data.get('provider') || 'local_append_only',
    provider_url: data.get('provider_url') || null
  };
  status.textContent = '锁定中';
  const response = await fetch('/api/audit/report/anchor', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '报告 hash 锁定失败';
    return;
  }
  status.textContent = '已锁定 ' + result.report_id + ' · ' + result.anchor_id;
  await load();
  await loadAuditReportDetail(result.report_id);
});
document.addEventListener('submit', async (event) => {
  if (event.target?.id !== 'receipt-online-verification-form') {
    return;
  }
  event.preventDefault();
  const form = event.target;
  const status = document.getElementById('receipt-online-verification-status');
  const data = new FormData(form);
  status.textContent = '正在在线重验 Receipt...';
  const response = await fetch('/api/audit/receipt/verify', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      anchor_kind: data.get('anchor_kind') || 'registry_audit_log',
      anchor_id: data.get('anchor_id') || 'latest',
      provider_url: data.get('provider_url'),
      actor: 'workbench'
    })
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Receipt 在线重验失败';
    return;
  }
  status.textContent = 'receipt ' + result.status + ' · inclusion ' + (result.inclusion_proof?.status || 'unknown');
  await load();
});
document.addEventListener('submit', async (event) => {
  if (event.target?.id !== 'provider-refresh-recovery-form') {
    return;
  }
  event.preventDefault();
  const form = event.target;
  const status = document.getElementById('provider-refresh-recovery-status');
  const data = new FormData(form);
  status.textContent = '正在生成 Provider refresh recovery plan...';
  const response = await fetch('/api/trust/jwks-refresh-recovery', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      provider_id: data.get('provider_id') || null,
      key_id: data.get('key_id') || null,
      public_key_jwks_url: data.get('public_key_jwks_url') || null,
      execute: data.get('execute') === 'on',
      actor: 'workbench'
    })
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Provider refresh recovery 失败';
    return;
  }
  status.textContent = 'recovery ' + result.status + ' · actions ' + result.action_count + ' · executed ' + result.executed_action_count;
  await load();
});
document.addEventListener('submit', async (event) => {
  if (event.target?.id !== 'provider-pin-policy-form') {
    return;
  }
  event.preventDefault();
  const form = event.target;
  const status = document.getElementById('provider-pin-policy-status');
  const data = new FormData(form);
  status.textContent = '正在保存 Provider pin policy...';
  const response = await fetch('/api/trust/jwks-pin-policy', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      provider_id: data.get('provider_id'),
      key_id: data.get('key_id'),
      endpoint_origin: data.get('endpoint_origin') || null,
      public_key_pin_hash: data.get('public_key_pin_hash'),
      status: data.get('status') || 'active',
      reason: data.get('reason') || '',
      actor: 'workbench'
    })
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Provider pin policy 保存失败';
    return;
  }
  status.textContent = 'pin policy ' + result.status + ' · rule ' + result.rule_id;
  await load();
});
document.getElementById('approval-decision-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('approval-decision-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    run_id: data.get('run_id') || 'latest',
    approval_id: data.get('approval_id'),
    decision: data.get('decision') || 'approve',
    approver: data.get('approver') || 'reviewer',
    reason: data.get('reason') || ''
  };
  status.textContent = '记录中';
  const response = await fetch('/api/approvals/decide', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '审批决策失败';
    return;
  }
  status.textContent = '已记录 ' + result.approval_id + ' 为 ' + result.status;
  await load();
});
document.getElementById('evidence-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evidence-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    run_id: data.get('run_id') || 'latest',
    subject: data.get('subject'),
    exit_code: Number(data.get('exit_code')),
    stdout: data.get('stdout') || '',
    stderr: data.get('stderr') || ''
  };
  status.textContent = '提交中';
  const response = await fetch('/api/evidence/command-result', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Evidence 提交失败';
    return;
  }
  status.textContent = '已提交 ' + result.record.evidence_id;
  if (data.get('validate_after_submit') === 'on') {
    await validateAfterSubmit(payload.run_id, status);
  }
  await load();
});
document.getElementById('file-evidence-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('file-evidence-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    run_id: data.get('run_id') || 'latest',
    subject: data.get('subject'),
    path: data.get('artifact_path')
  };
  status.textContent = '提交中';
  const response = await fetch('/api/evidence/file-artifact', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '文件 Evidence 提交失败';
    return;
  }
  status.textContent = '已提交 ' + result.record.evidence_id;
  if (data.get('validate_after_submit') === 'on') {
    await validateAfterSubmit(payload.run_id, status);
  }
  await load();
});
document.getElementById('adapter-invoke-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('adapter-invoke-status');
  const data = new FormData(event.currentTarget);
  let output;
  let input;
  try {
    output = JSON.parse(data.get('output_json') || '{}');
    input = JSON.parse(data.get('input_json') || '{}');
  } catch (error) {
    status.textContent = 'JSON 无效：' + error.message;
    return;
  }
  const executeAdapter = data.get('execute_adapter') === 'on';
  const payload = {
    run_id: data.get('run_id') || 'latest',
    adapter_id: data.get('adapter_id'),
    operation: data.get('operation'),
    capability: data.get('capability'),
    subject: data.get('subject'),
    status: data.get('status') || 'success',
    execute_adapter: executeAdapter,
    input,
    output
  };
  status.textContent = '调用中';
  const response = await fetch('/api/adapters/invoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Adapter 调用失败';
    return;
  }
  status.textContent = '已记录 ' + result.record.evidence_id;
  if (data.get('validate_after_submit') === 'on') {
    await validateAfterSubmit(payload.run_id, status);
  }
  await load();
});

async function validateAfterSubmit(runId, status) {
  status.textContent += ' · 校验中';
  const response = await fetch('/api/runs/validate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ run_id: runId })
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent += ' · 校验失败：' + (result.error || 'unknown');
    return;
  }
  status.textContent += ' · 校验 ' + (result.status || 'ok');
}
document.getElementById('context-action-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('context-action-status');
  const data = new FormData(event.currentTarget);
  const action = data.get('action') || 'distill';
  const endpoints = {
    distill: '/api/contexts/distill',
    unload: '/api/contexts/unload',
    promote: '/api/contexts/promote',
    'validate-drift': '/api/contexts/validate-drift',
    govern: '/api/contexts/govern'
  };
  const endpoint = endpoints[action];
  if (!endpoint) {
    status.textContent = '未知 Context 动作：' + action;
    return;
  }
  const payload = {
    run_id: data.get('run_id') || 'latest',
    context_id: data.get('context_id'),
    decision: data.get('decision') || 'approve',
    reviewer: data.get('reviewer') || 'reviewer',
    target_kind: data.get('target_kind') || 'preference',
    summary: data.get('summary') || undefined,
    reason: data.get('reason') || '',
    target: data.get('target') || undefined
  };
  status.textContent = '执行中';
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Context 动作失败';
    return;
  }
  status.textContent = '已执行 ' + action + '：' + (result.context_id || result.run_id);
  await load();
});
document.getElementById('trace-pull-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('trace-pull-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    run_id: data.get('run_id') || 'latest',
    provider: data.get('provider') || 'ccrt',
    from: data.get('from') || 'rest',
    base_url: data.get('base_url') || undefined,
    db_path: data.get('db_path') || undefined,
    session_id: data.get('session_id') || undefined,
    trace_id: data.get('trace_id') || undefined,
    limit: Number(data.get('limit') || '200'),
    label: data.get('label') || 'Workbench trace pull'
  };
  status.textContent = '拉取中';
  const response = await fetch('/api/traces/pull', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || 'Trace 拉取失败';
    return;
  }
  status.textContent = '已拉取 ' + result.record_count + ' 条 Trace 记录';
  await load();
});
document.getElementById('evolution-extract-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evolution-extract-status');
  const data = new FormData(event.currentTarget);
  const payload = { run_id: data.get('run_id') || 'latest' };
  status.textContent = '提取中';
  const response = await fetch('/api/evolution/extract', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '提取失败';
    return;
  }
  const first = result.candidates?.[0]?.candidate_id;
  if (first) {
    document.querySelector('#evolution-review-form [name="candidate_id"]').value = first;
    document.querySelector('#evolution-promote-form [name="candidate_id"]').value = first;
  }
  status.textContent = '已提取 ' + (result.candidates?.length ?? 0) + ' 个候选';
  await load();
});
document.getElementById('evolution-governance-extract-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evolution-governance-extract-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    report_id: data.get('report_id') || 'latest',
    min_occurrences: Number(data.get('min_occurrences') || 2),
    reasons: data.get('reasons') || ''
  };
  status.textContent = '提取中';
  const response = await fetch('/api/evolution/extract-governance', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '提取失败';
    return;
  }
  const first = result.candidates?.[0]?.candidate_id;
  if (first) {
    document.querySelector('#evolution-review-form [name="candidate_id"]').value = first;
    document.querySelector('#evolution-promote-form [name="candidate_id"]').value = first;
  }
  status.textContent = '已提取 ' + (result.candidates?.length ?? 0) + ' 个治理候选';
  await load();
});
document.getElementById('evolution-review-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evolution-review-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    candidate_id: data.get('candidate_id'),
    decision: data.get('decision') || 'accept',
    reviewer: data.get('reviewer') || 'reviewer',
    reason: data.get('reason') || ''
  };
  status.textContent = '评审中';
  const response = await fetch('/api/evolution/review', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '评审失败';
    return;
  }
  status.textContent = '已评审 ' + result.candidate_id + ' 为 ' + result.status;
  await load();
});
document.getElementById('evolution-promote-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evolution-promote-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    candidate_id: data.get('candidate_id'),
    target: data.get('target') || undefined
  };
  status.textContent = '提升中';
  const response = await fetch('/api/evolution/promote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '提升失败';
    return;
  }
  const candidateId = result.candidate_id || payload.candidate_id;
  if (candidateId) {
    document.querySelector('#evolution-draft-review-form [name="candidate_id"]').value = candidateId;
    document.querySelector('#evolution-draft-apply-form [name="candidate_id"]').value = candidateId;
  }
  if (result.draft_kind) {
    document.querySelector('#evolution-draft-review-form [name="draft_kind"]').value = result.draft_kind;
    document.querySelector('#evolution-draft-apply-form [name="draft_kind"]').value = result.draft_kind;
  }
  status.textContent = '已提升 ' + result.candidate_id + ' 到 ' + result.target;
  await load();
});
document.getElementById('evolution-draft-review-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evolution-draft-review-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    candidate_id: data.get('candidate_id'),
    draft_kind: data.get('draft_kind') || 'policies',
    decision: data.get('decision') || 'accept',
    reviewer: data.get('reviewer') || 'reviewer',
    reason: data.get('reason') || ''
  };
  status.textContent = '评审中';
  const response = await fetch('/api/evolution/draft-review', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '评审失败';
    return;
  }
  status.textContent = '已评审草案为 ' + result.status;
  await load();
});
document.getElementById('evolution-draft-apply-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = document.getElementById('evolution-draft-apply-status');
  const data = new FormData(event.currentTarget);
  const payload = {
    candidate_id: data.get('candidate_id'),
    draft_kind: data.get('draft_kind') || 'policies',
    actor: data.get('actor') || 'workbench'
  };
  status.textContent = '应用中';
  const response = await fetch('/api/evolution/draft-apply', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json();
  if (!response.ok) {
    status.textContent = result.error || '应用失败';
    return;
  }
  status.textContent = '已应用草案到 ' + result.target_path;
  await load();
});
load().catch((error) => {
  document.body.innerHTML = '<main class="layout"><div class="panel"><div class="empty">' + escapeHtml(error.message) + '</div></div></main>';
});`;
}

function sendHtml(response, body) {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  response.end(body);
}

function sendCss(response, body) {
  response.writeHead(200, { 'content-type': 'text/css; charset=utf-8' });
  response.end(body);
}

function sendJs(response, body) {
  response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
  response.end(body);
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(`${JSON.stringify(body, null, 2)}\n`);
}

async function resolveHarnessSpecInput({ root, body }) {
  if (body.spec_source === 'cloud_config' || body.use_cloud_config === true) {
    return (await loadCloudConfig({ root, configType: 'harness_spec' })).config;
  }
  return parseOptionalJsonField(body.spec, body.spec_json, null) ?? parsePackageSpec(body);
}

async function resolveInstanceConfigInput({ root, body }) {
  if (body.instance_config_source === 'cloud_config' || body.use_cloud_instance_config === true) {
    return adaptCloudInstanceConfig((await loadCloudConfig({ root, configType: 'instance_config' })).config);
  }
  return parseInstanceWizardConfig(body);
}

async function resolveRunRequestInput({ root, body }) {
  if (body.run_request_source === 'cloud_config' || body.use_cloud_run_request === true) {
    return (await loadCloudConfig({ root, configType: 'run_request' })).config;
  }
  return parseOptionalJsonField(body.run_request, body.run_request_json, null);
}

function adaptCloudInstanceConfig(config) {
  return {
    ...config,
    repo_set: (config.repo_set ?? []).map((repo) => ({
      ...repo,
      root: repo.root ?? repo.path ?? '.'
    }))
  };
}

function parsePackageSpec(body) {
  if (body.spec && typeof body.spec === 'object' && !Array.isArray(body.spec)) {
    return body.spec;
  }
  if (typeof body.spec_json === 'string') {
    return JSON.parse(body.spec_json);
  }
  throw new Error('Package spec is required');
}

function parseOptionalJsonField(objectValue, stringValue, fallback) {
  if (objectValue && typeof objectValue === 'object' && !Array.isArray(objectValue)) {
    return objectValue;
  }
  if (typeof stringValue === 'string' && stringValue.trim() !== '') {
    return JSON.parse(stringValue);
  }
  return fallback;
}

function normalizeTags(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function parseInstanceWizardConfig(body) {
  if (body.instance_config && typeof body.instance_config === 'object' && !Array.isArray(body.instance_config)) {
    return body.instance_config;
  }
  if (typeof body.instance_config_json === 'string' && body.instance_config_json.trim() !== '') {
    return JSON.parse(body.instance_config_json);
  }
  const hasWizardFields = [
    'repo_set',
    'target_paths',
    'permissions',
    'adapter_bindings',
    'secret_profile_id',
    'secret_required',
    'delivery_mode',
    'auto_advance'
  ].some((key) => body[key] !== undefined && body[key] !== null && body[key] !== '');
  if (!hasWizardFields) {
    return null;
  }
  return {
    repo_set: parseRepoSetRows(body.repo_set),
    target_paths: normalizeCsv(body.target_paths),
    permissions: parsePermissionRows(body.permissions),
    adapter_bindings: parseAdapterBindingRows(body.adapter_bindings),
    secret_profile: {
      profile_id: stringOrDefault(body.secret_profile_id, 'none'),
      required: parseBooleanValue(body.secret_required),
      refs: []
    },
    delivery_settings: {
      mode: stringOrDefault(body.delivery_mode, 'manual'),
      auto_advance: parseBooleanValue(body.auto_advance)
    }
  };
}

function normalizeCsv(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  return String(value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
}

function parseRepoSetRows(value) {
  if (Array.isArray(value)) {
    return value;
  }
  return String(value ?? '').split(/\r?\n/).map((row, index) => {
    const [repo_id, root, branch, role] = row.split('|').map((part) => part.trim());
    if (!repo_id && !root && !branch && !role) {
      return null;
    }
    return {
      repo_id: repo_id || (index === 0 ? 'primary' : `repo-${index + 1}`),
      root: root || '.',
      branch: branch || null,
      role: role || (index === 0 ? 'primary' : 'dependency')
    };
  }).filter(Boolean);
}

function parsePermissionRows(value) {
  if (Array.isArray(value)) {
    return value;
  }
  return String(value ?? '').split(/\r?\n/).map((row) => {
    const [capability, resource_scope, effect, enforceability] = row.split('|').map((part) => part.trim());
    if (!capability && !resource_scope && !effect && !enforceability) {
      return null;
    }
    return {
      capability: capability || '*',
      resource_scope: resource_scope || 'repo',
      effect: effect || 'allow',
      enforceability: enforceability || 'observed'
    };
  }).filter(Boolean);
}

function parseAdapterBindingRows(value) {
  if (Array.isArray(value)) {
    return value;
  }
  return String(value ?? '').split(/\r?\n/).map((row) => {
    const [adapter_id, kind, trust_level, operations] = row.split('|').map((part) => part.trim());
    if (!adapter_id && !kind && !trust_level && !operations) {
      return null;
    }
    return {
      adapter_id: adapter_id || 'codeagentcli',
      kind: kind || 'runtime_host',
      trust_level: trust_level || 'local',
      operations: normalizeCsv(operations || '')
    };
  }).filter(Boolean);
}

function parseBooleanValue(value) {
  if (typeof value === 'boolean') {
    return value;
  }
  return String(value ?? 'false').toLowerCase() === 'true';
}

function resolveWorkspaceFilePath(root, value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error('Evidence artifact path is required');
  }
  const workspaceRoot = resolve(root);
  const candidate = resolve(workspaceRoot, value);
  const relativePath = relative(workspaceRoot, candidate);
  if (relativePath === '' || relativePath.startsWith('..') || relativePath.includes(':')) {
    throw new Error(`Artifact path must stay inside the workspace: ${value}`);
  }
  return candidate;
}

async function readRequestJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text === '') {
    return {};
  }
  return JSON.parse(text);
}

function safeSegment(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Invalid ${label}: value is required`);
  }
  if (
    value.includes('..') ||
    value.includes('/') ||
    value.includes('\\') ||
    /^[a-zA-Z]:/.test(value) ||
    !/^[A-Za-z0-9._-]+$/.test(value)
  ) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return value;
}

function stringOrDefault(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

async function writeTextFile(path, text) {
  await writeFile(path, text.endsWith('\n') ? text : `${text}\n`, 'utf8');
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
