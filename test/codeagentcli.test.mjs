import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  normalizeHostEvent,
  resolvePluginRoot
} from '../src/adapter/codeagentcli.mjs';
import { isMainModule, parseCliArgs } from '../scripts/harness-next.mjs';
import { parseDogfoodArgs, runCodeAgentCliExecuteDogfood } from '../scripts/dogfood-codeagentcli-execute.mjs';
import { runHookBridge } from '../scripts/hook-bridge.mjs';
import {
  compilePackage,
  createInstance,
  initWorkspace,
  listEvidence,
  startRun,
  statusRun
} from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';

function substituteCodeAgentPluginRoots(command, { codeagentRoot, claudeRoot }) {
  let substituted = command;
  if (codeagentRoot !== undefined) {
    substituted = substituted.replace(/\$\{CODEAGENT3_PLUGIN_ROOT\}/g, () => codeagentRoot);
  }
  if (claudeRoot !== undefined) {
    substituted = substituted.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, () => claudeRoot);
  }
  return substituted;
}

function extractBangCommand(markdown) {
  const line = markdown
    .split(/\r?\n/)
    .find((candidate) => candidate.trimStart().startsWith('! '));
  if (!line) {
    throw new Error('Bang command is missing');
  }
  return line.trimStart().slice(2);
}

function gitBashExecutable() {
  for (const candidate of [
    'D:\\git\\Git\\bin\\bash.exe',
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'bash'
  ]) {
    if (candidate === 'bash' || existsSync(candidate)) {
      return candidate;
    }
  }
  return 'bash';
}

test('normalizeHostEvent maps CodeAgentCLI hook names to Harness events', () => {
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'SessionStart', source: 'startup' }).type,
    'host.session_started'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'UserPromptSubmit', prompt: 'refactor' }).type,
    'host.prompt_submitted'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }).type,
    'action.requested'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }).type,
    'tool.completed'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash' }).type,
    'tool.failed'
  );
  assert.equal(normalizeHostEvent({ hook_event_name: 'Stop' }).type, 'host.session_stopped');
});

test('normalizeHostEvent rejects unknown host hook names', () => {
  assert.throws(
    () => normalizeHostEvent({ hook_event_name: 'before_stage' }),
    /Unsupported CodeAgentCLI hook/
  );
});

test('resolvePluginRoot prefers CODEAGENT3_PLUGIN_ROOT and falls back to CLAUDE_PLUGIN_ROOT', () => {
  assert.equal(
    resolvePluginRoot({
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin/cac',
      CLAUDE_PLUGIN_ROOT: 'D:/plugin/claude'
    }),
    'D:/plugin/cac'
  );
  assert.equal(
    resolvePluginRoot({
      CLAUDE_PLUGIN_ROOT: 'D:/plugin/claude'
    }),
    'D:/plugin/claude'
  );
});

test('parseCliArgs dispatches supported harness commands', () => {
  assert.deepEqual(parseCliArgs(['init', '--root', 'D:/repo']), {
    command: 'init',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['run', '--root', 'D:/repo', '--request', 'refactor']), {
    command: 'run',
    root: 'D:/repo',
    request: 'refactor'
  });
  assert.deepEqual(parseCliArgs(['validate', '--root', 'D:/repo', '--run-id', 'run-1']), {
    command: 'validate',
    root: 'D:/repo',
    runId: 'run-1'
  });
  assert.deepEqual(parseCliArgs(['run', 'start', '--root', 'D:/repo']), {
    command: 'run',
    subcommand: 'start',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['run', 'status', '--root', 'D:/repo']), {
    command: 'status',
    subcommand: 'status',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'execute-stage',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--input-json',
    '{"ci.run_check":{"command":"node"}}',
    '--actor',
    'codeagentcli',
    '--no-advance'
  ]), {
    command: 'execute-stage',
    subcommand: 'execute-stage',
    root: 'D:/repo',
    runId: 'run-1',
    inputJson: '{"ci.run_check":{"command":"node"}}',
    actor: 'codeagentcli',
    autoAdvance: false
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'resume-stage',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--execution-id',
    'stage-exec-1',
    '--input-json',
    '{"default":{"command":"node"}}',
    '--actor',
    'codeagentcli'
  ]), {
    command: 'resume-stage',
    subcommand: 'resume-stage',
    root: 'D:/repo',
    runId: 'run-1',
    executionId: 'stage-exec-1',
    inputJson: '{"default":{"command":"node"}}',
    actor: 'codeagentcli'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'auto-driver',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--limit',
    '2',
    '--actor',
    'codeagentcli'
  ]), {
    command: 'auto-driver',
    subcommand: 'auto-driver',
    root: 'D:/repo',
    runId: 'run-1',
    limit: 2,
    actor: 'codeagentcli'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'resume-auto-driver',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--actor',
    'codeagentcli'
  ]), {
    command: 'resume-auto-driver',
    subcommand: 'resume-auto-driver',
    root: 'D:/repo',
    runId: 'run-1',
    actor: 'codeagentcli'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'queue-auto-driver',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--mode',
    'resume-auto-driver',
    '--actor',
    'scheduler'
  ]), {
    command: 'queue-auto-driver',
    subcommand: 'queue-auto-driver',
    root: 'D:/repo',
    runId: 'run-1',
    mode: 'resume-auto-driver',
    actor: 'scheduler'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'auto-driver-worker',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--limit',
    '3',
    '--actor',
    'worker'
  ]), {
    command: 'auto-driver-worker',
    subcommand: 'auto-driver-worker',
    root: 'D:/repo',
    runId: 'run-1',
    limit: 3,
    actor: 'worker'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'renew-auto-driver-lease',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--lease-id',
    'adl-1',
    '--actor',
    'worker'
  ]), {
    command: 'renew-auto-driver-lease',
    subcommand: 'renew-auto-driver-lease',
    root: 'D:/repo',
    runId: 'run-1',
    leaseId: 'adl-1',
    actor: 'worker'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'auto-driver-heartbeat',
    '--root',
    'D:/repo',
    '--run-id',
    'run-1',
    '--job-id',
    'adj-1',
    '--actor',
    'worker'
  ]), {
    command: 'auto-driver-heartbeat',
    subcommand: 'auto-driver-heartbeat',
    root: 'D:/repo',
    runId: 'run-1',
    jobId: 'adj-1',
    actor: 'worker'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'auto-driver-scheduler',
    '--root',
    'D:/repo',
    '--max-runs',
    '5',
    '--max-jobs-per-run',
    '2',
    '--stale-job-ms',
    '1000',
    '--retry-limit',
    '3',
    '--actor',
    'scheduler'
  ]), {
    command: 'auto-driver-scheduler',
    subcommand: 'auto-driver-scheduler',
    root: 'D:/repo',
    maxRuns: 5,
    maxJobsPerRun: 2,
    staleJobMs: 1000,
    retryLimit: 3,
    actor: 'scheduler'
  });
  assert.deepEqual(parseCliArgs([
    'run',
    'auto-driver-daemon',
    '--root',
    'D:/repo',
    '--max-ticks',
    '2',
    '--interval-ms',
    '100',
    '--lock-ttl-ms',
    '60000',
    '--max-runs',
    '5',
    '--max-jobs-per-run',
    '2',
    '--stale-job-ms',
    '1000',
    '--retry-limit',
    '3',
    '--actor',
    'daemon'
  ]), {
    command: 'auto-driver-daemon',
    subcommand: 'auto-driver-daemon',
    root: 'D:/repo',
    maxTicks: 2,
    intervalMs: 100,
    lockTtlMs: 60000,
    maxRuns: 5,
    maxJobsPerRun: 2,
    staleJobMs: 1000,
    retryLimit: 3,
    actor: 'daemon'
  });
  assert.deepEqual(parseCliArgs(['compile', '--root', 'D:/repo']), {
    command: 'compile',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['evidence', 'list', '--root', 'D:/repo']), {
    command: 'evidence',
    subcommand: 'list',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs([
    'package',
    'publish',
    '--root',
    'D:/repo',
    '--package-lock',
    'D:/repo/.harness/packages/pkg/1.0.0/package.lock.json',
    '--channel',
    'latest',
    '--source',
    'workbench'
  ]), {
    command: 'package',
    subcommand: 'publish',
    root: 'D:/repo',
    packageLockPath: 'D:/repo/.harness/packages/pkg/1.0.0/package.lock.json',
    channel: 'latest',
    source: 'workbench'
  });
  assert.deepEqual(parseCliArgs([
    'lifecycle',
    'start',
    '--root',
    'D:/repo',
    '--lifecycle-id',
    'lc-ship',
    '--run-id',
    'run-ship',
    '--spec-file',
    'D:/repo/harness-package.json',
    '--channel',
    'latest',
    '--source',
    'codeagentcli',
    '--request',
    'ship full lifecycle',
    '--actor',
    'architect',
    '--no-publish'
  ]), {
    command: 'lifecycle',
    subcommand: 'start',
    root: 'D:/repo',
    lifecycleId: 'lc-ship',
    runId: 'run-ship',
    specFile: 'D:/repo/harness-package.json',
    channel: 'latest',
    source: 'codeagentcli',
    request: 'ship full lifecycle',
    actor: 'architect',
    publish: false
  });
  assert.deepEqual(parseCliArgs([
    'lifecycle',
    'recover',
    '--root',
    'D:/repo',
    '--lifecycle-id',
    'lc-ship',
    '--execute',
    '--no-retry-stale',
    '--actor',
    'operator'
  ]), {
    command: 'lifecycle',
    subcommand: 'recover',
    root: 'D:/repo',
    lifecycleId: 'lc-ship',
    execute: true,
    retryStale: false,
    actor: 'operator'
  });
  assert.deepEqual(parseCliArgs([
    'package',
    'pin',
    '--root',
    'D:/repo',
    '--package-id',
    'pkg',
    '--version',
    '1.0.0',
    '--scope',
    'project',
    '--reason',
    'freeze delivery'
  ]), {
    command: 'package',
    subcommand: 'pin',
    root: 'D:/repo',
    packageId: 'pkg',
    version: '1.0.0',
    scope: 'project',
    reason: 'freeze delivery'
  });
  assert.deepEqual(parseCliArgs([
    'package',
    'check-compatibility',
    '--root',
    'D:/repo',
    '--package-id',
    'pkg',
    '--runtime-schema-version',
    '1',
    '--allow-deprecated'
  ]), {
    command: 'package',
    subcommand: 'check-compatibility',
    root: 'D:/repo',
    packageId: 'pkg',
    runtimeSchemaVersion: 1,
    allowDeprecated: true
  });
  assert.deepEqual(parseCliArgs([
    'package',
    'install',
    '--root',
    'D:/repo',
    '--package-id',
    'pkg',
    '--version',
    'latest',
    '--scope',
    'project',
    '--runtime-schema-version',
    '1',
    '--request',
    'ship it'
  ]), {
    command: 'package',
    subcommand: 'install',
    root: 'D:/repo',
    packageId: 'pkg',
    version: 'latest',
    scope: 'project',
    runtimeSchemaVersion: 1,
    request: 'ship it'
  });
  assert.deepEqual(parseCliArgs([
    'template',
    'publish',
    '--root',
    'D:/repo',
    '--template-id',
    'custom-template',
    '--channel',
    'stable',
    '--source',
    'workbench'
  ]), {
    command: 'template',
    subcommand: 'publish',
    root: 'D:/repo',
    templateId: 'custom-template',
    channel: 'stable',
    source: 'workbench'
  });
  assert.deepEqual(parseCliArgs([
    'template',
    'resolve',
    '--root',
    'D:/repo',
    '--template-id',
    'custom-template',
    '--template-version',
    'latest'
  ]), {
    command: 'template',
    subcommand: 'resolve',
    root: 'D:/repo',
    templateId: 'custom-template',
    templateVersion: 'latest'
  });
  assert.deepEqual(parseCliArgs([
    'template',
    'promote',
    '--root',
    'D:/repo',
    '--template-id',
    'custom-template',
    '--template-version',
    '1.2.0',
    '--from-channel',
    'candidate',
    '--to-channel',
    'stable',
    '--reason',
    'validated'
  ]), {
    command: 'template',
    subcommand: 'promote',
    root: 'D:/repo',
    templateId: 'custom-template',
    templateVersion: '1.2.0',
    fromChannel: 'candidate',
    toChannel: 'stable',
    reason: 'validated'
  });
  assert.deepEqual(parseCliArgs([
    'template',
    'rollback',
    '--root',
    'D:/repo',
    '--template-id',
    'custom-template',
    '--version',
    '1.1.0',
    '--channel',
    'stable',
    '--reason',
    'restore'
  ]), {
    command: 'template',
    subcommand: 'rollback',
    root: 'D:/repo',
    templateId: 'custom-template',
    version: '1.1.0',
    channel: 'stable',
    reason: 'restore'
  });
  assert.deepEqual(parseCliArgs([
    'template',
    'deprecate',
    '--root',
    'D:/repo',
    '--template-id',
    'custom-template',
    '--template-version',
    '1.0.0',
    '--reason',
    'unsafe defaults',
    '--allow-deprecated'
  ]), {
    command: 'template',
    subcommand: 'deprecate',
    root: 'D:/repo',
    templateId: 'custom-template',
    templateVersion: '1.0.0',
    reason: 'unsafe defaults',
    allowDeprecated: true
  });
  assert.deepEqual(parseCliArgs([
    'template',
    'instantiate',
    '--root',
    'D:/repo',
    '--template-id',
    'frontend-feature-delivery',
    '--template-version',
    '1.0.0',
    '--change-id',
    'us-001-template-flow',
    '--package-id',
    'template-feature-flow',
    '--version',
    '1.0.0',
    '--title',
    'Template flow',
    '--intent',
    'instantiate template',
    '--parameter-json',
    '{"test_command":"pnpm test"}'
  ]), {
    command: 'template',
    subcommand: 'instantiate',
    root: 'D:/repo',
    templateId: 'frontend-feature-delivery',
    templateVersion: '1.0.0',
    changeId: 'us-001-template-flow',
    packageId: 'template-feature-flow',
    version: '1.0.0',
    title: 'Template flow',
    intent: 'instantiate template',
    parameterJson: '{"test_command":"pnpm test"}'
  });
  assert.deepEqual(parseCliArgs([
    'instance',
    'wizard',
    '--root',
    'D:/repo',
    '--change-id',
    'us-001-template-flow',
    '--request',
    'create instance',
    '--environment',
    'dev',
    '--actor',
    'architect',
    '--approver',
    'lead'
  ]), {
    command: 'instance',
    subcommand: 'wizard',
    root: 'D:/repo',
    changeId: 'us-001-template-flow',
    request: 'create instance',
    environment: 'dev',
    actor: 'architect',
    approver: 'lead'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'provider-add',
    '--root',
    'D:/repo',
    '--provider-id',
    'anchor-provider',
    '--endpoint-origin',
    'https://anchor.example.test/v1/anchors',
    '--signer',
    'remote-anchor-provider',
    '--algorithm',
    'sha256-remote-receipt',
    '--key-id',
    'key-1',
    '--public-key',
    'public-key-material',
    '--actor',
    'security-admin'
  ]), {
    command: 'trust',
    subcommand: 'provider-add',
    root: 'D:/repo',
    providerId: 'anchor-provider',
    endpointOrigin: 'https://anchor.example.test/v1/anchors',
    signer: 'remote-anchor-provider',
    algorithm: 'sha256-remote-receipt',
    keyId: 'key-1',
    publicKey: 'public-key-material',
    actor: 'security-admin'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'provider-add',
    '--root',
    'D:/repo',
    '--provider-id',
    'ed25519-provider',
    '--endpoint-origin',
    'https://anchor.example.test/v1/anchors',
    '--signer',
    'ed25519-provider',
    '--algorithm',
    'ed25519-remote-receipt',
    '--public-key',
    '-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----'
  ]), {
    command: 'trust',
    subcommand: 'provider-add',
    root: 'D:/repo',
    providerId: 'ed25519-provider',
    endpointOrigin: 'https://anchor.example.test/v1/anchors',
    signer: 'ed25519-provider',
    algorithm: 'ed25519-remote-receipt',
    publicKey: '-----BEGIN PUBLIC KEY-----\\nabc\\n-----END PUBLIC KEY-----'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'provider-add',
    '--root',
    'D:/repo',
    '--provider-id',
    'x509-provider',
    '--endpoint-origin',
    'https://anchor.example.test/v1/anchors',
    '--signer',
    'x509-provider',
    '--algorithm',
    'ed25519-remote-receipt',
    '--key-id',
    'x509-key-1',
    '--x509-chain-file',
    'D:/certs/leaf-chain.pem',
    '--x509-root-ca-file',
    'D:/certs/root.pem',
    '--x509-trust-anchor-sha256',
    'a'.repeat(64),
    '--x509-certificate-host',
    'anchor.example.test'
  ]), {
    command: 'trust',
    subcommand: 'provider-add',
    root: 'D:/repo',
    providerId: 'x509-provider',
    endpointOrigin: 'https://anchor.example.test/v1/anchors',
    signer: 'x509-provider',
    algorithm: 'ed25519-remote-receipt',
    keyId: 'x509-key-1',
    x509ChainFile: 'D:/certs/leaf-chain.pem',
    x509RootCaFile: 'D:/certs/root.pem',
    x509TrustAnchorSha256: 'a'.repeat(64),
    x509CertificateHost: 'anchor.example.test'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'key-status',
    '--root',
    'D:/repo',
    '--provider-id',
    'ed25519-provider',
    '--key-id',
    'rotation-old-key',
    '--status',
    'revoked',
    '--reason',
    'compromised key retired',
    '--actor',
    'security-admin'
  ]), {
    command: 'trust',
    subcommand: 'key-status',
    root: 'D:/repo',
    providerId: 'ed25519-provider',
    keyId: 'rotation-old-key',
    status: 'revoked',
    reason: 'compromised key retired',
    actor: 'security-admin'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'refresh-stale-jwks',
    '--root',
    'D:/repo',
    '--provider-id',
    'jwks-provider',
    '--key-id',
    'remote-jwks-key',
    '--public-key-jwks-url',
    'https://keys.example.test/.well-known/jwks.json',
    '--actor',
    'security-admin'
  ]), {
    command: 'trust',
    subcommand: 'refresh-stale-jwks',
    root: 'D:/repo',
    providerId: 'jwks-provider',
    keyId: 'remote-jwks-key',
    publicKeyJwksUrl: 'https://keys.example.test/.well-known/jwks.json',
    actor: 'security-admin'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'recover-jwks-refresh',
    '--root',
    'D:/repo',
    '--provider-id',
    'jwks-provider',
    '--key-id',
    'remote-jwks-key',
    '--public-key-jwks-url',
    'https://keys.example.test/.well-known/jwks.json?token=secret',
    '--execute',
    '--actor',
    'security-admin'
  ]), {
    command: 'trust',
    subcommand: 'recover-jwks-refresh',
    root: 'D:/repo',
    providerId: 'jwks-provider',
    keyId: 'remote-jwks-key',
    publicKeyJwksUrl: 'https://keys.example.test/.well-known/jwks.json?token=secret',
    execute: true,
    actor: 'security-admin'
  });
  assert.deepEqual(parseCliArgs([
    'audit',
    'verify-receipt',
    '--root',
    'D:/repo',
    '--anchor-kind',
    'registry_audit_log',
    '--anchor-id',
    'latest',
    '--provider-url',
    'https://log.example.test/receipts?token=secret',
    '--actor',
    'auditor'
  ]), {
    command: 'audit',
    subcommand: 'verify-receipt',
    root: 'D:/repo',
    anchorKind: 'registry_audit_log',
    anchorId: 'latest',
    providerUrl: 'https://log.example.test/receipts?token=secret',
    actor: 'auditor'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'provider-add',
    '--root',
    'D:/repo',
    '--provider-id',
    'jwk-provider',
    '--endpoint-origin',
    'https://anchor.example.test/v1/anchors',
    '--signer',
    'jwk-provider',
    '--algorithm',
    'ed25519-remote-receipt',
    '--key-id',
    'jwk-key-1',
    '--public-key-jwk',
    '{"kty":"OKP","crv":"Ed25519","x":"abc","kid":"jwk-key-1"}'
  ]), {
    command: 'trust',
    subcommand: 'provider-add',
    root: 'D:/repo',
    providerId: 'jwk-provider',
    endpointOrigin: 'https://anchor.example.test/v1/anchors',
    signer: 'jwk-provider',
    algorithm: 'ed25519-remote-receipt',
    keyId: 'jwk-key-1',
    publicKey: '{"kty":"OKP","crv":"Ed25519","x":"abc","kid":"jwk-key-1"}'
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'provider-add',
    '--root',
    'D:/repo',
    '--provider-id',
    'jwks-provider',
    '--endpoint-origin',
    'https://anchor.example.test/v1/anchors',
    '--signer',
    'jwks-provider',
    '--algorithm',
    'ed25519-remote-receipt',
    '--key-id',
    'remote-jwks-key',
    '--public-key-jwks-url',
    'https://keys.example.test/.well-known/jwks.json',
    '--public-key-pin-sha256',
    'expected-key-hash',
    '--public-key-jwks-max-age-days',
    '7'
  ]), {
    command: 'trust',
    subcommand: 'provider-add',
    root: 'D:/repo',
    providerId: 'jwks-provider',
    endpointOrigin: 'https://anchor.example.test/v1/anchors',
    signer: 'jwks-provider',
    algorithm: 'ed25519-remote-receipt',
    keyId: 'remote-jwks-key',
    publicKeyJwksUrl: 'https://keys.example.test/.well-known/jwks.json',
    publicKeyPinHash: 'expected-key-hash',
    publicKeyJwksMaxAgeDays: 7
  });
  assert.deepEqual(parseCliArgs([
    'trust',
    'pin-policy',
    '--root',
    'D:/repo',
    '--provider-id',
    'jwks-provider',
    '--key-id',
    'remote-jwks-key',
    '--endpoint-origin',
    'https://keys.example.test',
    '--public-key-pin-sha256',
    'expected-key-hash',
    '--status',
    'active',
    '--reason',
    'team security baseline',
    '--actor',
    'security-admin'
  ]), {
    command: 'trust',
    subcommand: 'pin-policy',
    root: 'D:/repo',
    providerId: 'jwks-provider',
    keyId: 'remote-jwks-key',
    endpointOrigin: 'https://keys.example.test',
    publicKeyPinHash: 'expected-key-hash',
    status: 'active',
    reason: 'team security baseline',
    actor: 'security-admin'
  });
  assert.deepEqual(parseCliArgs(['trace', 'attach', '--root', 'D:/repo', '--uri', 'ccrt://trace/1']), {
    command: 'trace',
    subcommand: 'attach',
    root: 'D:/repo',
    uri: 'ccrt://trace/1'
  });
  assert.deepEqual(parseCliArgs([
    'trace',
    'import',
    '--root',
    'D:/repo',
    '--run-id',
    'latest',
    '--provider',
    'ccrt',
    '--path',
    'D:/repo/ccrt.jsonl',
    '--label',
    'ccrt run'
  ]), {
    command: 'trace',
    subcommand: 'import',
    root: 'D:/repo',
    runId: 'latest',
    provider: 'ccrt',
    path: 'D:/repo/ccrt.jsonl',
    label: 'ccrt run'
  });
  assert.deepEqual(parseCliArgs([
    'evidence',
    'command-result',
    '--root',
    'D:/repo',
    '--run-id',
    'latest',
    '--subject',
    'npm test',
    '--exit-code',
    '0',
    '--stdout',
    'pass'
  ]), {
    command: 'evidence',
    subcommand: 'command-result',
    root: 'D:/repo',
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
});

test('parseDogfoodArgs dispatches codeagentcli execute smoke options', () => {
  const parsed = parseDogfoodArgs([
    '--root',
    'repo',
    '--plugin-dir',
    'plugin',
    '--command',
    'fake-codeagentcli',
    '--command-arg',
    'fake-host.mjs',
    '--run-id',
    'run-smoke',
    '--capture-hooks',
    '--write-inputs',
    '--write-report',
    '--report-path',
    'report.md',
    '--write-cloud-sync',
    '--cloud-sync-path',
    'cloud-sync.json',
    '--include-recovery-demo',
    '--execute-recovery-demo'
  ]);

  assert.equal(parsed.root, 'repo');
  assert.equal(parsed.pluginDir, 'plugin');
  assert.equal(parsed.command, 'fake-codeagentcli');
  assert.deepEqual(parsed.commandArgs, ['fake-host.mjs']);
  assert.equal(parsed.runId, 'run-smoke');
  assert.equal(parsed.captureHooks, true);
  assert.equal(parsed.writeInputs, true);
  assert.equal(parsed.writeReport, true);
  assert.equal(parsed.reportPath, 'report.md');
  assert.equal(parsed.writeCloudSync, true);
  assert.equal(parsed.cloudSyncPath, 'cloud-sync.json');
  assert.equal(parsed.includeRecoveryDemo, true);
  assert.equal(parsed.executeRecoveryDemo, true);
});

test('runCodeAgentCliExecuteDogfood records validated adapter evidence with isolated hooks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-codeagentcli-dogfood-smoke-'));
  const fakeHostPath = join(root, 'fake-codeagentcli-host.mjs');
  await writeFile(
    fakeHostPath,
    [
      'const args = process.argv.slice(2);',
      'console.log(JSON.stringify({',
      '  adapter: "fake-codeagentcli",',
      '  args,',
      '  hookBridgeDisabled: process.env.HARNESS_HOOK_BRIDGE_DISABLED ?? null',
      '}));'
    ].join('\n'),
    'utf8'
  );

  const result = await runCodeAgentCliExecuteDogfood({
    root,
    pluginDir: process.cwd(),
    command: process.execPath,
    commandArgs: [fakeHostPath],
    prompt: '/harness-next:harness run status --root . --run-id latest',
    outputFormat: 'json',
    runId: 'run-dogfood-smoke',
    packageId: 'dogfood-smoke',
    subject: 'codeagentcli external status',
    timeoutMs: 10000,
    captureHooks: false,
    writeInputs: true,
    writeReport: true,
    writeCloudSync: true,
    includeRecoveryDemo: true,
    executeRecoveryDemo: true
  });

  assert.equal(result.status, 'pass');
  assert.equal(result.invocation_status, 'valid');
  assert.equal(result.validation_status, 'pass');
  assert.equal(result.state.status, 'validated');
  assert.equal(result.hook_gateway_blocked_count, 0);
  assert.equal(result.normalized_result.kind, 'codeagentcli_execute');
  assert.equal(result.normalized_result.summary, 'codeagentcli success');
  assert.equal(result.normalized_result.metrics.exit_code, 0);
  assert.equal(result.recovery_demo.validation_status, 'fail');
  assert.equal(result.recovery_demo.failure_code, 'missing_required_evidence');
  assert.equal(result.recovery_demo.next_actions.includes('collect_required_evidence'), true);
  assert.equal(result.recovery_demo.execution_status, 'blocked');
  assert.match(await readFile(result.report_path, 'utf8'), /CodeAgentCLI Dogfood 验收报告/);
  const cloudSync = JSON.parse(await readFile(result.cloud_sync_path, 'utf8'));
  assert.equal(cloudSync.kind, 'harness_next.dogfood_cloud_sync');
  assert.equal(cloudSync.run.run_id, 'run-dogfood-smoke');
  assert.equal(cloudSync.validation.status, 'pass');
  assert.equal(cloudSync.recovery.failure_code, 'missing_required_evidence');
  assert.equal(existsSync(join(root, '.harness', 'dogfood', 'codeagentcli-execute', 'spec.json')), true);
});

test('parseCliArgs rejects missing values and invalid exit codes', () => {
  assert.throws(() => parseCliArgs(['run', '--root']), /Missing value for --root/);
  assert.throws(
    () => parseCliArgs(['evidence', 'command-result', '--exit-code', 'abc']),
    /Invalid --exit-code/
  );
});

test('isMainModule handles Windows file paths', () => {
  assert.equal(
    isMainModule('file:///D:/harness_repos/Harness_Next/scripts/harness-next.mjs', 'D:\\harness_repos\\Harness_Next\\scripts\\harness-next.mjs'),
    true
  );
});

test('plugin manifest, command file and hook file reference existing runtime scripts', async () => {
  assert.equal(existsSync('.cac-plugin/plugin.json'), true);
  assert.equal(existsSync('commands/harness.md'), true);
  assert.equal(existsSync('hooks/hooks.json'), true);
  assert.equal(existsSync('scripts/harness-next.mjs'), true);
  assert.equal(existsSync('scripts/hook-bridge.mjs'), true);

  const manifest = JSON.parse(await readFile('.cac-plugin/plugin.json', 'utf8'));
  const adapterManifest = JSON.parse(await readFile('adapters/codeagentcli.manifest.json', 'utf8'));
  const hooks = JSON.parse(await readFile('hooks/hooks.json', 'utf8'));
  const command = await readFile('commands/harness.md', 'utf8');
  assert.equal(manifest.name, 'harness-next');
  assert.equal(manifest.author.name, 'Harness_Next');
  assert.equal('capabilities' in manifest, false);
  assert.equal(adapterManifest.adapter_id, 'codeagentcli');
  assert.deepEqual(
    adapterManifest.capabilities.map((capability) => capability.operation),
    ['execute', 'agent_delegate', 'file_edit', 'mcp_call']
  );
  assert.match(command, /\$ARGUMENTS/);
  assert.match(command, /harness-next\.mjs/);
  assert.match(command, /run start/);
  assert.match(command, /trace attach/);
  assert.equal(typeof hooks.description, 'string');
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /hook-bridge\.mjs/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$\{CODEAGENT3_PLUGIN_ROOT\}/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$\{CLAUDE_PLUGIN_ROOT\}/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$env:CODEAGENT3_PLUGIN_ROOT/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$env:CLAUDE_PLUGIN_ROOT/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$env:HARNESS_ROOT/);
  assert.equal(hooks.hooks.PreToolUse[0].hooks[0].shell, 'powershell');
});

test('package scripts expose the codeagentcli dogfood smoke command', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));

  assert.equal(pkg.scripts['dogfood:codeagentcli'], 'node scripts/dogfood-codeagentcli-execute.mjs');
});

test('CodeAgentCLI accepts the plugin manifest schema', (t) => {
  const child = spawnSync('codeagentcli', ['plugin', 'validate', process.cwd()], {
    cwd: process.cwd(),
    encoding: 'utf8'
  });
  if (child.error?.code === 'ENOENT') {
    t.skip('codeagentcli executable is not available');
    return;
  }

  assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  assert.match(child.stdout, /Validation successful|validated successfully|valid/i);
});

async function assertSlashCommandCreatesRunWith(command, substitution) {
  const root = await mkdtemp(join(tmpdir(), 'harness-slash-command-'));
  const script = substituteCodeAgentPluginRoots(command, substitution)
    .replace(/\$ARGUMENTS/g, "run start --root . --request 'slash command substitution validation'");
  const child = spawnSync(gitBashExecutable(), ['-lc', script], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      CODEAGENT3_PLUGIN_ROOT: '',
      CLAUDE_PLUGIN_ROOT: ''
    }
  });

  if (child.error?.code === 'ENOENT') {
    return { skipped: true };
  }

  assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  assert.equal(existsSync(join(root, '.harness', 'latest-run.json')), true);
  return { skipped: false };
}

test('slash command shell entry works after current CodeAgentCLI substitutes CODEAGENT3 plugin root literal', async (t) => {
  const commandMarkdown = await readFile('commands/harness.md', 'utf8');
  const command = extractBangCommand(commandMarkdown);

  const result = await assertSlashCommandCreatesRunWith(command, {
    codeagentRoot: process.cwd().replace(/\\/g, '/')
  });
  if (result.skipped) {
    t.skip('bash executable is not available');
  }
});

test('slash command shell entry works after legacy CodeAgentCLI substitutes CLAUDE plugin root literal', async (t) => {
  const commandMarkdown = await readFile('commands/harness.md', 'utf8');
  const command = extractBangCommand(commandMarkdown);

  const result = await assertSlashCommandCreatesRunWith(command, {
    claudeRoot: process.cwd().replace(/\\/g, '/')
  });
  if (result.skipped) {
    t.skip('bash executable is not available');
  }
});

test('runHookBridge appends host event to latest Harness run when HARNESS_ROOT is set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-bridge-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook', request: 'hook bridge validation' });

  const result = await runHookBridge({
    stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const gatewayEvent = events.find((event) => event.type === 'hook.gateway.received');
  const hostEvent = events.find((event) => event.type === 'action.requested');
  const evidence = await listEvidence({ root, runId: 'run-hook' });
  const hookEvidence = evidence.find((record) => record.kind === 'hook_gateway');

  assert.equal(result.ok, true);
  assert.equal(result.appended, true);
  assert.equal(result.internal_slot, 'before_tool');
  assert.equal(gatewayEvent.result.internal_slot, 'before_tool');
  assert.equal(hostEvent.actor.actor_id, 'codeagentcli');
  assert.equal(hostEvent.result.policy_decision_id, events.find((event) => event.type === 'policy.evaluated').result.policy_decision_id);
  assert.equal(hookEvidence.subject, 'before_tool');
  assert.equal(hookEvidence.payload.correlation.correlation_id, hostEvent.result.correlation.correlation_id);
  assert.equal(existsSync(result.gateway_record_path), true);
});

test('runHookBridge can be disabled for nested runtime host executions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-disabled-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook-disabled', request: 'hook disabled validation' });

  const result = await runHookBridge({
    stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root,
      HARNESS_HOOK_BRIDGE_DISABLED: '1'
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.ok, true);
  assert.equal(result.appended, false);
  assert.equal(result.reason, 'hook_bridge_disabled');
  assert.equal(events.some((event) => event.type === 'hook.gateway.received'), false);
  assert.equal(events.some((event) => event.type === 'action.requested'), false);
});

test('runHookBridge refreshes state projection after appending host event', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-state-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook-state', request: 'hook state validation' });

  await runHookBridge({
    stdin: JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }),
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const state = JSON.parse(await readFile(join(run.runDir, 'state.json'), 'utf8'));

  assert.equal(state.event_count, events.length);
  assert.equal(state.last_event_hash, events.at(-1).event_hash);
});

test('runHookBridge accepts stdin JSON with a byte order mark', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-bom-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook-bom', request: 'hook bom validation' });

  const result = await runHookBridge({
    stdin: `\uFEFF${JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' })}`,
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.appended, true);
  assert.equal(result.internal_slot, 'before_tool');
  assert.equal(events.some((event) => event.type === 'hook.gateway.received'), true);
  assert.equal(events.some((event) => event.type === 'action.requested'), true);
});

test('runHookBridge routes denied tool hooks through Hook Gateway policy blocking', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-policy-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'hook-policy-flow',
      version: '1.0.0',
      policy: {
        rules: [
          {
            capability: 'bash_command',
            resource_scope: 'repo',
            effect: 'deny',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'hook policy validation'
  });
  const run = await startRun({
    root,
    runId: 'run-hook-policy',
    request: 'hook policy validation',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });

  const result = await runHookBridge({
    stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const state = await statusRun({ root, runId: 'run-hook-policy' });
  const evidence = await listEvidence({ root, runId: 'run-hook-policy' });
  const hookEvidence = evidence.find((record) => record.kind === 'hook_gateway');

  assert.equal(result.status, 'blocked');
  assert.equal(result.internal_slot, 'before_tool');
  assert.equal(events.some((event) => event.type === 'hook.gateway.blocked'), true);
  assert.equal(state.status, 'blocked');
  assert.equal(state.blocked_reason, 'hook_policy_denied');
  assert.equal(hookEvidence.payload.status, 'blocked');
  assert.equal(hookEvidence.payload.policy_effect, 'deny');
});

test('hook-bridge script entry appends host event when run by node on Windows paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-spawn-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook-spawn', request: 'hook spawn validation' });
  const scriptPath = join(process.cwd(), 'scripts', 'hook-bridge.mjs');

  const child = spawnSync(process.execPath, [scriptPath], {
    cwd: root,
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    encoding: 'utf8',
    env: {
      ...process.env,
      CODEAGENT3_PLUGIN_ROOT: process.cwd()
    }
  });
  assert.equal(child.status, 0, child.stderr);
  const output = JSON.parse(child.stdout);
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(output.ok, true);
  assert.equal(output.appended, true);
  assert.equal(output.internal_slot, 'before_tool');
  assert.equal(events.some((event) => event.type === 'hook.gateway.received'), true);
  assert.equal(events.some((event) => event.type === 'policy.evaluated'), true);
  assert.equal(events.some((event) => event.type === 'action.requested'), true);
});

async function assertHookCommandAppendsEvent(command) {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-substitution-'));
  await initWorkspace({ root });
  const run = await startRun({
    root,
    runId: 'run-hook-substitution',
    request: 'hook substitution validation'
  });
  const child = spawnSync('powershell', ['-NoProfile', '-Command', command], {
    cwd: root,
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    encoding: 'utf8',
    env: {
      ...process.env,
      CODEAGENT3_PLUGIN_ROOT: '',
      CLAUDE_PLUGIN_ROOT: ''
    }
  });
  assert.equal(child.status, 0, `${child.stdout}\n${child.stderr}`);
  const output = JSON.parse(child.stdout);
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(output.ok, true);
  assert.equal(output.appended, true);
  assert.equal(output.internal_slot, 'before_tool');
  assert.equal(events.some((event) => event.type === 'hook.gateway.received'), true);
  assert.equal(events.some((event) => event.type === 'policy.evaluated'), true);
  assert.equal(events.some((event) => event.type === 'action.requested'), true);
}

test('hook command works after current CodeAgentCLI substitutes CODEAGENT3 plugin root literal', async () => {
  const hooks = JSON.parse(await readFile('hooks/hooks.json', 'utf8'));
  const command = hooks.hooks.PreToolUse[0].hooks[0].command;
  const substituted = substituteCodeAgentPluginRoots(command, { codeagentRoot: process.cwd() });

  assert.notEqual(substituted, command);
  assert.doesNotMatch(substituted, /\$\{CODEAGENT3_PLUGIN_ROOT\}/);

  await assertHookCommandAppendsEvent(substituted);
});

test('hook command works after legacy CodeAgentCLI substitutes CLAUDE plugin root literal', async () => {
  const hooks = JSON.parse(await readFile('hooks/hooks.json', 'utf8'));
  const command = hooks.hooks.PreToolUse[0].hooks[0].command;
  const substituted = substituteCodeAgentPluginRoots(command, { claudeRoot: process.cwd() });

  assert.notEqual(substituted, command);
  assert.doesNotMatch(substituted, /\$\{CLAUDE_PLUGIN_ROOT\}/);

  await assertHookCommandAppendsEvent(substituted);
});
