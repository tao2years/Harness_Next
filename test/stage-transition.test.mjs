import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  advanceRun,
  compilePackage,
  createInstance,
  executeRecovery,
  recordApprovalDecision,
  recordFileArtifactEvidence,
  recoverRun,
  startRun,
  statusRun,
  validateRunById
} from '../src/runtime/kernel.mjs';
import { runCli } from '../scripts/harness-next.mjs';
import { readEvents } from '../src/runtime/events.mjs';

const SPEC = {
  schema_version: 1,
  package_id: 'stage-transition-flow',
  version: '1.0.0',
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
  ]
};

test('file artifact evidence satisfies the current design gate and advances to next stage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-advance-'));
  const run = await startCompiledRun({ root });
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Design\n', 'utf8');

  const evidence = await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'design.md',
    path: designPath
  });
  const report = await validateRunById({ root, runId: 'latest' });
  const advance = await advanceRun({ root, runId: 'latest' });
  const status = await statusRun({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(evidence.record.kind, 'file_artifact');
  assert.equal(report.status, 'pass');
  assert.equal(advance.status, 'advanced');
  assert.equal(advance.from_stage, 'design');
  assert.equal(advance.to_stage, 'implementation');
  assert.equal(status.current_stage, 'implementation');
  assert.equal(events.some((event) => event.type === 'stage.exited' && event.stage_id === 'design'), true);
  assert.equal(events.some((event) => event.type === 'stage.entered' && event.stage_id === 'implementation'), true);
});

test('file artifact evidence stores an immutable artifact snapshot in the run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-artifact-copy-'));
  const run = await startCompiledRun({ root });
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Snapshot Design\n', 'utf8');

  const evidence = await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'design.md',
    path: designPath
  });

  assert.equal(evidence.record.artifact_refs.length, 1);
  assert.equal(evidence.record.artifact_refs[0].content_hash, evidence.record.payload.content_hash);
  assert.equal(
    await readFile(join(run.runDir, evidence.record.artifact_refs[0].path), 'utf8'),
    '# Snapshot Design\n'
  );
});

test('validateRunById detects file artifact snapshot drift', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-artifact-drift-'));
  const run = await startCompiledRun({ root });
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Drift Design\n', 'utf8');
  const evidence = await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'design.md',
    path: designPath
  });
  await writeFile(join(run.runDir, evidence.record.artifact_refs[0].path), '# Tampered\n', 'utf8');

  const report = await validateRunById({ root, runId: 'latest' });

  assert.equal(report.status, 'fail');
  assert.equal(
    report.failures.some((failure) => failure.reason === 'evidence_artifact_hash_mismatch'),
    true
  );
});

test('executeRecovery restores drifted file artifact snapshots before revalidation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-artifact-recovery-'));
  const run = await startCompiledRun({ root });
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Recoverable Design\n', 'utf8');
  const evidence = await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'design.md',
    path: designPath
  });
  const artifactPath = join(run.runDir, evidence.record.artifact_refs[0].path);
  await writeFile(artifactPath, '# Drifted Snapshot\n', 'utf8');
  await validateRunById({ root, runId: 'latest' });

  const recovery = await recoverRun({ root, runId: 'latest' });
  const requested = await executeRecovery({ root, runId: 'latest' });
  await recordApprovalDecision({
    root,
    runId: 'latest',
    approvalId: requested.approval.approval_id,
    decision: 'approve',
    approver: 'recovery-owner',
    reason: 'artifact restore approved'
  });
  const execution = await executeRecovery({ root, runId: 'latest' });
  const report = await validateRunById({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(recovery.plan.affected_artifacts.length, 1);
  assert.equal(recovery.plan.affected_artifacts[0].evidence_id, evidence.record.evidence_id);
  assert.equal(recovery.plan.required_approval, true);
  assert.equal(recovery.plan.next_actions.includes('restore_artifact_snapshots'), true);
  assert.equal(requested.status, 'approval_required');
  assert.equal(
    execution.actions.some((action) => action.action === 'restore_artifact_snapshots' && action.status === 'restored'),
    true
  );
  assert.equal(events.some((event) => event.type === 'recovery.artifacts_restored'), true);
  assert.equal(await readFile(artifactPath, 'utf8'), '# Recoverable Design\n');
  assert.equal(report.status, 'pass');
});

test('executeRecovery requires approval before restoring artifact snapshots', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-artifact-recovery-approval-'));
  const run = await startCompiledRun({ root });
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# Approval Recovery Design\n', 'utf8');
  const evidence = await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'design.md',
    path: designPath
  });
  const artifactPath = join(run.runDir, evidence.record.artifact_refs[0].path);
  await writeFile(artifactPath, '# Drifted Approval Snapshot\n', 'utf8');
  await validateRunById({ root, runId: 'latest' });

  const recovery = await recoverRun({ root, runId: 'latest' });
  const blocked = await executeRecovery({ root, runId: 'latest' });
  const blockedEvents = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(recovery.plan.required_approval, true);
  assert.equal(blocked.status, 'approval_required');
  assert.match(blocked.approval.approval_id, /^ap-/);
  assert.equal(blockedEvents.some((event) => event.type === 'approval.requested'), true);
  assert.equal(blockedEvents.some((event) => event.type === 'recovery.artifacts_restored'), false);
  assert.equal(await readFile(artifactPath, 'utf8'), '# Drifted Approval Snapshot\n');

  await recordApprovalDecision({
    root,
    runId: 'latest',
    approvalId: blocked.approval.approval_id,
    decision: 'approve',
    approver: 'recovery-owner',
    reason: 'restore approved'
  });
  const execution = await executeRecovery({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(execution.approval_id, blocked.approval.approval_id);
  assert.equal(
    execution.actions.some((action) => action.action === 'restore_artifact_snapshots' && action.status === 'restored'),
    true
  );
  assert.equal(events.some((event) => event.type === 'recovery.artifacts_restored'), true);
  assert.equal(await readFile(artifactPath, 'utf8'), '# Approval Recovery Design\n');
});

test('advanceRun blocks when the current stage evidence gate is missing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-block-'));
  await startCompiledRun({ root });

  const advance = await advanceRun({ root, runId: 'latest' });
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(advance.status, 'blocked');
  assert.equal(advance.validation.status, 'fail');
  assert.equal(status.current_stage, 'design');
  assert.equal(status.status, 'blocked');
});

test('advanceRun selects the transition whose evidence condition is satisfied', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-conditioned-'));
  const { compiled, instance } = await compileConditionedPackage({ root });
  await startRun({
    root,
    runId: 'run-conditioned',
    request: 'conditioned stage transition',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const analysisPath = join(root, 'analysis.md');
  const automationPath = join(root, 'automation-plan.md');
  await writeFile(analysisPath, '# Analysis\n', 'utf8');
  await writeFile(automationPath, '# Automation Plan\n', 'utf8');
  await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'analysis.md',
    path: analysisPath
  });
  await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'automation-plan.md',
    path: automationPath
  });

  const advance = await advanceRun({ root, runId: 'latest' });
  const status = await statusRun({ root, runId: 'latest' });

  assert.equal(advance.status, 'advanced');
  assert.equal(advance.from_stage, 'analysis');
  assert.equal(advance.to_stage, 'automated');
  assert.equal(status.current_stage, 'automated');
});

test('advanceRun blocks when outgoing transition conditions do not match', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-no-transition-match-'));
  const { compiled, instance } = await compileConditionedPackage({ root });
  const run = await startRun({
    root,
    runId: 'run-no-transition-match',
    request: 'conditioned stage transition',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const analysisPath = join(root, 'analysis.md');
  await writeFile(analysisPath, '# Analysis\n', 'utf8');
  await recordFileArtifactEvidence({
    root,
    runId: 'latest',
    subject: 'analysis.md',
    path: analysisPath
  });

  const advance = await advanceRun({ root, runId: 'latest' });
  const status = await statusRun({ root, runId: 'latest' });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(advance.status, 'blocked');
  assert.equal(advance.reason, 'no_transition_condition_matched');
  assert.equal(status.current_stage, 'analysis');
  assert.equal(status.status, 'blocked');
  assert.equal(
    events.some(
      (event) =>
        event.type === 'transition.blocked' &&
        event.stage_id === 'analysis' &&
        event.result?.reason === 'no_transition_condition_matched'
    ),
    true
  );
});

test('CLI records file artifact evidence and advances the run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-cli-'));
  const { compiled, instance } = await compileStagePackage({ root });
  await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-cli-stage',
    '--request',
    'cli stage advance',
    '--package-lock',
    compiled.packageLockPath,
    '--instance-lock',
    instance.instanceLockPath
  ]);
  const designPath = join(root, 'design.md');
  await writeFile(designPath, '# CLI Design\n', 'utf8');

  await runCli([
    'evidence',
    'file-artifact',
    '--root',
    root,
    '--run-id',
    'latest',
    '--subject',
    'design.md',
    '--path',
    designPath
  ]);
  const advance = await runCli(['run', 'advance', '--root', root, '--run-id', 'latest']);

  assert.equal(advance.status, 'advanced');
  assert.equal(advance.to_stage, 'implementation');
});

test('CLI records command evidence from stdout and stderr files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-stage-command-files-'));
  const run = await startRun({
    root,
    runId: 'run-command-files',
    request: 'command files'
  });
  const stdoutPath = join(root, 'stdout.log');
  const stderrPath = join(root, 'stderr.log');
  await writeFile(stdoutPath, 'tests pass\n', 'utf8');
  await writeFile(stderrPath, '', 'utf8');

  const result = await runCli([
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
    '--stdout-file',
    stdoutPath,
    '--stderr-file',
    stderrPath
  ]);

  assert.equal(result.record.payload.stdout, 'tests pass\n');
  assert.equal(result.record.payload.stderr, '');
  assert.equal(result.record.validation_status, 'valid');
  assert.match(run.runDir, /run-command-files/);
});

async function startCompiledRun({ root }) {
  const { compiled, instance } = await compileStagePackage({ root });
  return startRun({
    root,
    runId: 'run-stage',
    request: 'stage transition',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
}

async function compileStagePackage({ root }) {
  const compiled = await compilePackage({ root, spec: SPEC });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'stage transition'
  });
  return { compiled, instance };
}

async function compileConditionedPackage({ root }) {
  const spec = {
    schema_version: 1,
    package_id: 'conditioned-transition-flow',
    version: '1.0.0',
    entry_stage: 'analysis',
    stages: [
      {
        stage_id: 'analysis',
        title: 'Analysis',
        gates: ['analysis-reviewed'],
        capabilities: ['agent.plan']
      },
      {
        stage_id: 'manual',
        title: 'Manual Path',
        gates: [],
        capabilities: ['agent.plan']
      },
      {
        stage_id: 'automated',
        title: 'Automated Path',
        gates: [],
        capabilities: ['bash_command']
      }
    ],
    transitions: [
      {
        from: 'analysis',
        to: 'manual',
        condition: { evidence: { kind: 'file_artifact', subject: 'manual-plan.md' } }
      },
      {
        from: 'analysis',
        to: 'automated',
        condition: { evidence: { kind: 'file_artifact', subject: 'automation-plan.md' } }
      }
    ],
    gates: [
      {
        gate_id: 'analysis-reviewed',
        required_evidence: [{ kind: 'file_artifact', subject: 'analysis.md' }]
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
    ]
  };
  const compiled = await compilePackage({ root, spec });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'conditioned stage transition'
  });
  return { compiled, instance };
}
