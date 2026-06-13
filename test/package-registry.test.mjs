import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { compilePackage } from '../src/runtime/kernel.mjs';
import { runCli } from '../scripts/harness-next.mjs';

test('package registry publishes a package version and resolves latest deterministically', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-flow',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });

  const published = await runCli([
    'package',
    'publish',
    '--root',
    root,
    '--package-lock',
    compiled.packageLockPath,
    '--channel',
    'latest',
    '--source',
    'workbench'
  ]);
  const resolved = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-flow',
    '--version',
    'latest'
  ]);
  const listed = await runCli(['package', 'list', '--root', root]);
  const recordPath = join(root, '.harness', 'registry', 'packages', 'registry-flow', 'versions', '1.0.0.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8'));

  assert.equal(published.status, 'published');
  assert.equal(published.package_id, 'registry-flow');
  assert.equal(published.version, '1.0.0');
  assert.equal(published.package_hash, compiled.packageHash);
  assert.equal(resolved.package_hash, compiled.packageHash);
  assert.equal(resolved.package_lock_path, compiled.packageLockPath);
  assert.equal(record.status, 'published');
  assert.equal(record.signature.status, 'unsigned');
  assert.equal(record.source.kind, 'workbench');
  assert.equal(existsSync(join(root, '.harness', 'registry', 'packages', 'registry-flow', 'channels', 'latest.json')), true);
  assert.deepEqual(listed.packages.map((item) => item.package_id), ['registry-flow']);
});

test('package registry rejects publishing the same version with a different package hash', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-immutable-'));
  const first = await compilePackage({
    root,
    spec: {
      package_id: 'registry-flow',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli([
    'package',
    'publish',
    '--root',
    root,
    '--package-lock',
    first.packageLockPath
  ]);

  const second = await compilePackage({
    root,
    spec: {
      package_id: 'registry-flow',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
      trace: { provider: 'ccrt', required: true }
    }
  });

  await assert.rejects(
    () =>
      runCli([
        'package',
        'publish',
        '--root',
        root,
        '--package-lock',
        second.packageLockPath
      ]),
    /Package version is immutable/
  );
});

test('package registry deprecates a version and rejects default resolution of deprecated packages', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-deprecate-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli([
    'package',
    'publish',
    '--root',
    root,
    '--package-lock',
    compiled.packageLockPath,
    '--channel',
    'latest'
  ]);

  const deprecated = await runCli([
    'package',
    'deprecate',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    '1.0.0',
    '--reason',
    'unsafe policy contract'
  ]);
  const recordPath = join(root, '.harness', 'registry', 'packages', 'registry-governance', 'versions', '1.0.0.json');
  const record = JSON.parse(await readFile(recordPath, 'utf8'));

  assert.equal(deprecated.status, 'deprecated');
  assert.equal(record.status, 'deprecated');
  assert.equal(record.deprecation.reason, 'unsafe policy contract');
  await assert.rejects(
    () =>
      runCli([
        'package',
        'resolve',
        '--root',
        root,
        '--package-id',
        'registry-governance',
        '--version',
        'latest'
      ]),
    /Package version is deprecated/
  );

  const allowed = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    '1.0.0',
    '--allow-deprecated'
  ]);
  assert.equal(allowed.status, 'deprecated');
});

test('package registry rolls a channel back to a published non-deprecated version', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-rollback-'));
  const first = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', first.packageLockPath, '--channel', 'latest']);
  const second = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.1.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
      trace: { provider: 'ccrt', required: true }
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', second.packageLockPath, '--channel', 'latest']);

  const rollback = await runCli([
    'package',
    'rollback',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    '1.0.0',
    '--channel',
    'latest',
    '--reason',
    'restore stable contract'
  ]);
  const resolved = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    'latest'
  ]);
  const channel = JSON.parse(
    await readFile(join(root, '.harness', 'registry', 'packages', 'registry-governance', 'channels', 'latest.json'), 'utf8')
  );

  assert.equal(rollback.status, 'rolled_back');
  assert.equal(rollback.previous_version, '1.1.0');
  assert.equal(resolved.resolved_version, '1.0.0');
  assert.equal(channel.rolled_back_from, '1.1.0');
  assert.equal(channel.rollback_reason, 'restore stable contract');

  await runCli([
    'package',
    'deprecate',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    '1.1.0',
    '--reason',
    'superseded'
  ]);
  await assert.rejects(
    () =>
      runCli([
        'package',
        'rollback',
        '--root',
        root,
        '--package-id',
        'registry-governance',
        '--version',
        '1.1.0',
        '--channel',
        'latest'
      ]),
    /Cannot rollback channel to deprecated package version/
  );
});

test('package registry pins and unpins scoped resolution', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-pin-'));
  const first = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', first.packageLockPath, '--channel', 'latest']);
  const second = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '2.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
      trace: { provider: 'ccrt', required: true }
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', second.packageLockPath, '--channel', 'latest']);

  const pinned = await runCli([
    'package',
    'pin',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    '1.0.0',
    '--scope',
    'project',
    '--reason',
    'freeze delivery'
  ]);
  const scoped = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    'latest',
    '--scope',
    'project'
  ]);

  assert.equal(pinned.status, 'pinned');
  assert.equal(scoped.resolved_version, '1.0.0');
  assert.equal(scoped.pin_scope, 'project');

  const unpinned = await runCli([
    'package',
    'unpin',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--scope',
    'project'
  ]);
  const unscoped = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    'latest',
    '--scope',
    'project'
  ]);

  assert.equal(unpinned.status, 'unpinned');
  assert.equal(unscoped.resolved_version, '2.0.0');
});

test('package registry checks runtime schema compatibility before install', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-compatibility-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);

  const compatible = await runCli([
    'package',
    'check-compatibility',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1'
  ]);
  assert.equal(compatible.compatible, true);
  assert.equal(compatible.package_schema_version, 1);

  await assert.rejects(
    () =>
      runCli([
        'package',
        'check-compatibility',
        '--root',
        root,
        '--package-id',
        'registry-governance',
        '--version',
        'latest',
        '--runtime-schema-version',
        '2'
      ]),
    /Package compatibility check failed/
  );
});

test('package registry rejects implicit channel rewinds through publish', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-publish-rewind-'));
  const first = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', first.packageLockPath, '--channel', 'latest']);
  const second = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '2.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
      trace: { provider: 'ccrt', required: true }
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', second.packageLockPath, '--channel', 'latest']);

  await assert.rejects(
    () =>
      runCli([
        'package',
        'publish',
        '--root',
        root,
        '--package-lock',
        first.packageLockPath,
        '--channel',
        'latest'
      ]),
    /Use package rollback/
  );
});

test('package registry rejects package lock drift during resolution', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-lock-drift-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-governance',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const lock = JSON.parse(await readFile(compiled.packageLockPath, 'utf8'));
  lock.trace = { provider: 'ccrt', required: true };
  await writeFile(compiled.packageLockPath, `${JSON.stringify(lock, null, 2)}\n`, 'utf8');

  await assert.rejects(
    () =>
      runCli([
        'package',
        'resolve',
        '--root',
        root,
        '--package-id',
        'registry-governance',
        '--version',
        'latest'
      ]),
    /Package lock hash mismatch/
  );
});
