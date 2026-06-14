import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign as signPayload, X509Certificate } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonicalJson, sha256Hex } from '../src/core/hash.mjs';
import { compilePackage } from '../src/runtime/kernel.mjs';
import { runCli } from '../scripts/harness-next.mjs';

const X509_TEST_LEAF_PRIVATE_KEY = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEINolGf3kNnGwX2h7XMldQd0TrV6VSjORd7rgR1vxqauw
-----END PRIVATE KEY-----`;

const X509_TEST_LEAF_CERT = `-----BEGIN CERTIFICATE-----
MIIBXjCCARCgAwIBAgIUXfZE64dO2P7kb40o12os3A2OYT8wBQYDK2VwMBwxGjAY
BgNVBAMMEUhhcm5lc3MgVGVzdCBSb290MB4XDTI2MDYxNDE4MjgwOVoXDTM2MDYx
MTE4MjgwOVowHjEcMBoGA1UEAwwTYW5jaG9yLmV4YW1wbGUudGVzdDAqMAUGAytl
cAMhAOBe7Rpy37m3Mk2I4c5YjsRFgi/U05N6sT9H5yGKax/so2IwYDAeBgNVHREE
FzAVghNhbmNob3IuZXhhbXBsZS50ZXN0MB0GA1UdDgQWBBQESHNtXjBEBnh4bWmG
h0TJtmBO3jAfBgNVHSMEGDAWgBTVK1TJKzlixd4JhdbdqCqBzpRwEjAFBgMrZXAD
QQAxVha/IkMvs+rIC42QptRk+n0BEXdXcokd+mIe01Y0lMQC89tx8m2NAFUuXaX4
yuLqGW/Xlvf+bJdT40NhhzQM
-----END CERTIFICATE-----`;

const X509_TEST_ROOT_CERT = `-----BEGIN CERTIFICATE-----
MIIBGjCBzaADAgECAhQesIDY5V8eK2O1+EYBXAnvGqyEDjAFBgMrZXAwHDEaMBgG
A1UEAwwRSGFybmVzcyBUZXN0IFJvb3QwHhcNMjYwNjE0MTgyODA5WhcNMzYwNjEx
MTgyODA5WjAcMRowGAYDVQQDDBFIYXJuZXNzIFRlc3QgUm9vdDAqMAUGAytlcAMh
AG9+b8v6HVBfKhuUPid8YQS1Xyibam/l0X5hHxzcbyBOoyEwHzAdBgNVHQ4EFgQU
1StUySs5YsXeCYXW3agqgc6UcBIwBQYDK2VwA0EAXqQRySZafpNH09KAmVfbsxIv
wOIwYod5MQOXum9cCAlHXddiDAUo/R9EI5X5JysRjjwr2HRsyZ3fGYz3zuAOAg==
-----END CERTIFICATE-----`;

function singleReceiptInclusionProof(receipt) {
  const leafHash = sha256Hex({ receipt_hash: receipt.receipt_hash });
  return {
    tree_size: 1,
    leaf_index: receipt.log_index ?? 0,
    leaf_hash: leafHash,
    root_hash: leafHash,
    audit_path: []
  };
}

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
  assert.match(resolved.package_lock_path, /registry[\\/]packages[\\/]registry-flow[\\/]locks[\\/].+package\.lock\.json$/);
  assert.notEqual(resolved.package_lock_path, compiled.packageLockPath);
  assert.equal(existsSync(resolved.package_lock_path), true);
  assert.equal(record.status, 'published');
  assert.equal(record.signature.status, 'signed');
  assert.equal(record.signature.algorithm, 'sha256-local');
  assert.match(record.signature.payload_hash, /^[a-f0-9]{64}$/);
  assert.match(record.signature.signature_hash, /^[a-f0-9]{64}$/);
  assert.equal(record.source.kind, 'workbench');
  assert.equal(record.source.path, compiled.packageLockPath);
  assert.equal(record.package_lock_path, resolved.package_lock_path);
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

test('package registry promotes a published version to a target channel', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-promote-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-promote',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'candidate']);

  const promoted = await runCli([
    'package',
    'promote',
    '--root',
    root,
    '--package-id',
    'registry-promote',
    '--version',
    '1.0.0',
    '--from-channel',
    'candidate',
    '--to-channel',
    'stable',
    '--reason',
    'validated release'
  ]);
  const stable = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-promote',
    '--version',
    'stable'
  ]);
  const registryEvents = (await readFile(join(root, '.harness', 'registry', 'events.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  assert.equal(promoted.status, 'promoted');
  assert.equal(promoted.from_channel, 'candidate');
  assert.equal(promoted.to_channel, 'stable');
  assert.equal(stable.resolved_version, '1.0.0');
  assert.equal(registryEvents[0].type, 'package.promoted');
  assert.equal(registryEvents[0].reason, 'validated release');

  await runCli([
    'package',
    'deprecate',
    '--root',
    root,
    '--package-id',
    'registry-promote',
    '--version',
    '1.0.0',
    '--reason',
    'retired'
  ]);
  await assert.rejects(
    () =>
      runCli([
        'package',
        'promote',
        '--root',
        root,
        '--package-id',
        'registry-promote',
        '--version',
        '1.0.0',
        '--from-channel',
        'candidate',
        '--to-channel',
        'stable'
      ]),
    /Cannot promote deprecated package version/
  );
});

test('package registry resolves pins through parent scopes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-scope-chain-'));
  const first = await compilePackage({
    root,
    spec: {
      package_id: 'registry-scope',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', first.packageLockPath, '--channel', 'latest']);
  const second = await compilePackage({
    root,
    spec: {
      package_id: 'registry-scope',
      version: '2.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }],
      trace: { provider: 'ccrt', required: true }
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', second.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'pin',
    '--root',
    root,
    '--package-id',
    'registry-scope',
    '--version',
    '1.0.0',
    '--scope',
    'org'
  ]);
  const inheritedOrg = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-scope',
    '--version',
    'latest',
    '--scope',
    'org/team/project'
  ]);
  await runCli([
    'package',
    'pin',
    '--root',
    root,
    '--package-id',
    'registry-scope',
    '--version',
    '2.0.0',
    '--scope',
    'org/team'
  ]);
  const inheritedTeam = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-scope',
    '--version',
    'latest',
    '--scope',
    'org/team/project'
  ]);

  assert.equal(inheritedOrg.resolved_version, '1.0.0');
  assert.equal(inheritedOrg.pin_scope, 'org');
  assert.deepEqual(inheritedOrg.scope_resolution_chain, ['org/team/project', 'org/team', 'org']);
  assert.equal(inheritedTeam.resolved_version, '2.0.0');
  assert.equal(inheritedTeam.pin_scope, 'org/team');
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

test('package registry resolves from registry-owned locks and rejects registry lock drift', async () => {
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
  const resolvedBeforeDrift = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    'latest'
  ]);
  const sourceLock = JSON.parse(await readFile(compiled.packageLockPath, 'utf8'));
  sourceLock.trace = { provider: 'ccrt', required: true };
  await writeFile(compiled.packageLockPath, `${JSON.stringify(sourceLock, null, 2)}\n`, 'utf8');

  const resolvedAfterSourceDrift = await runCli([
    'package',
    'resolve',
    '--root',
    root,
    '--package-id',
    'registry-governance',
    '--version',
    'latest'
  ]);
  assert.equal(resolvedAfterSourceDrift.package_hash, resolvedBeforeDrift.package_hash);

  const registryLock = JSON.parse(await readFile(resolvedBeforeDrift.package_lock_path, 'utf8'));
  registryLock.trace = { provider: 'ccrt', required: true };
  await writeFile(resolvedBeforeDrift.package_lock_path, `${JSON.stringify(registryLock, null, 2)}\n`, 'utf8');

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

test('package install creates a registry-backed instance that can start a run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-install-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-install',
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
    'registry-install',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1',
    '--request',
    'ship registry package'
  ]);
  const instanceLock = JSON.parse(await readFile(installed.instanceLockPath, 'utf8'));
  const run = await runCli([
    'run',
    'start',
    '--root',
    root,
    '--run-id',
    'run-from-install',
    '--instance-lock',
    installed.instanceLockPath,
    '--request',
    'ship registry package'
  ]);
  const runPackageLock = JSON.parse(await readFile(join(root, '.harness', 'runs', run.runId, 'package.lock.json'), 'utf8'));

  assert.equal(installed.status, 'installed');
  assert.equal(instanceLock.package_ref.package_id, 'registry-install');
  assert.equal(instanceLock.package_ref.version, '1.0.0');
  assert.equal(instanceLock.registry_ref.requested_version, 'latest');
  assert.equal(instanceLock.registry_ref.resolved_version, '1.0.0');
  assert.equal(instanceLock.registry_ref.package_hash, compiled.packageHash);
  assert.equal(instanceLock.compatibility.compatible, true);
  assert.equal(runPackageLock.package_id, 'registry-install');
  assert.equal(runPackageLock.runtime_plan.entry_stage, 'design');
});

test('package install resolves package dependencies and writes an install event ledger', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-install-ledger-'));
  const base = await compilePackage({
    root,
    spec: {
      package_id: 'base-rules',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', base.packageLockPath, '--channel', 'latest']);
  const dependent = await compilePackage({
    root,
    spec: {
      package_id: 'dependent-flow',
      version: '1.0.0',
      dependencies: [{ package_id: 'base-rules', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', dependent.packageLockPath, '--channel', 'latest']);

  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'dependent-flow',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1',
    '--request',
    'install dependent package'
  ]);
  const instanceLock = JSON.parse(await readFile(installed.instanceLockPath, 'utf8'));
  const registryEvents = (await readFile(join(root, '.harness', 'registry', 'events.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));

  assert.equal(instanceLock.registry_ref.dependencies.length, 1);
  assert.equal(instanceLock.registry_ref.dependencies[0].package_id, 'base-rules');
  assert.equal(instanceLock.registry_ref.dependencies[0].resolved_version, '1.0.0');
  assert.equal(registryEvents.length, 1);
  assert.equal(registryEvents[0].type, 'package.installed');
  assert.equal(registryEvents[0].package_id, 'dependent-flow');
  assert.equal(registryEvents[0].instance_id, installed.instanceId);
  assert.equal(registryEvents[0].dependencies[0].package_id, 'base-rules');

  const missing = await compilePackage({
    root,
    spec: {
      package_id: 'missing-dependent-flow',
      version: '1.0.0',
      dependencies: [{ package_id: 'missing-rules', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', missing.packageLockPath, '--channel', 'latest']);
  await assert.rejects(
    () =>
      runCli([
        'package',
        'install',
        '--root',
        root,
        '--package-id',
        'missing-dependent-flow',
        '--version',
        'latest'
      ]),
    /Package dependency not found/
  );
});

test('package install writes recursive dependency graph and rejects dependency cycles', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-dependency-graph-'));
  const base = await compilePackage({
    root,
    spec: {
      package_id: 'base-rules',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', base.packageLockPath, '--channel', 'latest']);
  const middle = await compilePackage({
    root,
    spec: {
      package_id: 'middle-rules',
      version: '1.0.0',
      dependencies: [{ package_id: 'base-rules', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', middle.packageLockPath, '--channel', 'latest']);
  const app = await compilePackage({
    root,
    spec: {
      package_id: 'app-flow',
      version: '1.0.0',
      dependencies: [{ package_id: 'middle-rules', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', app.packageLockPath, '--channel', 'latest']);

  const installed = await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'app-flow',
    '--version',
    'latest',
    '--runtime-schema-version',
    '1',
    '--request',
    'install recursive dependency graph'
  ]);
  const instanceLock = JSON.parse(await readFile(installed.instanceLockPath, 'utf8'));
  const registryEvents = (await readFile(join(root, '.harness', 'registry', 'events.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const graph = instanceLock.registry_ref.dependency_graph;

  assert.equal(instanceLock.registry_ref.dependencies.length, 1);
  assert.equal(graph.root, 'app-flow@1.0.0');
  assert.deepEqual(
    graph.nodes.map((node) => node.package_id),
    ['app-flow', 'base-rules', 'middle-rules']
  );
  assert.deepEqual(
    graph.edges.map((edge) => `${edge.from}->${edge.to}`),
    ['app-flow@1.0.0->middle-rules@1.0.0', 'middle-rules@1.0.0->base-rules@1.0.0']
  );
  assert.equal(registryEvents[0].dependency_graph.root, 'app-flow@1.0.0');
  assert.equal(registryEvents[0].dependency_graph.edges.length, 2);

  const cycleA = await compilePackage({
    root,
    spec: {
      package_id: 'cycle-a',
      version: '1.0.0',
      dependencies: [{ package_id: 'cycle-b', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', cycleA.packageLockPath, '--channel', 'latest']);
  const cycleB = await compilePackage({
    root,
    spec: {
      package_id: 'cycle-b',
      version: '1.0.0',
      dependencies: [{ package_id: 'cycle-a', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', cycleB.packageLockPath, '--channel', 'latest']);

  await assert.rejects(
    () =>
      runCli([
        'package',
        'install',
        '--root',
        root,
        '--package-id',
        'cycle-a',
        '--version',
        'latest'
      ]),
    /Package dependency cycle detected/
  );
});

test('package registry anchors the registry event ledger for audit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-audit-anchor-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-audit-anchor',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-audit-anchor',
    '--version',
    'latest',
    '--request',
    'install audited package'
  ]);

  const first = await runCli([
    'package',
    'audit-anchor',
    '--root',
    root,
    '--provider',
    'local_file',
    '--subject',
    'organization.registry',
    '--actor',
    'release-bot'
  ]);
  const second = await runCli([
    'package',
    'audit-anchor',
    '--root',
    root,
    '--provider',
    'local_file',
    '--subject',
    'organization.registry',
    '--actor',
    'release-bot'
  ]);
  const anchor = JSON.parse(await readFile(first.anchor_path, 'utf8'));
  const latest = JSON.parse(await readFile(join(root, '.harness', 'registry', 'audit-anchors', 'latest.json'), 'utf8'));

  assert.equal(first.status, 'anchored');
  assert.equal(first.provider, 'local_file');
  assert.equal(first.subject, 'organization.registry');
  assert.equal(first.event_count, 1);
  assert.match(first.anchor_hash, /^[a-f0-9]{64}$/);
  assert.equal(anchor.signature.status, 'signed');
  assert.equal(anchor.signature.algorithm, 'sha256-local');
  assert.equal(anchor.actor, 'release-bot');
  assert.equal(second.previous_anchor_hash, first.anchor_hash);
  assert.equal(latest.anchor_id, second.anchor_id);
  assert.equal(latest.previous_anchor_hash, first.anchor_hash);
});

test('package registry audit anchors can publish remote append-only receipts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-remote-anchor-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-remote-anchor',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-remote-anchor',
    '--version',
    'latest',
    '--request',
    'install remote audited package'
  ]);
  const requests = [];
  const remote = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    requests.push(payload);
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      receipt_id: `remote-registry-${requests.length}`,
      anchor_hash: payload.anchor_hash,
      log_index: requests.length - 1,
      committed_at: '2026-06-14T12:00:00.000Z'
    }));
  });
  await listenHttp(remote);
  try {
    const port = remote.address().port;
    const anchored = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const anchor = JSON.parse(await readFile(anchored.anchor_path, 'utf8'));
    const latest = JSON.parse(await readFile(join(root, '.harness', 'registry', 'audit-anchors', 'latest.json'), 'utf8'));

    assert.equal(requests.length, 1);
    assert.equal(requests[0].anchor_kind, 'registry_audit_log');
    assert.equal(requests[0].anchor_id, anchored.anchor_id);
    assert.equal(requests[0].anchor_hash, anchored.anchor_hash);
    assert.equal(anchor.remote_receipt.receipt_id, 'remote-registry-1');
    assert.equal(anchor.remote_receipt.log_index, 0);
    assert.equal(anchor.remote_receipt.signature.algorithm, 'sha256-remote-receipt');
    assert.equal(latest.remote_receipt.receipt_id, 'remote-registry-1');
    assert.equal(anchored.remote_receipt.receipt_id, 'remote-registry-1');
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'registry-receipt-audit']);
    assert.equal(auditReport.coverage.registry_anchor_receipt_verified_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_failed_count, 0);
    assert.equal(auditReport.coverage.registry_anchor_receipt_unsupported_count, 0);
    assert.equal(auditReport.coverage.registry_anchor_receipt_trusted_count, 0);
    assert.equal(auditReport.coverage.registry_anchor_receipt_untrusted_count, 1);
    const untrustedReport = JSON.parse(await readFile(auditReport.report_path, 'utf8'));
    assert.equal(untrustedReport.findings.some((finding) => finding.reason === 'registry_anchor_provider_untrusted'), true);

    const trusted = await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'local-remote-anchor',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'remote-anchor-provider',
      '--algorithm',
      'sha256-remote-receipt',
      '--key-id',
      'local-test-key',
      '--public-key',
      'local-test-public-key',
      '--actor',
      'security-admin'
    ]);
    const trustedAuditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'registry-receipt-audit']);
    const trustedReport = JSON.parse(await readFile(trustedAuditReport.report_path, 'utf8'));
    const trustBundle = JSON.parse(await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8'));
    assert.equal(trusted.provider_id, 'local-remote-anchor');
    assert.equal(trustBundle.providers[0].status, 'trusted');
    assert.equal(trustedAuditReport.coverage.registry_anchor_receipt_trusted_count, 1);
    assert.equal(trustedAuditReport.coverage.registry_anchor_receipt_untrusted_count, 0);
    assert.equal(trustedReport.anchor_provider_trust.trusted_provider_count, 1);
    assert.equal(trustedReport.findings.some((finding) => finding.reason === 'registry_anchor_provider_untrusted'), false);
    assert.equal(trustedReport.registry.anchors[0].remote_receipt.provider_trust.provider_id, 'local-remote-anchor');

    anchor.remote_receipt.receipt_hash = '0'.repeat(64);
    await writeFile(anchored.anchor_path, JSON.stringify(anchor, null, 2), 'utf8');
    const failedAuditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'registry-receipt-audit']);
    const failedReport = JSON.parse(await readFile(failedAuditReport.report_path, 'utf8'));
    assert.equal(failedAuditReport.coverage.registry_anchor_receipt_failed_count, 1);
    assert.equal(failedReport.findings.some((finding) => finding.reason === 'registry_anchor_receipt_invalid'), true);
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit can online verify remote receipts with inclusion proofs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-receipt-online-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-receipt-online',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const requests = [];
  const receipts = new Map();
  let port = null;
  const remote = createServer(async (request, response) => {
    if (request.method === 'GET') {
      const url = new URL(request.url, `http://127.0.0.1:${port}`);
      const receipt = receipts.get(url.searchParams.get('receipt_id'));
      if (!receipt) {
        response.writeHead(404, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: 'not found' }));
        return;
      }
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({
        receipt,
        inclusion_proof: singleReceiptInclusionProof(receipt)
      }));
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    requests.push(payload);
    const responseBody = {
      receipt_id: `online-registry-${requests.length}`,
      anchor_hash: payload.anchor_hash,
      log_index: requests.length - 1,
      committed_at: '2026-06-14T12:10:00.000Z'
    };
    const responseHashBody = { ...responseBody };
    const endpointOrigin = `http://127.0.0.1:${port}`;
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: endpointOrigin,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: responseBody.log_index,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseHashBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signature = {
      status: 'signed',
      algorithm: 'sha256-remote-receipt',
      signer: 'remote-anchor-provider',
      payload_hash: receiptHash,
      signature_hash: sha256Hex({ algorithm: 'sha256-remote-receipt', payload_hash: receiptHash, signer: 'remote-anchor-provider' }),
      signed_at: responseBody.committed_at
    };
    receipts.set(responseBody.receipt_id, {
      ...receiptBody,
      receipt_hash: receiptHash,
      signature
    });
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      ...responseBody,
      receipt_hash: receiptHash,
      signature
    }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'package',
      'install',
      '--root',
      root,
      '--package-id',
      'registry-receipt-online',
      '--version',
      'latest',
      '--request',
      'install remote audited package'
    ]);
    const anchored = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors?token=publish-secret`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const verified = await runCli([
      'audit',
      'verify-receipt',
      '--root',
      root,
      '--anchor-kind',
      'registry_audit_log',
      '--anchor-id',
      anchored.anchor_id,
      '--provider-url',
      `http://127.0.0.1:${port}/receipts?token=verify-secret`,
      '--actor',
      'auditor'
    ]);
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'online-receipt-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));
    const ledgerText = await readFile(join(root, '.harness', 'governance', 'anchor-receipt-verifications.jsonl'), 'utf8');

    assert.equal(verified.status, 'verified');
    assert.equal(verified.inclusion_proof.status, 'verified');
    assert.equal(auditReport.coverage.anchor_receipt_online_verification_count, 1);
    assert.equal(auditReport.coverage.anchor_receipt_online_verified_count, 1);
    assert.equal(auditReport.coverage.anchor_receipt_inclusion_verified_count, 1);
    assert.equal(auditReport.coverage.anchor_receipt_online_failed_count, 0);
    assert.equal(report.anchor_receipt_verifications.verifications[0].endpoint.endpoint_path, '/receipts');
    assert.equal(ledgerText.includes('publish-secret'), false);
    assert.equal(ledgerText.includes('verify-secret'), false);
    assert.equal(report.findings.some((finding) => finding.reason === 'anchor_receipt_online_verification_failed'), false);
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit reports online receipt inclusion proof failures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-receipt-online-fail-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-receipt-online-fail',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  const receipts = new Map();
  let port = null;
  const remote = createServer(async (request, response) => {
    if (request.method === 'GET') {
      const url = new URL(request.url, `http://127.0.0.1:${port}`);
      const receipt = receipts.get(url.searchParams.get('receipt_id'));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({
        receipt,
        inclusion_proof: {
          ...singleReceiptInclusionProof(receipt),
          root_hash: '0'.repeat(64)
        }
      }));
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    const responseBody = {
      receipt_id: 'online-registry-failed',
      anchor_hash: payload.anchor_hash,
      log_index: 0,
      committed_at: '2026-06-14T12:11:00.000Z'
    };
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: `http://127.0.0.1:${port}`,
      endpoint_hash: sha256Hex({ protocol: 'http:', host: `127.0.0.1:${port}`, pathname: '/anchors' }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: 0,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signature = {
      status: 'signed',
      algorithm: 'sha256-remote-receipt',
      signer: 'remote-anchor-provider',
      payload_hash: receiptHash,
      signature_hash: sha256Hex({ algorithm: 'sha256-remote-receipt', payload_hash: receiptHash, signer: 'remote-anchor-provider' }),
      signed_at: responseBody.committed_at
    };
    receipts.set(responseBody.receipt_id, { ...receiptBody, receipt_hash: receiptHash, signature });
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ ...responseBody, receipt_hash: receiptHash, signature }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'package',
      'install',
      '--root',
      root,
      '--package-id',
      'registry-receipt-online-fail',
      '--version',
      'latest',
      '--request',
      'install remote audited package'
    ]);
    const anchored = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry'
    ]);
    const verified = await runCli([
      'audit',
      'verify-receipt',
      '--root',
      root,
      '--anchor-kind',
      'registry_audit_log',
      '--anchor-id',
      anchored.anchor_id,
      '--provider-url',
      `http://127.0.0.1:${port}/receipts`
    ]);
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'online-receipt-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));

    assert.equal(verified.status, 'failed');
    assert.equal(verified.failures.includes('receipt.inclusion_root_hash_mismatch'), true);
    assert.equal(auditReport.coverage.anchor_receipt_online_failed_count, 1);
    assert.equal(auditReport.coverage.anchor_receipt_inclusion_failed_count, 1);
    assert.equal(report.findings.some((finding) => finding.reason === 'anchor_receipt_online_verification_failed'), true);
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit verifies ed25519 signed remote receipts from trusted providers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-ed25519-anchor-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-ed25519-anchor',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-ed25519-anchor',
    '--version',
    'latest',
    '--request',
    'install ed25519 audited package'
  ]);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  const requests = [];
  let port = null;
  const remote = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    requests.push(payload);
    const responseBody = {
      receipt_id: `ed25519-registry-${requests.length}`,
      anchor_hash: payload.anchor_hash,
      log_index: requests.length - 1,
      committed_at: '2026-06-14T12:20:00.000Z'
    };
    const endpointOrigin = `http://127.0.0.1:${port}`;
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: endpointOrigin,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: responseBody.log_index,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signatureValue = signPayload(null, Buffer.from(receiptHash, 'utf8'), privateKey).toString('base64');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      ...responseBody,
      receipt_hash: receiptHash,
      signature: {
        status: 'signed',
        algorithm: 'ed25519-remote-receipt',
        signer: 'ed25519-provider',
        key_id: 'ed25519-test-key',
        payload_hash: receiptHash,
        signature_value: signatureValue,
        signed_at: responseBody.committed_at
      }
    }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'ed25519-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'ed25519-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'ed25519-test-key',
      '--public-key',
      publicKeyPem,
      '--actor',
      'security-admin'
    ]);
    const anchored = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const anchor = JSON.parse(await readFile(anchored.anchor_path, 'utf8'));
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'ed25519-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));

    assert.equal(requests.length, 1);
    assert.equal(anchor.remote_receipt.signature.algorithm, 'ed25519-remote-receipt');
    assert.equal(anchor.remote_receipt.signature.key_id, 'ed25519-test-key');
    assert.equal(auditReport.coverage.registry_anchor_receipt_verified_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_cryptographic_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_trusted_count, 1);
    assert.equal(report.registry.anchors[0].remote_receipt.signature_verification_status, 'verified');
    assert.equal(report.findings.some((finding) => finding.reason === 'registry_anchor_receipt_invalid'), false);

    anchor.remote_receipt.signature.signature_value = Buffer.from('invalid-signature').toString('base64');
    await writeFile(anchored.anchor_path, JSON.stringify(anchor, null, 2), 'utf8');
    const failedAuditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'ed25519-audit']);
    const failedReport = JSON.parse(await readFile(failedAuditReport.report_path, 'utf8'));
    assert.equal(failedAuditReport.coverage.registry_anchor_receipt_failed_count, 1);
    assert.equal(failedReport.findings.some((finding) => finding.reason === 'registry_anchor_receipt_invalid'), true);
    assert.equal(
      failedReport.registry.anchors[0].remote_receipt.verification_failures.some((failure) => failure.startsWith('signature.ed25519')),
      true
    );
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit verifies remote receipts from X.509 certificate chain trust material', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-x509-anchor-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-x509-anchor',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-x509-anchor',
    '--version',
    'latest',
    '--request',
    'install x509 audited package'
  ]);
  const leafPath = join(root, 'leaf-chain.pem');
  const rootPath = join(root, 'root-ca.pem');
  await writeFile(leafPath, X509_TEST_LEAF_CERT, 'utf8');
  await writeFile(rootPath, X509_TEST_ROOT_CERT, 'utf8');
  const rootFingerprint = new X509Certificate(X509_TEST_ROOT_CERT).fingerprint256.replace(/:/g, '').toLowerCase();
  const requests = [];
  let port = null;
  const remote = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    requests.push(payload);
    const responseBody = {
      receipt_id: `x509-registry-${requests.length}`,
      anchor_hash: payload.anchor_hash,
      log_index: requests.length - 1,
      committed_at: '2026-06-14T12:25:00.000Z'
    };
    const endpointOrigin = `http://127.0.0.1:${port}`;
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: endpointOrigin,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: responseBody.log_index,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signatureValue = signPayload(null, Buffer.from(receiptHash, 'utf8'), X509_TEST_LEAF_PRIVATE_KEY).toString('base64');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      ...responseBody,
      receipt_hash: receiptHash,
      signature: {
        status: 'signed',
        algorithm: 'ed25519-remote-receipt',
        signer: 'x509-provider',
        key_id: 'x509-test-key',
        payload_hash: receiptHash,
        signature_value: signatureValue,
        signed_at: responseBody.committed_at
      }
    }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'x509-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'x509-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'x509-test-key',
      '--x509-chain-file',
      leafPath,
      '--x509-root-ca-file',
      rootPath,
      '--x509-trust-anchor-sha256',
      rootFingerprint,
      '--x509-certificate-host',
      'anchor.example.test',
      '--actor',
      'security-admin'
    ]);
    const anchored = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'x509-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));
    const trustBundleText = await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8');
    const trustBundle = JSON.parse(trustBundleText);
    const x509LedgerText = await readFile(join(root, '.harness', 'governance', 'anchor-provider-x509-verifications.jsonl'), 'utf8');
    const source = trustBundle.providers[0].keys[0].public_key_source;

    assert.equal(requests.length, 1);
    assert.equal(source.kind, 'x509_certificate_chain');
    assert.equal(source.verification.status, 'verified');
    assert.equal(source.root_fingerprint_sha256, rootFingerprint);
    assert.match(source.certificate_chain_hash, /^[a-f0-9]{64}$/);
    assert.equal(source.certificate_chain, undefined);
    assert.equal(trustBundleText.includes('BEGIN CERTIFICATE'), false);
    assert.equal(trustBundleText.includes('anchor.example.test'), false);
    assert.equal(x509LedgerText.includes('BEGIN CERTIFICATE'), false);
    assert.equal(x509LedgerText.includes('anchor.example.test'), false);
    assert.equal(auditReport.coverage.registry_anchor_receipt_verified_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_trusted_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_x509_key_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_x509_verified_key_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_x509_verification_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_x509_verification_failed_count, 0);
    assert.equal(report.registry.anchors[0].remote_receipt.signature_verification_status, 'verified');
    assert.equal(report.registry.anchors[0].remote_receipt.provider_trust.status, 'trusted');
    assert.equal(report.findings.some((finding) => finding.reason === 'x509_certificate_chain_invalid'), false);
    assert.equal(existsSync(anchored.anchor_path), true);
  } finally {
    await closeHttp(remote);
  }
});

test('anchor provider rejects X.509 certificate chains with the wrong host', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-x509-host-'));
  const leafPath = join(root, 'leaf-chain.pem');
  const rootPath = join(root, 'root-ca.pem');
  await writeFile(leafPath, X509_TEST_LEAF_CERT, 'utf8');
  await writeFile(rootPath, X509_TEST_ROOT_CERT, 'utf8');
  const rootFingerprint = new X509Certificate(X509_TEST_ROOT_CERT).fingerprint256.replace(/:/g, '').toLowerCase();

  await assert.rejects(
    () =>
      runCli([
        'trust',
        'provider-add',
        '--root',
        root,
        '--provider-id',
        'x509-provider',
        '--endpoint-origin',
        'https://anchor.example.test',
        '--signer',
        'x509-provider',
        '--algorithm',
        'ed25519-remote-receipt',
        '--key-id',
        'x509-test-key',
        '--x509-chain-file',
        leafPath,
        '--x509-root-ca-file',
        rootPath,
        '--x509-trust-anchor-sha256',
        rootFingerprint,
        '--x509-certificate-host',
        'wrong.example.test'
      ]),
    /X\.509 certificate chain verification failed: x509\.leaf_host_mismatch/
  );
});

test('package registry audit verifies ed25519 signed remote receipts from JWK trust material', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-ed25519-jwk-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-ed25519-jwk',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-ed25519-jwk',
    '--version',
    'latest',
    '--request',
    'install jwk audited package'
  ]);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyJwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'jwk-test-key'
  };
  const requests = [];
  let port = null;
  const remote = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    requests.push(payload);
    const responseBody = {
      receipt_id: 'jwk-registry-receipt-1',
      anchor_hash: payload.anchor_hash,
      log_index: 0,
      committed_at: '2026-06-14T12:25:00.000Z'
    };
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: `http://127.0.0.1:${port}`,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: responseBody.log_index,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signatureValue = signPayload(null, Buffer.from(receiptHash, 'utf8'), privateKey).toString('base64');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      ...responseBody,
      receipt_hash: receiptHash,
      signature: {
        status: 'signed',
        algorithm: 'ed25519-remote-receipt',
        signer: 'jwk-provider',
        key_id: 'jwk-test-key',
        payload_hash: receiptHash,
        signature_value: signatureValue,
        signed_at: responseBody.committed_at
      }
    }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'jwk-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'jwk-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'jwk-test-key',
      '--public-key-jwk',
      JSON.stringify(publicKeyJwk),
      '--actor',
      'security-admin'
    ]);
    await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const trustBundle = JSON.parse(await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8'));
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'jwk-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));

    assert.equal(requests.length, 1);
    assert.equal(JSON.parse(trustBundle.providers[0].public_key).kid, 'jwk-test-key');
    assert.equal(auditReport.coverage.registry_anchor_receipt_verified_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_cryptographic_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_trusted_count, 1);
    assert.equal(report.registry.anchors[0].remote_receipt.signature_verification_status, 'verified');
    assert.equal(report.registry.anchors[0].remote_receipt.provider_trust.key_id, 'jwk-test-key');
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit fetches and refreshes remote JWKS trust material without storing URL secrets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-ed25519-remote-jwks-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-ed25519-remote-jwks',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-ed25519-remote-jwks',
    '--version',
    'latest',
    '--request',
    'install remote jwks audited package'
  ]);
  const firstPair = generateKeyPairSync('ed25519');
  const secondPair = generateKeyPairSync('ed25519');
  let activeKey = {
    keyId: 'remote-jwks-key',
    privateKey: firstPair.privateKey,
    publicJwk: { ...firstPair.publicKey.export({ format: 'jwk' }), kid: 'remote-jwks-key' }
  };
  let jwksRequests = 0;
  const anchorRequests = [];
  let port = null;
  const remote = createServer(async (request, response) => {
    if (request.method === 'GET' && request.url.startsWith('/jwks')) {
      jwksRequests += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ keys: [activeKey.publicJwk] }));
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    anchorRequests.push(payload);
    const responseBody = {
      receipt_id: 'remote-jwks-registry-receipt-1',
      anchor_hash: payload.anchor_hash,
      log_index: 0,
      committed_at: '2026-06-14T12:45:00.000Z'
    };
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: `http://127.0.0.1:${port}`,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: responseBody.log_index,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signatureValue = signPayload(null, Buffer.from(receiptHash, 'utf8'), activeKey.privateKey).toString('base64');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      ...responseBody,
      receipt_hash: receiptHash,
      signature: {
        status: 'signed',
        algorithm: 'ed25519-remote-receipt',
        signer: 'remote-jwks-provider',
        key_id: activeKey.keyId,
        payload_hash: receiptHash,
        signature_value: signatureValue,
        signed_at: responseBody.committed_at
      }
    }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    const firstPinHash = sha256Hex(canonicalJson(activeKey.publicJwk));
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'remote-jwks-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'remote-jwks-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'remote-jwks-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks?token=secret-token`,
      '--public-key-pin-sha256',
      firstPinHash,
      '--public-key-jwks-max-age-days',
      '7',
      '--actor',
      'security-admin'
    ]);
    activeKey = {
      keyId: 'remote-jwks-key',
      privateKey: secondPair.privateKey,
      publicJwk: { ...secondPair.publicKey.export({ format: 'jwk' }), kid: 'remote-jwks-key' }
    };
    await assert.rejects(
      () =>
        runCli([
          'trust',
          'provider-add',
          '--root',
          root,
          '--provider-id',
          'remote-jwks-provider',
          '--endpoint-origin',
          `http://127.0.0.1:${port}`,
          '--signer',
          'remote-jwks-provider',
          '--algorithm',
          'ed25519-remote-receipt',
          '--key-id',
          'remote-jwks-key',
          '--public-key-jwks-url',
          `http://127.0.0.1:${port}/jwks?token=secret-token`,
          '--public-key-pin-sha256',
          'wrong-pin-hash',
          '--public-key-jwks-max-age-days',
          '7',
          '--actor',
          'security-admin'
        ]),
      /JWKS public key pin hash mismatch/
    );
    const secondPinHash = sha256Hex(canonicalJson(activeKey.publicJwk));
    const refreshed = await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'remote-jwks-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'remote-jwks-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'remote-jwks-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks?token=secret-token`,
      '--public-key-pin-sha256',
      secondPinHash,
      '--public-key-jwks-max-age-days',
      '7',
      '--actor',
      'security-admin'
    ]);
    await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const trustBundleRaw = await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8');
    const trustBundle = JSON.parse(trustBundleRaw);
    const keyRecord = trustBundle.providers[0].keys[0];
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'remote-jwks-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));

    assert.equal(jwksRequests, 3);
    assert.equal(anchorRequests.length, 1);
    assert.equal(refreshed.key_id, 'remote-jwks-key');
    assert.equal(JSON.parse(keyRecord.public_key).x, activeKey.publicJwk.x);
    assert.equal(keyRecord.public_key_source.kind, 'remote_jwks');
    assert.equal(keyRecord.public_key_source.endpoint_origin, `http://127.0.0.1:${port}`);
    assert.equal(keyRecord.public_key_source.selected_kid, 'remote-jwks-key');
    assert.equal(keyRecord.public_key_source.pin_hash, secondPinHash);
    assert.equal(keyRecord.public_key_source.max_age_days, 7);
    assert.match(keyRecord.public_key_source.stale_after, /^20/);
    assert.equal(trustBundleRaw.includes('secret-token'), false);
    assert.equal(auditReport.coverage.registry_anchor_receipt_verified_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_cryptographic_count, 1);
    assert.equal(auditReport.coverage.registry_anchor_receipt_trusted_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_count, 3);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_success_count, 2);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_failed_count, 1);
    assert.equal(report.findings.some((finding) => finding.reason === 'jwks_pin_mismatch'), true);
    assert.equal(report.registry.anchors[0].remote_receipt.signature_verification_status, 'verified');
    assert.equal(report.registry.anchors[0].remote_receipt.provider_trust.key_id, 'remote-jwks-key');
  } finally {
    await closeHttp(remote);
  }
});

test('provider JWKS pin policy drives remote trust material and audits policy changes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-jwks-pin-policy-'));
  const { publicKey } = generateKeyPairSync('ed25519');
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'policy-key' };
  const pinHash = sha256Hex(canonicalJson(publicJwk));
  let port = null;
  const remote = createServer((request, response) => {
    if (request.method === 'GET' && request.url.startsWith('/jwks')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ keys: [publicJwk] }));
      return;
    }
    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'not found' }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    const policy = await runCli([
      'trust',
      'pin-policy',
      '--root',
      root,
      '--provider-id',
      'policy-provider',
      '--key-id',
      'policy-key',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--public-key-pin-sha256',
      pinHash,
      '--reason',
      'team security baseline',
      '--actor',
      'security-admin'
    ]);
    const trusted = await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'policy-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'policy-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'policy-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks?token=secret-token`,
      '--actor',
      'security-admin'
    ]);
    const trustBundleRaw = await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8');
    const trustBundle = JSON.parse(trustBundleRaw);
    const key = trustBundle.providers[0].keys[0];
    await assert.rejects(
      () =>
        runCli([
          'trust',
          'provider-add',
          '--root',
          root,
          '--provider-id',
          'policy-provider',
          '--endpoint-origin',
          `http://127.0.0.1:${port}`,
          '--signer',
          'policy-provider',
          '--algorithm',
          'ed25519-remote-receipt',
          '--key-id',
          'policy-key',
          '--public-key-jwks-url',
          `http://127.0.0.1:${port}/jwks?token=secret-token`,
          '--public-key-pin-sha256',
          'wrong-policy-pin',
          '--actor',
          'security-admin'
        ]),
      /JWKS pin policy mismatch/
    );
    const policyRaw = await readFile(join(root, '.harness', 'rules', 'security', 'provider-jwks-pin-policy.json'), 'utf8');
    const policyLedgerRaw = await readFile(join(root, '.harness', 'governance', 'anchor-provider-jwks-pin-policies.jsonl'), 'utf8');
    const refreshLedgerRaw = await readFile(join(root, '.harness', 'governance', 'anchor-provider-key-refreshes.jsonl'), 'utf8');
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'pin-policy-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));

    assert.equal(policy.status, 'provider_jwks_pin_policy_updated');
    assert.equal(trusted.key_id, 'policy-key');
    assert.equal(key.public_key_source.pin_hash, pinHash);
    assert.equal(key.public_key_source.pin_policy_ref.rule_hash, policy.rule_hash);
    assert.equal(trustBundleRaw.includes('secret-token'), false);
    assert.equal(policyRaw.includes('secret-token'), false);
    assert.equal(policyLedgerRaw.includes('secret-token'), false);
    assert.equal(refreshLedgerRaw.includes('secret-token'), false);
    assert.equal(auditReport.coverage.anchor_provider_jwks_pin_policy_rule_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_jwks_pin_policy_active_rule_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_jwks_pin_policy_change_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_jwks_pin_policy_protected_key_count, 1);
    assert.equal(report.anchor_provider_jwks_pin_policies.event_log.status, 'valid');
    assert.equal(report.anchor_provider_jwks_pin_policies.rules[0].rule_hash, policy.rule_hash);
    assert.equal(report.findings.some((finding) => finding.reason === 'jwks_pin_policy_mismatch'), true);
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit reports remote JWKS missing kid refresh failures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-remote-jwks-missing-kid-'));
  const { publicKey } = generateKeyPairSync('ed25519');
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'present-key' };
  let jwksRequests = 0;
  let port = null;
  const remote = createServer((request, response) => {
    if (request.method === 'GET' && request.url.startsWith('/jwks')) {
      jwksRequests += 1;
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ keys: [publicJwk] }));
      return;
    }
    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'not found' }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await assert.rejects(
      () =>
        runCli([
          'trust',
          'provider-add',
          '--root',
          root,
          '--provider-id',
          'missing-kid-provider',
          '--endpoint-origin',
          `http://127.0.0.1:${port}`,
          '--signer',
          'missing-kid-provider',
          '--algorithm',
          'ed25519-remote-receipt',
          '--key-id',
          'missing-key',
          '--public-key-jwks-url',
          `http://127.0.0.1:${port}/jwks?token=secret-token`,
          '--actor',
          'security-admin'
        ]),
      /JWK not found in JWKS/
    );
    const trustBundleRaw = await readFile(join(root, '.harness', 'governance', 'anchor-provider-key-refreshes.jsonl'), 'utf8');
    const recovery = await runCli([
      'trust',
      'recover-jwks-refresh',
      '--root',
      root,
      '--actor',
      'security-admin'
    ]);
    const recoveryPlanRaw = await readFile(recovery.plan_path, 'utf8');
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'missing-kid-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));

    assert.equal(jwksRequests, 1);
    assert.equal(trustBundleRaw.includes('secret-token'), false);
    assert.equal(recovery.unresolved_failure_count, 1);
    assert.equal(recovery.executable_action_count, 0);
    assert.equal(recovery.actions[0].action, 'rotate_or_rebind_key_id');
    assert.equal(recovery.actions[0].requires_human_review, true);
    assert.equal(recoveryPlanRaw.includes('secret-token'), false);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_success_count, 0);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_failed_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_recovery_planned_count, 1);
    assert.equal(auditReport.coverage.anchor_provider_key_refresh_recovery_executed_count, 0);
    assert.equal(auditReport.coverage.status, 'fail');
    assert.equal(report.anchor_provider_key_refreshes.event_log.status, 'valid');
    assert.equal(report.anchor_provider_key_refresh_recoveries.latest_plan.plan_id, recovery.plan_id);
    assert.equal(report.anchor_provider_key_refreshes.failures[0].reason, 'jwks_missing_kid');
    assert.equal(report.findings.some((finding) => finding.reason === 'jwks_missing_kid'), true);
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit reports stale remote JWKS key caches', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-remote-jwks-stale-'));
  const { publicKey } = generateKeyPairSync('ed25519');
  const refreshedPair = generateKeyPairSync('ed25519');
  let activePublicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'stale-key' };
  const refreshedPublicJwk = { ...refreshedPair.publicKey.export({ format: 'jwk' }), kid: 'stale-key' };
  let port = null;
  const remote = createServer((request, response) => {
    if (request.method === 'GET' && request.url.startsWith('/jwks')) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ keys: [activePublicJwk] }));
      return;
    }
    response.writeHead(404, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ error: 'not found' }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'stale-jwks-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'stale-jwks-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'stale-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks`,
      '--public-key-jwks-max-age-days',
      '1',
      '--actor',
      'security-admin'
    ]);
    const trustPath = join(root, '.harness', 'governance', 'anchor-providers.json');
    const trustBundle = JSON.parse(await readFile(trustPath, 'utf8'));
    const staleSource = {
      ...trustBundle.providers[0].keys[0].public_key_source,
      fetched_at: '2026-01-01T00:00:00.000Z',
      stale_after: '2026-01-02T00:00:00.000Z'
    };
    trustBundle.providers[0].keys[0].public_key_source = staleSource;
    trustBundle.providers[0].public_key_source = staleSource;
    await writeFile(trustPath, JSON.stringify(trustBundle, null, 2), 'utf8');

    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'stale-jwks-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));
    const finding = report.findings.find((item) => item.reason === 'jwks_cache_stale');

    assert.equal(auditReport.coverage.anchor_provider_remote_jwks_stale_key_count, 1);
    assert.equal(auditReport.coverage.status, 'warn');
    assert.equal(finding.subject, 'anchor_provider_key');
    assert.equal(finding.refs.provider_id, 'stale-jwks-provider');
    assert.equal(finding.refs.key_id, 'stale-key');
    assert.equal(finding.refs.endpoint_path, '/jwks');
    assert.equal(finding.refs.max_age_days, 1);

    activePublicJwk = refreshedPublicJwk;
    const refreshed = await runCli([
      'trust',
      'refresh-stale-jwks',
      '--root',
      root,
      '--provider-id',
      'stale-jwks-provider',
      '--key-id',
      'stale-key',
      '--actor',
      'security-admin'
    ]);
    const refreshedTrustBundleRaw = await readFile(trustPath, 'utf8');
    const refreshedTrustBundle = JSON.parse(refreshedTrustBundleRaw);
    const refreshedKey = refreshedTrustBundle.providers[0].keys[0];
    const refreshedAuditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'stale-jwks-audit']);
    const refreshedReport = JSON.parse(await readFile(refreshedAuditReport.report_path, 'utf8'));

    assert.equal(refreshed.stale_key_count, 1);
    assert.equal(refreshed.refreshed_count, 1);
    assert.equal(refreshed.failed_count, 0);
    assert.equal(JSON.parse(refreshedKey.public_key).x, refreshedPublicJwk.x);
    assert.equal(refreshedKey.public_key_source.endpoint_path, '/jwks');
    assert.match(refreshedKey.public_key_source.stale_after, /^20/);
    assert.equal(refreshedTrustBundleRaw.includes('secret-token'), false);
    assert.equal(refreshedAuditReport.coverage.anchor_provider_remote_jwks_stale_key_count, 0);
    assert.equal(refreshedAuditReport.coverage.anchor_provider_key_refresh_success_count, 2);
    assert.equal(refreshedReport.findings.some((item) => item.reason === 'jwks_cache_stale'), false);

    const legacySource = {
      ...refreshedKey.public_key_source,
      endpoint_path: null,
      fetched_at: '2026-01-01T00:00:00.000Z',
      stale_after: '2026-01-02T00:00:00.000Z'
    };
    refreshedTrustBundle.providers[0].keys[0].public_key_source = legacySource;
    refreshedTrustBundle.providers[0].public_key_source = legacySource;
    await writeFile(trustPath, JSON.stringify(refreshedTrustBundle, null, 2), 'utf8');
    const failedRefresh = await runCli([
      'trust',
      'refresh-stale-jwks',
      '--root',
      root,
      '--provider-id',
      'stale-jwks-provider',
      '--key-id',
      'stale-key',
      '--actor',
      'security-admin'
    ]);
    const plannedRecovery = await runCli([
      'trust',
      'recover-jwks-refresh',
      '--root',
      root,
      '--provider-id',
      'stale-jwks-provider',
      '--key-id',
      'stale-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks?token=secret-token`,
      '--actor',
      'security-admin'
    ]);
    const executedRecovery = await runCli([
      'trust',
      'recover-jwks-refresh',
      '--root',
      root,
      '--provider-id',
      'stale-jwks-provider',
      '--key-id',
      'stale-key',
      '--public-key-jwks-url',
      `http://127.0.0.1:${port}/jwks?token=secret-token`,
      '--execute',
      '--actor',
      'security-admin'
    ]);
    const recoveredTrustBundleRaw = await readFile(trustPath, 'utf8');
    const recoveryLedgerRaw = await readFile(join(root, '.harness', 'governance', 'anchor-provider-key-refresh-recoveries.jsonl'), 'utf8');
    const failedAuditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'stale-jwks-audit']);

    assert.equal(failedRefresh.stale_key_count, 1);
    assert.equal(failedRefresh.refreshed_count, 0);
    assert.equal(failedRefresh.failed_count, 1);
    assert.equal(failedRefresh.failures[0].reason, 'jwks_refresh_url_unavailable');
    assert.equal(plannedRecovery.unresolved_failure_count, 1);
    assert.equal(plannedRecovery.executable_action_count, 1);
    assert.equal(plannedRecovery.actions[0].action, 'retry_with_explicit_endpoint');
    assert.equal(executedRecovery.status, 'recovery_execution_complete');
    assert.equal(executedRecovery.executed_action_count, 1);
    assert.equal(executedRecovery.failed_count, 0);
    assert.equal(recoveredTrustBundleRaw.includes('secret-token'), false);
    assert.equal(recoveryLedgerRaw.includes('secret-token'), false);
    assert.equal(failedAuditReport.coverage.anchor_provider_key_refresh_failed_count, 1);
    assert.equal(failedAuditReport.coverage.anchor_provider_key_refresh_recovery_planned_count, 2);
    assert.equal(failedAuditReport.coverage.anchor_provider_key_refresh_recovery_executed_count, 1);
  } finally {
    await closeHttp(remote);
  }
});

test('package registry audit keeps historical ed25519 keys during provider rotation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-ed25519-rotation-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-ed25519-rotation',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);
  await runCli([
    'package',
    'install',
    '--root',
    root,
    '--package-id',
    'registry-ed25519-rotation',
    '--version',
    'latest',
    '--request',
    'install rotation audited package'
  ]);
  const oldPair = generateKeyPairSync('ed25519');
  const newPair = generateKeyPairSync('ed25519');
  const oldPublicKeyPem = oldPair.publicKey.export({ type: 'spki', format: 'pem' });
  const newPublicKeyPem = newPair.publicKey.export({ type: 'spki', format: 'pem' });
  const requests = [];
  let port = null;
  let activeKey = {
    keyId: 'rotation-old-key',
    privateKey: oldPair.privateKey
  };
  const remote = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
    }
    const payload = JSON.parse(body);
    requests.push(payload);
    const responseBody = {
      receipt_id: `rotation-registry-${requests.length}`,
      anchor_hash: payload.anchor_hash,
      log_index: requests.length - 1,
      committed_at: `2026-06-14T12:3${requests.length}:00.000Z`
    };
    const receiptBody = {
      schema_version: 1,
      provider_kind: 'remote_append_only_http',
      endpoint_origin: `http://127.0.0.1:${port}`,
      endpoint_hash: sha256Hex({
        protocol: 'http:',
        host: `127.0.0.1:${port}`,
        pathname: '/anchors'
      }),
      http_status: 200,
      receipt_id: responseBody.receipt_id,
      log_index: responseBody.log_index,
      anchor_id: payload.anchor_id,
      anchor_hash: payload.anchor_hash,
      committed_at: responseBody.committed_at,
      published_at: payload.published_at,
      response_hash: sha256Hex(responseBody)
    };
    const receiptHash = sha256Hex(receiptBody);
    const signatureValue = signPayload(null, Buffer.from(receiptHash, 'utf8'), activeKey.privateKey).toString('base64');
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({
      ...responseBody,
      receipt_hash: receiptHash,
      signature: {
        status: 'signed',
        algorithm: 'ed25519-remote-receipt',
        signer: 'rotation-provider',
        key_id: activeKey.keyId,
        payload_hash: receiptHash,
        signature_value: signatureValue,
        signed_at: responseBody.committed_at
      }
    }));
  });
  await listenHttp(remote);
  try {
    port = remote.address().port;
    await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'rotation-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'rotation-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'rotation-old-key',
      '--public-key',
      oldPublicKeyPem,
      '--actor',
      'security-admin'
    ]);
    const oldAnchor = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    activeKey = {
      keyId: 'rotation-new-key',
      privateKey: newPair.privateKey
    };
    const rotated = await runCli([
      'trust',
      'provider-add',
      '--root',
      root,
      '--provider-id',
      'rotation-provider',
      '--endpoint-origin',
      `http://127.0.0.1:${port}`,
      '--signer',
      'rotation-provider',
      '--algorithm',
      'ed25519-remote-receipt',
      '--key-id',
      'rotation-new-key',
      '--public-key',
      newPublicKeyPem,
      '--actor',
      'security-admin'
    ]);
    const newAnchor = await runCli([
      'package',
      'audit-anchor',
      '--root',
      root,
      '--provider',
      'remote_append_only_http',
      '--provider-url',
      `http://127.0.0.1:${port}/anchors`,
      '--subject',
      'organization.registry',
      '--actor',
      'release-bot'
    ]);
    const trustBundle = JSON.parse(await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8'));
    const auditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'rotation-audit']);
    const report = JSON.parse(await readFile(auditReport.report_path, 'utf8'));
    const oldReceipt = report.registry.anchors.find((anchor) => anchor.remote_receipt?.receipt_id === 'rotation-registry-1');
    const newReceipt = report.registry.anchors.find((anchor) => anchor.remote_receipt?.receipt_id === 'rotation-registry-2');

    assert.equal(rotated.key_id, 'rotation-new-key');
    assert.equal(rotated.key_count, 2);
    assert.equal(trustBundle.providers[0].key_id, 'rotation-new-key');
    assert.equal(trustBundle.providers[0].keys.length, 2);
    assert.equal(oldAnchor.remote_receipt.signature.key_id, 'rotation-old-key');
    assert.equal(newAnchor.remote_receipt.signature.key_id, 'rotation-new-key');
    assert.equal(auditReport.coverage.registry_anchor_receipt_verified_count, 2);
    assert.equal(auditReport.coverage.registry_anchor_receipt_cryptographic_count, 2);
    assert.equal(auditReport.coverage.registry_anchor_receipt_trusted_count, 2);
    assert.equal(oldReceipt.remote_receipt.signature_verification_status, 'verified');
    assert.equal(oldReceipt.remote_receipt.provider_trust.key_id, 'rotation-old-key');
    assert.equal(newReceipt.remote_receipt.signature_verification_status, 'verified');
    assert.equal(newReceipt.remote_receipt.provider_trust.key_id, 'rotation-new-key');

    const revoked = await runCli([
      'trust',
      'key-status',
      '--root',
      root,
      '--provider-id',
      'rotation-provider',
      '--key-id',
      'rotation-old-key',
      '--status',
      'revoked',
      '--reason',
      'old signing key retired after rotation',
      '--actor',
      'security-admin'
    ]);
    const revokedTrustBundle = JSON.parse(await readFile(join(root, '.harness', 'governance', 'anchor-providers.json'), 'utf8'));
    const revokedOldKey = revokedTrustBundle.providers[0].keys.find((key) => key.key_id === 'rotation-old-key');
    const revokedAuditReport = await runCli(['audit', 'report', '--root', root, '--actor', 'rotation-audit']);
    const revokedReport = JSON.parse(await readFile(revokedAuditReport.report_path, 'utf8'));
    const revokedOldReceipt = revokedReport.registry.anchors.find((anchor) => anchor.remote_receipt?.receipt_id === 'rotation-registry-1');
    const trustedNewReceipt = revokedReport.registry.anchors.find((anchor) => anchor.remote_receipt?.receipt_id === 'rotation-registry-2');

    assert.equal(revoked.key_status, 'revoked');
    assert.equal(revoked.active_key_id, 'rotation-new-key');
    assert.match(revoked.status_event_hash, /^[a-f0-9]{64}$/);
    assert.equal(revokedOldKey.status, 'revoked');
    assert.equal(revokedOldKey.status_reason, 'old signing key retired after rotation');
    assert.equal(revokedAuditReport.coverage.anchor_provider_key_status_change_count, 1);
    assert.equal(revokedAuditReport.coverage.anchor_provider_key_status_revoked_count, 1);
    assert.equal(revokedReport.anchor_provider_key_statuses.event_log.status, 'valid');
    assert.equal(revokedReport.anchor_provider_key_statuses.status_change_count, 1);
    assert.equal(revokedReport.anchor_provider_key_statuses.changes[0].provider_id, 'rotation-provider');
    assert.equal(revokedReport.anchor_provider_key_statuses.changes[0].key_id, 'rotation-old-key');
    assert.equal(revokedReport.anchor_provider_key_statuses.changes[0].status, 'revoked');
    assert.equal(revokedReport.anchor_provider_key_statuses.changes[0].previous_status, 'trusted');
    assert.equal(revokedReport.anchor_provider_key_statuses.changes[0].active_key_id, 'rotation-new-key');
    assert.equal(revokedAuditReport.coverage.registry_anchor_receipt_verified_count, 2);
    assert.equal(revokedAuditReport.coverage.registry_anchor_receipt_cryptographic_count, 2);
    assert.equal(revokedAuditReport.coverage.registry_anchor_receipt_trusted_count, 1);
    assert.equal(revokedAuditReport.coverage.registry_anchor_receipt_untrusted_count, 1);
    assert.equal(revokedOldReceipt.remote_receipt.signature_verification_status, 'verified');
    assert.equal(revokedOldReceipt.remote_receipt.provider_trust.status, 'untrusted');
    assert.equal(revokedOldReceipt.remote_receipt.provider_trust.reason, 'key_status_revoked');
    assert.equal(trustedNewReceipt.remote_receipt.provider_trust.status, 'trusted');
    assert.equal(
      revokedReport.findings.some((finding) => finding.reason === 'registry_anchor_provider_untrusted'),
      true
    );
  } finally {
    await closeHttp(remote);
  }
});

test('package install rejects dependencies denied by graph policy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-graph-policy-deny-'));
  const base = await compilePackage({
    root,
    spec: {
      package_id: 'base-rules',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', base.packageLockPath, '--channel', 'latest']);
  const app = await compilePackage({
    root,
    spec: {
      package_id: 'app-flow',
      version: '1.0.0',
      dependencies: [{ package_id: 'base-rules', version: 'latest' }],
      policy: {
        rules: [],
        dependency_graph: {
          denied_packages: ['base-rules']
        }
      },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', app.packageLockPath, '--channel', 'latest']);

  await assert.rejects(
    () =>
      runCli([
        'package',
        'install',
        '--root',
        root,
        '--package-id',
        'app-flow',
        '--version',
        'latest'
      ]),
    /Package dependency graph policy denied package: base-rules/
  );
});

test('package install rejects dependency graphs deeper than policy allows', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-graph-policy-depth-'));
  const base = await compilePackage({
    root,
    spec: {
      package_id: 'base-rules',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', base.packageLockPath, '--channel', 'latest']);
  const middle = await compilePackage({
    root,
    spec: {
      package_id: 'middle-rules',
      version: '1.0.0',
      dependencies: [{ package_id: 'base-rules', version: 'latest' }],
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', middle.packageLockPath, '--channel', 'latest']);
  const app = await compilePackage({
    root,
    spec: {
      package_id: 'app-flow',
      version: '1.0.0',
      dependencies: [{ package_id: 'middle-rules', version: 'latest' }],
      policy: {
        rules: [],
        dependency_graph: {
          max_depth: 1
        }
      },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', app.packageLockPath, '--channel', 'latest']);

  await assert.rejects(
    () =>
      runCli([
        'package',
        'install',
        '--root',
        root,
        '--package-id',
        'app-flow',
        '--version',
        'latest'
      ]),
    /Package dependency graph policy max depth exceeded: base-rules@1.0.0 depth 2 > 1/
  );
});

test('package install rejects deprecated and incompatible package versions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-package-registry-install-reject-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'registry-install',
      version: '1.0.0',
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  await runCli(['package', 'publish', '--root', root, '--package-lock', compiled.packageLockPath, '--channel', 'latest']);

  await assert.rejects(
    () =>
      runCli([
        'package',
        'install',
        '--root',
        root,
        '--package-id',
        'registry-install',
        '--version',
        'latest',
        '--runtime-schema-version',
        '2'
      ]),
    /Package compatibility check failed/
  );

  await runCli([
    'package',
    'deprecate',
    '--root',
    root,
    '--package-id',
    'registry-install',
    '--version',
    '1.0.0',
    '--reason',
    'retired'
  ]);
  await assert.rejects(
    () =>
      runCli([
        'package',
        'install',
        '--root',
        root,
        '--package-id',
        'registry-install',
        '--version',
        'latest'
      ]),
    /Package version is deprecated/
  );
});

function listenHttp(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function closeHttp(server) {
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
