import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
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
