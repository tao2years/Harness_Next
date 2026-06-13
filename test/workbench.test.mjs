import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compilePackage } from '../src/runtime/kernel.mjs';
import { runCli } from '../scripts/harness-next.mjs';
import { buildWorkbenchSnapshot } from '../src/workbench/model.mjs';
import { createWorkbenchServer } from '../src/workbench/server.mjs';

test('workbench snapshot summarizes registry packages instances and runs from harness facts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-workbench-snapshot-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'workbench-flow',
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
    'workbench-flow',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1',
    '--request',
    'design workbench flow'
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

  const snapshot = await buildWorkbenchSnapshot({ root });

  assert.equal(snapshot.workspace.root, root);
  assert.equal(snapshot.packages[0].package_id, 'workbench-flow');
  assert.equal(snapshot.packages[0].latest, '1.0.0');
  assert.equal(snapshot.packages[0].versions[0].status, 'published');
  assert.equal(snapshot.instances[0].instance_id, installed.instanceId);
  assert.equal(snapshot.instances[0].package_ref.package_id, 'workbench-flow');
  assert.equal(snapshot.instances[0].registry_ref.resolved_version, '1.0.0');
  assert.equal(snapshot.runs[0].run_id, 'run-workbench');
  assert.equal(snapshot.runs[0].status, 'running');
  assert.equal(snapshot.runs[0].current_stage, 'design');
  assert.equal(snapshot.latest_run.run_id, 'run-workbench');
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
    const snapshotResponse = await fetch(`http://127.0.0.1:${port}/api/snapshot`);
    const snapshot = await snapshotResponse.json();

    assert.equal(appResponse.status, 200);
    assert.match(app, /Harness_Next Workbench/);
    assert.match(app, /api\/snapshot/);
    assert.match(app, /Publish Package/);
    assert.match(app, /name="spec_json"/);
    assert.match(app, /Install Package/);
    assert.match(app, /name="package_id"/);
    assert.match(app, /Start Run/);
    assert.match(app, /name="instance_id"/);
    assert.match(app, /Run Actions/);
    assert.match(app, /name="run_id"/);
    assert.match(app, /Submit Evidence/);
    assert.match(app, /Submit File Evidence/);
    assert.match(app, /name="artifact_path"/);
    assert.match(app, /Evidence Browser/);
    assert.match(app, /Recovery Center/);
    assert.equal(snapshotResponse.status, 200);
    assert.equal(snapshot.packages[0].package_id, 'workbench-flow');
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
    assert.equal(snapshot.recovery[0].executions.length, 1);
    assert.equal(snapshot.recovery[0].executions[0].execution_id, execution.execution_id);
    assert.equal(snapshot.recovery[0].executions[0].status, 'blocked');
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
