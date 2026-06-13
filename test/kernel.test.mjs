import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  initWorkspace,
  compilePackage,
  createInstance,
  startRun,
  statusRun,
  validateRunById,
  recoverRun,
  recordCommandEvidence
} from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';

test('initWorkspace creates Harness project directories', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-init-'));
  await initWorkspace({ root });

  for (const dir of ['rules', 'specs', 'packages', 'instances', 'runs', 'evo']) {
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

test('compilePackage and createInstance write hash locked control files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-kernel-locks-'));
  await initWorkspace({ root });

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
    environment: 'local'
  });

  assert.match(compiled.packageHash, /^[a-f0-9]{64}$/);
  assert.match(instance.instanceHash, /^[a-f0-9]{64}$/);
  assert.equal(existsSync(compiled.packageLockPath), true);
  assert.equal(existsSync(instance.instanceLockPath), true);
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
  assert.match(planText, /validation_after_recovery/);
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
