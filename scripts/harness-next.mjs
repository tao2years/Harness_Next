#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initWorkspace,
  compilePackage,
  listTemplates,
  createTemplate,
  publishTemplate,
  resolveTemplate,
  deprecateTemplate,
  rollbackTemplate,
  promoteTemplate,
  instantiateTemplate,
  publishPackage,
  resolvePackage,
  listPackages,
  deprecatePackage,
  rollbackPackage,
  promotePackage,
  pinPackage,
  unpinPackage,
  checkPackageCompatibility,
  upsertAnchorProviderTrust,
  upsertProviderJwksPinPolicy,
  updateAnchorProviderKeyStatus,
  refreshStaleAnchorProviderJwks,
  planAnchorProviderKeyRefreshRecovery,
  installPackage,
  anchorRegistryAuditLog,
  anchorGovernanceAuditReport,
  verifyRemoteAnchorReceipt,
  generateGovernanceAuditReport,
  createInstance,
  createInstanceWizard,
  startLifecycleRun,
  recoverLifecycleRun,
  startRun,
  statusRun,
  validateRunById,
  recoverRun,
  executeRecovery,
  executeCurrentStage,
  resumeCurrentStageExecution,
  executeRunAutoDriver,
  resumeRunAutoDriver,
  renewRunAutoDriverLease,
  enqueueRunAutoDriver,
  enqueueTaskExecution,
  runAutoDriverWorker,
  runTaskWorker,
  recordAutoDriverWorkerHeartbeat,
  recordTaskWorkerHeartbeat,
  renewTaskLease,
  runAutoDriverScheduler,
  runTaskScheduler,
  runTaskSchedulerDaemon,
  runAutoDriverSchedulerDaemon,
  distillContext,
  governPromotedContext,
  unloadContext,
  promoteContext,
  validateContextDrift,
  recordApprovalDecision,
  recordAdapterInvocation,
  recordCommandEvidence,
  recordFileArtifactEvidence,
  advanceRun,
  listEvidence,
  attachTraceRef,
  importTraceFile,
  pullTraceProvider
} from '../src/runtime/kernel.mjs';

export function parseCliArgs(argv) {
  let [command, ...rest] = argv;
  const parsed = {
    command,
    root: process.cwd()
  };
  let args = rest;
  if (command === 'run' && ['start', 'status', 'validate', 'recover', 'advance', 'execute-stage', 'resume-stage', 'auto-driver', 'resume-auto-driver', 'queue-auto-driver', 'auto-driver-worker', 'auto-driver-heartbeat', 'auto-driver-scheduler', 'auto-driver-daemon', 'renew-auto-driver-lease', 'queue-task', 'task-worker', 'task-heartbeat', 'task-scheduler', 'task-scheduler-daemon', 'renew-task-lease'].includes(args[0])) {
    parsed.subcommand = args[0];
    args = args.slice(1);
    if (parsed.subcommand !== 'start') {
      command = parsed.subcommand;
      parsed.command = command;
    }
  } else if (['adapter', 'evidence', 'instance', 'trace', 'approval', 'package', 'context', 'audit', 'trust', 'template', 'lifecycle'].includes(command)) {
    parsed.subcommand = args[0];
    args = args.slice(1);
  }
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--root') {
      parsed.root = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--request') {
      parsed.request = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--request-file') {
      parsed.requestFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--run-id') {
      parsed.runId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--execution-id') {
      parsed.executionId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--lease-id') {
      parsed.leaseId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--job-id') {
      parsed.jobId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--stage-id') {
      parsed.stageId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--task-id') {
      parsed.taskId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--mode') {
      parsed.mode = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--lifecycle-id') {
      parsed.lifecycleId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--report-id') {
      parsed.reportId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--anchor-id') {
      parsed.anchorId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--anchor-kind') {
      parsed.anchorKind = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--adapter-id') {
      parsed.adapterId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--operation') {
      parsed.operation = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--capability') {
      parsed.capability = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--status') {
      parsed.status = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--output-json') {
      parsed.outputJson = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--input-json') {
      parsed.inputJson = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--error-json') {
      parsed.errorJson = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--subject') {
      parsed.subject = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--target-path') {
      parsed.targetPath = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--secret-profile-id') {
      parsed.secretProfileId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--exit-code') {
      parsed.exitCode = parseExitCode(requireOptionValue(args, index, token));
      index += 1;
    } else if (token === '--stdout') {
      parsed.stdout = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--stdout-file') {
      parsed.stdoutFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--stderr') {
      parsed.stderr = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--stderr-file') {
      parsed.stderrFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--path') {
      parsed.path = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--package-lock') {
      parsed.packageLockPath = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--package-id') {
      parsed.packageId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--template-id') {
      parsed.templateId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--template-version') {
      parsed.templateVersion = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--change-id') {
      parsed.changeId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--name') {
      parsed.name = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--description') {
      parsed.description = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--category') {
      parsed.category = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--tag') {
      parsed.tags ??= [];
      parsed.tags.push(requireOptionValue(args, index, token));
      index += 1;
    } else if (token === '--title') {
      parsed.title = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--intent') {
      parsed.intent = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--version') {
      parsed.version = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--environment') {
      parsed.environment = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--channel') {
      parsed.channel = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--from-channel') {
      parsed.fromChannel = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--to-channel') {
      parsed.toChannel = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--source') {
      parsed.source = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--scope') {
      parsed.scope = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--runtime-schema-version') {
      parsed.runtimeSchemaVersion = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--allow-deprecated') {
      parsed.allowDeprecated = true;
    } else if (token === '--publish') {
      parsed.publish = true;
    } else if (token === '--no-publish') {
      parsed.publish = false;
    } else if (token === '--no-retry-stale') {
      parsed.retryStale = false;
    } else if (token === '--instance-lock') {
      parsed.instanceLockPath = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--instance-config-json') {
      parsed.instanceConfigJson = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--instance-config-file') {
      parsed.instanceConfigFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--parameter-json') {
      parsed.parameterJson = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--parameter-file') {
      parsed.parameterFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--parameter-schema-file') {
      parsed.parameterSchemaFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--parameter-defaults-json') {
      parsed.parameterDefaultsJson = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--spec-file') {
      parsed.specFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--uri') {
      parsed.uri = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--provider') {
      parsed.provider = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--provider-url') {
      parsed.providerUrl = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--provider-id') {
      parsed.providerId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--endpoint-origin') {
      parsed.endpointOrigin = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--signer') {
      parsed.signer = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--algorithm') {
      parsed.algorithm = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--key-id') {
      parsed.keyId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--public-key') {
      parsed.publicKey = requireOptionValue(args, index, token, { allowLeadingDash: true });
      index += 1;
    } else if (token === '--public-key-jwk') {
      parsed.publicKey = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--public-key-jwks') {
      parsed.publicKey = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--public-key-jwks-url') {
      parsed.publicKeyJwksUrl = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--x509-chain-file') {
      parsed.x509ChainFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--x509-root-ca-file') {
      parsed.x509RootCaFile = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--x509-trust-anchor-sha256') {
      parsed.x509TrustAnchorSha256 = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--x509-certificate-host') {
      parsed.x509CertificateHost = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--public-key-pin-sha256') {
      parsed.publicKeyPinHash = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--public-key-jwks-max-age-days') {
      parsed.publicKeyJwksMaxAgeDays = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--valid-from') {
      parsed.validFrom = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--valid-until') {
      parsed.validUntil = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--from') {
      parsed.from = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--db-path') {
      parsed.dbPath = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--base-url') {
      parsed.baseUrl = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--session-id') {
      parsed.sessionId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--trace-id') {
      parsed.traceId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--limit') {
      parsed.limit = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--max-runs') {
      parsed.maxRuns = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--max-jobs-per-run') {
      parsed.maxJobsPerRun = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--stale-job-ms') {
      parsed.staleJobMs = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--retry-limit') {
      parsed.retryLimit = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--max-ticks') {
      parsed.maxTicks = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--interval-ms') {
      parsed.intervalMs = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--lock-ttl-ms') {
      parsed.lockTtlMs = parsePositiveInteger(requireOptionValue(args, index, token), token);
      index += 1;
    } else if (token === '--approval-id') {
      parsed.approvalId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--decision') {
      parsed.decision = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--reviewer') {
      parsed.reviewer = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--approver') {
      parsed.approver = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--actor') {
      parsed.actor = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--reason') {
      parsed.reason = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--label') {
      parsed.label = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--context-id') {
      parsed.contextId = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--summary') {
      parsed.summary = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--target') {
      parsed.target = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--target-kind') {
      parsed.targetKind = requireOptionValue(args, index, token);
      index += 1;
    } else if (token === '--execute') {
      parsed.execute = true;
    } else if (token === '--execute-adapter') {
      parsed.executeAdapter = true;
    } else if (token === '--no-advance') {
      parsed.autoAdvance = false;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return parsed;
}

export async function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  const command = args.command;
  if (command === 'init') {
    return initWorkspace({ root: args.root });
  }
  if (command === 'compile') {
    const spec = args.specFile
      ? JSON.parse(stripByteOrderMark(await readFile(args.specFile, 'utf8')))
      : undefined;
    return compilePackage({ root: args.root, spec });
  }
  if (command === 'instance' && args.subcommand === 'create') {
    const compiled = args.packageLockPath
      ? { packageLockPath: args.packageLockPath }
      : await compilePackage({ root: args.root });
    return createInstance({
      root: args.root,
      packageLockPath: compiled.packageLockPath,
      request: args.request ?? 'Harness instance',
      instanceConfig: await readInstanceConfig(args)
    });
  }
  if (command === 'instance' && args.subcommand === 'wizard') {
    return createInstanceWizard({
      root: args.root,
      changeId: args.changeId ?? null,
      packageLockPath: args.packageLockPath ?? null,
      request: args.request ?? null,
      environment: args.environment ?? 'local',
      actor: args.actor ?? 'cli',
      approver: args.approver ?? 'human',
      instanceConfig: await readInstanceConfig(args)
    });
  }
  if (command === 'lifecycle' && args.subcommand === 'start') {
    const spec = args.packageLockPath
      ? null
      : args.specFile
        ? JSON.parse(stripByteOrderMark(await readFile(args.specFile, 'utf8')))
        : undefined;
    return startLifecycleRun({
      root: args.root,
      spec,
      packageLockPath: args.packageLockPath ?? null,
      publish: args.publish ?? true,
      channel: args.channel ?? 'latest',
      source: args.source ?? 'cli_lifecycle',
      request: args.request ?? 'Harness lifecycle run',
      runId: args.runId ?? null,
      lifecycleId: args.lifecycleId ?? null,
      environment: args.environment ?? 'local',
      actor: args.actor ?? 'cli',
      approver: args.approver ?? 'human',
      instanceConfig: await readInstanceConfig(args)
    });
  }
  if (command === 'lifecycle' && args.subcommand === 'recover') {
    return recoverLifecycleRun({
      root: args.root,
      lifecycleId: args.lifecycleId ?? 'latest',
      actor: args.actor ?? 'cli',
      execute: args.execute ?? false,
      retryStale: args.retryStale ?? true
    });
  }
  if (command === 'package' && args.subcommand === 'publish') {
    return publishPackage({
      root: args.root,
      packageLockPath: args.packageLockPath,
      channel: args.channel ?? 'latest',
      source: args.source ?? 'manual'
    });
  }
  if (command === 'package' && args.subcommand === 'resolve') {
    return resolvePackage({
      root: args.root,
      packageId: args.packageId,
      version: args.version ?? 'latest',
      scope: args.scope ?? null,
      allowDeprecated: args.allowDeprecated ?? false
    });
  }
  if (command === 'package' && args.subcommand === 'list') {
    return listPackages({ root: args.root });
  }
  if (command === 'template' && args.subcommand === 'list') {
    return listTemplates({ root: args.root });
  }
  if (command === 'template' && args.subcommand === 'create') {
    return createTemplate({
      root: args.root,
      templateId: args.templateId,
      name: args.name,
      description: args.description ?? '',
      category: args.category ?? 'custom',
      tags: args.tags ?? [],
      templateVersion: args.templateVersion ?? '1.0.0',
      parameterSchema: await readOptionalJsonFile(args.parameterSchemaFile),
      parameterDefaults: args.parameterDefaultsJson ? JSON.parse(args.parameterDefaultsJson) : {},
      spec: args.specFile ? JSON.parse(stripByteOrderMark(await readFile(args.specFile, 'utf8'))) : undefined,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'template' && args.subcommand === 'publish') {
    return publishTemplate({
      root: args.root,
      templateId: args.templateId,
      channel: args.channel ?? 'latest',
      source: args.source ?? 'cli',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'template' && args.subcommand === 'resolve') {
    return resolveTemplate({
      root: args.root,
      templateId: args.templateId,
      version: args.templateVersion ?? args.version ?? 'latest',
      allowDeprecated: args.allowDeprecated ?? false
    });
  }
  if (command === 'template' && args.subcommand === 'deprecate') {
    return deprecateTemplate({
      root: args.root,
      templateId: args.templateId,
      version: args.templateVersion ?? args.version,
      reason: args.reason ?? '',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'template' && args.subcommand === 'rollback') {
    return rollbackTemplate({
      root: args.root,
      templateId: args.templateId,
      version: args.templateVersion ?? args.version,
      channel: args.channel ?? 'latest',
      reason: args.reason ?? '',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'template' && args.subcommand === 'promote') {
    return promoteTemplate({
      root: args.root,
      templateId: args.templateId,
      version: args.templateVersion ?? args.version,
      fromChannel: args.fromChannel ?? null,
      toChannel: args.toChannel ?? 'stable',
      reason: args.reason ?? '',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'template' && args.subcommand === 'instantiate') {
    return instantiateTemplate({
      root: args.root,
      templateId: args.templateId,
      templateVersion: args.templateVersion ?? null,
      changeId: args.changeId,
      packageId: args.packageId ?? null,
      version: args.version ?? '1.0.0',
      title: args.title ?? null,
      intent: args.intent ?? null,
      parameters: await readTemplateParameters(args),
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'package' && args.subcommand === 'deprecate') {
    return deprecatePackage({
      root: args.root,
      packageId: args.packageId,
      version: args.version,
      reason: args.reason ?? ''
    });
  }
  if (command === 'package' && args.subcommand === 'rollback') {
    return rollbackPackage({
      root: args.root,
      packageId: args.packageId,
      version: args.version,
      channel: args.channel ?? 'latest',
      reason: args.reason ?? ''
    });
  }
  if (command === 'package' && args.subcommand === 'promote') {
    return promotePackage({
      root: args.root,
      packageId: args.packageId,
      version: args.version,
      fromChannel: args.fromChannel ?? null,
      toChannel: args.toChannel ?? 'stable',
      reason: args.reason ?? ''
    });
  }
  if (command === 'package' && args.subcommand === 'audit-anchor') {
    return anchorRegistryAuditLog({
      root: args.root,
      provider: args.provider ?? 'local_file',
      providerUrl: args.providerUrl ?? null,
      subject: args.subject ?? 'registry.events',
      actor: args.actor ?? 'system'
    });
  }
  if (command === 'package' && args.subcommand === 'pin') {
    return pinPackage({
      root: args.root,
      packageId: args.packageId,
      version: args.version,
      scope: args.scope ?? 'project',
      reason: args.reason ?? ''
    });
  }
  if (command === 'package' && args.subcommand === 'unpin') {
    return unpinPackage({
      root: args.root,
      packageId: args.packageId,
      scope: args.scope ?? 'project'
    });
  }
  if (command === 'package' && args.subcommand === 'check-compatibility') {
    return checkPackageCompatibility({
      root: args.root,
      packageId: args.packageId,
      version: args.version ?? 'latest',
      runtimeSchemaVersion: args.runtimeSchemaVersion ?? 1,
      scope: args.scope ?? null,
      allowDeprecated: args.allowDeprecated ?? false
    });
  }
  if (command === 'trust' && args.subcommand === 'provider-add') {
    return upsertAnchorProviderTrust({
      root: args.root,
      providerId: args.providerId,
      endpointOrigin: args.endpointOrigin,
      signer: args.signer,
      algorithm: args.algorithm ?? 'sha256-remote-receipt',
      status: args.status ?? 'trusted',
      keyId: args.keyId ?? null,
      publicKey: args.publicKey ?? null,
      publicKeyJwksUrl: args.publicKeyJwksUrl ?? null,
      certificateChain: args.x509ChainFile ? await readFile(args.x509ChainFile, 'utf8') : null,
      trustedRootCertificate: args.x509RootCaFile ? await readFile(args.x509RootCaFile, 'utf8') : null,
      trustedRootSha256: args.x509TrustAnchorSha256 ?? null,
      certificateHost: args.x509CertificateHost ?? null,
      publicKeyPinHash: args.publicKeyPinHash ?? null,
      publicKeyJwksMaxAgeDays: args.publicKeyJwksMaxAgeDays ?? 30,
      validFrom: args.validFrom ?? null,
      validUntil: args.validUntil ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'trust' && args.subcommand === 'pin-policy') {
    return upsertProviderJwksPinPolicy({
      root: args.root,
      providerId: args.providerId,
      keyId: args.keyId,
      endpointOrigin: args.endpointOrigin ?? null,
      publicKeyPinHash: args.publicKeyPinHash,
      status: args.status ?? 'active',
      reason: args.reason ?? '',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'trust' && args.subcommand === 'key-status') {
    return updateAnchorProviderKeyStatus({
      root: args.root,
      providerId: args.providerId,
      keyId: args.keyId,
      status: args.status,
      reason: args.reason ?? '',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'trust' && args.subcommand === 'refresh-stale-jwks') {
    return refreshStaleAnchorProviderJwks({
      root: args.root,
      providerId: args.providerId ?? null,
      keyId: args.keyId ?? null,
      publicKeyJwksUrl: args.publicKeyJwksUrl ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'trust' && args.subcommand === 'recover-jwks-refresh') {
    return planAnchorProviderKeyRefreshRecovery({
      root: args.root,
      providerId: args.providerId ?? null,
      keyId: args.keyId ?? null,
      publicKeyJwksUrl: args.publicKeyJwksUrl ?? null,
      execute: args.execute ?? false,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'package' && args.subcommand === 'install') {
    return installPackage({
      root: args.root,
      packageId: args.packageId,
      version: args.version ?? 'latest',
      scope: args.scope ?? null,
      runtimeSchemaVersion: args.runtimeSchemaVersion ?? 1,
      request: args.request ?? 'Harness instance',
      instanceConfig: await readInstanceConfig(args)
    });
  }
  if (command === 'run') {
    const request = args.requestFile
      ? await readFile(args.requestFile, 'utf8')
      : args.request ?? 'Harness run';
    return startRun({
      root: args.root,
      request: request.trim(),
      runId: args.runId,
      packageLockPath: args.packageLockPath,
      instanceLockPath: args.instanceLockPath
    });
  }
  if (command === 'status') {
    return statusRun({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'validate') {
    return validateRunById({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'recover') {
    if (args.execute) {
      return executeRecovery({ root: args.root, runId: args.runId ?? 'latest' });
    }
    return recoverRun({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'advance') {
    return advanceRun({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'execute-stage') {
    return executeCurrentStage({
      root: args.root,
      runId: args.runId ?? 'latest',
      inputs: args.inputJson ? JSON.parse(args.inputJson) : {},
      autoAdvance: args.autoAdvance ?? true,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'resume-stage') {
    return resumeCurrentStageExecution({
      root: args.root,
      runId: args.runId ?? 'latest',
      executionId: args.executionId ?? 'latest',
      inputs: args.inputJson ? JSON.parse(args.inputJson) : {},
      autoAdvance: args.autoAdvance ?? true,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'auto-driver') {
    return executeRunAutoDriver({
      root: args.root,
      runId: args.runId ?? 'latest',
      actor: args.actor ?? 'cli',
      maxStages: args.limit ?? null
    });
  }
  if (command === 'resume-auto-driver') {
    return resumeRunAutoDriver({
      root: args.root,
      runId: args.runId ?? 'latest',
      actor: args.actor ?? 'cli',
      maxStages: args.limit ?? null
    });
  }
  if (command === 'queue-auto-driver') {
    return enqueueRunAutoDriver({
      root: args.root,
      runId: args.runId ?? 'latest',
      mode: args.mode ?? 'auto-driver',
      actor: args.actor ?? 'cli',
      maxStages: args.limit ?? null
    });
  }
  if (command === 'auto-driver-worker') {
    return runAutoDriverWorker({
      root: args.root,
      runId: args.runId ?? 'latest',
      actor: args.actor ?? 'cli-worker',
      maxJobs: args.limit ?? 1
    });
  }
  if (command === 'auto-driver-heartbeat') {
    return recordAutoDriverWorkerHeartbeat({
      root: args.root,
      runId: args.runId ?? 'latest',
      jobId: args.jobId ?? 'latest',
      actor: args.actor ?? 'cli-worker'
    });
  }
  if (command === 'auto-driver-scheduler') {
    return runAutoDriverScheduler({
      root: args.root,
      actor: args.actor ?? 'cli-scheduler',
      maxRuns: args.maxRuns ?? args.limit ?? 10,
      maxJobsPerRun: args.maxJobsPerRun ?? 1,
      staleJobMs: args.staleJobMs ?? 300000,
      retryLimit: args.retryLimit ?? 2
    });
  }
  if (command === 'auto-driver-daemon') {
    return runAutoDriverSchedulerDaemon({
      root: args.root,
      actor: args.actor ?? 'cli-daemon',
      intervalMs: args.intervalMs,
      maxTicks: args.maxTicks,
      lockTtlMs: args.lockTtlMs,
      maxRuns: args.maxRuns ?? args.limit,
      maxJobsPerRun: args.maxJobsPerRun,
      staleJobMs: args.staleJobMs,
      retryLimit: args.retryLimit
    });
  }
  if (command === 'renew-auto-driver-lease') {
    return renewRunAutoDriverLease({
      root: args.root,
      runId: args.runId ?? 'latest',
      leaseId: args.leaseId ?? 'latest',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'queue-task') {
    return enqueueTaskExecution({
      root: args.root,
      runId: args.runId ?? 'latest',
      stageId: args.stageId ?? null,
      taskId: args.taskId ?? null,
      mode: args.mode ?? 'execute-task',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'task-worker') {
    return runTaskWorker({
      root: args.root,
      runId: args.runId ?? 'latest',
      actor: args.actor ?? 'cli-task-worker',
      maxJobs: args.limit ?? 1
    });
  }
  if (command === 'task-heartbeat') {
    return recordTaskWorkerHeartbeat({
      root: args.root,
      runId: args.runId ?? 'latest',
      jobId: args.jobId ?? 'latest',
      actor: args.actor ?? 'cli-task-worker'
    });
  }
  if (command === 'task-scheduler') {
    return runTaskScheduler({
      root: args.root,
      actor: args.actor ?? 'cli-task-scheduler',
      maxRuns: args.maxRuns ?? args.limit ?? 10,
      maxJobsPerRun: args.maxJobsPerRun ?? 1,
      staleJobMs: args.staleJobMs ?? 300000,
      retryLimit: args.retryLimit ?? 2
    });
  }
  if (command === 'task-scheduler-daemon') {
    return runTaskSchedulerDaemon({
      root: args.root,
      actor: args.actor ?? 'cli-task-daemon',
      intervalMs: args.intervalMs,
      maxTicks: args.maxTicks,
      lockTtlMs: args.lockTtlMs,
      maxRuns: args.maxRuns ?? args.limit,
      maxJobsPerRun: args.maxJobsPerRun,
      staleJobMs: args.staleJobMs,
      retryLimit: args.retryLimit
    });
  }
  if (command === 'renew-task-lease') {
    return renewTaskLease({
      root: args.root,
      runId: args.runId ?? 'latest',
      leaseId: args.leaseId ?? 'latest',
      actor: args.actor ?? 'cli-task-worker'
    });
  }
  if (command === 'context' && args.subcommand === 'distill') {
    return distillContext({
      root: args.root,
      runId: args.runId ?? 'latest',
      contextId: args.contextId,
      summary: args.summary ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'context' && args.subcommand === 'unload') {
    return unloadContext({
      root: args.root,
      runId: args.runId ?? 'latest',
      contextId: args.contextId,
      reason: args.reason ?? '',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'context' && args.subcommand === 'promote') {
    return promoteContext({
      root: args.root,
      runId: args.runId ?? 'latest',
      contextId: args.contextId,
      target: args.target ?? null,
      summary: args.summary ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'context' && args.subcommand === 'validate-drift') {
    return validateContextDrift({
      root: args.root,
      runId: args.runId ?? 'latest',
      contextId: args.contextId ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'context' && args.subcommand === 'govern') {
    return governPromotedContext({
      root: args.root,
      runId: args.runId ?? 'latest',
      contextId: args.contextId,
      decision: args.decision ?? 'approve',
      reviewer: args.reviewer ?? args.approver ?? 'reviewer',
      reason: args.reason ?? '',
      targetKind: args.targetKind ?? 'preference',
      target: args.target ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'audit' && args.subcommand === 'report') {
    return generateGovernanceAuditReport({
      root: args.root,
      runId: args.runId ?? null,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'audit' && args.subcommand === 'anchor-report') {
    return anchorGovernanceAuditReport({
      root: args.root,
      reportId: args.reportId ?? 'latest',
      provider: args.provider ?? 'local_append_only',
      providerUrl: args.providerUrl ?? null,
      subject: args.subject ?? 'governance.audit_report',
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'audit' && args.subcommand === 'verify-receipt') {
    return verifyRemoteAnchorReceipt({
      root: args.root,
      anchorKind: args.anchorKind ?? 'registry_audit_log',
      anchorId: args.anchorId ?? 'latest',
      providerUrl: args.providerUrl,
      actor: args.actor ?? 'cli'
    });
  }
  if (command === 'evidence' && args.subcommand === 'command-result') {
    const stdout = args.stdoutFile
      ? await readFile(args.stdoutFile, 'utf8')
      : args.stdout ?? '';
    const stderr = args.stderrFile
      ? await readFile(args.stderrFile, 'utf8')
      : args.stderr ?? '';
    return recordCommandEvidence({
      root: args.root,
      runId: args.runId ?? 'latest',
      subject: args.subject,
      exitCode: args.exitCode,
      stdout,
      stderr,
      targetPath: args.targetPath ?? null,
      secretProfileId: args.secretProfileId ?? null
    });
  }
  if (command === 'evidence' && args.subcommand === 'file-artifact') {
    return recordFileArtifactEvidence({
      root: args.root,
      runId: args.runId ?? 'latest',
      subject: args.subject,
      path: args.path
    });
  }
  if (command === 'adapter' && args.subcommand === 'invoke') {
    return recordAdapterInvocation({
      root: args.root,
      runId: args.runId ?? 'latest',
      adapterId: args.adapterId,
      operation: args.operation,
      capability: args.capability,
      subject: args.subject,
      status: args.status,
      output: args.outputJson ? JSON.parse(args.outputJson) : {},
      error: args.errorJson ? JSON.parse(args.errorJson) : null,
      executeAdapter: args.executeAdapter ?? false,
      input: args.inputJson ? JSON.parse(args.inputJson) : {},
      targetPath: args.targetPath ?? null,
      secretProfileId: args.secretProfileId ?? null
    });
  }
  if (command === 'approval' && args.subcommand === 'decide') {
    return recordApprovalDecision({
      root: args.root,
      runId: args.runId ?? 'latest',
      approvalId: args.approvalId,
      decision: args.decision,
      approver: args.approver ?? 'human',
      reason: args.reason ?? ''
    });
  }
  if (command === 'evidence' && args.subcommand === 'list') {
    return listEvidence({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'trace' && args.subcommand === 'attach') {
    return attachTraceRef({
      root: args.root,
      runId: args.runId ?? 'latest',
      uri: args.uri,
      provider: args.provider ?? 'manual',
      label: args.label ?? 'trace'
    });
  }
  if (command === 'trace' && args.subcommand === 'import') {
    return importTraceFile({
      root: args.root,
      runId: args.runId ?? 'latest',
      path: args.path,
      provider: args.provider ?? 'ccrt',
      label: args.label ?? 'trace import'
    });
  }
  if (command === 'trace' && args.subcommand === 'pull') {
    return pullTraceProvider({
      root: args.root,
      runId: args.runId ?? 'latest',
      provider: args.provider ?? 'ccrt',
      from: args.from,
      dbPath: args.dbPath ?? null,
      baseUrl: args.baseUrl ?? null,
      sessionId: args.sessionId ?? null,
      traceId: args.traceId ?? null,
      limit: args.limit ?? 200,
      label: args.label ?? 'trace pull'
    });
  }
  throw new Error(`Unsupported harness command: ${command}`);
}

function requireOptionValue(args, index, token, { allowLeadingDash = false } = {}) {
  const value = args[index + 1];
  if (value === undefined || value === '' || (!allowLeadingDash && value.startsWith('--'))) {
    throw new Error(`Missing value for ${token}`);
  }
  return value;
}

function parseExitCode(value) {
  const exitCode = Number(value);
  if (!Number.isInteger(exitCode) || exitCode < 0) {
    throw new Error(`Invalid --exit-code: ${value}`);
  }
  return exitCode;
}

function parsePositiveInteger(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return parsed;
}

async function readInstanceConfig(args) {
  if (args.instanceConfigJson && args.instanceConfigFile) {
    throw new Error('Use only one of --instance-config-json or --instance-config-file');
  }
  if (args.instanceConfigJson) {
    return JSON.parse(args.instanceConfigJson);
  }
  if (args.instanceConfigFile) {
    return JSON.parse(stripByteOrderMark(await readFile(args.instanceConfigFile, 'utf8')));
  }
  return null;
}

async function readTemplateParameters(args) {
  if (args.parameterJson && args.parameterFile) {
    throw new Error('Use only one of --parameter-json or --parameter-file');
  }
  if (args.parameterJson) {
    return JSON.parse(args.parameterJson);
  }
  if (args.parameterFile) {
    return JSON.parse(stripByteOrderMark(await readFile(args.parameterFile, 'utf8')));
  }
  return {};
}

async function readOptionalJsonFile(path) {
  if (!path) {
    return null;
  }
  return JSON.parse(stripByteOrderMark(await readFile(path, 'utf8')));
}

function stripByteOrderMark(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function isMainModule(metaUrl, argvPath) {
  if (!argvPath) {
    return false;
  }
  return resolve(fileURLToPath(metaUrl)) === resolve(argvPath);
}

if (isMainModule(import.meta.url, process.argv[1])) {
  runCli()
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    })
    .catch((error) => {
      process.stderr.write(`${error.stack ?? error.message}\n`);
      process.exitCode = 1;
    });
}
