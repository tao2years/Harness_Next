import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonFile } from '../core/fs.mjs';
import { sha256Hex } from '../core/hash.mjs';
import { loadAdapterRegistry } from '../runtime/adapter-registry.mjs';
import { buildCloudConfigCenter } from '../runtime/cloud-config.mjs';
import { listEvidence, listPackages, listTemplates } from '../runtime/kernel.mjs';
import { readEvents, validateEventChain } from '../runtime/events.mjs';

export async function buildWorkbenchSnapshot({ root }) {
  const harnessRoot = join(root, '.harness');
  const packageSummary = await listPackages({ root });
  const templateSummary = await listTemplates({ root });
  const changes = await readChanges(harnessRoot);
  const instances = await readInstances(harnessRoot);
  const evidence = await readEvidence(root, harnessRoot);
  const traces = await readTraces(harnessRoot);
  const adapters = await readAdapters();
  const runs = await readRuns(harnessRoot, evidence, traces);
  const approvals = summarizeWorkbenchApprovals(runs);
  const autoDriverScheduler = await readAutoDriverScheduler(harnessRoot);
  const taskScheduler = await readTaskScheduler(harnessRoot);
  const contexts = await readContexts(harnessRoot);
  const recovery = await readRecovery(harnessRoot);
  const lifecycles = await readLifecycles(harnessRoot);
  const evolution = await readEvolution(harnessRoot);
  const governance = await readGovernanceAudit(harnessRoot, instances, runs, evidence);
  const traceGraphs = await readTraceGraphs(harnessRoot, evidence, traces, governance.audit);
  const cloudConfigs = {
    ...await buildCloudConfigCenter({ root }),
    pulls: await readCloudConfigPullReceipts(harnessRoot),
    releases: await readCloudConfigReleases(harnessRoot)
  };
  const latestRun = await readJsonFile(join(harnessRoot, 'latest-run.json'), null);

  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    workspace: {
      root,
      harness_root: harnessRoot
    },
    templates: templateSummary.templates,
    packages: packageSummary.packages,
    changes,
    adapters,
    instances,
    runs,
    approvals,
    auto_driver_scheduler: autoDriverScheduler,
    task_scheduler: taskScheduler,
    contexts,
    evidence,
    traces,
    trace_graphs: traceGraphs,
    recovery,
    lifecycles,
    evolution,
    cloud_configs: cloudConfigs,
    governance,
    latest_run: latestRun
      ? runs.find((run) => run.run_id === latestRun.run_id) ?? { run_id: latestRun.run_id }
      : null
  };
}

async function readGovernanceAudit(harnessRoot, instances = [], runs = [], evidenceGroups = []) {
  const registryRoot = join(harnessRoot, 'registry');
  const eventsPath = join(registryRoot, 'events.jsonl');
  const registryEvents = await readRegistryEvents(eventsPath);
  const anchors = await readAuditAnchors(registryRoot);
  const policySnapshots = await readPackagePolicySnapshots(registryRoot, {
    events: registryEvents.events,
    latestAnchor: anchors.latest
  });
  const instanceScopes = instances.map(summarizeInstanceGovernanceScope);
  const runScopes = runs.map(summarizeRunGovernanceScope);
  const policyViolations = summarizePolicyViolations(evidenceGroups);
  const latestReport = await readLatestGovernanceAuditReport(harnessRoot);
  const reportAnchors = await readGovernanceReportAnchors(harnessRoot);
  const anchorProviders = await readAnchorProviderTrust(harnessRoot);
  const providerJwksPinPolicies = await readProviderJwksPinPolicies(harnessRoot);
  const providerKeyRefreshes = await readAnchorProviderKeyRefreshes(harnessRoot);
  const providerKeyRefreshRecoveries = await readAnchorProviderKeyRefreshRecoveries(harnessRoot);
  const providerKeyStatuses = await readAnchorProviderKeyStatuses(harnessRoot);
  const providerX509Verifications = await readAnchorProviderX509Verifications(harnessRoot);
  const anchorReceiptVerifications = await readAnchorReceiptVerifications(harnessRoot);
  const formalizedEvolutionGovernance = await readFormalizedEvolutionGovernance(harnessRoot);
  return {
    audit: {
      registry_event_log: registryEvents.log,
      registry_events: registryEvents.events,
      latest_anchor: anchors.latest,
      anchor_chain: anchors.chain,
      latest_report_anchor: reportAnchors.latest,
      report_anchor_chain: reportAnchors.chain,
      anchor_providers: anchorProviders,
      provider_jwks_pin_policies: providerJwksPinPolicies,
      provider_key_refreshes: providerKeyRefreshes,
      provider_key_refresh_recoveries: providerKeyRefreshRecoveries,
      provider_key_statuses: providerKeyStatuses,
      provider_x509_verifications: providerX509Verifications,
      anchor_receipt_verifications: anchorReceiptVerifications,
      formalized_evolution_governance: formalizedEvolutionGovernance,
      package_events: registryEvents.events.filter((event) => event.type?.startsWith('package.')),
      policy_snapshots: policySnapshots,
      instance_scopes: instanceScopes,
      run_scopes: runScopes,
      policy_violations: policyViolations,
      latest_report: latestReport,
      coverage: {
        ...summarizeGovernanceCoverage({
          registryEvents,
          anchors,
          reportAnchors,
          anchorProviders,
          providerJwksPinPolicies,
          providerKeyRefreshes,
          providerKeyRefreshRecoveries,
          providerKeyStatuses,
          providerX509Verifications,
          anchorReceiptVerifications,
          formalizedEvolutionGovernance,
          policySnapshots,
          instanceScopes,
          runScopes,
          policyViolations
        }),
        ...pickTaskRuntimeCoverage(latestReport?.coverage ?? {})
      }
    }
  };
}

function pickTaskRuntimeCoverage(coverage) {
  const keys = [
    'task_scheduler_tick_count',
    'task_scheduler_event_count',
    'task_scheduler_latest_failed_stale_job_count',
    'task_scheduler_latest_auto_enqueued_job_count',
    'task_scheduler_daemon_status',
    'task_scheduler_daemon_failed_count',
    'task_queue_job_count',
    'task_queue_failed_count',
    'task_scheduler_stale_failed_job_count',
    'task_lease_count',
    'task_lease_active_count',
    'task_lease_expired_count',
    'task_lease_conflict_count',
    'task_duplicate_skip_count'
  ];
  return Object.fromEntries(keys.map((key) => [key, coverage[key]]).filter(([, value]) => value !== undefined));
}

export async function buildEvidenceDetail({ root, runId, evidenceId }) {
  const harnessRoot = join(root, '.harness');
  const runDir = join(harnessRoot, 'runs', runId);
  const records = await listEvidence({ root, runId });
  const record = records.find((item) => item.evidence_id === evidenceId);
  if (!record) {
    throw new Error(`Evidence record not found: ${evidenceId}`);
  }
  const events = await readRunEvents(runDir);
  const traces = await readRunTraceBundles(runDir);
  return {
    run_id: runId,
    record: summarizeEvidenceRecord(record),
    producer_event: summarizeEvent(events.find((event) => event.event_hash === record.producer_event_id)),
    created_event: summarizeEvent(
      events.find((event) => event.type === 'evidence.created' && (event.evidence_refs ?? []).includes(record.evidence_id))
    ),
    related_traces: traces.map(summarizeTraceBundle),
    related_trace_records: findRelatedTraceRecordsForEvidence(traces, record)
  };
}

export async function buildEventDetail({ root, runId, eventHash }) {
  const harnessRoot = join(root, '.harness');
  const runDir = join(harnessRoot, 'runs', runId);
  const events = await readRunEvents(runDir);
  const event = events.find((item) => item.event_hash === eventHash);
  if (!event) {
    throw new Error(`Event not found: ${eventHash}`);
  }
  const records = await listEvidence({ root, runId });
  const traces = await readRunTraceBundles(runDir);
  const executions = await readJsonFiles(join(runDir, 'recovery', 'executions'));
  const execution = executions.find((item) => item.execution_id === event.result?.execution_id);
  return {
    run_id: runId,
    event: summarizeEvent(event),
    related_evidence: records
      .filter((record) => (event.evidence_refs ?? []).includes(record.evidence_id))
      .map(summarizeEvidenceRecord),
    related_traces: traces
      .filter((trace) => (event.trace_refs ?? []).includes(trace.trace_id))
      .map(summarizeTraceBundle),
    recovery: execution ? summarizeRecoveryExecution(execution) : null
  };
}

export async function buildTraceDetail({ root, runId, traceId }) {
  const harnessRoot = join(root, '.harness');
  const runDir = join(harnessRoot, 'runs', runId);
  const bundle = await readJsonFile(join(runDir, 'traces', `${traceId}.json`), null);
  if (!bundle) {
    throw new Error(`Trace bundle not found: ${traceId}`);
  }
  const events = await readRunEvents(runDir);
  const records = await listEvidence({ root, runId });
  const traceCorrelationIds = correlationIdsForTraceBundle(bundle);
  return {
    run_id: runId,
    trace: summarizeTraceBundle(bundle),
    related_events: events
      .filter((event) => (event.trace_refs ?? []).includes(traceId) || eventMatchesCorrelation(event, traceCorrelationIds))
      .map(summarizeEvent),
    related_evidence: records
      .filter((record) => evidenceMatchesTraceBundle(record, bundle))
      .map(summarizeEvidenceRecord)
  };
}

export async function buildContextDetail({ root, runId, contextId }) {
  const harnessRoot = join(root, '.harness');
  const runDir = join(harnessRoot, 'runs', runId);
  const contextGroups = await readContexts(harnessRoot);
  const group = contextGroups.find((item) => item.run_id === runId);
  const context = group?.items?.find((item) => item.context_id === contextId);
  if (!context) {
    throw new Error(`Context item not found: ${contextId}`);
  }

  const events = await readRunEvents(runDir);
  const contextEvents = events.filter((event) => eventMatchesContext(event, context));
  const evidenceRecords = await listEvidence({ root, runId });
  const relatedEvidence = evidenceRecords.filter((record) => evidenceMatchesContext(record, context, contextEvents));
  const traces = await readRunTraceBundles(runDir);
  const relatedTraceBundles = traces.filter((bundle) => traceBundleMatchesContext(bundle, context, relatedEvidence, contextEvents));
  const approvals = await readJsonFiles(join(runDir, 'approvals'));
  const recoveryPlan = await readJsonFile(join(runDir, 'recovery', 'plan.json'), null);
  const recoveryExecutions = await readJsonFiles(join(runDir, 'recovery', 'executions'));
  const relatedRecovery = summarizeContextRecovery(recoveryPlan, recoveryExecutions, approvals, context);
  const auditReport = await readLatestGovernanceAuditReportBody(harnessRoot);
  const auditFindings = auditReport?.report
    ? (auditReport.report.findings ?? [])
      .map((finding, index) => summarizeAuditFinding(finding, index))
      .filter((finding) => auditFindingMatchesContext(finding, context))
    : [];

  return {
    run_id: runId,
    context_id: contextId,
    item: context,
    lifecycle_events: contextEvents.map(summarizeEvent),
    related_evidence: relatedEvidence.map(summarizeEvidenceRecord),
    related_traces: relatedTraceBundles.map(summarizeTraceBundle),
    related_recovery: relatedRecovery,
    audit_report: auditReport?.report ? summarizeGovernanceAuditReport(auditReport.report, auditReport.path) : null,
    audit_findings: auditFindings
  };
}

export async function buildLifecycleDetail({ root, lifecycleId = 'latest' }) {
  const harnessRoot = join(root, '.harness');
  const lifecycleRoot = join(harnessRoot, 'lifecycle');
  const latest = await readJsonFile(join(lifecycleRoot, 'latest.json'), null);
  const lifecyclePath = lifecycleId === 'latest'
    ? latest?.lifecycle_path
    : join(lifecycleRoot, lifecycleId, 'lifecycle.json');
  const record = lifecyclePath ? await readJsonFile(lifecyclePath, null) : null;
  if (!record) {
    throw new Error(`Lifecycle record not found: ${lifecycleId}`);
  }
  const resolvedLifecycleId = record.lifecycle_id ?? lifecycleId;
  const eventsPath = record.events_path ?? join(lifecycleRoot, resolvedLifecycleId, 'events.jsonl');
  const lifecycleEvents = await readEvents(eventsPath);
  const eventValidation = lifecycleEvents.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const evidenceGroups = await readEvidence(root, harnessRoot);
  const traces = await readTraces(harnessRoot);
  const runs = await readRuns(harnessRoot, evidenceGroups, traces);
  const contexts = await readContexts(harnessRoot);
  const recovery = await readRecovery(harnessRoot);
  const evolution = await readEvolution(harnessRoot);
  const auditReport = await readLatestGovernanceAuditReportBody(harnessRoot);
  const autoDriverScheduler = await readAutoDriverScheduler(harnessRoot);
  const runId = record.run?.run_id ?? null;
  const run = runId ? runs.find((item) => item.run_id === runId) ?? null : null;
  const runEvidence = runId ? evidenceGroups.find((item) => item.run_id === runId)?.records ?? [] : [];
  const runTraces = runId ? traces.find((item) => item.run_id === runId)?.bundles ?? [] : [];
  const runContext = runId ? contexts.find((item) => item.run_id === runId) ?? null : null;
  const runRecovery = runId ? recovery.find((item) => item.run_id === runId) ?? null : null;
  const runEvents = runId ? await readRunEvents(join(harnessRoot, 'runs', runId)) : [];
  const taskRuntime = runId
    ? run?.task_runtime ?? await readRunTaskRuntime(join(harnessRoot, 'runs', runId))
    : null;
  const relatedEvolution = summarizeLifecycleEvolution(evolution, runId, runEvidence);
  const lifecycleRecovery = summarizeLifecycleRecovery({
    run,
    runEvents,
    recovery: runRecovery,
    autoDriverScheduler
  });
  const auditFindings = auditReport?.report
    ? (auditReport.report.findings ?? [])
      .map((finding, index) => summarizeAuditFinding(finding, index))
      .filter((finding) => lifecycleFindingMatchesRun(finding, runId, runEvidence))
    : [];

  return {
    lifecycle: {
      lifecycle_id: resolvedLifecycleId,
      status: record.status ?? 'unknown',
      request: record.request ?? '',
      source: record.source ?? null,
      actor: record.actor ?? null,
      started_at: record.started_at ?? null,
      updated_at: record.updated_at ?? null,
      package: record.package ?? null,
      instance: record.instance ?? null,
      run: record.run ?? null,
      lifecycle_path: lifecyclePath,
      events_path: eventsPath,
      event_log: {
        status: lifecycleEvents.length === 0 ? 'empty' : eventValidation.ok ? 'valid' : 'invalid',
        event_count: lifecycleEvents.length,
        head_event_hash: lifecycleEvents.at(-1)?.event_hash ?? null,
        failure_count: eventValidation.failures.length,
        failures: eventValidation.failures
      }
    },
    lifecycle_events: lifecycleEvents.map(summarizeEvent),
    run: run ? summarizeAuditRunDetail(run) : null,
    run_events: runEvents.map(summarizeEvent),
    task_runtime: taskRuntime,
    task_graph: run?.task_graph ?? null,
    evidence: runEvidence,
    traces: runTraces,
    context: runContext,
    recovery: runRecovery,
    lifecycle_recovery: lifecycleRecovery,
    evolution: relatedEvolution,
    audit_report: auditReport?.report ? summarizeGovernanceAuditReport(auditReport.report, auditReport.path) : null,
    audit_findings: auditFindings
  };
}

function summarizeLifecycleRecovery({ run, runEvents = [], recovery = null, autoDriverScheduler = null }) {
  const autoDriver = run?.auto_driver ?? {};
  const queue = autoDriver.queue ?? [];
  const schedulerResult = run?.run_id
    ? (autoDriverScheduler?.latest?.results ?? []).find((result) => result.run_id === run.run_id) ?? null
    : null;
  const eventCounts = countLifecycleRecoveryEvents(runEvents);
  const failedQueue = queue.filter((job) => job.status === 'failed');
  const runningQueue = queue.filter((job) => job.status === 'running');
  const pendingQueue = queue.filter((job) => job.status === 'pending');
  const recoveryExecutions = recovery?.executions ?? [];
  const phases = [
    {
      phase_id: 'run',
      title: 'Runtime Run',
      status: run?.status ?? 'missing',
      current_stage: run?.current_stage ?? null,
      blocked_reason: run?.blocked_reason ?? null
    },
    {
      phase_id: 'auto_driver_queue',
      title: 'Auto Driver Queue',
      status: failedQueue.length > 0
        ? 'failed'
        : runningQueue.length > 0
          ? 'running'
          : pendingQueue.length > 0
            ? 'pending'
            : autoDriver.latest_lease?.status ?? 'idle',
      pending_count: pendingQueue.length,
      running_count: runningQueue.length,
      failed_count: failedQueue.length,
      heartbeat_count: eventCounts.worker_heartbeat,
      requeued_count: eventCounts.scheduler_requeued,
      stale_failure_count: eventCounts.scheduler_failed_stale_job,
      latest_lease_status: autoDriver.latest_lease?.status ?? null
    },
    {
      phase_id: 'auto_driver_scheduler',
      title: 'Auto Driver Scheduler',
      status: schedulerResult?.status ?? autoDriverScheduler?.latest?.status ?? 'idle',
      scheduler_id: autoDriverScheduler?.latest?.scheduler_id ?? null,
      processed_job_count: schedulerResult?.worker?.processed_count ?? 0,
      requeued_count: schedulerResult?.reconciliation?.requeued_count ?? 0,
      failed_stale_count: schedulerResult?.reconciliation?.failed_count ?? 0,
      latest_tick_status: autoDriverScheduler?.latest?.status ?? null
    },
    {
      phase_id: 'recovery',
      title: 'Recovery Plan',
      status: recovery?.plan?.status ?? (recoveryExecutions.length > 0 ? 'executed' : 'idle'),
      recovery_id: recovery?.plan?.recovery_id ?? null,
      failure_code: recovery?.plan?.failure_code ?? null,
      action_count: recovery?.plan?.next_actions?.length ?? 0,
      execution_count: recoveryExecutions.length
    }
  ];
  const status = phases.some((phase) => ['failed', 'blocked'].includes(phase.status))
    ? 'needs_recovery'
    : phases.some((phase) => ['pending', 'running', 'approval_required'].includes(phase.status))
      ? 'in_progress'
      : run?.status === 'completed'
        ? 'completed'
        : 'observed';
  return {
    status,
    phase_count: phases.length,
    event_counts: eventCounts,
    recommended_actions: recommendedLifecycleRecoveryActions({ run, phases }),
    phases
  };
}

function countLifecycleRecoveryEvents(events) {
  const interesting = {
    worker_heartbeat: 'run.auto_driver.worker_heartbeat',
    scheduler_requeued: 'run.auto_driver.scheduler_requeued',
    scheduler_failed_stale_job: 'run.auto_driver.scheduler_failed_stale_job',
    lease_expired: 'run.auto_driver.lease_expired',
    lease_renewed: 'run.auto_driver.lease_renewed',
    paused: 'run.auto_driver.paused',
    resumed: 'run.auto_driver.resumed'
  };
  return Object.fromEntries(
    Object.entries(interesting).map(([key, type]) => [
      key,
      events.filter((event) => event.type === type).length
    ])
  );
}

function recommendedLifecycleRecoveryActions({ run, phases }) {
  const actions = [];
  const queuePhase = phases.find((phase) => phase.phase_id === 'auto_driver_queue');
  const schedulerPhase = phases.find((phase) => phase.phase_id === 'auto_driver_scheduler');
  const recoveryPhase = phases.find((phase) => phase.phase_id === 'recovery');
  if (queuePhase?.failed_count > 0 || schedulerPhase?.failed_stale_count > 0) {
    actions.push('review_auto_driver_stale_failure');
  }
  if (queuePhase?.pending_count > 0) {
    actions.push('run_auto_driver_scheduler');
  }
  if (run?.status === 'blocked' || recoveryPhase?.recovery_id) {
    actions.push('review_recovery_plan');
  }
  if (run?.status === 'approval_required' || queuePhase?.latest_lease_status === 'paused') {
    actions.push('resolve_pending_approval');
  }
  return actions;
}

export async function buildGovernanceAuditReportDetail({ root, reportId = 'latest', findingIndex = null, findingId = null }) {
  const harnessRoot = join(root, '.harness');
  const reportsDir = join(harnessRoot, 'reports', 'governance-audit');
  const latest = await readJsonFile(join(reportsDir, 'latest.json'), null);
  const reportPath = reportId === 'latest'
    ? latest?.report_path
    : join(reportsDir, `${reportId}.json`);
  const report = reportPath ? await readJsonFile(reportPath, null) : null;
  if (!report) {
    throw new Error(`Governance audit report not found: ${reportId}`);
  }
  const findings = (report.findings ?? []).map((finding, index) => summarizeAuditFinding(finding, index));
  const selectedIndex = Number.isInteger(findingIndex) ? findingIndex : null;
  const selectedFinding = findingId
    ? findings.find((finding) => finding.finding_id === findingId)
    : selectedIndex == null ? null : findings[selectedIndex] ?? null;
  if ((selectedIndex != null || findingId) && !selectedFinding) {
    throw new Error(`Governance audit finding not found: ${findingId ?? selectedIndex}`);
  }
  const relatedRun = selectedFinding?.run_id
    ? (report.runs ?? []).find((run) => run.run_id === selectedFinding.run_id) ?? null
    : null;
  const related = selectedFinding && relatedRun ? summarizeAuditFindingRelatedFacts(selectedFinding, relatedRun) : null;
  return {
    report: summarizeGovernanceAuditReport(report, reportPath),
    findings,
    selected_finding: selectedFinding,
    related_run: relatedRun ? summarizeAuditRunDetail(relatedRun) : null,
    related,
    related_registry: selectedFinding && !selectedFinding.run_id ? summarizeAuditRegistryDetail(report.registry) : null
  };
}

async function readAdapters() {
  const registry = await loadAdapterRegistry();
  return Object.values(registry.adapters)
    .map(summarizeAdapterManifest)
    .sort((a, b) => a.adapter_id.localeCompare(b.adapter_id));
}

function summarizeAdapterManifest(manifest) {
  const coverage = { enforced: 0, observed: 0, unsupported: 0 };
  const capabilities = (manifest.capabilities ?? []).map((capability) => {
    coverage[capability.enforceability] = (coverage[capability.enforceability] ?? 0) + 1;
    return {
      operation: capability.operation,
      enforceability: capability.enforceability,
      evidence_producer: capability.evidence_producer ?? null
    };
  });
  return {
    adapter_id: manifest.adapter_id,
    kind: manifest.kind,
    trust_level: manifest.trust_level ?? null,
    policy_surface: manifest.policy_surface ?? null,
    evidence_surface: manifest.evidence_surface ?? null,
    coverage,
    capabilities
  };
}

async function readRegistryEvents(eventsPath) {
  const events = await readEvents(eventsPath);
  let validation = { ok: events.length === 0, failures: [] };
  if (events.length > 0) {
    validation = await validateEventChain(eventsPath);
  }
  return {
    log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length
    },
    events: events.map(summarizeRegistryEvent)
  };
}

function summarizeRegistryEvent(event) {
  return {
    seq: event.seq,
    type: event.type,
    event_hash: event.event_hash,
    prev_event_hash: event.prev_event_hash ?? null,
    timestamp: event.timestamp ?? null,
    actor: event.actor ?? null,
    package_id: event.package_id ?? null,
    requested_version: event.requested_version ?? null,
    resolved_version: event.resolved_version ?? event.version ?? null,
    package_hash: event.package_hash ?? null,
    instance_id: event.instance_id ?? null,
    instance_hash: event.instance_hash ?? null,
    from_channel: event.from_channel ?? null,
    to_channel: event.to_channel ?? null,
    dependencies: summarizeDependencyList(event.dependencies),
    dependency_graph: summarizeDependencyGraph(event.dependency_graph),
    compatibility: event.compatibility ?? null
  };
}

async function readAuditAnchors(registryRoot) {
  const anchorsDir = join(registryRoot, 'audit-anchors');
  const latest = await readJsonFile(join(anchorsDir, 'latest.json'), null);
  const anchorFiles = (await listFileNames(anchorsDir)).filter((name) => name.endsWith('.json') && name !== 'latest.json');
  const chain = [];
  for (const fileName of anchorFiles) {
    const anchor = await readJsonFile(join(anchorsDir, fileName), null);
    if (anchor) {
      chain.push(summarizeAuditAnchor(anchor));
    }
  }
  return {
    latest: latest ? summarizeAuditAnchor(latest) : null,
    chain: chain.sort((a, b) => String(a.anchored_at ?? '').localeCompare(String(b.anchored_at ?? '')))
  };
}

function summarizeAuditAnchor(anchor) {
  return {
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider: anchor.provider,
    subject: anchor.subject,
    actor: anchor.actor ?? null,
    event_count: anchor.event_count,
    head_seq: anchor.head_seq ?? null,
    head_event_hash: anchor.head_event_hash,
    previous_anchor_hash: anchor.previous_anchor_hash ?? null,
    remote_receipt: summarizeRemoteAnchorReceipt(anchor.remote_receipt),
    anchored_at: anchor.anchored_at,
    signature: anchor.signature
      ? {
          status: anchor.signature.status,
          algorithm: anchor.signature.algorithm,
          signer: anchor.signature.signer ?? null
        }
      : null
  };
}

async function readGovernanceReportAnchors(harnessRoot) {
  const anchorsDir = join(harnessRoot, 'reports', 'governance-audit', 'anchors');
  const latest = await readJsonFile(join(anchorsDir, 'latest.json'), null);
  const anchorFiles = (await listFileNames(anchorsDir)).filter((name) => name.endsWith('.json') && name !== 'latest.json');
  const chain = [];
  for (const fileName of anchorFiles) {
    const anchor = await readJsonFile(join(anchorsDir, fileName), null);
    if (anchor) {
      chain.push(summarizeGovernanceReportAnchor(anchor));
    }
  }
  return {
    latest: latest ? summarizeGovernanceReportAnchor(latest) : null,
    chain: chain.sort((a, b) => String(a.anchored_at ?? '').localeCompare(String(b.anchored_at ?? '')))
  };
}

function summarizeGovernanceReportAnchor(anchor) {
  return {
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider: anchor.provider,
    subject: anchor.subject,
    actor: anchor.actor ?? null,
    report_id: anchor.report_id,
    report_hash: anchor.report_hash,
    report_status: anchor.report_status ?? null,
    finding_count: anchor.finding_count ?? null,
    previous_anchor_hash: anchor.previous_anchor_hash ?? null,
    remote_receipt: summarizeRemoteAnchorReceipt(anchor.remote_receipt),
    anchored_at: anchor.anchored_at,
    signature: anchor.signature
      ? {
          status: anchor.signature.status,
          algorithm: anchor.signature.algorithm,
          signer: anchor.signature.signer ?? null
        }
      : null
  };
}

function summarizeRemoteAnchorReceipt(receipt) {
  if (!receipt) {
    return null;
  }
  return {
    provider_kind: receipt.provider_kind,
    endpoint_origin: receipt.endpoint_origin,
    endpoint_hash: receipt.endpoint_hash,
    receipt_id: receipt.receipt_id,
    receipt_hash: receipt.receipt_hash,
    log_index: receipt.log_index ?? null,
    committed_at: receipt.committed_at,
    provider_trust: receipt.provider_trust ?? null,
    signature: receipt.signature
      ? {
          status: receipt.signature.status,
          algorithm: receipt.signature.algorithm,
          signer: receipt.signature.signer ?? null,
          key_id: receipt.signature.key_id ?? null,
          signature_hash: receipt.signature.signature_hash ?? (receipt.signature.signature_value ? sha256Hex(receipt.signature.signature_value) : null)
        }
      : null
  };
}

async function readAnchorProviderTrust(harnessRoot) {
  const trustPath = join(harnessRoot, 'governance', 'anchor-providers.json');
  const bundle = await readJsonFile(trustPath, null);
  const providers = Array.isArray(bundle?.providers) ? bundle.providers : [];
  const summaries = providers.map(summarizeAnchorProvider).filter(Boolean);
  const keys = summaries.flatMap((provider) => provider.keys ?? []);
  return {
    path: trustPath,
    schema_version: bundle?.schema_version ?? 1,
    updated_at: bundle?.updated_at ?? null,
    updated_by: bundle?.updated_by ?? null,
    provider_count: summaries.length,
    trusted_provider_count: summaries.filter((provider) => provider.status === 'trusted').length,
    key_count: keys.length,
    trusted_key_count: keys.filter((key) => key.status === 'trusted').length,
    remote_jwks_key_count: keys.filter((key) => key.public_key_source?.kind === 'remote_jwks').length,
    x509_key_count: keys.filter((key) => key.public_key_source?.kind === 'x509_certificate_chain').length,
    stale_key_count: keys.filter((key) => isRemoteJwksKeyStale(key)).length,
    providers: summaries
  };
}

function summarizeAnchorProvider(provider) {
  if (!provider || typeof provider !== 'object') {
    return null;
  }
  const keys = Array.isArray(provider.keys) && provider.keys.length > 0
    ? provider.keys.map((key) => summarizeAnchorProviderKey(key, provider)).filter(Boolean)
    : [summarizeAnchorProviderKey(provider, provider)].filter((key) => key.public_key_hash || key.key_id || key.public_key_source);
  return {
    provider_id: provider.provider_id ?? null,
    endpoint_origin: provider.endpoint_origin ?? null,
    endpoint_hash: provider.endpoint_hash ?? null,
    signer: provider.signer ?? null,
    algorithms: Array.isArray(provider.algorithms) ? provider.algorithms : [],
    status: provider.status ?? 'untrusted',
    key_id: provider.key_id ?? null,
    public_key_hash: provider.public_key_hash ?? null,
    public_key_source: summarizePublicKeySource(provider.public_key_source ?? null),
    key_count: keys.length,
    trusted_key_count: keys.filter((key) => key.status === 'trusted').length,
    remote_jwks_key_count: keys.filter((key) => key.public_key_source?.kind === 'remote_jwks').length,
    x509_key_count: keys.filter((key) => key.public_key_source?.kind === 'x509_certificate_chain').length,
    stale_key_count: keys.filter((key) => isRemoteJwksKeyStale(key)).length,
    keys,
    valid_from: provider.valid_from ?? null,
    valid_until: provider.valid_until ?? null,
    updated_at: provider.updated_at ?? null
  };
}

function summarizeAnchorProviderKey(key, provider = {}) {
  if (!key || typeof key !== 'object') {
    return null;
  }
  return {
    key_id: key.key_id ?? provider.key_id ?? null,
    algorithm: key.algorithm ?? null,
    status: key.status ?? provider.status ?? 'trusted',
    status_reason: key.status_reason ?? null,
    public_key_hash: key.public_key_hash ?? provider.public_key_hash ?? null,
    public_key_source: summarizePublicKeySource(key.public_key_source ?? provider.public_key_source ?? null),
    valid_from: key.valid_from ?? provider.valid_from ?? null,
    valid_until: key.valid_until ?? provider.valid_until ?? null,
    status_updated_at: key.status_updated_at ?? null,
    updated_at: key.updated_at ?? provider.updated_at ?? null
  };
}

function summarizePublicKeySource(source) {
  if (!source || typeof source !== 'object') {
    return null;
  }
  return {
    kind: source.kind ?? null,
    endpoint_origin: source.endpoint_origin ?? null,
    endpoint_path: source.endpoint_path ?? null,
    endpoint_hash: source.endpoint_hash ?? null,
    key_count: source.key_count ?? null,
    selected_kid: source.selected_kid ?? null,
    pin_hash: source.pin_hash ?? null,
    pin_policy_ref: summarizePinPolicyRef(source.pin_policy_ref ?? null),
    certificate_chain_hash: source.certificate_chain_hash ?? null,
    certificate_count: source.certificate_count ?? null,
    certificate_host_hash: source.certificate_host_hash ?? null,
    leaf_subject_hash: source.leaf_subject_hash ?? null,
    leaf_issuer_hash: source.leaf_issuer_hash ?? null,
    leaf_serial_number: source.leaf_serial_number ?? null,
    leaf_fingerprint_sha256: source.leaf_fingerprint_sha256 ?? null,
    leaf_subject_alt_name_hash: source.leaf_subject_alt_name_hash ?? null,
    root_subject_hash: source.root_subject_hash ?? null,
    root_fingerprint_sha256: source.root_fingerprint_sha256 ?? null,
    trusted_root_fingerprint_sha256: source.trusted_root_fingerprint_sha256 ?? null,
    spki_public_key_hash: source.spki_public_key_hash ?? null,
    valid_from: source.valid_from ?? null,
    valid_until: source.valid_until ?? null,
    verified_at: source.verified_at ?? null,
    verification: summarizeX509Verification(source.verification ?? null),
    max_age_days: source.max_age_days ?? null,
    fetched_at: source.fetched_at ?? null,
    stale_after: source.stale_after ?? null
  };
}

function summarizePinPolicyRef(ref) {
  if (!ref || typeof ref !== 'object') {
    return null;
  }
  return {
    policy_id: ref.policy_id ?? null,
    rule_id: ref.rule_id ?? null,
    rule_hash: ref.rule_hash ?? null,
    enforcement: ref.enforcement ?? null,
    status: ref.status ?? null
  };
}

function summarizeX509Verification(verification) {
  if (!verification || typeof verification !== 'object') {
    return null;
  }
  return {
    status: verification.status ?? null,
    failure_count: verification.failure_count ?? 0,
    failures: verification.failures ?? [],
    trusted_root_fingerprint_sha256: verification.trusted_root_fingerprint_sha256 ?? null,
    checked_at: verification.checked_at ?? null
  };
}

function isRemoteJwksKeyStale(key) {
  const staleAfter = key?.public_key_source?.stale_after;
  return key?.public_key_source?.kind === 'remote_jwks' && staleAfter && Date.parse(staleAfter) < Date.now();
}

async function readAnchorProviderKeyRefreshes(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-key-refreshes.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const refreshes = events.map(summarizeAnchorProviderKeyRefresh);
  const failures = refreshes.filter((event) => event.status === 'failed');
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    refresh_count: events.length,
    refreshed_count: refreshes.filter((event) => event.status === 'refreshed').length,
    failed_count: failures.length,
    failures,
    refreshes
  };
}

async function readProviderJwksPinPolicies(harnessRoot) {
  const policyPath = join(harnessRoot, 'rules', 'security', 'provider-jwks-pin-policy.json');
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-jwks-pin-policies.jsonl');
  const policy = await readJsonFile(policyPath, null);
  const rawRules = Array.isArray(policy?.rules) ? policy.rules : [];
  const rules = rawRules.map((rule) => ({
    rule_id: rule.rule_id ?? null,
    rule_hash: rule.rule_hash ?? null,
    provider_id: rule.provider_id ?? null,
    key_id: rule.key_id ?? null,
    endpoint_origin: rule.endpoint_origin ?? null,
    pin_hash: rule.pin_hash ?? null,
    status: rule.status ?? 'unknown',
    enforcement: rule.enforcement ?? null,
    reason: rule.reason ?? null,
    updated_by: rule.updated_by ?? null,
    updated_at: rule.updated_at ?? null
  }));
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const changes = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    rule_id: event.rule_id ?? null,
    provider_id: event.provider_id ?? null,
    key_id: event.key_id ?? null,
    endpoint_origin: event.endpoint_origin ?? null,
    status: event.status ?? null,
    enforcement: event.enforcement ?? null,
    pin_hash: event.pin_hash ?? null,
    rule_hash: event.rule_hash ?? null,
    previous_rule_hash: event.previous_rule_hash ?? null,
    timestamp: event.timestamp ?? null
  }));
  return {
    policy_id: policy?.policy_id ?? 'provider-jwks-pin-policy',
    policy_type: policy?.policy_type ?? 'provider_jwks_pin_policy',
    policy_path: policyPath,
    rules_markdown_path: join(harnessRoot, 'rules', 'security', 'provider-jwks-pin-policy.md'),
    updated_at: policy?.updated_at ?? null,
    updated_by: policy?.updated_by ?? null,
    rule_count: rules.length,
    active_rule_count: rules.filter((rule) => rule.status === 'active').length,
    disabled_rule_count: rules.filter((rule) => rule.status === 'disabled').length,
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    changes,
    rules
  };
}

async function readFormalizedEvolutionGovernance(harnessRoot) {
  const rules = await readFormalizedEvolutionGovernanceRecords({
    dir: join(harnessRoot, 'rules', 'evolution'),
    kind: 'rule',
    idField: 'rule_id'
  });
  const policies = await readFormalizedEvolutionGovernanceRecords({
    dir: join(harnessRoot, 'rules', 'policy', 'evolution'),
    kind: 'policy',
    idField: 'policy_id'
  });
  const templates = await readFormalizedEvolutionGovernanceRecords({
    dir: join(harnessRoot, 'templates', 'evolution-improvements'),
    kind: 'template',
    idField: 'template_id'
  });
  const records = [...rules, ...policies, ...templates]
    .sort((a, b) => String(a.applied_at ?? '').localeCompare(String(b.applied_at ?? '')) || a.id.localeCompare(b.id));
  return {
    rule_count: rules.length,
    policy_count: policies.length,
    template_count: templates.length,
    active_rule_count: rules.filter((record) => record.status === 'active').length,
    active_policy_count: policies.filter((record) => record.status === 'active').length,
    active_template_count: templates.filter((record) => record.status === 'active').length,
    record_count: records.length,
    policy_rule_count: records.reduce((sum, record) => sum + (record.policy_rule_count ?? 0), 0),
    malformed_count: records.filter((record) => record.malformed).length,
    records
  };
}

async function readFormalizedEvolutionGovernanceRecords({ dir, kind, idField }) {
  const records = [];
  for (const fileName of await listFileNames(dir)) {
    if (!fileName.endsWith('.json')) {
      continue;
    }
    const path = join(dir, fileName);
    const record = await readJsonFile(path, null);
    if (!record) {
      continue;
    }
    const missing = [];
    if (!record[idField]) missing.push(idField);
    if (!record.source_candidate_id) missing.push('source_candidate_id');
    if (!record.review_ref) missing.push('review_ref');
    if (!record.applied_at) missing.push('applied_at');
    records.push({
      kind,
      id: record[idField] ?? fileName.replace(/\.json$/, ''),
      status: record.status ?? 'unknown',
      source_candidate_id: record.source_candidate_id ?? null,
      review_ref: record.review_ref ?? null,
      applied_by: record.applied_by ?? null,
      applied_at: record.applied_at ?? null,
      target_path: path,
      target_hash: sha256Hex(record),
      policy_rule_count: Array.isArray(record.policy_rules) ? record.policy_rules.length : Array.isArray(record.runtime_policy_rules) ? record.runtime_policy_rules.length : 0,
      finding_ref_count: Array.isArray(record.finding_refs) ? record.finding_refs.length : 0,
      evidence_ref_count: Array.isArray(record.evidence_refs) ? record.evidence_refs.length : 0,
      missing_fields: missing,
      malformed: missing.length > 0
    });
  }
  return records.sort((a, b) => a.id.localeCompare(b.id));
}

async function readAnchorProviderKeyRefreshRecoveries(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-key-refresh-recoveries.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const latestPlan = await readJsonFile(join(harnessRoot, 'governance', 'recovery', 'provider-key-refresh', 'latest.json'), null);
  const recoveries = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    plan_id: event.plan_id ?? null,
    status: event.status ?? 'unknown',
    action_count: event.action_count ?? 0,
    executable_action_count: event.executable_action_count ?? 0,
    unresolved_failure_count: event.unresolved_failure_count ?? 0,
    executed_action_count: event.executed_action_count ?? 0,
    detail: event.detail ?? null,
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    latest_plan: latestPlan,
    recovery_count: recoveries.length,
    planned_count: recoveries.filter((event) => event.status === 'planned').length,
    executed_count: recoveries.filter((event) => event.executed_action_count > 0).length,
    waiting_for_human_count: recoveries.filter((event) => event.status === 'recovery_waiting_for_human').length,
    execution_partial_count: recoveries.filter((event) => event.status === 'recovery_execution_partial').length,
    recoveries
  };
}

async function readAnchorProviderKeyStatuses(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-key-statuses.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const changes = events.map(summarizeAnchorProviderKeyStatusChange);
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    status_change_count: events.length,
    revoked_count: changes.filter((event) => event.status === 'revoked').length,
    suspended_count: changes.filter((event) => event.status === 'suspended').length,
    untrusted_count: changes.filter((event) => event.status === 'untrusted').length,
    disabled_count: changes.filter((event) => event.status === 'disabled').length,
    trusted_count: changes.filter((event) => event.status === 'trusted').length,
    changes
  };
}

function summarizeAnchorProviderKeyStatusChange(event) {
  return {
    seq: event.seq,
    event_hash: event.event_hash,
    provider_id: event.provider_id ?? null,
    key_id: event.key_id ?? null,
    status: event.status ?? 'unknown',
    previous_status: event.previous_status ?? null,
    previous_active_key_id: event.previous_active_key_id ?? null,
    active_key_id: event.active_key_id ?? null,
    reason: event.reason ?? null,
    public_key_hash: event.public_key_hash ?? null,
    timestamp: event.timestamp ?? null
  };
}

async function readAnchorProviderX509Verifications(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-x509-verifications.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const verifications = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    provider_id: event.provider_id ?? null,
    key_id: event.key_id ?? null,
    status: event.status ?? 'unknown',
    reason: event.reason ?? null,
    public_key_hash: event.public_key_hash ?? null,
    certificate_chain_hash: event.certificate_chain_hash ?? null,
    certificate_count: event.certificate_count ?? null,
    certificate_host_hash: event.certificate_host_hash ?? null,
    leaf_subject_hash: event.leaf_subject_hash ?? null,
    leaf_issuer_hash: event.leaf_issuer_hash ?? null,
    leaf_fingerprint_sha256: event.leaf_fingerprint_sha256 ?? null,
    root_fingerprint_sha256: event.root_fingerprint_sha256 ?? null,
    trusted_root_fingerprint_sha256: event.trusted_root_fingerprint_sha256 ?? null,
    spki_public_key_hash: event.spki_public_key_hash ?? null,
    valid_from: event.valid_from ?? null,
    valid_until: event.valid_until ?? null,
    verification: summarizeX509Verification(event.verification ?? null),
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    verification_count: verifications.length,
    verified_count: verifications.filter((event) => event.status === 'verified').length,
    failed_count: verifications.filter((event) => event.status !== 'verified').length,
    verifications
  };
}

async function readAnchorReceiptVerifications(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-receipt-verifications.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const verifications = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    anchor_kind: event.anchor_kind ?? null,
    anchor_id: event.anchor_id ?? null,
    anchor_hash: event.anchor_hash ?? null,
    receipt_id: event.receipt_id ?? null,
    receipt_hash: event.receipt_hash ?? null,
    status: event.status ?? 'unknown',
    failures: event.failures ?? [],
    endpoint: event.endpoint ?? null,
    inclusion_proof: event.inclusion_proof ?? null,
    requested_at: event.requested_at ?? null,
    verified_at: event.verified_at ?? null,
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    verification_count: verifications.length,
    verified_count: verifications.filter((event) => event.status === 'verified').length,
    failed_count: verifications.filter((event) => event.status === 'failed').length,
    inclusion_verified_count: verifications.filter((event) => event.inclusion_proof?.status === 'verified').length,
    inclusion_failed_count: verifications.filter((event) => event.inclusion_proof?.status === 'failed').length,
    verifications
  };
}

function summarizeAnchorProviderKeyRefresh(event) {
  return {
    seq: event.seq,
    event_hash: event.event_hash,
    provider_id: event.provider_id ?? null,
    key_id: event.key_id ?? null,
    status: event.status ?? 'unknown',
    reason: event.reason ?? null,
    detail: event.detail ?? null,
    public_key_hash: event.public_key_hash ?? null,
    public_key_source: summarizePublicKeySource(event.public_key_source ?? null),
    timestamp: event.timestamp ?? null
  };
}

function collectPackagePolicySnapshotEvents(record, events) {
  const packageId = record.package_id ?? null;
  const version = record.version ?? null;
  const packageHash = record.package_hash ?? null;
  if (!packageId || !version) {
    return [];
  }
  return events
    .filter((event) => {
      if (!event.type?.startsWith('package.') || event.package_id !== packageId) {
        return false;
      }
      const eventVersion = event.resolved_version ?? event.version ?? null;
      if (eventVersion !== version) {
        return false;
      }
      return !event.package_hash || !packageHash || event.package_hash === packageHash;
    })
    .map((event) => ({
      seq: event.seq,
      type: event.type,
      event_hash: event.event_hash,
      package_id: event.package_id,
      requested_version: event.requested_version ?? null,
      resolved_version: event.resolved_version ?? event.version ?? null,
      package_hash: event.package_hash ?? null,
      instance_id: event.instance_id ?? null,
      timestamp: event.timestamp ?? null
    }));
}

function summarizePackagePolicySnapshotAnchorRef(latestAnchor, latestEvent) {
  if (!latestAnchor || !latestEvent?.seq) {
    return null;
  }
  const anchoredEventCount = latestAnchor.event_count ?? 0;
  return {
    anchor_id: latestAnchor.anchor_id ?? null,
    anchor_hash: latestAnchor.anchor_hash ?? null,
    provider: latestAnchor.provider ?? null,
    status: anchoredEventCount >= latestEvent.seq ? 'anchored' : 'lagging',
    anchored_event_count: anchoredEventCount,
    source_event_seq: latestEvent.seq,
    source_event_hash: latestEvent.event_hash ?? null,
    head_event_hash: latestAnchor.head_event_hash ?? null,
    anchored_at: latestAnchor.anchored_at ?? null,
    remote_receipt: latestAnchor.remote_receipt ?? null
  };
}

async function readPackagePolicySnapshots(registryRoot, { events = [], latestAnchor = null } = {}) {
  const packagesRoot = join(registryRoot, 'packages');
  const packageIds = await listDirNames(packagesRoot);
  const snapshots = [];
  for (const packageId of packageIds) {
    const versionsDir = join(packagesRoot, packageId, 'versions');
    const versionFiles = (await listFileNames(versionsDir)).filter((name) => name.endsWith('.json'));
    for (const fileName of versionFiles) {
      const record = await readJsonFile(join(versionsDir, fileName), null);
      if (!record) {
        continue;
      }
      const policy = record.policy_bundle ?? { rules: [] };
      const registryEvents = collectPackagePolicySnapshotEvents(record, events);
      const latestRegistryEvent = registryEvents.at(-1) ?? null;
      snapshots.push({
        package_id: record.package_id ?? packageId,
        version: record.version ?? fileName.replace(/\.json$/, ''),
        package_hash: record.package_hash ?? null,
        status: record.status ?? 'unknown',
        signature_status: record.signature?.status ?? 'unsigned',
        rule_count: Array.isArray(policy.rules) ? policy.rules.length : 0,
        registry_record_path: join(versionsDir, fileName),
        registry_events: registryEvents,
        latest_registry_event_hash: latestRegistryEvent?.event_hash ?? null,
        registry_anchor_ref: summarizePackagePolicySnapshotAnchorRef(latestAnchor, latestRegistryEvent),
        dependency_graph_policy: policy.dependency_graph
          ? {
              max_depth: policy.dependency_graph.max_depth ?? null,
              denied_packages: policy.dependency_graph.denied_packages ?? []
            }
          : null
      });
    }
  }
  return snapshots.sort((a, b) => `${a.package_id}@${a.version}`.localeCompare(`${b.package_id}@${b.version}`));
}

function summarizeInstanceGovernanceScope(instance) {
  return {
    instance_id: instance.instance_id,
    instance_hash: instance.instance_hash,
    package_ref: instance.package_ref ?? null,
    registry_ref: instance.registry_ref
      ? {
          package_id: instance.registry_ref.package_id,
          resolved_version: instance.registry_ref.resolved_version,
          package_hash: instance.registry_ref.package_hash
        }
      : null,
    repo_count: instance.repo_set?.length ?? 0,
    target_paths: instance.target_paths ?? [],
    permission_count: instance.permissions?.length ?? 0,
    enforced_permission_count: (instance.permissions ?? []).filter((permission) => permission.enforceability === 'enforced').length,
    adapter_count: instance.adapter_bindings?.length ?? 0,
    secret_profile_id: instance.secret_profile?.profile_id ?? 'none',
    secret_required: Boolean(instance.secret_profile?.required),
    policy_override_rule_count: Array.isArray(instance.policy_overrides?.rules) ? instance.policy_overrides.rules.length : 0,
    delivery_mode: instance.delivery_settings?.mode ?? 'manual',
    auto_advance: Boolean(instance.delivery_settings?.auto_advance)
  };
}

function summarizeRunGovernanceScope(run) {
  return {
    run_id: run.run_id,
    status: run.status,
    package_ref: run.package_ref ?? null,
    instance_hash: run.instance_hash ?? null,
    event_count: run.event_count ?? 0,
    evidence_count: run.evidence_count ?? 0,
    trace_count: run.trace_count ?? 0,
    target_paths: run.target_paths ?? [],
    permission_count: run.permissions?.length ?? 0,
    adapter_count: run.adapter_bindings?.length ?? 0,
    hook_gateway_record_count: run.hook_gateway?.record_count ?? 0,
    hook_gateway_blocked_count: run.hook_gateway?.blocked_count ?? 0
  };
}

function summarizePolicyViolations(evidenceGroups = []) {
  return evidenceGroups.flatMap((group) => {
    return (group.records ?? [])
      .filter((record) => record.kind === 'policy_violation')
      .map((record) => ({
        run_id: group.run_id,
        evidence_id: record.evidence_id,
        subject: record.subject,
        producer_event_id: record.producer_event_id,
        validation_status: record.validation_status,
        policy_decision_id: record.payload?.policy_decision_id ?? null,
        reason: record.payload?.reason ?? null,
        instance_id: record.payload?.boundary?.instance_id ?? null,
        instance_hash: record.payload?.boundary?.instance_hash ?? null,
        capability: record.payload?.boundary?.capability ?? null,
        adapter_id: record.payload?.boundary?.adapter_id ?? null,
        operation: record.payload?.boundary?.operation ?? null,
        target_path: record.payload?.boundary?.target_path ?? null,
        violations: record.payload?.boundary?.violations ?? []
      }));
  });
}

function summarizeDependencyList(dependencies) {
  return (dependencies ?? []).map((dependency) => ({
    package_id: dependency.package_id,
    resolved_version: dependency.resolved_version ?? null,
    package_hash: dependency.package_hash ?? null
  }));
}

function summarizeDependencyGraph(graph) {
  if (!graph) {
    return null;
  }
  return {
    root: graph.root,
    node_count: graph.nodes?.length ?? 0,
    edge_count: graph.edges?.length ?? 0
  };
}

function summarizeGovernanceCoverage({
  registryEvents,
  anchors,
  reportAnchors = { latest: null, chain: [] },
  anchorProviders = { provider_count: 0, key_count: 0, remote_jwks_key_count: 0, stale_key_count: 0 },
  providerJwksPinPolicies = { rule_count: 0, active_rule_count: 0, disabled_rule_count: 0, event_log: { event_count: 0 } },
  providerKeyRefreshes = { refresh_count: 0, failed_count: 0 },
  providerKeyRefreshRecoveries = { recovery_count: 0, planned_count: 0, executed_count: 0, waiting_for_human_count: 0, execution_partial_count: 0 },
  providerKeyStatuses = { status_change_count: 0 },
  providerX509Verifications = { verification_count: 0, verified_count: 0, failed_count: 0, event_log: { event_count: 0 } },
  anchorReceiptVerifications = { verification_count: 0, verified_count: 0, failed_count: 0, inclusion_verified_count: 0, inclusion_failed_count: 0, event_log: { event_count: 0 } },
  formalizedEvolutionGovernance = { record_count: 0, rule_count: 0, policy_count: 0, template_count: 0, active_rule_count: 0, active_policy_count: 0, active_template_count: 0, policy_rule_count: 0, malformed_count: 0 },
  policySnapshots,
  instanceScopes,
  runScopes,
  policyViolations
}) {
  return {
    registry_event_log_status: registryEvents.log.status,
    registry_event_count: registryEvents.log.event_count,
    anchored_event_count: anchors.latest?.event_count ?? 0,
    anchor_count: anchors.chain.length,
    report_anchor_count: reportAnchors.chain.length,
    latest_report_anchor_id: reportAnchors.latest?.anchor_id ?? null,
    anchor_receipt_online_verification_count: anchorReceiptVerifications.verification_count ?? 0,
    anchor_receipt_online_verified_count: anchorReceiptVerifications.verified_count ?? 0,
    anchor_receipt_online_failed_count: anchorReceiptVerifications.failed_count ?? 0,
    anchor_receipt_inclusion_verified_count: anchorReceiptVerifications.inclusion_verified_count ?? 0,
    anchor_receipt_inclusion_failed_count: anchorReceiptVerifications.inclusion_failed_count ?? 0,
    anchor_provider_count: anchorProviders.provider_count ?? 0,
    anchor_provider_trusted_count: anchorProviders.trusted_provider_count ?? 0,
    anchor_provider_key_count: anchorProviders.key_count ?? 0,
    anchor_provider_remote_jwks_key_count: anchorProviders.remote_jwks_key_count ?? 0,
    anchor_provider_stale_key_count: anchorProviders.stale_key_count ?? 0,
    anchor_provider_jwks_pin_policy_rule_count: providerJwksPinPolicies.rule_count ?? 0,
    anchor_provider_jwks_pin_policy_active_rule_count: providerJwksPinPolicies.active_rule_count ?? 0,
    anchor_provider_jwks_pin_policy_disabled_rule_count: providerJwksPinPolicies.disabled_rule_count ?? 0,
    anchor_provider_jwks_pin_policy_change_count: providerJwksPinPolicies.event_log?.event_count ?? 0,
    anchor_provider_key_refresh_count: providerKeyRefreshes.refresh_count ?? 0,
    anchor_provider_key_refresh_failed_count: providerKeyRefreshes.failed_count ?? 0,
    anchor_provider_key_refresh_recovery_count: providerKeyRefreshRecoveries.recovery_count ?? 0,
    anchor_provider_key_refresh_recovery_planned_count: providerKeyRefreshRecoveries.planned_count ?? 0,
    anchor_provider_key_refresh_recovery_executed_count: providerKeyRefreshRecoveries.executed_count ?? 0,
    anchor_provider_key_refresh_recovery_waiting_count: providerKeyRefreshRecoveries.waiting_for_human_count ?? 0,
    anchor_provider_key_refresh_recovery_partial_count: providerKeyRefreshRecoveries.execution_partial_count ?? 0,
    anchor_provider_key_status_change_count: providerKeyStatuses.status_change_count ?? 0,
    anchor_provider_key_status_revoked_count: providerKeyStatuses.revoked_count ?? 0,
    anchor_provider_key_status_suspended_count: providerKeyStatuses.suspended_count ?? 0,
    anchor_provider_key_status_untrusted_count: providerKeyStatuses.untrusted_count ?? 0,
    anchor_provider_key_status_disabled_count: providerKeyStatuses.disabled_count ?? 0,
    anchor_provider_key_status_trusted_count: providerKeyStatuses.trusted_count ?? 0,
    anchor_provider_x509_key_count: (anchorProviders.providers ?? []).flatMap((provider) => provider.keys ?? []).filter((key) => key.public_key_source?.kind === 'x509_certificate_chain').length,
    anchor_provider_x509_verified_key_count: (anchorProviders.providers ?? []).flatMap((provider) => provider.keys ?? []).filter((key) => key.public_key_source?.kind === 'x509_certificate_chain' && key.public_key_source?.verification?.status === 'verified').length,
    anchor_provider_x509_verification_count: providerX509Verifications.verification_count ?? 0,
    anchor_provider_x509_verification_event_count: providerX509Verifications.event_log?.event_count ?? 0,
    anchor_provider_x509_verification_failed_count: providerX509Verifications.failed_count ?? 0,
    formalized_evolution_governance_count: formalizedEvolutionGovernance.record_count ?? 0,
    formalized_evolution_rule_count: formalizedEvolutionGovernance.rule_count ?? 0,
    formalized_evolution_policy_count: formalizedEvolutionGovernance.policy_count ?? 0,
    formalized_evolution_template_count: formalizedEvolutionGovernance.template_count ?? 0,
    formalized_evolution_active_rule_count: formalizedEvolutionGovernance.active_rule_count ?? 0,
    formalized_evolution_active_policy_count: formalizedEvolutionGovernance.active_policy_count ?? 0,
    formalized_evolution_active_template_count: formalizedEvolutionGovernance.active_template_count ?? 0,
    formalized_evolution_policy_rule_count: formalizedEvolutionGovernance.policy_rule_count ?? 0,
    formalized_evolution_malformed_count: formalizedEvolutionGovernance.malformed_count ?? 0,
    package_policy_count: policySnapshots.length,
    package_policy_rule_count: policySnapshots.reduce((sum, policy) => sum + (policy.rule_count ?? 0), 0),
    instance_scope_count: instanceScopes.length,
    enforced_permission_count: instanceScopes.reduce((sum, scope) => sum + (scope.enforced_permission_count ?? 0), 0),
    run_scope_count: runScopes.length,
    hook_gateway_record_count: runScopes.reduce((sum, scope) => sum + (scope.hook_gateway_record_count ?? 0), 0),
    hook_gateway_blocked_count: runScopes.reduce((sum, scope) => sum + (scope.hook_gateway_blocked_count ?? 0), 0),
    policy_violation_count: policyViolations.length
  };
}

function summarizeGovernanceAuditReport(report, reportPath) {
  return {
    report_id: report.report_id,
    report_hash: report.report_hash,
    report_path: reportPath,
    generated_at: report.generated_at,
    actor: report.actor ?? null,
    status: report.coverage?.status ?? null,
    scope: report.scope ?? null,
    finding_count: report.findings?.length ?? report.coverage?.finding_count ?? 0,
    coverage: report.coverage ?? {},
    latest_anchor: report.anchors?.latest ? summarizeGovernanceReportAnchor(report.anchors.latest) : null
  };
}

function summarizeAuditFinding(finding, index) {
  return {
    index,
    finding_id: finding.finding_id ?? null,
    severity: finding.severity,
    run_id: finding.run_id ?? null,
    subject: finding.subject,
    reason: finding.reason,
    detail: finding.detail ?? null,
    refs: finding.refs ?? {}
  };
}

function summarizeAuditFindingRelatedFacts(finding, run) {
  const refs = finding.refs ?? {};
  const evidence = refs.evidence_id
    ? (run.evidence?.records ?? []).filter((record) => record.evidence_id === refs.evidence_id)
    : [];
  const contextIds = new Set([
    refs.context_id,
    ...(Array.isArray(refs.context_ids) ? refs.context_ids : [])
  ].filter(Boolean));
  const context = {
    drift_failures: (run.context?.drift_failures ?? []).filter((failure) => !contextIds.size || contextIds.has(failure.context_id)),
    governance: (run.context?.governance ?? []).filter((record) => !contextIds.size || contextIds.has(record.context_id)),
    unreviewed_promoted_contexts: (run.context?.unreviewed_promoted_contexts ?? []).filter((contextId) => !contextIds.size || contextIds.has(contextId))
  };
  const recovery = refs.recovery_id && run.recovery?.plan?.recovery_id === refs.recovery_id
    ? run.recovery.plan
    : null;
  const policyViolations = refs.evidence_id
    ? (run.policy_violations ?? []).filter((violation) => violation.evidence_id === refs.evidence_id)
    : [];
  return {
    evidence,
    context,
    recovery,
    policy_violations: policyViolations
  };
}

function summarizeAuditRunDetail(run) {
  return {
    run_id: run.run_id,
    request: run.request ?? null,
    status: run.status,
    current_stage: run.current_stage ?? null,
    blocked_reason: run.blocked_reason ?? null,
    package_ref: run.package_ref ?? null,
    package_hash: run.package_hash ?? null,
    instance_hash: run.instance_hash ?? null,
    event_log: run.event_log ?? null,
    event_types: run.event_types ?? {},
    evidence: {
      count: run.evidence?.count ?? 0,
      valid_count: run.evidence?.valid_count ?? 0,
      invalid_count: run.evidence?.invalid_count ?? 0,
      policy_violation_count: run.evidence?.policy_violation_count ?? 0,
      records: run.evidence?.records ?? []
    },
    traces: run.traces ?? { count: 0, record_count: 0, bundles: [] },
    recovery: run.recovery ?? { plan: null, execution_count: 0, executions: [] },
    approvals: run.approvals ?? { count: 0, pending_count: 0, approved_count: 0, rejected_count: 0 },
    context: run.context ?? {
      item_count: 0,
      drift_status: null,
      drift_failure_count: 0,
      drift_failures: [],
      promoted_count: 0,
      governance_review_count: 0,
      governance_approved_count: 0,
      governance_rejected_count: 0,
      unreviewed_promoted_contexts: [],
      governance: []
    },
    policy_violations: run.policy_violations ?? []
  };
}

function summarizeAuditRegistryDetail(registry) {
  if (!registry) {
    return null;
  }
  return {
    event_log: registry.event_log ?? null,
    latest_anchor: registry.latest_anchor ?? null,
    package_policy_count: registry.package_policy_snapshots?.length ?? 0,
    dependency_graph_count: registry.dependency_graphs?.length ?? 0
  };
}

async function readLatestGovernanceAuditReport(harnessRoot) {
  const latest = await readJsonFile(join(harnessRoot, 'reports', 'governance-audit', 'latest.json'), null);
  if (!latest) {
    return null;
  }
  const reportBody = latest.findings ? latest : await readJsonFile(latest.report_path, null);
  const findings = latest.findings ?? reportBody?.findings ?? [];
  return {
    report_id: latest.report_id,
    report_hash: latest.report_hash,
    report_path: latest.report_path,
    generated_at: latest.generated_at,
    actor: latest.actor ?? null,
    status: latest.status ?? latest.coverage?.status ?? null,
    scope: latest.scope ?? null,
    finding_count: latest.finding_count ?? latest.coverage?.finding_count ?? 0,
    findings: findings.map((finding) => ({
      finding_id: finding.finding_id ?? null,
      severity: finding.severity,
      subject: finding.subject,
      reason: finding.reason,
      detail: finding.detail ?? null,
      refs: finding.refs ?? {}
    })),
    cloud_configs: reportBody?.cloud_configs
      ? {
          default_policy_sets: reportBody.cloud_configs.default_policy_sets ?? null
        }
      : null,
    lifecycle_recoveries: reportBody?.lifecycle_recoveries
      ? {
          lifecycle_count: reportBody.lifecycle_recoveries.lifecycle_count ?? 0,
          phase_count: reportBody.lifecycle_recoveries.phase_count ?? 0,
          needs_recovery_count: reportBody.lifecycle_recoveries.needs_recovery_count ?? 0,
          in_progress_count: reportBody.lifecycle_recoveries.in_progress_count ?? 0,
          completed_count: reportBody.lifecycle_recoveries.completed_count ?? 0,
          latest_recovery_count: reportBody.lifecycle_recoveries.latest_recovery_count ?? 0,
          recommended_action_count: reportBody.lifecycle_recoveries.recommended_action_count ?? 0,
          failed_phase_count: reportBody.lifecycle_recoveries.failed_phase_count ?? 0,
          waiting_phase_count: reportBody.lifecycle_recoveries.waiting_phase_count ?? 0,
          records: (reportBody.lifecycle_recoveries.records ?? []).map((record) => ({
            lifecycle_id: record.lifecycle_id,
            run_id: record.run_id ?? null,
            status: record.status,
            latest_recovery_status: record.latest_recovery_status ?? null,
            recommended_actions: record.recommended_actions ?? [],
            phases: record.phases ?? []
          }))
        }
      : null,
    task_scheduler: reportBody?.task_scheduler
      ? {
          latest: reportBody.task_scheduler.latest ?? null,
          daemon: reportBody.task_scheduler.daemon ?? null,
          daemon_lock: reportBody.task_scheduler.daemon_lock ?? null,
          tick_count: reportBody.task_scheduler.tick_count ?? 0,
          failed_stale_job_count: reportBody.task_scheduler.failed_stale_job_count ?? 0,
          auto_enqueued_job_count: reportBody.task_scheduler.auto_enqueued_job_count ?? 0,
          event_log: reportBody.task_scheduler.event_log ?? null
        }
      : null,
    task_runtime_runs: (reportBody?.runs ?? []).map((run) => ({
      run_id: run.run_id,
      status: run.status,
      current_stage: run.current_stage ?? null,
      task_runtime: run.task_runtime ?? null
    })),
    coverage: latest.coverage ?? {},
    latest_anchor: latest.latest_anchor ? summarizeGovernanceReportAnchor(latest.latest_anchor) : null
  };
}

async function readLatestGovernanceAuditReportBody(harnessRoot) {
  const reportsDir = join(harnessRoot, 'reports', 'governance-audit');
  const latest = await readJsonFile(join(reportsDir, 'latest.json'), null);
  const reportPath = latest?.report_path ?? null;
  if (!reportPath) {
    return null;
  }
  const report = await readJsonFile(reportPath, null);
  return report ? { report, path: reportPath } : null;
}

function eventMatchesContext(event, context) {
  return event.type?.startsWith('context.') && event.result?.context_id === context.context_id;
}

function evidenceMatchesContext(record, context, contextEvents = []) {
  const refs = contextReferenceValues(context);
  if (refs.has(record.evidence_id) || refs.has(record.subject)) {
    return true;
  }
  if (contextEvents.some((event) => event.evidence_refs?.includes(record.evidence_id))) {
    return true;
  }
  if (valueMentions(record, context.context_id)) {
    return true;
  }
  return (record.artifact_refs ?? []).some((artifact) =>
    refs.has(artifact.path) ||
    refs.has(artifact.source_path) ||
    refs.has(artifact.target_path) ||
    refs.has(artifact.hash)
  );
}

function traceBundleMatchesContext(bundle, context, relatedEvidence = [], contextEvents = []) {
  if (contextEvents.some((event) => event.trace_refs?.includes(bundle.trace_id))) {
    return true;
  }
  if (valueMentions(bundle, context.context_id)) {
    return true;
  }
  const evidenceIds = new Set(relatedEvidence.map((record) => record.evidence_id));
  const correlationIds = new Set(
    relatedEvidence
      .map((record) => record.payload?.correlation?.correlation_id)
      .filter(Boolean)
  );
  return (bundle.records ?? []).some((record) =>
    evidenceIds.has(record.correlation?.evidence_id) ||
    correlationIds.has(record.correlation?.correlation_id) ||
    valueMentions(record.correlation, context.context_id)
  );
}

function summarizeContextRecovery(plan, executions = [], approvals = [], context) {
  const hasPlan = Boolean(plan);
  const matchingPlan = hasPlan && (valueMentions(plan, context.context_id) || context.drift?.status === 'fail');
  const matchingExecutions = executions.filter((execution) => matchingPlan || valueMentions(execution, context.context_id));
  if (!matchingPlan && matchingExecutions.length === 0) {
    return null;
  }
  return {
    plan: matchingPlan ? summarizeRecoveryPlan(plan, approvals) : null,
    executions: matchingExecutions.map(summarizeRecoveryExecution)
  };
}

function auditFindingMatchesContext(finding, context) {
  const refs = finding.refs ?? {};
  if (refs.context_id === context.context_id) {
    return true;
  }
  if (Array.isArray(refs.context_ids) && refs.context_ids.includes(context.context_id)) {
    return true;
  }
  return valueMentions(finding, context.context_id);
}

function contextReferenceValues(context) {
  return new Set([
    context.context_id,
    context.path,
    context.source_path,
    context.frozen_path,
    context.distilled_path,
    context.unloaded_path,
    context.promoted_path,
    context.target_path,
    context.context_hash
  ].filter(Boolean));
}

function valueMentions(value, needle) {
  if (!needle || value == null) {
    return false;
  }
  if (typeof value === 'string') {
    return value.includes(needle);
  }
  try {
    return JSON.stringify(value).includes(needle);
  } catch {
    return false;
  }
}

async function readChanges(harnessRoot) {
  const changeIds = (await listDirNames(join(harnessRoot, 'changes'))).filter((changeId) => changeId !== 'archive');
  const changes = [];
  for (const changeId of changeIds) {
    const changeDir = join(harnessRoot, 'changes', changeId);
    const metadata = await readJsonFile(join(changeDir, 'change.json'), null);
    const spec = await readJsonFile(join(changeDir, 'package.spec.json'), null);
    const contractDiff = await readJsonFile(join(changeDir, 'contract.diff.json'), null);
    const instantiation = await readJsonFile(join(changeDir, 'template.instantiation.json'), null);
    const publication = await readJsonFile(join(changeDir, 'publish.json'), null);
    const publishReview = await readJsonFile(join(changeDir, 'publish.review.json'), null);
    const files = await listFileNames(changeDir);
    changes.push({
      change_id: changeId,
      title: metadata?.title ?? changeId,
      intent: metadata?.intent ?? '',
      package_id: spec?.package_id ?? metadata?.package_id ?? null,
      version: spec?.version ?? metadata?.version ?? null,
      template_ref: summarizeChangeTemplateRef(metadata?.template_ref, instantiation),
      template_instantiation: summarizeTemplateInstantiation(instantiation),
      entry_stage: spec?.entry_stage ?? null,
      contract: summarizeChangeContract(spec, contractDiff),
      publish_review: summarizeChangePublishReview(publishReview),
      spec_status: spec ? 'ready' : 'missing',
      package_status: publication?.status ?? 'draft',
      publication_review_status: publication?.review_status ?? null,
      published_package_hash: publication?.package_hash ?? null,
      published_package_lock_path: publication?.package_lock_path ?? null,
      files
    });
  }
  return changes.sort((a, b) => a.change_id.localeCompare(b.change_id));
}

function summarizeChangeTemplateRef(templateRef, instantiation) {
  const ref = templateRef ?? instantiation?.template_ref ?? null;
  if (!ref) {
    return null;
  }
  return {
    template_id: ref.template_id,
    template_version: ref.template_version ?? null,
    template_hash: ref.template_hash ?? null,
    source: ref.source ?? null,
    requested_version: ref.requested_version ?? null,
    resolved_version: ref.resolved_version ?? null,
    channel: ref.channel ?? null,
    registry_record_path: ref.registry_record_path ?? null,
    parameter_hash: ref.parameter_hash ?? null
  };
}

function summarizeTemplateInstantiation(instantiation) {
  if (!instantiation) {
    return null;
  }
  return {
    status: instantiation.status ?? 'template_instantiated',
    template_ref: summarizeChangeTemplateRef(instantiation.template_ref ?? {
      template_id: instantiation.template_id,
      template_hash: instantiation.template_hash ?? null,
      source: instantiation.source ?? null
    }, null),
    package_ref: instantiation.package_ref ?? {
      package_id: instantiation.package_id ?? null,
      version: instantiation.version ?? null,
      package_hash: instantiation.package_hash ?? null
    },
    parameters: instantiation.parameters ?? null,
    package_lock_path: instantiation.package_lock_path ?? null,
    created_by: instantiation.created_by ?? instantiation.instantiated_by ?? null,
    created_at: instantiation.created_at ?? instantiation.instantiated_at ?? null
  };
}

function summarizeChangePublishReview(review) {
  if (!review) {
    return null;
  }
  return {
    review_id: review.review_id,
    status: review.status,
    publish_allowed: Boolean(review.publish_allowed),
    package_hash: review.package_hash ?? null,
    review_hash: review.review_hash ?? null,
    finding_count: review.findings?.length ?? 0,
    blocking_count: (review.findings ?? []).filter((finding) => finding.severity === 'critical' || finding.severity === 'error').length,
    warning_count: (review.findings ?? []).filter((finding) => finding.severity === 'warning').length,
    changed_sections: review.checks?.package_lock_diff?.changed_sections ?? [],
    diff_sections: summarizeDiffSections(review.checks?.package_lock_diff?.sections),
    policy_rule_count: review.checks?.policy?.rule_count ?? 0,
    audit_report: review.checks?.audit_report ?? null,
    audit_findings: (review.checks?.audit_findings ?? []).map((finding) => ({
      finding_id: finding.finding_id ?? null,
      severity: finding.severity,
      subject: finding.subject,
      reason: finding.reason,
      run_id: finding.run_id ?? null,
      refs: finding.refs ?? {}
    })),
    findings: (review.findings ?? []).map((finding) => ({
      severity: finding.severity,
      subject: finding.subject,
      reason: finding.reason,
      detail: finding.detail ?? null,
      refs: finding.refs ?? {}
    }))
  };
}

function summarizeChangeContract(spec, contractDiff = null) {
  if (!spec) {
    return {
      stage_count: 0,
      transition_count: 0,
      gate_count: 0,
      capability_count: 0,
      policy_rule_count: 0,
      diff_status: contractDiff?.status ?? null,
      diff_changed_sections: contractDiff?.changed_sections ?? [],
      diff_sections: summarizeDiffSections(contractDiff?.sections)
    };
  }
  return {
    stage_count: spec.stages?.length ?? 0,
    transition_count: spec.transitions?.length ?? 0,
    gate_count: spec.gates?.length ?? 0,
    capability_count: spec.capability_bindings?.length ?? 0,
    policy_rule_count: spec.policy?.rules?.length ?? 0,
    diff_status: contractDiff?.status ?? null,
    diff_changed_sections: contractDiff?.changed_sections ?? [],
    diff_sections: summarizeDiffSections(contractDiff?.sections)
  };
}

function summarizeDiffSections(sections) {
  if (!sections || typeof sections !== 'object' || Array.isArray(sections)) {
    return [];
  }
  return Object.entries(sections).map(([section, value]) => ({
    section,
    changed: Boolean(value?.changed),
    previous_hash: value?.previous_hash ?? null,
    next_hash: value?.next_hash ?? null,
    previous_count: value?.previous_count ?? 0,
    next_count: value?.next_count ?? 0,
    fields: (value?.fields ?? []).map((field) => ({
      field: field.field,
      changed: Boolean(field.changed),
      previous_hash: field.previous_hash ?? null,
      next_hash: field.next_hash ?? null,
      previous_count: field.previous_count ?? 0,
      next_count: field.next_count ?? 0
    }))
  }));
}

async function readEvolution(harnessRoot) {
  const candidates = await readJsonFiles(join(harnessRoot, 'evo', 'candidates'));
  const reviewed = await readJsonFiles(join(harnessRoot, 'evo', 'reviewed'));
  const promoted = await readJsonFiles(join(harnessRoot, 'evo', 'promoted'));
  return {
    candidates: candidates.map(summarizeEvolutionCandidate),
    reviewed: reviewed.map(summarizeEvolutionReview),
    promoted: promoted.map(summarizeEvolutionPromotion),
    patterns: promoted
      .filter((item) => item.target === 'patterns')
      .map(summarizeEvolutionPromotion),
    pitfalls: promoted
      .filter((item) => item.target === 'pitfalls')
      .map(summarizeEvolutionPromotion),
    rule_drafts: promoted
      .filter((item) => item.target === 'rule_drafts')
      .map(summarizeEvolutionPromotion),
    template_drafts: promoted
      .filter((item) => item.target === 'template_drafts')
      .map(summarizeEvolutionPromotion),
    policy_drafts: promoted
      .filter((item) => item.target === 'policy_drafts')
      .map(summarizeEvolutionPromotion)
  };
}

function summarizeEvolutionCandidate(candidate) {
  return {
    candidate_id: candidate.candidate_id,
    type: candidate.type,
    status: candidate.status,
    summary: candidate.summary,
    source: candidate.source,
    evidence_refs: candidate.evidence_refs ?? [],
    finding_refs: candidate.finding_refs ?? [],
    failure: candidate.failure ?? null,
    recommendation: candidate.recommendation ?? null,
    review_ref: candidate.review_ref ?? null,
    promotion_ref: candidate.promotion_ref ?? null,
    created_at: candidate.created_at ?? null,
    reviewed_at: candidate.reviewed_at ?? null,
    promoted_at: candidate.promoted_at ?? null
  };
}

function summarizeEvolutionReview(review) {
  return {
    review_id: review.review_id,
    candidate_id: review.candidate_id,
    decision: review.decision,
    status: review.status,
    reviewer: review.reviewer,
    reason: review.reason,
    reviewed_at: review.reviewed_at
  };
}

async function readLifecycles(harnessRoot) {
  const lifecycleRoot = join(harnessRoot, 'lifecycle');
  const ids = (await listDirNames(lifecycleRoot)).filter((id) => id !== 'archive');
  const records = [];
  for (const id of ids) {
    const lifecyclePath = join(lifecycleRoot, id, 'lifecycle.json');
    const record = await readJsonFile(lifecyclePath, null);
    if (!record) {
      continue;
    }
    const eventsPath = join(lifecycleRoot, id, 'events.jsonl');
    const events = await readEvents(eventsPath);
    const validation = events.length > 0
      ? await validateEventChain(eventsPath)
      : { ok: true, failures: [] };
    records.push({
      lifecycle_id: record.lifecycle_id ?? id,
      status: record.status ?? 'unknown',
      request: record.request ?? '',
      source: record.source ?? null,
      actor: record.actor ?? null,
      started_at: record.started_at ?? null,
      updated_at: record.updated_at ?? null,
      package: record.package ?? null,
      instance: record.instance ?? null,
      run: record.run ?? null,
      lifecycle_path: lifecyclePath,
      event_log: {
        path: eventsPath,
        status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
        event_count: events.length,
        head_event_hash: events.at(-1)?.event_hash ?? null,
        failure_count: validation.failures.length,
        failures: validation.failures
      },
      phases: events.map((event) => ({
        seq: event.seq,
        type: event.type,
        status: event.result?.status ?? null,
        event_hash: event.event_hash,
        timestamp: event.timestamp
      }))
    });
  }
  return records.sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')));
}

function summarizeEvolutionPromotion(promotion) {
  return {
    promotion_id: promotion.promotion_id,
    candidate_id: promotion.candidate_id,
    type: promotion.type,
    target: promotion.target,
    status: promotion.status,
    promoted_at: promotion.promoted_at,
    artifact_path: promotion.artifact_path,
    draft_path: promotion.draft_path ?? null,
    draft_kind: promotion.draft_kind ?? null,
    formalization_status: promotion.formalization_status ?? null,
    formalization_ref: promotion.formalization_ref ?? null,
    formalized_at: promotion.formalized_at ?? null,
    formalized_target_path: promotion.formalized_target_path ?? null
  };
}

function summarizeLifecycleEvolution(evolution, runId, evidence = []) {
  const evidenceIds = new Set((evidence ?? []).map((record) => record.evidence_id).filter(Boolean));
  const matches = (item) => {
    if (!runId && evidenceIds.size === 0) {
      return false;
    }
    if (runId && valueMentions(item, runId)) {
      return true;
    }
    return [...evidenceIds].some((evidenceId) => valueMentions(item, evidenceId));
  };
  return {
    candidates: (evolution.candidates ?? []).filter(matches),
    reviewed: (evolution.reviewed ?? []).filter(matches),
    promoted: (evolution.promoted ?? []).filter(matches),
    patterns: (evolution.patterns ?? []).filter(matches),
    pitfalls: (evolution.pitfalls ?? []).filter(matches),
    rule_drafts: (evolution.rule_drafts ?? []).filter(matches),
    template_drafts: (evolution.template_drafts ?? []).filter(matches),
    policy_drafts: (evolution.policy_drafts ?? []).filter(matches)
  };
}

function lifecycleFindingMatchesRun(finding, runId, evidence = []) {
  if (!finding) {
    return false;
  }
  if (runId && finding.run_id === runId) {
    return true;
  }
  const refs = finding.refs ?? {};
  if (runId && refs.run_id === runId) {
    return true;
  }
  const evidenceIds = new Set((evidence ?? []).map((record) => record.evidence_id).filter(Boolean));
  return [...evidenceIds].some((evidenceId) => refs.evidence_id === evidenceId || valueMentions(finding, evidenceId));
}

async function readInstances(harnessRoot) {
  const instanceIds = await listDirNames(join(harnessRoot, 'instances'));
  const instances = [];
  for (const instanceId of instanceIds) {
    const lock = await readJsonFile(join(harnessRoot, 'instances', instanceId, 'instance.lock.json'), null);
    if (!lock) {
      continue;
    }
    const wizard = await readJsonFile(join(harnessRoot, 'instances', instanceId, 'wizard.json'), null);
    instances.push({
      instance_id: lock.instance_id,
      instance_hash: lock.instance_hash,
      package_hash: lock.package_hash,
      package_ref: lock.package_ref,
      package_lock_path: lock.package_lock_path ?? null,
      source_ref: lock.source_ref ?? wizard?.source_ref ?? null,
      wizard: wizard ? summarizeInstanceWizard(wizard) : null,
      registry_ref: lock.registry_ref ?? null,
      compatibility: lock.compatibility ?? null,
      request: lock.request,
      repo_set: lock.repo_set ?? [],
      branch: lock.branch ?? null,
      workspace: lock.workspace ?? null,
      target_paths: lock.target_paths ?? [],
      environment: lock.environment,
      actors: lock.actors ?? [],
      approvers: lock.approvers ?? [],
      permissions: lock.permissions ?? [],
      adapter_bindings: lock.adapter_bindings ?? [],
      secret_profile: lock.secret_profile ?? null,
      policy_overrides: lock.policy_overrides ?? null,
      delivery_settings: lock.delivery_settings ?? null
    });
  }
  return instances.sort((a, b) => a.instance_id.localeCompare(b.instance_id));
}

function summarizeInstanceWizard(wizard) {
  return {
    status: wizard.status,
    change_id: wizard.change_id ?? null,
    source_ref: wizard.source_ref ?? null,
    package_ref: wizard.package_ref ?? null,
    instance_lock_path: wizard.instance_lock_path ?? null,
    created_by: wizard.created_by ?? null,
    created_at: wizard.created_at ?? null
  };
}

async function readRuns(harnessRoot, evidence = [], traces = []) {
  const evidenceByRun = new Map(evidence.map((item) => [item.run_id, item.records]));
  const tracesByRun = new Map(traces.map((item) => [item.run_id, item.bundles]));
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const runs = [];
  for (const runId of runIds) {
    const run = await readJsonFile(join(harnessRoot, 'runs', runId, 'run.json'), null);
    const runRequest = await readJsonFile(join(harnessRoot, 'runs', runId, 'run.request.json'), null);
    const state = await readJsonFile(join(harnessRoot, 'runs', runId, 'state.json'), null);
    const instance = await readJsonFile(join(harnessRoot, 'runs', runId, 'instance.lock.json'), null);
    const packageLock = await readJsonFile(join(harnessRoot, 'runs', runId, 'package.lock.json'), null);
    const hookGateway = await readRunHookGateway(join(harnessRoot, 'runs', runId));
    const runDir = join(harnessRoot, 'runs', runId);
    const autoDriver = await readRunAutoDriver(runDir);
    const taskRuntime = await readRunTaskRuntime(runDir);
    const taskGraph = await summarizeTaskGraph(packageLock, runDir, state?.current_stage ?? null, taskRuntime);
    const approvals = await readRunApprovals(runDir, state, autoDriver);
    const validation = await readRunValidationReport(runDir);
    const cloudSync = await readRunCloudSync(runDir);
    runs.push({
      run_id: runId,
      request: run?.request ?? null,
      status: state?.status ?? 'unknown',
      current_stage: state?.current_stage ?? null,
      blocked_reason: state?.blocked_reason ?? null,
      event_count: state?.event_count ?? 0,
      evidence_count: evidenceByRun.get(runId)?.length ?? 0,
      trace_count: tracesByRun.get(runId)?.length ?? 0,
      package_hash: run?.package_hash ?? packageLock?.package_hash ?? null,
      run_request: summarizeRunRequestFacts(runRequest),
      package_ref: instance?.package_ref ?? null,
      instance_hash: run?.instance_hash ?? instance?.instance_hash ?? null,
      registry_ref: instance?.registry_ref ?? null,
      repo_set: instance?.repo_set ?? [],
      workspace: instance?.workspace ?? null,
      target_paths: instance?.target_paths ?? [],
      permissions: instance?.permissions ?? [],
      adapter_bindings: instance?.adapter_bindings ?? [],
      hook_gateway: hookGateway,
      auto_driver: autoDriver,
      task_runtime: taskRuntime,
      task_graph: taskGraph,
      validation,
      cloud_sync: cloudSync,
      approvals,
      stage_graph: summarizeStageGraph(packageLock, state?.current_stage ?? null)
    });
  }
  return runs.sort((a, b) => a.run_id.localeCompare(b.run_id));
}

async function readRunValidationReport(runDir) {
  const report = await readJsonFile(join(runDir, 'reports', 'validation.json'), null);
  if (!report) {
    return null;
  }
  const failures = (report.failures ?? []).map((failure) => ({
    gate_id: failure.gate_id ?? null,
    reason: failure.reason ?? null,
    required: failure.required ?? null
  }));
  return {
    status: report.status ?? null,
    event_chain: report.event_chain ?? null,
    gates: report.gates ?? null,
    projection: report.projection ?? null,
    failure_count: failures.length,
    failures,
    missing_required_evidence: failures.filter((failure) =>
      failure.reason === 'missing_required_evidence' && failure.required
    )
  };
}

async function readRunCloudSync(runDir) {
  const receipts = await readJsonFiles(join(runDir, 'cloud-sync'));
  const records = receipts.map((receipt) => ({
    synced_at: receipt.synced_at ?? null,
    status: receipt.receipt?.status ?? null,
    endpoint: receipt.receipt?.endpoint ?? null,
    response_status: receipt.receipt?.response_status ?? null,
    kind: receipt.kind ?? null
  }));
  return {
    count: records.length,
    latest: records.at(-1) ?? null,
    records
  };
}

async function readCloudConfigPullReceipts(harnessRoot) {
  const receipts = await readJsonFiles(join(harnessRoot, 'cloud-config', 'pulls'));
  const records = receipts.map((receipt) => ({
    pulled_at: receipt.pulled_at ?? null,
    source: receipt.source ?? null,
    dry_run: receipt.dry_run ?? false,
    result_count: (receipt.results ?? []).length,
    saved_count: (receipt.results ?? []).filter((result) => result.status === 'saved').length,
    conflict_count: (receipt.results ?? []).filter((result) => result.status === 'conflict').length,
    invalid_count: (receipt.results ?? []).filter((result) => result.status === 'invalid').length,
    statuses: (receipt.results ?? []).map((result) => ({
      config_type: result.config_type ?? null,
      status: result.status ?? null
    }))
  }));
  return {
    count: records.length,
    latest: records.at(-1) ?? null,
    records
  };
}

async function readCloudConfigReleases(harnessRoot) {
  const releases = await readJsonFiles(join(harnessRoot, 'cloud-config', 'releases'));
  const records = releases.map((release) => ({
    release_id: release.release_id ?? null,
    channel: release.channel ?? null,
    released_at: release.released_at ?? null,
    actor: release.actor ?? null,
    release_hash: release.release_hash ?? null,
    config_count: release.config_count ?? (release.configs ?? []).length,
    configs: (release.configs ?? []).map((config) => ({
      config_type: config.config_type ?? null,
      config_hash: config.config_hash ?? null,
      source: config.source ?? null
    }))
  }));
  return {
    count: records.length,
    latest: records.at(-1) ?? null,
    records
  };
}

async function readRunApprovals(runDir, state = null, autoDriver = null) {
  const approvals = (await readJsonFiles(join(runDir, 'approvals')))
    .filter((approval) => approval.approval_id)
    .sort((a, b) => String(a.requested_at ?? '').localeCompare(String(b.requested_at ?? '')));
  const records = approvals.map((approval) => summarizeApprovalRecord(approval, state, autoDriver));
  return {
    count: records.length,
    pending_count: records.filter((approval) => approval.status === 'pending').length,
    approved_count: records.filter((approval) => approval.status === 'approved').length,
    rejected_count: records.filter((approval) => approval.status === 'rejected').length,
    latest_pending: records.filter((approval) => approval.status === 'pending').at(-1) ?? null,
    records
  };
}

function summarizeApprovalRecord(approval, state = null, autoDriver = null) {
  const source = autoDriver?.latest_lease?.pause?.approval_id === approval.approval_id
    ? 'auto_driver'
    : approval.capability === 'recovery.execute'
      ? 'recovery'
      : 'stage_execution';
  return {
    approval_id: approval.approval_id,
    run_id: approval.run_id,
    stage_id: approval.stage_id ?? state?.current_stage ?? null,
    status: approval.status,
    source,
    actor: approval.actor ?? null,
    capability: approval.capability ?? null,
    subject: approval.subject ?? null,
    reason: approval.reason ?? null,
    policy_decision_id: approval.policy_decision_id ?? null,
    requested_at: approval.requested_at ?? null,
    approver: approval.approver ?? null,
    decided_at: approval.decided_at ?? null
  };
}

function summarizeWorkbenchApprovals(runs) {
  const records = runs.flatMap((run) =>
    (run.approvals?.records ?? []).map((approval) => ({
      ...approval,
      run_id: approval.run_id ?? run.run_id,
      run_status: run.status,
      current_stage: run.current_stage ?? null
    }))
  ).sort((a, b) => String(a.requested_at ?? '').localeCompare(String(b.requested_at ?? '')));
  const pending = records.filter((approval) => approval.status === 'pending');
  return {
    count: records.length,
    pending_count: pending.length,
    approved_count: records.filter((approval) => approval.status === 'approved').length,
    rejected_count: records.filter((approval) => approval.status === 'rejected').length,
    latest_pending: pending.at(-1) ?? null,
    pending
  };
}

async function readRunAutoDriver(runDir) {
  const autoDir = join(runDir, 'executions', 'auto');
  const latestLease = await readJsonFile(join(autoDir, 'leases', 'latest.json'), null);
  const records = (await readJsonFiles(autoDir))
    .filter((record) => record.driver_id)
    .slice(-5);
  const queue = (await readJsonFiles(join(autoDir, 'queue')))
    .filter((job) => job.job_id)
    .slice(-10);
  return {
    latest_lease: latestLease
      ? {
          lease_id: latestLease.lease_id,
          driver_id: latestLease.driver_id,
          status: latestLease.status,
          pause: latestLease.pause ?? null,
          expires_at: latestLease.expires_at ?? null,
          remaining_stage_limit: latestLease.remaining_stage_limit ?? null,
          latest_record_path: latestLease.latest_record_path ?? null
        }
      : null,
    record_count: records.length,
    queue_count: queue.length,
    pending_queue_count: queue.filter((job) => job.status === 'pending').length,
    queue: queue.map((job) => ({
      job_id: job.job_id,
      mode: job.mode,
      status: job.status,
      actor: job.actor ?? null,
      worker: job.worker ?? null,
      driver_id: job.driver_id ?? null,
      driver_status: job.driver_status ?? null,
      attempt_count: job.attempt_count ?? null,
      heartbeat_at: job.heartbeat_at ?? null,
      heartbeat_count: job.heartbeat_count ?? null,
      stale_worker: job.stale_worker ?? null,
      queued_at: job.queued_at ?? null,
      updated_at: job.updated_at ?? null,
      error: job.error ?? null
    })),
    records: records.map((record) => ({
      driver_id: record.driver_id,
      lease_id: record.lease_id ?? null,
      status: record.status,
      current_stage: record.current_stage ?? null,
      execution_count: record.executions?.length ?? 0,
      pause: record.pause ?? null,
      started_at: record.started_at ?? null,
      completed_at: record.completed_at ?? null
    }))
  };
}

async function readRunTaskRuntime(runDir) {
  const taskDir = join(runDir, 'executions', 'tasks');
  const queue = (await readJsonFiles(join(taskDir, 'queue')))
    .filter((job) => job.job_id)
    .sort((a, b) => String(a.queued_at ?? '').localeCompare(String(b.queued_at ?? '')))
    .slice(-12);
  const leases = (await readJsonFiles(join(taskDir, 'leases')))
    .filter((lease) => lease.lease_id && lease.lease_id !== 'latest')
    .sort((a, b) => String(a.acquired_at ?? '').localeCompare(String(b.acquired_at ?? '')))
    .slice(-12);
  const events = await readRunEvents(runDir);
  const eventTypes = countEventTypes(events);
  const failedStaleJobs = queue.filter((job) =>
    job.status === 'failed'
    && (job.last_error === 'stale_worker_heartbeat'
      || job.error === 'stale_worker_heartbeat'
      || job.error === 'stale_worker_heartbeat_retry_exhausted')
  );
  const blockedLeaseJobs = queue.filter((job) => job.status === 'blocked' && job.reason === 'task_active_lease_exists');
  const skippedCompletedJobs = queue.filter((job) => job.status === 'skipped' && job.reason === 'task_already_completed');
  const expiredLeases = leases.filter((lease) => lease.status === 'expired');
  return {
    queue_count: queue.length,
    pending_count: queue.filter((job) => job.status === 'pending').length,
    running_count: queue.filter((job) => job.status === 'running').length,
    completed_count: queue.filter((job) => job.status === 'completed').length,
    failed_count: queue.filter((job) => job.status === 'failed').length,
    blocked_count: queue.filter((job) => job.status === 'blocked').length,
    skipped_count: queue.filter((job) => job.status === 'skipped').length,
    stale_failed_count: failedStaleJobs.length,
    lease_count: leases.length,
    active_lease_count: leases.filter((lease) => lease.status === 'active').length,
    released_lease_count: leases.filter((lease) => lease.status === 'released').length,
    expired_lease_count: Math.max(expiredLeases.length, eventTypes['task.lease_expired'] ?? 0),
    lease_conflict_count: Math.max(blockedLeaseJobs.length, eventTypes['task.worker.blocked'] ?? 0),
    duplicate_skip_count: Math.max(skippedCompletedJobs.length, eventTypes['task.worker.skipped'] ?? 0),
    worker_failed_count: eventTypes['task.worker.failed'] ?? 0,
    queue: queue.map((job) => ({
      job_id: job.job_id,
      stage_id: job.stage_id ?? null,
      task_id: job.task_id ?? null,
      status: job.status,
      actor: job.actor ?? null,
      worker: job.worker ?? null,
      reason: job.reason ?? job.error ?? job.last_error ?? null,
      conflicting_lease_id: job.conflicting_lease_id ?? null,
      conflicting_worker: job.conflicting_worker ?? null,
      attempt_count: job.attempt_count ?? null,
      heartbeat_at: job.heartbeat_at ?? null,
      queued_at: job.queued_at ?? null,
      updated_at: job.updated_at ?? null
    })),
    leases: leases.map((lease) => ({
      lease_id: lease.lease_id,
      job_id: lease.job_id ?? null,
      stage_id: lease.stage_id ?? null,
      task_id: lease.task_id ?? null,
      status: lease.status,
      acquired_by: lease.acquired_by ?? null,
      acquired_at: lease.acquired_at ?? null,
      expires_at: lease.expires_at ?? null,
      released_at: lease.released_at ?? null,
      expired_at: lease.expired_at ?? null
    }))
  };
}

async function readAutoDriverScheduler(harnessRoot) {
  const schedulerDir = join(harnessRoot, 'scheduler', 'auto-driver');
  const latest = await readJsonFile(join(schedulerDir, 'latest.json'), null);
  const latestDaemon = await readJsonFile(join(schedulerDir, 'daemon', 'latest.json'), null);
  const daemonLock = await readJsonFile(join(schedulerDir, 'daemon', 'lock.json'), null);
  const eventsPath = join(schedulerDir, 'events.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  return {
    latest: latest
      ? {
          scheduler_id: latest.scheduler_id,
          status: latest.status,
          actor: latest.actor,
          started_at: latest.started_at,
          completed_at: latest.completed_at,
          scanned_run_count: latest.scanned_run_count ?? 0,
          eligible_run_count: latest.eligible_run_count ?? 0,
          processed_run_count: latest.processed_run_count ?? 0,
          processed_job_count: latest.processed_job_count ?? 0,
          requeued_job_count: latest.requeued_job_count ?? 0,
          failed_stale_job_count: latest.failed_stale_job_count ?? 0,
          stale_job_ms: latest.stale_job_ms ?? null,
          retry_limit: latest.retry_limit ?? null,
          results: (latest.results ?? []).map((result) => ({
            run_id: result.run_id,
            status: result.status,
            pending_count: result.pending_count ?? 0,
            reconciliation: result.reconciliation ?? null,
            worker: result.worker ?? null
          }))
        }
      : null,
    daemon: latestDaemon
      ? {
          daemon_id: latestDaemon.daemon_id,
          status: latestDaemon.status,
          actor: latestDaemon.actor,
          started_at: latestDaemon.started_at,
          completed_at: latestDaemon.completed_at,
          enabled: latestDaemon.enabled ?? latestDaemon.status !== 'disabled',
          interval_ms: latestDaemon.interval_ms ?? null,
          max_ticks: latestDaemon.max_ticks ?? null,
          lock_ttl_ms: latestDaemon.lock_ttl_ms ?? null,
          max_runs: latestDaemon.max_runs ?? null,
          max_jobs_per_run: latestDaemon.max_jobs_per_run ?? null,
          stale_job_ms: latestDaemon.stale_job_ms ?? null,
          retry_limit: latestDaemon.retry_limit ?? null,
          config_source: latestDaemon.config_source ?? null,
          tick_count: latestDaemon.tick_count ?? 0,
          ticks: (latestDaemon.ticks ?? []).map((tick) => ({
            scheduler_id: tick.scheduler_id,
            status: tick.status,
            processed_job_count: tick.processed_job_count ?? 0,
            requeued_job_count: tick.requeued_job_count ?? 0,
            failed_stale_job_count: tick.failed_stale_job_count ?? 0
          }))
        }
      : null,
    daemon_lock: daemonLock
      ? {
          daemon_id: daemonLock.daemon_id,
          status: daemonLock.status,
          actor: daemonLock.actor,
          heartbeat_at: daemonLock.heartbeat_at ?? null,
          expires_at: daemonLock.expires_at ?? null,
          released_at: daemonLock.released_at ?? null
        }
      : null,
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    }
  };
}

async function readTaskScheduler(harnessRoot) {
  const schedulerDir = join(harnessRoot, 'scheduler', 'tasks');
  const latest = await readJsonFile(join(schedulerDir, 'latest.json'), null);
  const latestDaemon = await readJsonFile(join(schedulerDir, 'daemon', 'latest.json'), null);
  const daemonLock = await readJsonFile(join(schedulerDir, 'daemon', 'lock.json'), null);
  const eventsPath = join(schedulerDir, 'events.jsonl');
  const events = await readEvents(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  return {
    latest: latest
      ? {
          scheduler_id: latest.scheduler_id,
          status: latest.status,
          actor: latest.actor,
          started_at: latest.started_at,
          completed_at: latest.completed_at,
          scanned_run_count: latest.scanned_run_count ?? 0,
          eligible_run_count: latest.eligible_run_count ?? 0,
          processed_run_count: latest.processed_run_count ?? 0,
          processed_job_count: latest.processed_job_count ?? 0,
          requeued_job_count: latest.requeued_job_count ?? 0,
          failed_stale_job_count: latest.failed_stale_job_count ?? 0,
          auto_enqueued_job_count: latest.auto_enqueued_job_count ?? 0,
          stale_job_ms: latest.stale_job_ms ?? null,
          retry_limit: latest.retry_limit ?? null,
          results: (latest.results ?? []).map((result) => ({
            run_id: result.run_id,
            status: result.status,
            pending_count: result.pending_count ?? 0,
            reconciliation: result.reconciliation ?? null,
            auto_enqueue: result.auto_enqueue ?? null,
            worker: result.worker ?? null
          }))
        }
      : null,
    daemon: latestDaemon
      ? {
          daemon_id: latestDaemon.daemon_id,
          status: latestDaemon.status,
          actor: latestDaemon.actor,
          started_at: latestDaemon.started_at,
          completed_at: latestDaemon.completed_at,
          enabled: latestDaemon.enabled ?? latestDaemon.status !== 'disabled',
          interval_ms: latestDaemon.interval_ms ?? null,
          max_ticks: latestDaemon.max_ticks ?? null,
          lock_ttl_ms: latestDaemon.lock_ttl_ms ?? null,
          max_runs: latestDaemon.max_runs ?? null,
          max_jobs_per_run: latestDaemon.max_jobs_per_run ?? null,
          stale_job_ms: latestDaemon.stale_job_ms ?? null,
          retry_limit: latestDaemon.retry_limit ?? null,
          config_source: latestDaemon.config_source ?? null,
          tick_count: latestDaemon.tick_count ?? 0,
          ticks: (latestDaemon.ticks ?? []).map((tick) => ({
            scheduler_id: tick.scheduler_id,
            status: tick.status,
            processed_job_count: tick.processed_job_count ?? 0,
            requeued_job_count: tick.requeued_job_count ?? 0,
            failed_stale_job_count: tick.failed_stale_job_count ?? 0,
            auto_enqueued_job_count: tick.auto_enqueued_job_count ?? 0
          }))
        }
      : null,
    daemon_lock: daemonLock
      ? {
          daemon_id: daemonLock.daemon_id,
          status: daemonLock.status,
          actor: daemonLock.actor,
          heartbeat_at: daemonLock.heartbeat_at ?? null,
          expires_at: daemonLock.expires_at ?? null,
          released_at: daemonLock.released_at ?? null
        }
      : null,
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    }
  };
}

function summarizeRunRequestFacts(runRequest) {
  if (!runRequest) {
    return null;
  }
  return {
    run_request_hash: runRequest.run_request_hash ?? null,
    source: runRequest.source ?? null,
    spec_ref: runRequest.spec_ref ?? null,
    instance_ref: runRequest.instance_ref ?? null,
    input_keys: Object.keys(runRequest.inputs ?? {}).sort(),
    execution: runRequest.execution ?? null,
    trace: runRequest.trace ?? null
  };
}

async function readRunHookGateway(runDir) {
  const records = await readJsonFiles(join(runDir, 'hooks', 'gateway'));
  const events = await readRunEvents(runDir);
  const gatewayEvents = events.filter((event) => event.type === 'hook.gateway.received' || event.type === 'hook.gateway.blocked');
  const slotCounts = {};
  for (const record of records) {
    const slot = record.internal_slot ?? 'unknown';
    slotCounts[slot] = (slotCounts[slot] ?? 0) + 1;
  }
  return {
    record_count: records.length,
    event_count: gatewayEvents.length,
    blocked_count: records.filter((record) => record.status === 'blocked').length,
    observed_count: records.filter((record) => record.status === 'observed').length,
    slots: slotCounts,
    latest: records
      .slice()
      .sort((a, b) => String(b.received_at ?? '').localeCompare(String(a.received_at ?? '')))
      .slice(0, 5)
      .map(summarizeHookGatewayRecord)
  };
}

function summarizeHookGatewayRecord(record) {
  return {
    hook_event_id: record.hook_event_id,
    status: record.status,
    provider: record.provider ?? null,
    adapter_id: record.adapter_id ?? null,
    host_hook: record.host_hook ?? null,
    internal_slot: record.internal_slot ?? null,
    event_type: record.event_type ?? null,
    capability: record.capability ?? null,
    policy_decision_id: record.policy_decision_id ?? null,
    policy_effect: record.policy_effect ?? null,
    correlation_id: record.correlation?.correlation_id ?? null,
    received_at: record.received_at ?? null
  };
}

function summarizeStageGraph(packageLock, currentStage) {
  const runtimePlan = packageLock?.runtime_plan ?? {};
  const stages = runtimePlan.stages ?? [];
  const transitions = runtimePlan.transitions ?? [];
  const currentIndex = stages.findIndex((stage) => stage.stage_id === currentStage);
  return {
    entry_stage: runtimePlan.entry_stage ?? null,
    current_stage: currentStage,
    terminal_stages: runtimePlan.terminal_stages ?? [],
    stages: stages.map((stage, index) => ({
      stage_id: stage.stage_id,
      title: stage.title ?? stage.stage_id,
      status: stageStatus({ index, currentIndex, stageId: stage.stage_id, currentStage }),
      gates: packageLock?.stage_contracts?.[stage.stage_id]?.gates ?? stage.gate_refs ?? [],
      capabilities: packageLock?.stage_contracts?.[stage.stage_id]?.capabilities ?? stage.capability_refs ?? [],
      checkpoint: packageLock?.checkpoint_plan?.stages?.[stage.stage_id] ?? null,
      recovery: packageLock?.recovery_plan?.stages?.[stage.stage_id] ?? null,
      outgoing: transitions.filter((transition) => transition.from === stage.stage_id).map(summarizeTransition)
    })),
    transitions: transitions.map(summarizeTransition)
  };
}

async function summarizeTaskGraph(packageLock, runDir, currentStage, taskRuntime = null) {
  const runtimePlan = packageLock?.runtime_plan ?? {};
  const stages = runtimePlan.stages ?? [];
  const latestExecution = await readLatestStageExecution(runDir);
  const taskRuntimeQueue = taskRuntime?.queue ?? [];
  const taskRuntimeLeases = taskRuntime?.leases ?? [];
  const completedTaskIds = new Set(
    (latestExecution?.tasks ?? [])
      .filter((task) => task.status === 'completed')
      .map((task) => task.task_id)
  );
  const executionTasksById = new Map((latestExecution?.tasks ?? []).map((task) => [task.task_id, task]));
  const queueByTaskId = new Map();
  for (const job of taskRuntimeQueue) {
    if (!job.task_id) {
      continue;
    }
    if (!queueByTaskId.has(job.task_id)) {
      queueByTaskId.set(job.task_id, []);
    }
    queueByTaskId.get(job.task_id).push(job);
  }
  const leasesByTaskId = new Map();
  for (const lease of taskRuntimeLeases) {
    if (!lease.task_id) {
      continue;
    }
    if (!leasesByTaskId.has(lease.task_id)) {
      leasesByTaskId.set(lease.task_id, []);
    }
    leasesByTaskId.get(lease.task_id).push(lease);
  }
  const stageSummaries = stages.map((stage) => {
    const tasks = (stage.tasks ?? []).map((task) => {
      const executionTask = executionTasksById.get(task.task_id) ?? null;
      const jobs = queueByTaskId.get(task.task_id) ?? [];
      const leases = leasesByTaskId.get(task.task_id) ?? [];
      const unmetPreviousTasks = (task.previous_tasks ?? []).filter((taskId) => !completedTaskIds.has(taskId));
      const status = taskReadinessStatus({ task, executionTask, jobs, leases, currentStage, stageId: stage.stage_id, unmetPreviousTasks });
      return {
        task_id: task.task_id,
        title: task.title ?? task.task_id,
        stage_id: stage.stage_id,
        status,
        previous_tasks: task.previous_tasks ?? [],
        unmet_previous_tasks: unmetPreviousTasks,
        capability_refs: task.capability_refs ?? [],
        constraints: summarizeTaskChecks(executionTask?.constraints ?? task.constraints ?? []),
        acceptance: summarizeTaskChecks(executionTask?.acceptance ?? task.acceptance ?? []),
        reason: executionTask?.reason ?? jobs.find((job) => job.reason)?.reason ?? null,
        queue: jobs.map((job) => ({
          job_id: job.job_id,
          status: job.status,
          reason: job.reason ?? null,
          worker: job.worker ?? null
        })),
        leases: leases.map((lease) => ({
          lease_id: lease.lease_id,
          status: lease.status,
          acquired_by: lease.acquired_by ?? null,
          expires_at: lease.expires_at ?? null
        }))
      };
    });
    return {
      stage_id: stage.stage_id,
      title: stage.title ?? stage.stage_id,
      status: stage.stage_id === currentStage ? 'current' : 'inactive',
      task_count: tasks.length,
      ready_count: tasks.filter((task) => task.status === 'ready').length,
      completed_count: tasks.filter((task) => task.status === 'completed').length,
      blocked_count: tasks.filter((task) => task.status === 'blocked').length,
      failed_count: tasks.filter((task) => task.status === 'failed').length,
      queued_count: tasks.filter((task) => task.status === 'queued').length,
      running_count: tasks.filter((task) => task.status === 'running').length,
      tasks
    };
  });
  return {
    current_stage: currentStage,
    latest_execution_id: latestExecution?.execution_id ?? null,
    latest_execution_status: latestExecution?.status ?? null,
    stage_count: stageSummaries.length,
    task_count: stageSummaries.reduce((sum, stage) => sum + stage.task_count, 0),
    ready_count: stageSummaries.reduce((sum, stage) => sum + stage.ready_count, 0),
    blocked_count: stageSummaries.reduce((sum, stage) => sum + stage.blocked_count, 0),
    failed_count: stageSummaries.reduce((sum, stage) => sum + stage.failed_count, 0),
    stages: stageSummaries
  };
}

function taskReadinessStatus({ task, executionTask, jobs = [], leases = [], currentStage, stageId, unmetPreviousTasks = [] }) {
  if (executionTask?.status === 'completed') {
    return 'completed';
  }
  if (executionTask?.status === 'failed') {
    return 'failed';
  }
  if (executionTask?.status === 'blocked' || executionTask?.status === 'needs_confirmation') {
    return 'blocked';
  }
  if (jobs.some((job) => job.status === 'running') || leases.some((lease) => lease.status === 'active')) {
    return 'running';
  }
  if (jobs.some((job) => job.status === 'pending')) {
    return 'queued';
  }
  if (stageId === currentStage && unmetPreviousTasks.length === 0) {
    return 'ready';
  }
  return 'pending';
}

function summarizeTaskChecks(checks = []) {
  return (checks ?? []).map((check) => ({
    expression: check.expression ?? check.constraint_id ?? check.acceptance_id ?? 'unknown',
    status: check.status ?? 'planned',
    required: check.required !== false,
    reason: check.reason ?? null,
    path: check.path ?? null,
    kind: check.kind ?? null,
    subject: check.subject ?? null
  }));
}

async function readLatestStageExecution(runDir) {
  const latest = await readJsonFile(join(runDir, 'executions', 'stages', 'latest.json'), null);
  if (!latest) {
    return null;
  }
  if (latest.execution_path) {
    return readJsonFile(latest.execution_path, null);
  }
  if (latest.execution_id) {
    return readJsonFile(join(runDir, 'executions', 'stages', `${latest.execution_id}.json`), null);
  }
  return null;
}

function stageStatus({ index, currentIndex, stageId, currentStage }) {
  if (stageId === currentStage) {
    return 'current';
  }
  if (currentIndex >= 0 && index < currentIndex) {
    return 'completed';
  }
  return 'pending';
}

function summarizeTransition(transition) {
  return {
    from: transition.from,
    to: transition.to,
    condition: summarizeCondition(transition.condition)
  };
}

function summarizeCondition(condition) {
  if (typeof condition === 'string') {
    return condition;
  }
  if (condition == null) {
    return 'always';
  }
  return JSON.stringify(condition);
}

async function readContexts(harnessRoot) {
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const contexts = [];
  for (const runId of runIds) {
    const runDir = join(harnessRoot, 'runs', runId);
    const plan = await readJsonFile(join(runDir, 'context', 'plan.json'), null);
    const events = await readRunEvents(runDir);
    const contextEvents = events.filter((event) => event.type?.startsWith('context.'));
    const frozenFiles = await readJsonFiles(join(runDir, 'context', 'frozen'));
    const distilledFiles = await readJsonFiles(join(runDir, 'context', 'distilled'));
    const unloadedFiles = await readJsonFiles(join(runDir, 'context', 'unloaded'));
    const promotedFiles = await readJsonFiles(join(runDir, 'context', 'promoted'));
    const driftReports = await readJsonFiles(join(runDir, 'context', 'drift'));
    const governanceFiles = await readJsonFiles(join(runDir, 'context', 'governance'));
    const items = summarizeContextItems(plan, contextEvents, { frozenFiles, distilledFiles, unloadedFiles, promotedFiles, driftReports, governanceFiles });
    if (!plan && contextEvents.length === 0 && frozenFiles.length === 0 && distilledFiles.length === 0 && unloadedFiles.length === 0 && promotedFiles.length === 0 && driftReports.length === 0 && governanceFiles.length === 0) {
      continue;
    }
    const latestDrift = driftReports.find((report) => Array.isArray(report.items)) ?? null;
    contexts.push({
      run_id: runId,
      schema_version: plan?.schema_version ?? 1,
      item_count: items.length,
      loaded_count: contextEvents.filter((event) => event.type === 'context.loaded').length,
      injected_count: contextEvents.filter((event) => event.type === 'context.injected').length,
      frozen_count: contextEvents.filter((event) => event.type === 'context.frozen').length,
      distilled_count: contextEvents.filter((event) => event.type === 'context.distilled').length,
      unloaded_count: contextEvents.filter((event) => event.type === 'context.unloaded').length,
      promoted_count: contextEvents.filter((event) => event.type === 'context.promoted').length,
      governed_count: contextEvents.filter((event) => event.type === 'context.governed').length,
      governance_approved_count: governanceFiles.filter((record) => record.decision === 'approved').length,
      governance_rejected_count: governanceFiles.filter((record) => record.decision === 'rejected').length,
      drift_validation_count: contextEvents.filter((event) => event.type === 'context.drift_validated').length,
      drift_status: latestDrift?.status ?? null,
      drift_failure_count: latestDrift?.failures?.length ?? 0,
      missing_count: items.filter((item) => item.status === 'missing_optional_source').length,
      items
    });
  }
  return contexts.sort((a, b) => a.run_id.localeCompare(b.run_id));
}

function summarizeContextItems(plan, contextEvents = [], { frozenFiles = [], distilledFiles = [], unloadedFiles = [], promotedFiles = [], driftReports = [], governanceFiles = [] } = {}) {
  const byId = new Map();
  for (const item of plan?.items ?? []) {
    byId.set(item.context_id, {
      context_id: item.context_id,
      source: item.source ?? 'repo_file',
      path: item.path ?? null,
      required: Boolean(item.required),
      lifecycle: item.lifecycle ?? [],
      stage_refs: item.stage_refs ?? [],
      status: 'planned',
      context_hash: null,
      source_path: null,
      frozen_path: null,
      frozen_at: null,
      distilled_path: null,
      distilled_at: null,
      summary: null,
      unloaded_path: null,
      unloaded_at: null,
      promoted_path: null,
      promoted_at: null,
      target_path: null,
      governance: null,
      drift: null,
      reason: null,
      events: emptyContextEvents()
    });
  }
  for (const event of contextEvents) {
    const contextId = event.result?.context_id;
    if (!contextId) {
      continue;
    }
    if (!byId.has(contextId)) {
      byId.set(contextId, {
        context_id: contextId,
        source: event.result?.source ?? 'unknown',
        path: event.result?.path ?? null,
        required: false,
        lifecycle: event.result?.lifecycle ?? [],
        stage_refs: event.result?.stage_refs ?? [],
        status: 'observed',
        context_hash: null,
        source_path: null,
        frozen_path: null,
        frozen_at: null,
        distilled_path: null,
        distilled_at: null,
        summary: null,
        unloaded_path: null,
        unloaded_at: null,
        promoted_path: null,
        promoted_at: null,
        target_path: null,
        governance: null,
        drift: null,
        reason: null,
        events: emptyContextEvents()
      });
    }
    const summary = byId.get(contextId);
    if (event.type === 'context.loaded') {
      summary.status = summary.status === 'planned' ? 'loaded' : summary.status;
      summary.source = event.result?.source ?? summary.source;
      summary.path = event.result?.path ?? summary.path;
      summary.lifecycle = event.result?.lifecycle ?? summary.lifecycle;
      summary.events.loaded = summarizeContextEvent(event);
    }
    if (event.type === 'context.injected') {
      summary.status = summary.status === 'planned' || summary.status === 'loaded' ? 'injected' : summary.status;
      summary.stage_refs = event.result?.stage_refs ?? summary.stage_refs;
      summary.events.injected = summarizeContextEvent(event);
    }
    if (event.type === 'context.frozen') {
      summary.status = event.result?.status ?? 'frozen';
      summary.context_hash = event.result?.context_hash ?? summary.context_hash;
      summary.source_path = event.result?.source_path ?? summary.source_path;
      summary.frozen_path = event.result?.frozen_path ?? summary.frozen_path;
      summary.reason = event.result?.reason ?? summary.reason;
      summary.events.frozen = summarizeContextEvent(event);
    }
    if (event.type === 'context.distilled') {
      summary.status = 'distilled';
      summary.context_hash = event.result?.source_hash ?? summary.context_hash;
      summary.distilled_path = event.result?.distilled_path ?? summary.distilled_path;
      summary.events.distilled = summarizeContextEvent(event);
    }
    if (event.type === 'context.unloaded') {
      summary.status = 'unloaded';
      summary.reason = event.result?.reason ?? summary.reason;
      summary.unloaded_path = event.result?.unloaded_path ?? summary.unloaded_path;
      summary.events.unloaded = summarizeContextEvent(event);
    }
    if (event.type === 'context.promoted') {
      summary.status = 'promoted';
      summary.context_hash = event.result?.source_hash ?? summary.context_hash;
      summary.target_path = event.result?.target_path ?? summary.target_path;
      summary.promoted_path = event.result?.promotion_path ?? summary.promoted_path;
      summary.events.promoted = summarizeContextEvent(event);
    }
    if (event.type === 'context.drift_validated') {
      summary.events.drift_validated = summarizeContextEvent(event);
    }
    if (event.type === 'context.governed') {
      summary.status = event.result?.status ?? summary.status;
      summary.events.governed = summarizeContextEvent(event);
    }
  }
  for (const frozen of frozenFiles) {
    if (!frozen.context_id) {
      continue;
    }
    const summary = byId.get(frozen.context_id) ?? {
      context_id: frozen.context_id,
      source: frozen.source ?? 'unknown',
      path: null,
      required: false,
      lifecycle: [],
      stage_refs: [],
      status: frozen.status ?? 'frozen',
      context_hash: null,
      source_path: null,
      frozen_path: null,
      frozen_at: null,
      distilled_path: null,
      distilled_at: null,
      summary: null,
      unloaded_path: null,
      unloaded_at: null,
      promoted_path: null,
      promoted_at: null,
      target_path: null,
      governance: null,
      drift: null,
      reason: null,
      events: emptyContextEvents()
    };
    summary.source = frozen.source ?? summary.source;
    summary.status = frozen.status ?? summary.status;
    summary.context_hash = frozen.context_hash ?? summary.context_hash;
    summary.source_path = frozen.source_path ?? summary.source_path;
    summary.frozen_at = frozen.frozen_at ?? summary.frozen_at;
    summary.reason = frozen.reason ?? summary.reason;
    byId.set(frozen.context_id, summary);
  }
  for (const distilled of distilledFiles) {
    if (!distilled.context_id) {
      continue;
    }
    const summary = ensureContextSummary(byId, distilled.context_id);
    summary.status = summary.status === 'promoted' || summary.status === 'unloaded' ? summary.status : 'distilled';
    summary.context_hash = distilled.source_hash ?? summary.context_hash;
    summary.distilled_path = distilled.distilled_path ?? summary.distilled_path;
    summary.distilled_at = distilled.distilled_at ?? summary.distilled_at;
    summary.summary = distilled.summary ?? summary.summary;
  }
  for (const unloaded of unloadedFiles) {
    if (!unloaded.context_id) {
      continue;
    }
    const summary = ensureContextSummary(byId, unloaded.context_id);
    summary.status = summary.status === 'promoted' ? summary.status : 'unloaded';
    summary.unloaded_path = unloaded.unloaded_path ?? summary.unloaded_path;
    summary.unloaded_at = unloaded.unloaded_at ?? summary.unloaded_at;
    summary.reason = unloaded.reason ?? summary.reason;
  }
  for (const promoted of promotedFiles) {
    if (!promoted.context_id) {
      continue;
    }
    const summary = ensureContextSummary(byId, promoted.context_id);
    summary.status = 'promoted';
    summary.context_hash = promoted.source_hash ?? summary.context_hash;
    summary.promoted_path = promoted.promotion_path ?? summary.promoted_path;
    summary.promoted_at = promoted.promoted_at ?? summary.promoted_at;
    summary.target_path = promoted.target_path ?? summary.target_path;
    summary.summary = promoted.summary ?? summary.summary;
  }
  for (const governance of governanceFiles) {
    if (!governance.context_id) {
      continue;
    }
    const summary = ensureContextSummary(byId, governance.context_id);
    summary.status = governance.decision ?? summary.status;
    summary.governance = {
      review_id: governance.review_id,
      decision: governance.decision,
      reviewer: governance.reviewer,
      reason: governance.reason ?? null,
      target_kind: governance.target_kind,
      target_path: governance.target_path ?? null,
      target_hash: governance.target_hash ?? null,
      drift_status: governance.drift_status ?? null,
      drift_failure_count: governance.drift_failure_count ?? 0,
      reviewed_at: governance.reviewed_at ?? null
    };
  }
  for (const drift of driftReports) {
    for (const itemDrift of drift.items ?? [drift]) {
      if (!itemDrift.context_id) {
        continue;
      }
      const summary = ensureContextSummary(byId, itemDrift.context_id);
      summary.drift = {
        status: itemDrift.status ?? drift.status ?? null,
        checked_at: itemDrift.checked_at ?? drift.checked_at ?? null,
        failure_count: itemDrift.failures?.length ?? 0,
        failures: itemDrift.failures ?? [],
        surfaces: itemDrift.surfaces ?? null
      };
    }
  }
  return Array.from(byId.values()).sort((a, b) => a.context_id.localeCompare(b.context_id));
}

function ensureContextSummary(byId, contextId) {
  if (!byId.has(contextId)) {
    byId.set(contextId, {
      context_id: contextId,
      source: 'unknown',
      path: null,
      required: false,
      lifecycle: [],
      stage_refs: [],
      status: 'observed',
      context_hash: null,
      source_path: null,
      frozen_path: null,
      frozen_at: null,
      distilled_path: null,
      distilled_at: null,
      summary: null,
      unloaded_path: null,
      unloaded_at: null,
      promoted_path: null,
      promoted_at: null,
      target_path: null,
      governance: null,
      drift: null,
      reason: null,
      events: emptyContextEvents()
    });
  }
  return byId.get(contextId);
}

function emptyContextEvents() {
  return {
    loaded: null,
    injected: null,
    frozen: null,
    distilled: null,
    unloaded: null,
    promoted: null,
    drift_validated: null,
    governed: null
  };
}

function summarizeContextEvent(event) {
  return {
    event_hash: event.event_hash,
    seq: event.seq,
    type: event.type,
    stage_id: event.stage_id ?? null,
    timestamp: event.timestamp ?? null,
    status: event.result?.status ?? null
  };
}

async function readTraces(harnessRoot) {
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const traces = [];
  for (const runId of runIds) {
    const bundles = await readJsonFiles(join(harnessRoot, 'runs', runId, 'traces'));
    if (bundles.length === 0) {
      continue;
    }
    traces.push({
      run_id: runId,
      bundles: bundles.map(summarizeTraceBundle)
    });
  }
  return traces.sort((a, b) => a.run_id.localeCompare(b.run_id));
}

async function readTraceGraphs(harnessRoot, evidenceGroups = [], traceGroups = [], governanceAudit = null) {
  const evidenceByRun = new Map(evidenceGroups.map((group) => [group.run_id, group.records ?? []]));
  const tracesByRun = new Map(traceGroups.map((group) => [group.run_id, group.bundles ?? []]));
  const allRunIds = await listDirNames(join(harnessRoot, 'runs'));
  const runIds = Array.from(new Set([...allRunIds, ...evidenceByRun.keys(), ...tracesByRun.keys()])).sort();
  const graphs = [];
  for (const runId of runIds) {
    const evidence = evidenceByRun.get(runId) ?? [];
    const traces = tracesByRun.get(runId) ?? [];
    const runDir = join(harnessRoot, 'runs', runId);
    const events = await readRunEvents(runDir);
    const recoveryExecutions = await readJsonFiles(join(runDir, 'recovery', 'executions'));
    const graph = buildTraceGraph({ runId, events, evidence, traces, recoveryExecutions });
    if (graph.nodes.length > 1) {
      graphs.push(graph);
    }
  }
  const governanceGraph = buildGovernanceTraceGraph(governanceAudit);
  if (governanceGraph.nodes.length > 1) {
    graphs.push(governanceGraph);
  }
  return graphs;
}

function buildTraceGraph({ runId, events = [], evidence = [], traces = [], recoveryExecutions = [] }) {
  const nodes = new Map();
  const edges = new Map();
  const traceRecordByCorrelation = new Map();
  const evidenceByCorrelation = new Map();

  addGraphNode(nodes, {
    id: `run:${runId}`,
    type: 'run',
    ref: runId,
    label: runId
  });

  for (const record of evidence) {
    const nodeId = `evidence:${record.evidence_id}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'evidence',
      ref: record.evidence_id,
      label: record.subject,
      summary: `${record.kind} · ${record.validation_status}`,
      correlation_id: record.payload?.correlation?.correlation_id ?? null
    });
    addGraphEdge(edges, {
      from: `run:${runId}`,
      to: nodeId,
      kind: 'run_evidence'
    });
    const correlationId = record.payload?.correlation?.correlation_id;
    if (correlationId) {
      addMapList(evidenceByCorrelation, correlationId, nodeId);
    }
  }

  for (const bundle of traces) {
    const traceNodeId = `trace:${bundle.trace_id}`;
    addGraphNode(nodes, {
      id: traceNodeId,
      type: 'trace',
      ref: bundle.trace_id,
      label: bundle.label ?? bundle.trace_id,
      summary: `${bundle.provider} · 记录 ${bundle.stats?.record_count ?? 0}`
    });
    addGraphEdge(edges, {
      from: `run:${runId}`,
      to: traceNodeId,
      kind: 'run_trace'
    });
    for (const record of bundle.records ?? []) {
      const recordRef = record.source_id ?? record.record_id;
      const recordNodeId = `trace_record:${bundle.trace_id}:${recordRef}`;
      const correlationId = record.correlation?.correlation_id ?? null;
      addGraphNode(nodes, {
        id: recordNodeId,
        type: 'trace_record',
        ref: recordRef,
        trace_id: bundle.trace_id,
        label: record.call?.label ?? recordRef,
        summary: `${record.agent ?? 'agent'} · ${record.model ?? 'model'}`,
        correlation_id: correlationId
      });
      addGraphEdge(edges, {
        from: traceNodeId,
        to: recordNodeId,
        kind: 'trace_record'
      });
      if (correlationId) {
        addMapList(traceRecordByCorrelation, correlationId, recordNodeId);
      }
    }
  }

  for (const event of events) {
    const eventNodeId = `event:${event.event_hash}`;
    addGraphNode(nodes, {
      id: eventNodeId,
      type: 'event',
      ref: event.event_hash,
      label: event.type,
      summary: `seq ${event.seq}`,
      correlation_id: event.result?.correlation?.correlation_id ?? event.result?.correlation_id ?? null
    });
    addGraphEdge(edges, {
      from: `run:${runId}`,
      to: eventNodeId,
      kind: 'run_event'
    });
    for (const evidenceId of event.evidence_refs ?? []) {
      addGraphEdge(edges, {
        from: eventNodeId,
        to: `evidence:${evidenceId}`,
        kind: 'event_evidence_ref'
      });
    }
    for (const traceId of event.trace_refs ?? []) {
      addGraphEdge(edges, {
        from: eventNodeId,
        to: `trace:${traceId}`,
        kind: 'event_trace_ref'
      });
    }
  }

  for (const execution of recoveryExecutions) {
    const executionNodeId = `recovery_execution:${execution.execution_id}`;
    addGraphNode(nodes, {
      id: executionNodeId,
      type: 'recovery_execution',
      ref: execution.execution_id,
      label: execution.recovery_id,
      summary: execution.status ?? 'unknown',
      recovery_id: execution.recovery_id,
      execution_id: execution.execution_id
    });
    addGraphEdge(edges, {
      from: `run:${runId}`,
      to: executionNodeId,
      kind: 'run_recovery_execution'
    });
    for (const [index, action] of (execution.actions ?? []).entries()) {
      const actionNodeId = `recovery_action:${execution.execution_id}:${index}:${action.action}`;
      addGraphNode(nodes, {
        id: actionNodeId,
        type: 'recovery_action',
        ref: action.action,
        label: action.action,
        summary: action.status ?? 'unknown',
        recovery_id: execution.recovery_id,
        execution_id: execution.execution_id,
        action: action.action,
        status: action.status ?? null
      });
      addGraphEdge(edges, {
        from: executionNodeId,
        to: actionNodeId,
        kind: 'recovery_action'
      });
    }
  }

  for (const [correlationId, evidenceNodeIds] of evidenceByCorrelation) {
    const traceRecordNodeIds = traceRecordByCorrelation.get(correlationId) ?? [];
    for (const evidenceNodeId of evidenceNodeIds) {
      for (const traceRecordNodeId of traceRecordNodeIds) {
        addGraphEdge(edges, {
          from: evidenceNodeId,
          to: traceRecordNodeId,
          kind: 'correlates',
          correlation_id: correlationId
        });
      }
    }
  }

  return {
    run_id: runId,
    nodes: Array.from(nodes.values()).sort((a, b) => a.id.localeCompare(b.id)),
    edges: Array.from(edges.values()).sort((a, b) => `${a.from}:${a.to}:${a.kind}`.localeCompare(`${b.from}:${b.to}:${b.kind}`))
  };
}

function buildGovernanceTraceGraph(audit) {
  const nodes = new Map();
  const edges = new Map();
  addGraphNode(nodes, {
    id: 'governance:control-plane',
    type: 'governance',
    ref: 'control-plane',
    label: 'Governance Control Plane',
    summary: 'provider trust / receipt verification / audit findings'
  });
  const providers = audit?.anchor_providers?.providers ?? [];
  for (const provider of providers) {
    const providerId = `provider:${provider.provider_id}`;
    addGraphNode(nodes, {
      id: providerId,
      type: 'provider',
      ref: provider.provider_id,
      label: provider.endpoint_origin ?? provider.provider_id,
      summary: `${provider.status ?? 'unknown'} · keys ${provider.key_count ?? 0} · trusted ${provider.trusted_key_count ?? 0}`,
      status: provider.status ?? null
    });
    addGraphEdge(edges, {
      from: 'governance:control-plane',
      to: providerId,
      kind: 'governs_provider'
    });
    for (const key of provider.keys ?? []) {
      const keyId = `provider_key:${provider.provider_id}:${key.key_id}`;
      addGraphNode(nodes, {
        id: keyId,
        type: 'provider_key',
        ref: key.key_id,
        label: provider.provider_id,
        summary: `${key.status ?? 'unknown'} · ${key.algorithm ?? 'provider-default'} · ${shortHash(key.public_key_hash)}`,
        status: key.status ?? null
      });
      addGraphEdge(edges, {
        from: providerId,
        to: keyId,
        kind: 'provider_key'
      });
    }
  }
  for (const verification of audit?.anchor_receipt_verifications?.verifications ?? []) {
    const nodeId = `receipt_verification:${verification.event_hash ?? verification.receipt_id}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'receipt_verification',
      ref: verification.receipt_id ?? verification.anchor_id,
      label: verification.anchor_kind ?? 'anchor_receipt',
      summary: `${verification.status ?? 'unknown'} · inclusion ${verification.inclusion_proof?.status ?? 'unknown'} · ${shortHash(verification.anchor_hash)}`,
      status: verification.status ?? null
    });
    addGraphEdge(edges, {
      from: 'governance:control-plane',
      to: nodeId,
      kind: 'online_receipt_verification'
    });
  }
  for (const verification of audit?.provider_x509_verifications?.verifications ?? []) {
    const nodeId = `x509_verification:${verification.event_hash ?? `${verification.provider_id}:${verification.key_id}`}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'x509_verification',
      ref: verification.key_id ?? verification.provider_id,
      label: verification.provider_id ?? 'provider_x509',
      summary: `${verification.status ?? 'unknown'} · leaf ${shortHash(verification.leaf_fingerprint_sha256)} · root ${shortHash(verification.root_fingerprint_sha256)}`,
      status: verification.status ?? null
    });
    addGraphEdge(edges, {
      from: `provider:${verification.provider_id}`,
      to: nodeId,
      kind: 'x509_verification'
    });
  }
  for (const rule of audit?.provider_jwks_pin_policies?.rules ?? []) {
    const nodeId = `pin_policy:${rule.rule_id ?? `${rule.provider_id}:${rule.key_id}`}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'pin_policy',
      ref: rule.rule_id ?? rule.key_id,
      label: rule.provider_id ?? 'provider_pin_policy',
      summary: `${rule.status ?? 'unknown'} · key ${rule.key_id ?? 'none'} · pin ${shortHash(rule.pin_hash)}`,
      status: rule.status ?? null
    });
    addGraphEdge(edges, {
      from: `provider:${rule.provider_id}`,
      to: nodeId,
      kind: 'pin_policy'
    });
  }
  for (const record of audit?.formalized_evolution_governance?.records ?? []) {
    const nodeId = `formalized_evolution:${record.kind}:${record.id}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'formalized_evolution',
      ref: record.id,
      label: record.kind,
      summary: `${record.status ?? 'unknown'} 路 candidate ${record.source_candidate_id ?? 'none'} 路 findings ${record.finding_ref_count ?? 0}`,
      status: record.malformed ? 'warning' : record.status ?? null
    });
    addGraphEdge(edges, {
      from: 'governance:control-plane',
      to: nodeId,
      kind: 'formalized_evolution_governance'
    });
  }
  for (const refresh of audit?.provider_key_refreshes?.refreshes ?? []) {
    const nodeId = `provider_refresh:${refresh.event_hash ?? `${refresh.provider_id}:${refresh.key_id}:${refresh.seq}`}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'provider_refresh',
      ref: refresh.key_id ?? refresh.provider_id,
      label: refresh.provider_id ?? 'provider_refresh',
      summary: `${refresh.status ?? 'unknown'}${refresh.reason ? ` · ${refresh.reason}` : ''}`,
      status: refresh.status ?? null
    });
    addGraphEdge(edges, {
      from: `provider:${refresh.provider_id}`,
      to: nodeId,
      kind: 'provider_key_refresh'
    });
  }
  for (const recovery of audit?.provider_key_refresh_recoveries?.recoveries ?? []) {
    const nodeId = `provider_refresh_recovery:${recovery.event_hash ?? recovery.plan_id}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'provider_recovery',
      ref: recovery.plan_id ?? recovery.provider_id,
      label: recovery.provider_id ?? 'provider_refresh_recovery',
      summary: `${recovery.status ?? 'unknown'} · actions ${recovery.action_count ?? 0} · executed ${recovery.executed_action_count ?? 0}`,
      status: recovery.status ?? null
    });
    addGraphEdge(edges, {
      from: `provider:${recovery.provider_id}`,
      to: nodeId,
      kind: 'provider_refresh_recovery'
    });
  }
  for (const finding of audit?.latest_report?.findings ?? []) {
    const findingId = finding.finding_id ?? `${finding.reason}:${finding.subject}`;
    const nodeId = `audit_finding:${findingId}`;
    addGraphNode(nodes, {
      id: nodeId,
      type: 'audit_finding',
      ref: findingId,
      label: finding.reason ?? 'audit_finding',
      summary: `${finding.severity ?? 'unknown'} · ${finding.subject ?? 'unknown'}`,
      status: finding.severity ?? null
    });
    addGraphEdge(edges, {
      from: 'governance:control-plane',
      to: nodeId,
      kind: 'audit_finding'
    });
  }
  return {
    run_id: 'governance',
    graph_kind: 'governance',
    nodes: Array.from(nodes.values()).sort((a, b) => a.id.localeCompare(b.id)),
    edges: Array.from(edges.values()).sort((a, b) => `${a.from}:${a.to}:${a.kind}`.localeCompare(`${b.from}:${b.to}:${b.kind}`))
  };
}

function addGraphNode(nodes, node) {
  if (!node.id || nodes.has(node.id)) {
    return;
  }
  nodes.set(node.id, node);
}

function addGraphEdge(edges, edge) {
  if (!edge.from || !edge.to || !edge.kind) {
    return;
  }
  edges.set(`${edge.from}->${edge.to}:${edge.kind}:${edge.correlation_id ?? ''}`, edge);
}

function addMapList(map, key, value) {
  if (!map.has(key)) {
    map.set(key, []);
  }
  map.get(key).push(value);
}

function shortHash(value) {
  if (!value) {
    return 'none';
  }
  return String(value).slice(0, 12);
}

async function readRunTraceBundles(runDir) {
  return readJsonFiles(join(runDir, 'traces'));
}

async function readRunEvents(runDir) {
  try {
    return await readEvents(join(runDir, 'events.jsonl'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function countEventTypes(events) {
  const counts = {};
  for (const event of events ?? []) {
    const type = event.type ?? 'unknown';
    counts[type] = (counts[type] ?? 0) + 1;
  }
  return counts;
}

function summarizeEvidenceRecord(record) {
  return {
    evidence_id: record.evidence_id,
    kind: record.kind,
    subject: record.subject,
    validation_status: record.validation_status,
    source: record.source,
    scope: record.scope,
    producer_event_id: record.producer_event_id,
    gate_refs: record.gate_refs ?? [],
    artifact_refs: record.artifact_refs ?? [],
    payload: summarizePayload(record.payload)
  };
}

function summarizeEvent(event) {
  if (!event) {
    return null;
  }
  return {
    event_hash: event.event_hash,
    seq: event.seq,
    type: event.type,
    timestamp: event.timestamp,
    stage_id: event.stage_id ?? null,
    actor: event.actor ?? null,
    policy_decision_id: event.policy_decision_id ?? null,
    evidence_refs: event.evidence_refs ?? [],
    trace_refs: event.trace_refs ?? [],
    result: event.result ?? null
  };
}

function summarizeTraceBundle(bundle) {
  return {
    trace_id: bundle.trace_id,
    provider: bundle.provider,
    label: bundle.label,
    source: { kind: bundle.source?.kind ?? 'unknown' },
    privacy: bundle.privacy,
    imported_at: bundle.imported_at ?? null,
    pulled_at: bundle.pulled_at ?? null,
    stats: bundle.stats ?? {
      record_count: Array.isArray(bundle.records) ? bundle.records.length : 0,
      tokens_input: 0,
      tokens_output: 0,
      tokens_cache: 0,
      duration_ms: 0,
      sessions: [],
      agents: [],
      models: []
    },
    records: (bundle.records ?? []).map(summarizeTraceRecord)
  };
}

function summarizeTraceRecord(record) {
  return {
    record_id: record.record_id,
    source_id: record.source_id,
    session_id: record.session_id,
    agent: record.agent,
    protocol: record.protocol,
    timestamp: record.timestamp,
    model: record.model,
    request: record.request,
    response: record.response,
    duration_ms: record.duration_ms,
    tokens: record.tokens,
    call: record.call,
    correlation: record.correlation ?? null,
    hashes: record.hashes
  };
}

function findRelatedTraceRecordsForEvidence(traces, evidenceRecord) {
  const evidenceCorrelationId = evidenceRecord.payload?.correlation?.correlation_id;
  if (!evidenceCorrelationId) {
    return [];
  }
  const matches = [];
  for (const bundle of traces) {
    for (const record of bundle.records ?? []) {
      if (record.correlation?.correlation_id === evidenceCorrelationId) {
        matches.push({
          trace_id: bundle.trace_id,
          provider: bundle.provider,
          label: bundle.label,
          record: summarizeTraceRecord(record)
        });
      }
    }
  }
  return matches;
}

function correlationIdsForTraceBundle(bundle) {
  return new Set(
    (bundle.records ?? [])
      .map((record) => record.correlation?.correlation_id)
      .filter(Boolean)
  );
}

function eventMatchesCorrelation(event, correlationIds) {
  if (correlationIds.size === 0) {
    return false;
  }
  const eventCorrelationId = event.result?.correlation?.correlation_id ?? event.result?.correlation_id;
  return eventCorrelationId ? correlationIds.has(eventCorrelationId) : false;
}

function evidenceMatchesTraceBundle(record, bundle) {
  const evidenceCorrelationId = record.payload?.correlation?.correlation_id;
  if (!evidenceCorrelationId) {
    return false;
  }
  return (bundle.records ?? []).some((traceRecord) => traceRecord.correlation?.correlation_id === evidenceCorrelationId);
}

async function readEvidence(root, harnessRoot) {
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const evidence = [];
  for (const runId of runIds) {
    const records = await listEvidence({ root, runId });
    evidence.push({
      run_id: runId,
      records: records.map(summarizeEvidenceRecord)
    });
  }
  return evidence;
}

async function readRecovery(harnessRoot) {
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const recovery = [];
  for (const runId of runIds) {
    const recoveryRoot = join(harnessRoot, 'runs', runId, 'recovery');
    const plan = await readJsonFile(join(recoveryRoot, 'plan.json'), null);
    const executions = await readJsonFiles(join(recoveryRoot, 'executions'));
    if (!plan && executions.length === 0) {
      continue;
    }
    const approvals = await readJsonFiles(join(harnessRoot, 'runs', runId, 'approvals'));
    recovery.push({
      run_id: runId,
      plan: plan ? summarizeRecoveryPlan(plan, approvals) : null,
      executions: executions.map(summarizeRecoveryExecution)
    });
  }
  return recovery.sort((a, b) => a.run_id.localeCompare(b.run_id));
}

function summarizeRecoveryPlan(plan, approvals = []) {
  return {
    recovery_id: plan.recovery_id,
    failure_code: plan.failure_code,
    failed_stage: plan.failed_stage ?? null,
    safe_checkpoint_candidates: plan.safe_checkpoint_candidates ?? [],
    checkpoint_replay: plan.checkpoint_replay ?? { candidates: [] },
    affected_artifacts: plan.affected_artifacts ?? [],
    data_loss_risk: plan.data_loss_risk ?? null,
    confidence: plan.confidence ?? null,
    required_approval: plan.required_approval ?? false,
    approval: summarizeRecoveryApproval(plan, approvals),
    next_actions: plan.next_actions ?? [],
    validation_after_recovery: plan.validation_after_recovery ?? null
  };
}

function summarizeRecoveryApproval(plan, approvals) {
  const approval = approvals.find((item) =>
    item.recovery_id === plan.recovery_id ||
    (item.capability === 'recovery.execute' && item.subject === plan.recovery_id)
  );
  if (!approval) {
    return null;
  }
  return {
    approval_id: approval.approval_id,
    status: approval.status,
    approver: approval.approver ?? null,
    reason: approval.reason ?? null,
    requested_at: approval.requested_at ?? null,
    decided_at: approval.decided_at ?? null
  };
}

function summarizeRecoveryExecution(execution) {
  return {
    execution_id: execution.execution_id,
    recovery_id: execution.recovery_id,
    run_id: execution.run_id,
    status: execution.status,
    started_at: execution.started_at,
    completed_at: execution.completed_at,
    actions: execution.actions ?? [],
    validation_status: execution.validation?.status ?? null,
    failure_count: execution.validation?.failures?.length ?? 0
  };
}

function summarizePayload(payload = {}) {
  return {
    ...payload,
    stdout: summarizeText(payload.stdout),
    stderr: summarizeText(payload.stderr)
  };
}

function summarizeText(value) {
  if (typeof value !== 'string') {
    return value;
  }
  return value.length > 240 ? `${value.slice(0, 240)}...` : value;
}

async function readJsonFiles(path) {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    const records = [];
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        records.push(await readJsonFile(join(path, entry.name)));
      }
    }
    return records.sort((a, b) =>
      String(a.completed_at ?? a.started_at ?? '').localeCompare(String(b.completed_at ?? b.started_at ?? ''))
    );
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function listDirNames(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function listFileNames(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}
