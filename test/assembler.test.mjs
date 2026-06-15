import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  compilePackage,
  createInstance,
  distillContext,
  startRun,
  statusRun,
  validateRunById
} from '../src/runtime/kernel.mjs';
import { runCli } from '../scripts/harness-next.mjs';
import { readEvents } from '../src/runtime/events.mjs';
import { sha256Hex } from '../src/core/hash.mjs';

const SPEC = {
  schema_version: 1,
  package_id: 'brownfield-refactor',
  version: '2.1.0',
  entry_stage: 'design',
  stages: [
    {
      stage_id: 'design',
      title: '设计',
      gates: ['design-reviewed'],
      capabilities: ['agent.plan'],
      checkpoint: { trigger: 'after_stage' },
      recovery: { routes: ['revise_spec'] }
    },
    {
      stage_id: 'implementation',
      title: '实现',
      gates: ['tests'],
      capabilities: ['bash_command'],
      checkpoint: { trigger: 'after_stage' },
      recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
    }
  ],
  transitions: [{ from: 'design', to: 'implementation', condition: 'design-reviewed.pass' }],
  gates: [
    {
      gate_id: 'design-reviewed',
      required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }]
    },
    {
      gate_id: 'tests',
      required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
    }
  ],
  capability_bindings: [
    {
      capability_id: 'agent.plan',
      adapter_id: 'codeagentcli',
      operation: 'agent_delegate',
      enforceability: 'observed'
    },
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
  context: {
    items: [
      {
        context_id: 'design-doc',
        source: 'repo_file',
        path: 'docs/design.md',
        required: false,
        lifecycle: ['load', 'inject', 'freeze'],
        stage_refs: ['design']
      }
    ]
  },
  evolution: { candidate_types: ['pattern', 'pitfall'] }
};

test('compilePackage compiles a multi-stage spec into deterministic product package contracts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-package-'));

  const first = await compilePackage({ root, spec: SPEC });
  const second = await compilePackage({ root, spec: SPEC });

  assert.equal(first.packageId, 'brownfield-refactor');
  assert.equal(first.version, '2.1.0');
  assert.equal(first.packageHash, second.packageHash);
  assert.equal(first.lock.spec_hash, second.lock.spec_hash);
  assert.deepEqual(first.lock.runtime_plan, {
    entry_stage: 'design',
    terminal_stages: ['implementation'],
    stages: [
      {
        stage_id: 'design',
        title: '设计',
        gate_refs: ['design-reviewed'],
        capability_refs: ['agent.plan'],
        task_refs: ['design-capability-1'],
        tasks: [
          {
            task_id: 'design-capability-1',
            title: 'agent.plan',
            previous_tasks: [],
            capability_refs: ['agent.plan'],
            constraints: [],
            constraint_refs: [],
            acceptance: [],
            acceptance_refs: [],
            need_confirm: false,
            required: true
          }
        ]
      },
      {
        stage_id: 'implementation',
        title: '实现',
        gate_refs: ['tests'],
        capability_refs: ['bash_command'],
        task_refs: ['implementation-capability-1'],
        tasks: [
          {
            task_id: 'implementation-capability-1',
            title: 'bash_command',
            previous_tasks: [],
            capability_refs: ['bash_command'],
            constraints: [],
            constraint_refs: [],
            acceptance: [],
            acceptance_refs: [],
            need_confirm: false,
            required: true
          }
        ]
      }
    ],
    task_graph: {
      schema_version: 1,
      stages: {
        design: [
          {
            task_id: 'design-capability-1',
            previous_tasks: [],
            capability_refs: ['agent.plan'],
            required: true
          }
        ],
        implementation: [
          {
            task_id: 'implementation-capability-1',
            previous_tasks: [],
            capability_refs: ['bash_command'],
            required: true
          }
        ]
      }
    },
    transitions: [{ from: 'design', to: 'implementation', condition: 'design-reviewed.pass' }]
  });
  assert.deepEqual(first.lock.stage_contracts.design.gates, ['design-reviewed']);
  assert.deepEqual(first.lock.stage_contracts.implementation.capabilities, ['bash_command']);
  assert.deepEqual(first.lock.capability_plan.bash_command, {
    adapter_id: 'codeagentcli',
    operation: 'execute',
    enforceability: 'enforced'
  });
  assert.deepEqual(first.lock.policy_bundle.rules, SPEC.policy.rules);
  assert.deepEqual(first.lock.evidence_contract.gates, SPEC.gates);
  assert.deepEqual(first.lock.checkpoint_plan.stages.implementation, { trigger: 'after_stage' });
  assert.deepEqual(first.lock.recovery_plan.stages.design, { routes: ['revise_spec'] });
  assert.deepEqual(first.lock.context_plan.items[0], {
    context_id: 'design-doc',
    source: 'repo_file',
    path: 'docs/design.md',
    required: false,
    lifecycle: ['load', 'inject', 'freeze'],
    stage_refs: ['design']
  });
  assert.deepEqual(first.lock.trace_plan, { provider: 'ccrt', required: false });
  assert.deepEqual(first.lock.evolution_plan, { candidate_types: ['pattern', 'pitfall'] });
});

test('compilePackage rejects specs whose transitions reference unknown stages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-bad-transition-'));
  const spec = {
    ...SPEC,
    transitions: [{ from: 'design', to: 'verify', condition: 'next' }]
  };

  await assert.rejects(() => compilePackage({ root, spec }), /Unknown transition target stage: verify/);
});

test('compilePackage rejects stage capabilities without adapter bindings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-missing-capability-'));
  const spec = {
    ...SPEC,
    stages: [{ ...SPEC.stages[0], capabilities: ['agent.plan', 'mcp.invoke'] }, SPEC.stages[1]]
  };

  await assert.rejects(() => compilePackage({ root, spec }), /Missing capability binding: mcp.invoke/);
});

test('compilePackage rejects capability bindings that are not covered by adapter manifests', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-adapter-coverage-'));
  const missingAdapter = {
    ...SPEC,
    capability_bindings: [
      ...SPEC.capability_bindings,
      {
        capability_id: 'ci.check',
        adapter_id: 'release_gateway',
        operation: 'check',
        enforceability: 'observed'
      }
    ],
    stages: [{ ...SPEC.stages[0], capabilities: ['agent.plan', 'ci.check'] }, SPEC.stages[1]]
  };
  await assert.rejects(() => compilePackage({ root, spec: missingAdapter }), /Adapter manifest not found: release_gateway/);

  const unsupportedOperation = {
    ...SPEC,
    capability_bindings: [
      {
        capability_id: 'agent.plan',
        adapter_id: 'codeagentcli',
        operation: 'unknown_operation',
        enforceability: 'observed'
      },
      SPEC.capability_bindings[1]
    ]
  };
  await assert.rejects(
    () => compilePackage({ root, spec: unsupportedOperation }),
    /Adapter operation is not covered: codeagentcli unknown_operation/
  );
});

test('compilePackage rejects package path segments that could escape the package store', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-unsafe-package-'));

  await assert.rejects(
    () => compilePackage({ root, spec: { ...SPEC, package_id: '..\\escape' } }),
    /Invalid package id/
  );
  await assert.rejects(
    () => compilePackage({ root, spec: { ...SPEC, version: '../2.1.0' } }),
    /Invalid package version/
  );
});

test('startRun enters the package runtime plan entry stage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-entry-stage-'));
  const compiled = await compilePackage({ root, spec: SPEC });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'use compiled entry stage'
  });

  const run = await startRun({
    root,
    runId: 'run-entry-stage',
    request: 'use compiled entry stage',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const status = await statusRun({ root, runId: 'run-entry-stage' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const stageEvent = events.find((event) => event.type === 'stage.entered');

  assert.equal(status.current_stage, 'design');
  assert.equal(stageEvent.stage_id, 'design');
});

test('startRun materializes context lifecycle plan as runtime facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-context-lifecycle-'));
  await mkdir(join(root, 'docs'), { recursive: true });
  await writeFile(join(root, 'docs', 'design.md'), '# Design\n\nContext facts.\n', 'utf8');
  const spec = {
    ...SPEC,
    package_id: 'context-lifecycle',
    context: {
      items: [
        {
          context_id: 'design-doc',
          source: 'repo_file',
          path: 'docs/design.md',
          required: true,
          lifecycle: ['load', 'inject', 'freeze'],
          stage_refs: ['design']
        }
      ]
    }
  };
  const compiled = await compilePackage({ root, spec });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'materialize context lifecycle'
  });
  const run = await startRun({
    root,
    runId: 'run-context-lifecycle',
    request: 'materialize context lifecycle',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const plan = JSON.parse(await readFile(join(run.runDir, 'context', 'plan.json'), 'utf8'));
  const frozen = JSON.parse(await readFile(join(run.runDir, 'context', 'frozen', 'design-doc.json'), 'utf8'));

  assert.equal(plan.items[0].context_id, 'design-doc');
  assert.equal(events.some((event) => event.type === 'context.loaded' && event.result.context_id === 'design-doc'), true);
  assert.equal(events.some((event) => event.type === 'context.injected' && event.result.context_id === 'design-doc'), true);
  assert.equal(events.some((event) => event.type === 'context.frozen' && event.result.context_hash === frozen.context_hash), true);
  assert.equal(frozen.status, 'frozen');
  assert.match(frozen.context_hash, /^[a-f0-9]{64}$/);
});

test('context lifecycle actions distill unload and promote context facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-context-actions-'));
  await mkdir(join(root, 'docs'), { recursive: true });
  await writeFile(join(root, 'docs', 'design.md'), '# Design\n\nContext facts for promotion.\n', 'utf8');
  const compiled = await compilePackage({
    root,
    spec: {
      ...SPEC,
      package_id: 'context-actions',
      context: {
        items: [
          {
            context_id: 'design-doc',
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
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'context lifecycle actions'
  });
  const run = await startRun({
    root,
    runId: 'run-context-actions',
    request: 'context lifecycle actions',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const distilled = await distillContext({
    root,
    runId: 'run-context-actions',
    contextId: 'design-doc',
    summary: 'Promoted design context summary.'
  });
  const unloaded = await runCli([
    'context',
    'unload',
    '--root',
    root,
    '--run-id',
    'run-context-actions',
    '--context-id',
    'design-doc',
    '--reason',
    'stage context budget closed'
  ]);
  const promoted = await runCli([
    'context',
    'promote',
    '--root',
    root,
    '--run-id',
    'run-context-actions',
    '--context-id',
    'design-doc',
    '--target',
    '.harness/specs/references/design-doc.md'
  ]);
  const passReport = await runCli([
    'context',
    'validate-drift',
    '--root',
    root,
    '--run-id',
    'run-context-actions',
    '--context-id',
    'design-doc'
  ]);
  const governed = await runCli([
    'context',
    'govern',
    '--root',
    root,
    '--run-id',
    'run-context-actions',
    '--context-id',
    'design-doc',
    '--decision',
    'approve',
    '--reviewer',
    'architect',
    '--reason',
    'approved as reusable preference',
    '--target-kind',
    'preference'
  ]);
  await writeFile(join(root, 'docs', 'design.md'), '# Design\n\nContext facts drifted.\n', 'utf8');
  await writeFile(promoted.target_path, '# Drifted promoted context\n', 'utf8');
  const failReport = await runCli([
    'context',
    'validate-drift',
    '--root',
    root,
    '--run-id',
    'run-context-actions',
    '--context-id',
    'design-doc'
  ]);
  await assert.rejects(
    runCli([
      'context',
      'govern',
      '--root',
      root,
      '--run-id',
      'run-context-actions',
      '--context-id',
      'design-doc',
      '--decision',
      'approve'
    ]),
    /Cannot approve drifted promoted context/
  );
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const promotedMarkdown = await readFile(join(root, '.harness', 'specs', 'references', 'design-doc.md'), 'utf8');
  const governedMarkdown = await readFile(join(root, '.harness', 'rules', 'preference', 'design-doc.md'), 'utf8');

  assert.equal(distilled.status, 'distilled');
  assert.match(distilled.source_hash, /^[a-f0-9]{64}$/);
  assert.equal(unloaded.status, 'unloaded');
  assert.equal(promoted.status, 'promoted');
  assert.equal(passReport.status, 'pass');
  assert.equal(governed.decision, 'approved');
  assert.equal(governed.target_kind, 'preference');
  assert.match(governed.target_hash, /^[a-f0-9]{64}$/);
  assert.equal(failReport.status, 'fail');
  assert.equal(failReport.failures.some((failure) => failure.surface === 'frozen'), true);
  assert.equal(failReport.failures.some((failure) => failure.surface === 'distilled'), true);
  assert.equal(failReport.failures.some((failure) => failure.surface === 'promoted_source'), true);
  assert.equal(failReport.failures.some((failure) => failure.surface === 'promoted_target'), true);
  assert.match(promotedMarkdown, /Drifted promoted context/);
  assert.match(governedMarkdown, /Governed Context: design-doc/);
  assert.match(governedMarkdown, /Reviewer: architect/);
  assert.equal(events.some((event) => event.type === 'context.distilled' && event.result.context_id === 'design-doc'), true);
  assert.equal(events.some((event) => event.type === 'context.unloaded' && event.result.reason === 'stage context budget closed'), true);
  assert.equal(events.some((event) => event.type === 'context.promoted' && event.result.target_path.endsWith('design-doc.md')), true);
  assert.equal(events.some((event) => event.type === 'context.drift_validated' && event.result.status === 'fail'), true);
  assert.equal(events.some((event) => event.type === 'context.governed' && event.result.status === 'approved'), true);
});

test('validateRunById uses evidence_contract gates when top-level gates are absent', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-evidence-contract-'));
  const run = await startRun({
    root,
    runId: 'run-evidence-contract',
    request: 'validate from evidence contract'
  });
  const packageLockPath = join(run.runDir, 'package.lock.json');
  const runPath = join(run.runDir, 'run.json');
  const packageLock = JSON.parse(await readFile(packageLockPath, 'utf8'));
  delete packageLock.gates;
  packageLock.package_hash = sha256Hex(withoutKey(packageLock, 'package_hash'));
  const runRecord = JSON.parse(await readFile(runPath, 'utf8'));
  runRecord.package_hash = packageLock.package_hash;
  await writeFile(packageLockPath, `${JSON.stringify(packageLock, null, 2)}\n`, 'utf8');
  await writeFile(runPath, `${JSON.stringify(runRecord, null, 2)}\n`, 'utf8');

  const report = await validateRunById({ root, runId: 'run-evidence-contract' });

  assert.equal(report.status, 'fail');
  assert.equal(report.failures.some((failure) => failure.reason === 'missing_required_evidence'), true);
});

test('validateRunById validates only the current stage gate contract', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-current-stage-gates-'));
  const compiled = await compilePackage({ root, spec: SPEC });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'validate current stage gates'
  });
  await startRun({
    root,
    runId: 'run-current-stage-gates',
    request: 'validate current stage gates',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const report = await validateRunById({ root, runId: 'run-current-stage-gates' });

  assert.equal(report.status, 'fail');
  assert.deepEqual(
    report.failures
      .filter((failure) => failure.reason === 'missing_required_evidence')
      .map((failure) => failure.gate_id),
    ['design-reviewed']
  );
});

test('compile command accepts --spec-file and writes the compiled package lock', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-cli-'));
  const specPath = join(root, 'harness.spec.json');
  await writeFile(specPath, `${JSON.stringify(SPEC, null, 2)}\n`, 'utf8');

  const result = await runCli(['compile', '--root', root, '--spec-file', specPath]);
  const lockText = await readFile(result.packageLockPath, 'utf8');
  const lock = JSON.parse(lockText);

  assert.equal(result.packageId, 'brownfield-refactor');
  assert.equal(lock.runtime_plan.entry_stage, 'design');
  assert.equal(lock.stage_contracts.implementation.gates[0], 'tests');
});

test('compile command accepts a UTF-8 BOM spec file written by Windows tools', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-cli-bom-'));
  const specPath = join(root, 'harness.spec.json');
  await writeFile(specPath, `\uFEFF${JSON.stringify(SPEC, null, 2)}\n`, 'utf8');

  const result = await runCli(['compile', '--root', root, '--spec-file', specPath]);

  assert.equal(result.packageId, 'brownfield-refactor');
  assert.equal(result.lock.runtime_plan.entry_stage, 'design');
});

test('run start CLI uses the provided compiled package lock', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-assembler-run-cli-'));
  const compiled = await compilePackage({ root, spec: SPEC });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'run compiled package'
  });

  const run = await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-compiled-package',
    '--request',
    'run compiled package',
    '--package-lock',
    compiled.packageLockPath,
    '--instance-lock',
    instance.instanceLockPath
  ]);
  const status = await statusRun({ root, runId: 'run-compiled-package' });
  const copiedPackageLock = JSON.parse(await readFile(join(run.runDir, 'package.lock.json'), 'utf8'));

  assert.equal(copiedPackageLock.package_id, 'brownfield-refactor');
  assert.equal(status.current_stage, 'design');
});

function withoutKey(record, key) {
  const copy = { ...record };
  delete copy[key];
  return copy;
}
