import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { readJsonFile } from '../core/fs.mjs';
import { loadAdapterRegistry } from '../runtime/adapter-registry.mjs';
import { listEvidence, listPackages } from '../runtime/kernel.mjs';
import { readEvents } from '../runtime/events.mjs';

export async function buildWorkbenchSnapshot({ root }) {
  const harnessRoot = join(root, '.harness');
  const packageSummary = await listPackages({ root });
  const changes = await readChanges(harnessRoot);
  const instances = await readInstances(harnessRoot);
  const evidence = await readEvidence(root, harnessRoot);
  const traces = await readTraces(harnessRoot);
  const traceGraphs = await readTraceGraphs(harnessRoot, evidence, traces);
  const adapters = await readAdapters();
  const runs = await readRuns(harnessRoot, evidence, traces);
  const recovery = await readRecovery(harnessRoot);
  const evolution = await readEvolution(harnessRoot);
  const latestRun = await readJsonFile(join(harnessRoot, 'latest-run.json'), null);

  return {
    schema_version: 1,
    generated_at: new Date().toISOString(),
    workspace: {
      root,
      harness_root: harnessRoot
    },
    packages: packageSummary.packages,
    changes,
    adapters,
    instances,
    runs,
    evidence,
    traces,
    trace_graphs: traceGraphs,
    recovery,
    evolution,
    latest_run: latestRun
      ? runs.find((run) => run.run_id === latestRun.run_id) ?? { run_id: latestRun.run_id }
      : null
  };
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

async function readChanges(harnessRoot) {
  const changeIds = (await listDirNames(join(harnessRoot, 'changes'))).filter((changeId) => changeId !== 'archive');
  const changes = [];
  for (const changeId of changeIds) {
    const changeDir = join(harnessRoot, 'changes', changeId);
    const metadata = await readJsonFile(join(changeDir, 'change.json'), null);
    const spec = await readJsonFile(join(changeDir, 'package.spec.json'), null);
    const publication = await readJsonFile(join(changeDir, 'publish.json'), null);
    const files = await listFileNames(changeDir);
    changes.push({
      change_id: changeId,
      title: metadata?.title ?? changeId,
      intent: metadata?.intent ?? '',
      package_id: spec?.package_id ?? metadata?.package_id ?? null,
      version: spec?.version ?? metadata?.version ?? null,
      entry_stage: spec?.entry_stage ?? null,
      contract: summarizeChangeContract(spec),
      spec_status: spec ? 'ready' : 'missing',
      package_status: publication?.status ?? 'draft',
      published_package_hash: publication?.package_hash ?? null,
      published_package_lock_path: publication?.package_lock_path ?? null,
      files
    });
  }
  return changes.sort((a, b) => a.change_id.localeCompare(b.change_id));
}

function summarizeChangeContract(spec) {
  if (!spec) {
    return {
      stage_count: 0,
      transition_count: 0,
      gate_count: 0,
      capability_count: 0
    };
  }
  return {
    stage_count: spec.stages?.length ?? 0,
    transition_count: spec.transitions?.length ?? 0,
    gate_count: spec.gates?.length ?? 0,
    capability_count: spec.capability_bindings?.length ?? 0
  };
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
    failure: candidate.failure ?? null,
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

function summarizeEvolutionPromotion(promotion) {
  return {
    promotion_id: promotion.promotion_id,
    candidate_id: promotion.candidate_id,
    type: promotion.type,
    target: promotion.target,
    status: promotion.status,
    promoted_at: promotion.promoted_at,
    artifact_path: promotion.artifact_path
  };
}

async function readInstances(harnessRoot) {
  const instanceIds = await listDirNames(join(harnessRoot, 'instances'));
  const instances = [];
  for (const instanceId of instanceIds) {
    const lock = await readJsonFile(join(harnessRoot, 'instances', instanceId, 'instance.lock.json'), null);
    if (!lock) {
      continue;
    }
    instances.push({
      instance_id: lock.instance_id,
      instance_hash: lock.instance_hash,
      package_hash: lock.package_hash,
      package_ref: lock.package_ref,
      package_lock_path: lock.package_lock_path ?? null,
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

async function readRuns(harnessRoot, evidence = [], traces = []) {
  const evidenceByRun = new Map(evidence.map((item) => [item.run_id, item.records]));
  const tracesByRun = new Map(traces.map((item) => [item.run_id, item.bundles]));
  const runIds = await listDirNames(join(harnessRoot, 'runs'));
  const runs = [];
  for (const runId of runIds) {
    const run = await readJsonFile(join(harnessRoot, 'runs', runId, 'run.json'), null);
    const state = await readJsonFile(join(harnessRoot, 'runs', runId, 'state.json'), null);
    const instance = await readJsonFile(join(harnessRoot, 'runs', runId, 'instance.lock.json'), null);
    const packageLock = await readJsonFile(join(harnessRoot, 'runs', runId, 'package.lock.json'), null);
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
      package_ref: instance?.package_ref ?? null,
      instance_hash: run?.instance_hash ?? instance?.instance_hash ?? null,
      registry_ref: instance?.registry_ref ?? null,
      repo_set: instance?.repo_set ?? [],
      workspace: instance?.workspace ?? null,
      target_paths: instance?.target_paths ?? [],
      permissions: instance?.permissions ?? [],
      adapter_bindings: instance?.adapter_bindings ?? [],
      stage_graph: summarizeStageGraph(packageLock, state?.current_stage ?? null)
    });
  }
  return runs.sort((a, b) => a.run_id.localeCompare(b.run_id));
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

async function readTraceGraphs(harnessRoot, evidenceGroups = [], traceGroups = []) {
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
