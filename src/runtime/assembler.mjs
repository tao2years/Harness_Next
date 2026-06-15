import { sha256Hex } from '../core/hash.mjs';

const DEFAULT_GATES = [
  {
    gate_id: 'tests',
    required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
  }
];

const DEFAULT_SPEC = {
  schema_version: 1,
  package_id: 'refactor-standard',
  version: '1.0.0',
  entry_stage: 'implementation',
  stages: [
    {
      stage_id: 'implementation',
      title: 'Implementation',
      gates: ['tests'],
      capabilities: ['bash_command'],
      checkpoint: { trigger: 'stage.entered' },
      recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
    }
  ],
  transitions: [],
  gates: DEFAULT_GATES,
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
};

export function defaultSpec() {
  return structuredClone(DEFAULT_SPEC);
}

export function defaultGates() {
  return structuredClone(DEFAULT_GATES);
}

export function compileHarnessPackage(spec = defaultSpec(), { adapterRegistry = null } = {}) {
  const normalized = normalizeSpec(spec);
  validateSpec(normalized, { adapterRegistry });

  const runtimePlan = compileRuntimePlan(normalized);
  const stageContracts = compileStageContracts(normalized);
  const capabilityPlan = compileCapabilityPlan(normalized);
  const policyBundle = normalized.policy ?? { rules: [] };
  const evidenceContract = { gates: normalized.gates };
  const checkpointPlan = {
    stages: Object.fromEntries(
      normalized.stages.map((stage) => [stage.stage_id, stage.checkpoint ?? { trigger: 'after_stage' }])
    )
  };
  const recoveryPlan = {
    stages: Object.fromEntries(
      normalized.stages.map((stage) => [
        stage.stage_id,
        stage.recovery ?? { routes: ['collect_required_evidence', 'rerun_validation'] }
      ])
    )
  };
  const contextPlan = normalized.context;
  const tracePlan = normalized.trace ?? { provider: 'manual', required: false };
  const evolutionPlan = normalized.evolution ?? { candidate_types: [] };
  const specHash = sha256Hex(normalized);
  const body = {
    schema_version: 1,
    package_id: normalized.package_id,
    version: normalized.version,
    spec_hash: specHash,
    spec_snapshot: normalized,
    runtime_plan: runtimePlan,
    stage_contracts: stageContracts,
    capability_plan: capabilityPlan,
    policy_bundle: policyBundle,
    evidence_contract: evidenceContract,
    checkpoint_plan: checkpointPlan,
    recovery_plan: recoveryPlan,
    context_plan: contextPlan,
    trace_plan: tracePlan,
    evolution_plan: evolutionPlan,
    dependencies: normalized.dependencies,
    gates: normalized.gates
  };

  return {
    ...body,
    package_hash: sha256Hex(body)
  };
}

function normalizeSpec(spec) {
  const merged = {
    ...defaultSpec(),
    ...structuredClone(spec ?? {})
  };
  const gates = merged.gates ?? defaultGates();
  const stageGateIds = new Set(gates.map((gate) => gate.gate_id));
  const stages =
    Array.isArray(merged.stages) && merged.stages.length > 0
      ? merged.stages
      : [
          {
            stage_id: merged.entry_stage ?? 'implementation',
            title: merged.entry_stage ?? 'implementation',
            gates: [...stageGateIds],
            capabilities: merged.capability_bindings?.map((binding) => binding.capability_id) ?? []
          }
        ];

  return {
    schema_version: merged.schema_version ?? 1,
    package_id: merged.package_id ?? 'refactor-standard',
    version: merged.version ?? '1.0.0',
    entry_stage: merged.entry_stage ?? stages[0].stage_id,
    stages: stages.map((stage) => {
      const tasks = normalizeStageTasks(stage);
      const taskCapabilities = tasks.flatMap((task) => task.capabilities);
      const capabilities = Array.from(new Set([...(stage.capabilities ?? []), ...taskCapabilities].map(String)));
      return {
        ...stage,
        title: stage.title ?? stage.stage_id,
        gates: stage.gates ?? [],
        capabilities,
        tasks
      };
    }),
    transitions: merged.transitions ?? [],
    gates,
    capability_bindings: merged.capability_bindings ?? [],
    policy: merged.policy ?? { rules: [] },
    context: normalizeContextPlan(merged.context ?? { items: [] }),
    trace: merged.trace ?? { provider: 'manual', required: false },
    evolution: merged.evolution ?? { candidate_types: [] },
    dependencies: normalizeDependencies(merged.dependencies ?? [])
  };
}

function validateSpec(spec, { adapterRegistry = null } = {}) {
  if (!isNonEmptyString(spec.package_id)) {
    throw new Error('Spec package_id is required');
  }
  assertSafePathSegment(spec.package_id, 'package id');
  if (!isNonEmptyString(spec.version)) {
    throw new Error('Spec version is required');
  }
  assertSafePathSegment(spec.version, 'package version');
  if (!Array.isArray(spec.stages) || spec.stages.length === 0) {
    throw new Error('Spec must define at least one stage');
  }

  const stageIds = new Set();
  for (const stage of spec.stages) {
    if (!isNonEmptyString(stage.stage_id)) {
      throw new Error('Stage stage_id is required');
    }
    if (stageIds.has(stage.stage_id)) {
      throw new Error(`Duplicate stage id: ${stage.stage_id}`);
    }
    stageIds.add(stage.stage_id);
  }

  if (!stageIds.has(spec.entry_stage)) {
    throw new Error(`Unknown entry stage: ${spec.entry_stage}`);
  }

  for (const transition of spec.transitions) {
    if (!stageIds.has(transition.from)) {
      throw new Error(`Unknown transition source stage: ${transition.from}`);
    }
    if (!stageIds.has(transition.to)) {
      throw new Error(`Unknown transition target stage: ${transition.to}`);
    }
  }

  const reachable = reachableStages(spec.entry_stage, spec.transitions);
  for (const stageId of stageIds) {
    if (!reachable.has(stageId)) {
      throw new Error(`Unreachable stage: ${stageId}`);
    }
  }

  const gateIds = new Set(spec.gates.map((gate) => gate.gate_id));
  for (const stage of spec.stages) {
    for (const gateId of stage.gates) {
      if (!gateIds.has(gateId)) {
        throw new Error(`Missing gate definition: ${gateId}`);
      }
    }
  }

  const capabilityIds = new Set(spec.capability_bindings.map((binding) => binding.capability_id));
  for (const stage of spec.stages) {
    for (const capabilityId of stage.capabilities) {
      if (!capabilityIds.has(capabilityId)) {
        throw new Error(`Missing capability binding: ${capabilityId}`);
      }
    }
    const taskIds = new Set();
    for (const task of stage.tasks) {
      if (taskIds.has(task.task_id)) {
        throw new Error(`Duplicate task id in stage ${stage.stage_id}: ${task.task_id}`);
      }
      taskIds.add(task.task_id);
      for (const capabilityId of task.capabilities) {
        if (!capabilityIds.has(capabilityId)) {
          throw new Error(`Missing capability binding: ${capabilityId}`);
        }
      }
    }
    for (const task of stage.tasks) {
      for (const previousTask of task.previous_tasks) {
        if (!taskIds.has(previousTask)) {
          throw new Error(`Unknown previous task in stage ${stage.stage_id}: ${previousTask}`);
        }
      }
    }
  }

  if (adapterRegistry) {
    validateAdapterCoverage(spec.capability_bindings, adapterRegistry);
  }

  for (const dependency of spec.dependencies) {
    if (!isNonEmptyString(dependency.package_id)) {
      throw new Error('Dependency package_id is required');
    }
    assertSafePathSegment(dependency.package_id, 'dependency package id');
    if (!isNonEmptyString(dependency.version)) {
      throw new Error(`Dependency version is required: ${dependency.package_id}`);
    }
    assertSafePathSegment(dependency.version, 'dependency package version');
  }

  for (const item of spec.context.items ?? []) {
    if (!isNonEmptyString(item.context_id)) {
      throw new Error('Context item context_id is required');
    }
    assertSafePathSegment(item.context_id, 'context id');
    if (!Array.isArray(item.lifecycle) || item.lifecycle.length === 0) {
      throw new Error(`Context lifecycle is required: ${item.context_id}`);
    }
    for (const action of item.lifecycle) {
      if (!['load', 'inject', 'distill', 'unload', 'freeze', 'promote'].includes(action)) {
        throw new Error(`Unsupported context lifecycle action: ${action}`);
      }
    }
  }
}

function validateAdapterCoverage(capabilityBindings, adapterRegistry) {
  for (const binding of capabilityBindings) {
    const adapter = adapterRegistry.adapters?.[binding.adapter_id];
    if (!adapter) {
      throw new Error(`Adapter manifest not found: ${binding.adapter_id}`);
    }
    const covered = adapter.capabilities.some((capability) => capability.operation === binding.operation);
    if (!covered) {
      throw new Error(`Adapter operation is not covered: ${binding.adapter_id} ${binding.operation}`);
    }
    const capability = adapter.capabilities.find((item) => item.operation === binding.operation);
    if (binding.enforceability === 'enforced' && capability.enforceability !== 'enforced') {
      throw new Error(`Adapter cannot enforce operation: ${binding.adapter_id} ${binding.operation}`);
    }
  }
}

function normalizeDependencies(dependencies) {
  if (!Array.isArray(dependencies)) {
    throw new Error('Spec dependencies must be an array');
  }
  return dependencies.map((dependency) => ({
    package_id: dependency.package_id,
    version: dependency.version ?? 'latest',
    scope: dependency.scope ?? null
  }));
}

function normalizeContextPlan(context) {
  const items = Array.isArray(context?.items) ? context.items : [];
  return {
    schema_version: context?.schema_version ?? 1,
    items: items.map((item) => ({
      context_id: item.context_id,
      source: item.source ?? 'repo_file',
      path: item.path ?? null,
      required: Boolean(item.required ?? false),
      lifecycle: item.lifecycle ?? ['load', 'inject'],
      stage_refs: item.stage_refs ?? []
    }))
  };
}

function normalizeStageTasks(stage) {
  if (Array.isArray(stage.tasks) && stage.tasks.length > 0) {
    return stage.tasks.map((task, index) => ({
      task_id: task.task_id ?? `${stage.stage_id}-task-${index + 1}`,
      title: task.title ?? task.task_id ?? `${stage.stage_id} task ${index + 1}`,
      previous_tasks: Array.isArray(task.previous_tasks) ? task.previous_tasks.map(String) : [],
      capabilities: Array.isArray(task.capabilities)
        ? task.capabilities.map(String)
        : task.capability
          ? [String(task.capability)]
          : [],
      constraints: Array.isArray(task.constraints) ? structuredClone(task.constraints) : [],
      acceptance: Array.isArray(task.acceptance) ? structuredClone(task.acceptance) : [],
      need_confirm: Boolean(task.need_confirm ?? false),
      required: task.required !== false
    }));
  }
  return (stage.capabilities ?? []).map((capability, index) => ({
    task_id: `${stage.stage_id}-capability-${index + 1}`,
    title: String(capability),
    previous_tasks: index === 0 ? [] : [`${stage.stage_id}-capability-${index}`],
    capabilities: [String(capability)],
    constraints: [],
    acceptance: [],
    need_confirm: false,
    required: true
  }));
}

function compileRuntimePlan(spec) {
  const stages = spec.stages.map((stage) => ({
    stage_id: stage.stage_id,
    title: stage.title,
    gate_refs: stage.gates,
    capability_refs: stage.capabilities,
    task_refs: stage.tasks.map((task) => task.task_id),
      tasks: stage.tasks.map((task) => ({
        task_id: task.task_id,
        title: task.title,
        previous_tasks: task.previous_tasks,
        capability_refs: task.capabilities,
        constraints: task.constraints,
        constraint_refs: task.constraints.map((constraint) => constraint.expression ?? constraint.constraint_id ?? String(constraint)),
        acceptance: task.acceptance,
        acceptance_refs: task.acceptance.map((acceptance) => acceptance.expression ?? acceptance.acceptance_id ?? String(acceptance)),
        need_confirm: task.need_confirm,
        required: task.required
      }))
  }));
  return {
    entry_stage: spec.entry_stage,
    terminal_stages: terminalStages(spec.stages, spec.transitions),
    stages,
    task_graph: {
      schema_version: 1,
      stages: Object.fromEntries(stages.map((stage) => [
        stage.stage_id,
        stage.tasks.map((task) => ({
          task_id: task.task_id,
          previous_tasks: task.previous_tasks,
          capability_refs: task.capability_refs,
          required: task.required
        }))
      ]))
    },
    transitions: spec.transitions
  };
}

function compileStageContracts(spec) {
  return Object.fromEntries(
    spec.stages.map((stage) => [
      stage.stage_id,
      {
        title: stage.title,
        gates: stage.gates,
        capabilities: stage.capabilities,
        tasks: stage.tasks.map((task) => task.task_id)
      }
    ])
  );
}

function compileCapabilityPlan(spec) {
  return Object.fromEntries(
    spec.capability_bindings.map((binding) => [
      binding.capability_id,
      {
        adapter_id: binding.adapter_id,
        operation: binding.operation,
        enforceability: binding.enforceability ?? 'unsupported'
      }
    ])
  );
}

function terminalStages(stages, transitions) {
  const outgoing = new Set(transitions.map((transition) => transition.from));
  return stages
    .map((stage) => stage.stage_id)
    .filter((stageId) => !outgoing.has(stageId))
    .sort();
}

function reachableStages(entryStage, transitions) {
  const reachable = new Set([entryStage]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const transition of transitions) {
      if (reachable.has(transition.from) && !reachable.has(transition.to)) {
        reachable.add(transition.to);
        changed = true;
      }
    }
  }
  return reachable;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function assertSafePathSegment(value, label) {
  if (
    value.includes('..') ||
    value.includes('/') ||
    value.includes('\\') ||
    /^[a-zA-Z]:/.test(value) ||
    !/^[A-Za-z0-9._-]+$/.test(value)
  ) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
}
