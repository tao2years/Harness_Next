import { access, copyFile, readFile, readdir, stat, unlink } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { createPublicKey, timingSafeEqual, verify as verifySignature, X509Certificate } from 'node:crypto';
import { ensureDir, writeJsonFile, readJsonFile } from '../core/fs.mjs';
import { canonicalJson, sha256BytesHex, sha256Hex } from '../core/hash.mjs';
import { appendEvent, readEvents, validateEventChain } from './events.mjs';
import { projectRunState, stateHash } from './state.mjs';
import { createCheckpoint } from './checkpoint.mjs';
import { validateRun } from './validation.mjs';
import {
  createEvidenceRecord,
  evidenceSatisfiesRequirement,
  readEvidenceRecords,
  writeEvidenceRecord
} from './evidence.mjs';
import { createPolicyDecision } from './policy.mjs';
import { compileHarnessPackage, defaultSpec } from './assembler.mjs';
import { pullCcrtTraceRows } from './trace-provider.mjs';
import { loadAdapterRegistry } from './adapter-registry.mjs';
import { adapterOutputHash, normalizeAdapterResult } from './adapter-result.mjs';
import { executeAdapterOperation } from './adapter-executor.mjs';
import { buildCloudConfigCenter, loadCloudConfig } from './cloud-config.mjs';

export async function initWorkspace({ root }) {
  const harnessRoot = harnessPath(root);
  for (const dir of [
    'rules',
    'specs',
    'packages',
    'registry',
    'governance',
    'instances',
    'lifecycle',
    'scheduler',
    'runs',
    'evo',
    'changes',
    'templates',
    'legacy'
  ]) {
    await ensureDir(join(harnessRoot, dir));
  }
  await writeTextFileIfMissing(join(harnessRoot, 'index.md'), '# Harness Workspace\n');
  await writeJsonFileIfMissing(join(harnessRoot, 'harness.json'), {
    schema_version: 1,
    runtime: 'harness_next',
    authority: 'events.jsonl'
  });
  return { harnessRoot };
}

export async function compilePackage({ root, spec = defaultSpec() }) {
  await initWorkspace({ root });
  const adapterRegistry = await loadAdapterRegistry();
  const lock = compileHarnessPackage(spec, { adapterRegistry });
  const packageId = lock.package_id;
  const version = lock.version;
  const packageHash = lock.package_hash;
  const packageDir = join(harnessPath(root), 'packages', packageId, version);
  const packageLockPath = join(packageDir, 'package.lock.json');
  await writeJsonFile(packageLockPath, lock);
  return { packageId, version, packageHash, packageLockPath, lock };
}

export async function publishPackage({
  root,
  packageLockPath,
  channel = 'latest',
  source = 'manual'
}) {
  await initWorkspace({ root });
  if (typeof packageLockPath !== 'string' || packageLockPath.trim() === '') {
    throw new Error('Package lock path is required');
  }
  const packageLock = await readJsonFile(packageLockPath);
  assertPackageLockHash(packageLock);
  const packageId = safeIdSegment(packageLock.package_id, 'package id');
  const version = safeIdSegment(packageLock.version, 'package version');
  const channelId = safeIdSegment(channel, 'package channel');
  const packageDir = join(harnessPath(root), 'registry', 'packages', packageId);
  const versionsDir = join(packageDir, 'versions');
  const channelsDir = join(packageDir, 'channels');
  const locksDir = join(packageDir, 'locks');
  const registryPackageLockPath = join(locksDir, `${version}-${packageLock.package_hash}.package.lock.json`);
  const recordPath = join(versionsDir, `${version}.json`);
  const existing = await readJsonFile(recordPath, null);
  if (existing && existing.package_hash !== packageLock.package_hash) {
    throw new Error(
      `Package version is immutable: ${packageId}@${version} already has package_hash ${existing.package_hash}`
    );
  }
  const currentChannel = await readJsonFile(join(channelsDir, `${channelId}.json`), null);
  if (existing && currentChannel && currentChannel.version !== version) {
    throw new Error(
      `Use package rollback to move channel ${channelId} from ${currentChannel.version} to previously published version ${version}`
    );
  }
  if (!existing) {
    await writeJsonFile(registryPackageLockPath, packageLock);
  }
  const record =
    existing ?? {
      schema_version: 1,
      package_id: packageId,
      version,
      package_hash: packageLock.package_hash,
      spec_hash: packageLock.spec_hash,
      dependencies: packageLock.dependencies ?? [],
      policy_bundle: packageLock.policy_bundle ?? { rules: [] },
      status: 'published',
      published_at: new Date().toISOString(),
      package_lock_path: registryPackageLockPath,
      source: {
        kind: source,
        path: packageLockPath
      },
      compatibility: {
        schema_version: packageLock.schema_version
      },
      signature: {
        status: 'unsigned'
      }
    };
  const signedRecord = signRegistryRecord(record);
  await writeJsonFile(recordPath, signedRecord);
  const channelRecord = {
    schema_version: 1,
    package_id: packageId,
    channel: channelId,
    version,
    package_hash: packageLock.package_hash,
    package_lock_path: record.package_lock_path,
    updated_at: new Date().toISOString()
  };
  await writeJsonFile(join(channelsDir, `${channelId}.json`), channelRecord);
  return {
    status: 'published',
    package_id: packageId,
    version,
    package_hash: packageLock.package_hash,
    channel: channelId,
    registry_record_path: recordPath,
    package_lock_path: signedRecord.package_lock_path,
    source_package_lock_path: packageLockPath
  };
}

export async function resolvePackage({
  root,
  packageId,
  version = 'latest',
  scope = null,
  allowDeprecated = false
}) {
  await initWorkspace({ root });
  const safePackageId = safeIdSegment(packageId, 'package id');
  const requested = safeIdSegment(version, 'package version or channel');
  const scopeResolutionChain = scope ? normalizeScopeChain(scope, 'package pin scope') : [];
  const packageDir = join(harnessPath(root), 'registry', 'packages', safePackageId);
  let resolvedVersion = requested;
  let channel = null;
  let pin = null;
  let pinScope = null;
  if (scopeResolutionChain.length > 0 && requested === 'latest') {
    for (const candidateScope of scopeResolutionChain) {
      pin = await readJsonFile(packagePinPath(root, candidateScope, safePackageId), null);
      if (pin) {
        pinScope = candidateScope;
        resolvedVersion = pin.version;
        break;
      }
    }
  }
  if (!pin) {
    const channelRecord = await readJsonFile(join(packageDir, 'channels', `${requested}.json`), null);
    if (channelRecord) {
      channel = requested;
      resolvedVersion = channelRecord.version;
    }
  }
  const recordPath = join(packageDir, 'versions', `${resolvedVersion}.json`);
  const record = await readJsonFile(recordPath, null);
  if (!record) {
    throw new Error(`Package not found in registry: ${safePackageId}@${requested}`);
  }
  if (record.status === 'deprecated' && !allowDeprecated) {
    throw new Error(`Package version is deprecated: ${safePackageId}@${resolvedVersion}`);
  }
  await assertRegistryPackageLock(record);
  return {
    ...record,
    requested_version: requested,
    resolved_version: resolvedVersion,
    channel,
    pin_scope: pin ? pinScope : null,
    scope_resolution_chain: scopeResolutionChain,
    registry_record_path: recordPath
  };
}

export async function deprecatePackage({
  root,
  packageId,
  version,
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const recordInfo = await readPackageVersionRecord({ root, packageId, version });
  const deprecatedAt = new Date().toISOString();
  const record = {
    ...recordInfo.record,
    status: 'deprecated',
    deprecation: {
      reason,
      deprecated_by: actor,
      deprecated_at: recordInfo.record.deprecation?.deprecated_at ?? deprecatedAt
    }
  };
  const signedRecord = signRegistryRecord(record);
  await writeJsonFile(recordInfo.recordPath, signedRecord);
  return {
    status: 'deprecated',
    package_id: signedRecord.package_id,
    version: signedRecord.version,
    package_hash: signedRecord.package_hash,
    reason,
    registry_record_path: recordInfo.recordPath
  };
}

export async function rollbackPackage({
  root,
  packageId,
  version,
  channel = 'latest',
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const safePackageId = safeIdSegment(packageId, 'package id');
  const channelId = safeIdSegment(channel, 'package channel');
  const recordInfo = await readPackageVersionRecord({ root, packageId: safePackageId, version });
  if (recordInfo.record.status === 'deprecated') {
    throw new Error(`Cannot rollback channel to deprecated package version: ${safePackageId}@${recordInfo.version}`);
  }
  const channelPath = packageChannelPath(root, safePackageId, channelId);
  const currentChannel = await readJsonFile(channelPath, null);
  if (!currentChannel) {
    throw new Error(`Package channel not found: ${safePackageId}@${channelId}`);
  }
  const channelRecord = {
    schema_version: 1,
    package_id: safePackageId,
    channel: channelId,
    version: recordInfo.version,
    package_hash: recordInfo.record.package_hash,
    package_lock_path: recordInfo.record.package_lock_path,
    previous_version: currentChannel.version,
    rolled_back_from: currentChannel.version,
    rollback_reason: reason,
    updated_by: actor,
    updated_at: new Date().toISOString()
  };
  await writeJsonFile(channelPath, channelRecord);
  return {
    status: 'rolled_back',
    package_id: safePackageId,
    channel: channelId,
    version: recordInfo.version,
    previous_version: currentChannel.version,
    package_hash: recordInfo.record.package_hash,
    registry_record_path: recordInfo.recordPath
  };
}

export async function promotePackage({
  root,
  packageId,
  version,
  fromChannel = null,
  toChannel = 'stable',
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const safePackageId = safeIdSegment(packageId, 'package id');
  const targetChannel = safeIdSegment(toChannel, 'package channel');
  const recordInfo = await readPackageVersionRecord({ root, packageId: safePackageId, version });
  if (recordInfo.record.status === 'deprecated') {
    throw new Error(`Cannot promote deprecated package version: ${safePackageId}@${recordInfo.version}`);
  }
  const sourceChannel = fromChannel ? safeIdSegment(fromChannel, 'package channel') : null;
  if (sourceChannel) {
    const source = await readJsonFile(packageChannelPath(root, safePackageId, sourceChannel), null);
    if (!source || source.version !== recordInfo.version) {
      throw new Error(`Package source channel does not point to version: ${safePackageId}@${sourceChannel}`);
    }
  }
  const channelPath = packageChannelPath(root, safePackageId, targetChannel);
  const currentChannel = await readJsonFile(channelPath, null);
  const promotedAt = new Date().toISOString();
  const channelRecord = {
    schema_version: 1,
    package_id: safePackageId,
    channel: targetChannel,
    version: recordInfo.version,
    package_hash: recordInfo.record.package_hash,
    package_lock_path: recordInfo.record.package_lock_path,
    promoted_from_channel: sourceChannel,
    previous_version: currentChannel?.version ?? null,
    promotion_reason: reason,
    updated_by: actor,
    updated_at: promotedAt
  };
  await writeJsonFile(channelPath, channelRecord);
  await appendEvent(join(harnessPath(root), 'registry', 'events.jsonl'), {
    type: 'package.promoted',
    actor: { actor_id: actor, actor_type: 'agent' },
    package_id: safePackageId,
    version: recordInfo.version,
    package_hash: recordInfo.record.package_hash,
    from_channel: sourceChannel,
    to_channel: targetChannel,
    previous_version: currentChannel?.version ?? null,
    reason,
    promoted_at: promotedAt
  });
  return {
    status: 'promoted',
    package_id: safePackageId,
    version: recordInfo.version,
    package_hash: recordInfo.record.package_hash,
    from_channel: sourceChannel,
    to_channel: targetChannel,
    previous_version: currentChannel?.version ?? null,
    registry_record_path: recordInfo.recordPath
  };
}

export async function pinPackage({
  root,
  packageId,
  version,
  scope = 'project',
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const safePackageId = safeIdSegment(packageId, 'package id');
  const pinScope = normalizeScopePath(scope, 'package pin scope');
  const recordInfo = await readPackageVersionRecord({ root, packageId: safePackageId, version });
  if (recordInfo.record.status === 'deprecated') {
    throw new Error(`Cannot pin deprecated package version: ${safePackageId}@${recordInfo.version}`);
  }
  const pin = {
    schema_version: 1,
    package_id: safePackageId,
    scope: pinScope,
    version: recordInfo.version,
    package_hash: recordInfo.record.package_hash,
    package_lock_path: recordInfo.record.package_lock_path,
    reason,
    pinned_by: actor,
    pinned_at: new Date().toISOString()
  };
  await writeJsonFile(packagePinPath(root, pinScope, safePackageId), pin);
  return {
    status: 'pinned',
    package_id: safePackageId,
    scope: pinScope,
    version: recordInfo.version,
    package_hash: recordInfo.record.package_hash
  };
}

export async function unpinPackage({
  root,
  packageId,
  scope = 'project'
}) {
  await initWorkspace({ root });
  const safePackageId = safeIdSegment(packageId, 'package id');
  const pinScope = normalizeScopePath(scope, 'package pin scope');
  const pinPath = packagePinPath(root, pinScope, safePackageId);
  const existing = await readJsonFile(pinPath, null);
  if (existing) {
    await unlink(pinPath);
  }
  return {
    status: 'unpinned',
    package_id: safePackageId,
    scope: pinScope,
    previous_version: existing?.version ?? null
  };
}

export async function checkPackageCompatibility({
  root,
  packageId,
  version = 'latest',
  runtimeSchemaVersion = 1,
  scope = null,
  allowDeprecated = false
}) {
  const runtimeVersion = parsePositiveInteger(runtimeSchemaVersion, 'runtime schema version');
  const resolved = await resolvePackage({
    root,
    packageId,
    version,
    scope,
    allowDeprecated
  });
  const packageSchemaVersion = resolved.compatibility?.schema_version;
  if (packageSchemaVersion !== runtimeVersion) {
    throw new Error(
      `Package compatibility check failed: package schema ${packageSchemaVersion} is not compatible with runtime schema ${runtimeVersion}`
    );
  }
  return {
    compatible: true,
    package_id: resolved.package_id,
    requested_version: resolved.requested_version,
    resolved_version: resolved.resolved_version,
    package_hash: resolved.package_hash,
    package_schema_version: packageSchemaVersion,
    runtime_schema_version: runtimeVersion
  };
}

const BUILTIN_TEMPLATES = [
  {
    schema_version: 1,
    template_id: 'software-delivery-standard',
    template_version: '1.0.0',
    name: 'Software Delivery Standard',
    description: '需求分析、方案设计、代码开发、测试验证的通用软件工程交付流程模板。',
    category: 'software-delivery',
    tags: ['sdlc', 'default', 'workflow'],
    source: 'builtin',
    parameter_schema: {
      schema_version: 1,
      fields: [
        { name: 'change_id', type: 'string', required: false, default: 'change-001', description: '标准流程实例使用的变更目录 ID。' },
        { name: 'test_command', type: 'string', required: false, default: 'npm test', description: '测试验证阶段要求的命令证据 subject。' },
        { name: 'implementation_prompt', type: 'string', required: false, default: '/harness-next:harness run status --root . --run-id latest', description: '代码开发阶段传给 codeagentcli.execute 的默认动作。' },
        { name: 'trace_provider', type: 'string', required: false, default: 'ccrt', description: 'Package 记录的 trace provider。' },
        { name: 'trace_required', type: 'boolean', required: false, default: false, description: '是否强制要求 trace evidence。' }
      ]
    },
    parameter_defaults: {
      change_id: 'change-001',
      test_command: 'npm test',
      implementation_prompt: '/harness-next:harness run status --root . --run-id latest',
      trace_provider: 'ccrt',
      trace_required: false
    },
    spec: {
      schema_version: 1,
      package_id: 'software-delivery-standard',
      version: '1.0.0',
      entry_stage: 'requirement_analysis',
      terminal_stages: ['test_validation'],
      stages: [
        {
          stage_id: 'requirement_analysis',
          title: '需求分析',
          gates: ['requirement-analysis-ready'],
          capabilities: [],
          checkpoint: { trigger: 'stage.entered' },
          recovery: { routes: ['collect_required_evidence', 'revise_requirement'] },
          tasks: [
            {
              task_id: 'collect-requirements',
              title: '澄清需求与验收目标',
              capabilities: [],
              previous_tasks: [],
              acceptance: [{ expression: 'file_exists', path: '.harness/changes/{{change_id}}/spec.md' }]
            }
          ]
        },
        {
          stage_id: 'solution_design',
          title: '方案设计',
          gates: ['solution-design-ready'],
          capabilities: [],
          checkpoint: { trigger: 'stage.entered' },
          recovery: { routes: ['collect_required_evidence', 'revise_design'] },
          tasks: [
            {
              task_id: 'write-solution-design',
              title: '形成实现方案、风险和取舍',
              capabilities: [],
              previous_tasks: [],
              acceptance: [{ expression: 'file_exists', path: '.harness/changes/{{change_id}}/design.md' }]
            }
          ]
        },
        {
          stage_id: 'code_development',
          title: '代码开发',
          gates: ['code-development-ready'],
          capabilities: ['codeagentcli.execute'],
          checkpoint: { trigger: 'stage.entered' },
          recovery: { routes: ['collect_required_evidence', 'rerun_validation'] },
          tasks: [
            {
              task_id: 'execute-codeagentcli-action',
              title: '执行 codeagentcli 开发动作并沉淀 adapter evidence',
              capabilities: ['codeagentcli.execute'],
              previous_tasks: [],
              acceptance: [{ expression: 'evidence_exists', kind: 'adapter_result', subject: 'codeagentcli development action' }]
            }
          ]
        },
        {
          stage_id: 'test_validation',
          title: '测试验证',
          gates: ['test-validation-ready'],
          capabilities: [],
          checkpoint: { trigger: 'stage.entered' },
          recovery: { routes: ['collect_required_evidence', 'rerun_validation'] },
          tasks: [
            {
              task_id: 'record-test-result',
              title: '记录测试命令结果并完成验证',
              capabilities: [],
              previous_tasks: [],
              acceptance: [{ expression: 'evidence_exists', kind: 'command_result', subject: '{{test_command}}' }]
            }
          ]
        }
      ],
      transitions: [
        { from: 'requirement_analysis', to: 'solution_design', condition: 'requirement-analysis-ready.pass' },
        { from: 'solution_design', to: 'code_development', condition: 'solution-design-ready.pass' },
        { from: 'code_development', to: 'test_validation', condition: 'code-development-ready.pass' }
      ],
      gates: [
        { gate_id: 'requirement-analysis-ready', required_evidence: [{ kind: 'file_artifact', subject: 'spec.md' }] },
        { gate_id: 'solution-design-ready', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] },
        { gate_id: 'code-development-ready', required_evidence: [{ kind: 'adapter_result', subject: 'codeagentcli development action' }] },
        { gate_id: 'test-validation-ready', required_evidence: [{ kind: 'command_result', subject: '{{test_command}}' }] }
      ],
      capability_bindings: [
        {
          capability_id: 'codeagentcli.execute',
          adapter_id: 'codeagentcli',
          operation: 'execute',
          enforceability: 'enforced',
          defaults: {
            command: 'codeagentcli',
            prompt: '{{implementation_prompt}}',
            output_format: 'json'
          }
        }
      ],
      policy: {
        rules: [
          { capability: 'stage.execute', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' },
          { capability: 'codeagentcli.execute', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' },
          { capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }
        ]
      },
      trace: { provider: '{{trace_provider}}', required: '{{trace_required}}' },
      context: { items: [] },
      evolution: { candidate_types: ['pattern', 'pitfall', 'template_improvement'] },
      dependencies: []
    }
  },
  {
    schema_version: 1,
    template_id: 'frontend-feature-delivery',
    template_version: '1.0.0',
    name: 'Frontend Feature Delivery',
    description: '需求、设计、实现、验证和评审提交的前端功能交付流程模板。',
    category: 'software-delivery',
    tags: ['frontend', 'feature', 'sdlc'],
    source: 'builtin',
    parameter_schema: {
      schema_version: 1,
      fields: [
        { name: 'test_command', type: 'string', required: false, default: 'npm test', description: 'Command evidence subject for implementation validation.' },
        { name: 'trace_provider', type: 'string', required: false, default: 'ccrt', description: 'Trace provider recorded on the compiled package.' },
        { name: 'trace_required', type: 'boolean', required: false, default: false, description: 'Whether runtime trace evidence is mandatory.' }
      ]
    },
    parameter_defaults: {
      test_command: 'npm test',
      trace_provider: 'ccrt',
      trace_required: false
    },
    spec: {
      schema_version: 1,
      package_id: 'frontend-feature-delivery',
      version: '1.0.0',
      entry_stage: 'requirements',
      stages: [
        { stage_id: 'requirements', title: 'Requirements', gates: ['requirement-spec'], capabilities: [], checkpoint: { trigger: 'stage.entered' }, recovery: { routes: ['collect_required_evidence'] } },
        { stage_id: 'design', title: 'Design', gates: ['design-doc'], capabilities: [], checkpoint: { trigger: 'stage.entered' }, recovery: { routes: ['collect_required_evidence'] } },
        { stage_id: 'implementation', title: 'Implementation', gates: ['tests'], capabilities: ['bash_command'], checkpoint: { trigger: 'stage.entered' }, recovery: { routes: ['collect_required_evidence', 'rerun_validation'] } },
        { stage_id: 'review', title: 'Review', gates: ['review-result'], capabilities: [], checkpoint: { trigger: 'stage.entered' }, recovery: { routes: ['collect_required_evidence'] } }
      ],
      transitions: [
        { from: 'requirements', to: 'design', condition: 'requirement-spec.pass' },
        { from: 'design', to: 'implementation', condition: 'design-doc.pass' },
        { from: 'implementation', to: 'review', condition: 'tests.pass' }
      ],
      gates: [
        { gate_id: 'requirement-spec', required_evidence: [{ kind: 'file_artifact', subject: 'spec.md' }] },
        { gate_id: 'design-doc', required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }] },
        { gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: '{{test_command}}' }] },
        { gate_id: 'review-result', required_evidence: [{ kind: 'file_artifact', subject: 'review.md' }] }
      ],
      capability_bindings: [
        { capability_id: 'bash_command', adapter_id: 'codeagentcli', operation: 'execute', enforceability: 'enforced' }
      ],
      policy: {
        rules: [
          { capability: 'bash_command', resource_scope: 'repo', effect: 'allow', enforceability: 'enforced' }
        ]
      },
      trace: { provider: '{{trace_provider}}', required: '{{trace_required}}' },
      context: { items: [] },
      evolution: { candidate_types: ['pattern', 'pitfall', 'template_improvement'] },
      dependencies: []
    }
  },
  {
    schema_version: 1,
    template_id: 'refactor-standard',
    template_version: '1.0.0',
    name: 'Refactor Standard',
    description: '面向重构任务的设计、实现、测试和审计交付模板。',
    category: 'refactor',
    tags: ['refactor', 'test', 'governance'],
    source: 'builtin',
    parameter_schema: {
      schema_version: 1,
      fields: []
    },
    parameter_defaults: {},
    spec: defaultSpec()
  }
];

export async function listTemplates({ root }) {
  await initWorkspace({ root });
  const templatesRoot = join(harnessPath(root), 'templates');
  const templateIds = await listDirNames(templatesRoot);
  const persisted = [];
  for (const templateId of templateIds) {
    const record = await readJsonFile(join(templatesRoot, templateId, 'template.json'), null);
    if (record) {
      persisted.push(summarizeTemplateRecord(record, 'workspace'));
    }
  }
  const byId = new Map(BUILTIN_TEMPLATES.map((template) => [template.template_id, summarizeTemplateRecord(materializeTemplateRecord(template), 'builtin')]));
  for (const template of await listRegistryTemplateSummaries(root)) {
    byId.set(template.template_id, template);
  }
  for (const template of persisted) {
    const existing = byId.get(template.template_id);
    if (existing?.registry) {
      template.registry = existing.registry;
    }
    byId.set(template.template_id, template);
  }
  return {
    schema_version: 1,
    templates: Array.from(byId.values()).sort((a, b) => a.template_id.localeCompare(b.template_id))
  };
}

export async function publishTemplate({
  root,
  templateId,
  channel = 'latest',
  source = 'manual',
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const channelId = safeIdSegment(channel, 'template channel');
  const template = materializeTemplateRecord(await readTemplateRecord(root, safeTemplateId));
  const templateVersion = safeIdSegment(template.template_version ?? '1.0.0', 'template version');
  const templateDir = join(harnessPath(root), 'registry', 'templates', safeTemplateId);
  const versionsDir = join(templateDir, 'versions');
  const channelsDir = join(templateDir, 'channels');
  const recordPath = join(versionsDir, `${templateVersion}.json`);
  const existing = await readJsonFile(recordPath, null);
  if (existing && existing.template_hash !== template.template_hash) {
    throw new Error(
      `Template version is immutable: ${safeTemplateId}@${templateVersion} already has template_hash ${existing.template_hash}`
    );
  }
  const currentChannel = await readJsonFile(join(channelsDir, `${channelId}.json`), null);
  if (existing && currentChannel && currentChannel.template_version !== templateVersion) {
    throw new Error(
      `Use template promote to move channel ${channelId} from ${currentChannel.template_version} to previously published version ${templateVersion}`
    );
  }
  const publishedAt = new Date().toISOString();
  const record =
    existing ?? {
      ...template,
      source: 'registry',
      status: 'published',
      published_at: publishedAt,
      published_by: actor,
      published_source: {
        kind: source,
        path: template.source === 'workspace' ? templatePath(root, safeTemplateId) : null,
        source: template.source ?? 'workspace'
      },
      signature: {
        status: 'unsigned'
      }
    };
  const signedRecord = signRegistryRecord(record);
  await writeJsonFile(recordPath, signedRecord);
  const channelRecord = {
    schema_version: 1,
    template_id: safeTemplateId,
    channel: channelId,
    template_version: templateVersion,
    template_hash: signedRecord.template_hash,
    registry_record_path: recordPath,
    previous_version: currentChannel?.template_version ?? null,
    updated_by: actor,
    updated_at: publishedAt,
    history: appendTemplateChannelHistory(currentChannel, {
      type: 'publish',
      from_version: currentChannel?.template_version ?? null,
      to_version: templateVersion,
      reason: source,
      actor,
      at: publishedAt
    })
  };
  await writeJsonFile(join(channelsDir, `${channelId}.json`), channelRecord);
  await appendEvent(join(harnessPath(root), 'registry', 'events.jsonl'), {
    type: 'template.published',
    actor: { actor_id: actor, actor_type: 'agent' },
    template_id: safeTemplateId,
    template_version: templateVersion,
    template_hash: signedRecord.template_hash,
    channel: channelId,
    source,
    published_at: publishedAt
  });
  return {
    status: 'template_published',
    template_id: safeTemplateId,
    template_version: templateVersion,
    template_hash: signedRecord.template_hash,
    channel: channelId,
    registry_record_path: recordPath
  };
}

export async function resolveTemplate({
  root,
  templateId,
  version = 'latest',
  allowDeprecated = false
}) {
  await initWorkspace({ root });
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const requested = safeIdSegment(version, 'template version or channel');
  const resolved = await resolveTemplateRecordFromRegistry(root, safeTemplateId, requested, {
    required: false,
    allowDeprecated
  });
  if (resolved) {
    return {
      ...resolved.record,
      requested_version: requested,
      resolved_version: resolved.version,
      channel: resolved.channel,
      registry_record_path: resolved.recordPath
    };
  }
  const fallback = await readTemplateRecord(root, safeTemplateId);
  if ((fallback.template_version ?? '1.0.0') !== requested) {
    throw new Error(`Template not found in registry: ${safeTemplateId}@${requested}`);
  }
  return {
    ...fallback,
    requested_version: requested,
    resolved_version: fallback.template_version ?? '1.0.0',
    channel: null,
    registry_record_path: null
  };
}

export async function deprecateTemplate({
  root,
  templateId,
  version,
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const recordInfo = await readTemplateVersionRecord({ root, templateId, version });
  const deprecatedAt = new Date().toISOString();
  const record = {
    ...recordInfo.record,
    status: 'deprecated',
    deprecation: {
      reason,
      deprecated_by: actor,
      deprecated_at: recordInfo.record.deprecation?.deprecated_at ?? deprecatedAt
    }
  };
  const signedRecord = signRegistryRecord(record);
  await writeJsonFile(recordInfo.recordPath, signedRecord);
  await appendEvent(join(harnessPath(root), 'registry', 'events.jsonl'), {
    type: 'template.deprecated',
    actor: { actor_id: actor, actor_type: 'agent' },
    template_id: recordInfo.templateId,
    template_version: recordInfo.version,
    template_hash: signedRecord.template_hash,
    reason,
    deprecated_at: deprecatedAt
  });
  return {
    status: 'deprecated',
    template_id: recordInfo.templateId,
    template_version: recordInfo.version,
    template_hash: signedRecord.template_hash,
    reason,
    registry_record_path: recordInfo.recordPath
  };
}

export async function rollbackTemplate({
  root,
  templateId,
  version,
  channel = 'latest',
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const channelId = safeIdSegment(channel, 'template channel');
  const recordInfo = await readTemplateVersionRecord({ root, templateId: safeTemplateId, version });
  if (recordInfo.record.status === 'deprecated') {
    throw new Error(`Cannot rollback channel to deprecated template version: ${safeTemplateId}@${recordInfo.version}`);
  }
  const channelPath = templateChannelPath(root, safeTemplateId, channelId);
  const currentChannel = await readJsonFile(channelPath, null);
  if (!currentChannel) {
    throw new Error(`Template channel not found: ${safeTemplateId}@${channelId}`);
  }
  const updatedAt = new Date().toISOString();
  const channelRecord = {
    schema_version: 1,
    template_id: safeTemplateId,
    channel: channelId,
    template_version: recordInfo.version,
    template_hash: recordInfo.record.template_hash,
    registry_record_path: recordInfo.recordPath,
    previous_version: currentChannel.template_version,
    rolled_back_from: currentChannel.template_version,
    rollback_reason: reason,
    updated_by: actor,
    updated_at: updatedAt,
    history: appendTemplateChannelHistory(currentChannel, {
      type: 'rollback',
      from_version: currentChannel.template_version,
      to_version: recordInfo.version,
      reason,
      actor,
      at: updatedAt
    })
  };
  await writeJsonFile(channelPath, channelRecord);
  await appendEvent(join(harnessPath(root), 'registry', 'events.jsonl'), {
    type: 'template.rolled_back',
    actor: { actor_id: actor, actor_type: 'agent' },
    template_id: safeTemplateId,
    template_version: recordInfo.version,
    template_hash: recordInfo.record.template_hash,
    channel: channelId,
    previous_version: currentChannel.template_version,
    reason,
    rolled_back_at: updatedAt
  });
  return {
    status: 'rolled_back',
    template_id: safeTemplateId,
    channel: channelId,
    template_version: recordInfo.version,
    previous_version: currentChannel.template_version,
    template_hash: recordInfo.record.template_hash,
    registry_record_path: recordInfo.recordPath
  };
}

export async function promoteTemplate({
  root,
  templateId,
  version,
  fromChannel = null,
  toChannel = 'stable',
  reason = '',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const targetChannel = safeIdSegment(toChannel, 'template channel');
  const recordInfo = await readTemplateVersionRecord({ root, templateId: safeTemplateId, version });
  if (recordInfo.record.status === 'deprecated') {
    throw new Error(`Cannot promote deprecated template version: ${safeTemplateId}@${recordInfo.version}`);
  }
  const sourceChannel = fromChannel ? safeIdSegment(fromChannel, 'template channel') : null;
  if (sourceChannel) {
    const source = await readJsonFile(templateChannelPath(root, safeTemplateId, sourceChannel), null);
    if (!source || source.template_version !== recordInfo.version) {
      throw new Error(`Template source channel does not point to version: ${safeTemplateId}@${sourceChannel}`);
    }
  }
  const channelPath = templateChannelPath(root, safeTemplateId, targetChannel);
  const currentChannel = await readJsonFile(channelPath, null);
  const promotedAt = new Date().toISOString();
  const channelRecord = {
    schema_version: 1,
    template_id: safeTemplateId,
    channel: targetChannel,
    template_version: recordInfo.version,
    template_hash: recordInfo.record.template_hash,
    registry_record_path: recordInfo.recordPath,
    promoted_from_channel: sourceChannel,
    previous_version: currentChannel?.template_version ?? null,
    promotion_reason: reason,
    updated_by: actor,
    updated_at: promotedAt,
    history: appendTemplateChannelHistory(currentChannel, {
      type: 'promote',
      from_channel: sourceChannel,
      from_version: currentChannel?.template_version ?? null,
      to_version: recordInfo.version,
      reason,
      actor,
      at: promotedAt
    })
  };
  await writeJsonFile(channelPath, channelRecord);
  await appendEvent(join(harnessPath(root), 'registry', 'events.jsonl'), {
    type: 'template.promoted',
    actor: { actor_id: actor, actor_type: 'agent' },
    template_id: safeTemplateId,
    template_version: recordInfo.version,
    template_hash: recordInfo.record.template_hash,
    from_channel: sourceChannel,
    to_channel: targetChannel,
    previous_version: currentChannel?.template_version ?? null,
    reason,
    promoted_at: promotedAt
  });
  return {
    status: 'promoted',
    template_id: safeTemplateId,
    template_version: recordInfo.version,
    template_hash: recordInfo.record.template_hash,
    from_channel: sourceChannel,
    to_channel: targetChannel,
    previous_version: currentChannel?.template_version ?? null,
    registry_record_path: recordInfo.recordPath
  };
}

export async function createTemplate({
  root,
  templateId,
  name,
  description = '',
  category = 'custom',
  tags = [],
  templateVersion = '1.0.0',
  parameterSchema = null,
  parameterDefaults = {},
  spec,
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const templateSpec = structuredClone(spec ?? defaultSpec());
  const adapterRegistry = await loadAdapterRegistry();
  const compiled = compileHarnessPackage(templateSpec, { adapterRegistry });
  const createdAt = new Date().toISOString();
  const body = {
    schema_version: 1,
    template_id: safeTemplateId,
    name: stringOrDefault(name, safeTemplateId),
    description: description ?? '',
    category: stringOrDefault(category, 'custom'),
    tags: normalizeStringList(tags),
    template_version: stringOrDefault(templateVersion, '1.0.0'),
    parameter_schema: normalizeTemplateParameterSchema(parameterSchema),
    parameter_defaults: normalizeTemplateParameterDefaults(parameterDefaults),
    source: 'workspace',
    spec: compiled.spec_snapshot,
    validation: {
      status: 'valid',
      package_hash: compiled.package_hash,
      spec_hash: compiled.spec_hash,
      stage_count: compiled.runtime_plan.stages.length,
      gate_count: compiled.evidence_contract.gates.length,
      capability_count: Object.keys(compiled.capability_plan).length
    },
    created_by: actor,
    created_at: createdAt,
    updated_at: createdAt
  };
  const template = {
    ...body,
    template_hash: sha256Hex(body)
  };
  const templateDir = join(harnessPath(root), 'templates', safeTemplateId);
  await writeJsonFile(join(templateDir, 'template.json'), template);
  return {
    status: 'template_created',
    template_id: safeTemplateId,
    template_hash: template.template_hash,
    template_path: join(templateDir, 'template.json'),
    validation: template.validation
  };
}

export async function instantiateTemplate({
  root,
  templateId,
  templateVersion = null,
  changeId,
  packageId = null,
  version = '1.0.0',
  title = null,
  intent = null,
  parameters = {},
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const template = await readTemplateRecord(root, templateId, templateVersion);
  const safeChangeId = safeIdSegment(changeId, 'change id');
  if (safeChangeId.toLowerCase() === 'archive') {
    throw new Error('Invalid reserved change id: archive');
  }
  const safePackageId = safeIdSegment(packageId ?? template.spec.package_id ?? safeChangeId, 'package id');
  const safeVersion = safeIdSegment(version ?? template.spec.version ?? '1.0.0', 'package version');
  const changeDir = join(harnessPath(root), 'changes', safeChangeId);
  if (await fileExists(changeDir)) {
    throw new Error(`Change workspace already exists: ${safeChangeId}`);
  }
  const resolvedParameters = resolveTemplateParameters(template, parameters);
  const parameterizedSpec = applyTemplateParameters(structuredClone(template.spec), resolvedParameters.values);
  const spec = {
    ...parameterizedSpec,
    package_id: safePackageId,
    version: safeVersion,
    metadata: {
      ...(parameterizedSpec.metadata ?? {}),
      generated_by: 'template-instantiation',
      template_id: template.template_id,
      template_version: template.template_version ?? '1.0.0',
      template_hash: template.template_hash ?? sha256Hex(template),
      template_parameters_hash: resolvedParameters.parameter_hash
    }
  };
  const compiled = await compilePackage({ root, spec });
  const now = new Date().toISOString();
  const changeTitle = stringOrDefault(title, template.name);
  const changeIntent = stringOrDefault(intent, template.description || 'Harness template instantiation');
  const preview = buildTemplateContractPreview(compiled.lock, now);
  await ensureDir(changeDir);
  await writeJsonFile(join(changeDir, 'change.json'), {
    schema_version: 1,
    change_id: safeChangeId,
    title: changeTitle,
    intent: changeIntent,
    package_id: safePackageId,
    version: safeVersion,
    template_ref: {
      template_id: template.template_id,
      template_version: template.template_version ?? '1.0.0',
      template_hash: template.template_hash ?? null,
      source: template.source ?? 'workspace',
      requested_version: template.requested_version ?? templateVersion ?? template.template_version ?? '1.0.0',
      resolved_version: template.resolved_version ?? template.template_version ?? '1.0.0',
      channel: template.channel ?? null,
      registry_record_path: template.registry_record_path ?? null,
      parameter_hash: resolvedParameters.parameter_hash
    },
    status: 'draft',
    created_by: actor,
    created_at: now,
    updated_at: now
  });
  await writeTextFile(join(changeDir, 'spec.md'), templateMarkdown({ title: changeTitle, heading: '需求规格', intent: changeIntent, template, resolvedParameters }));
  await writeTextFile(join(changeDir, 'design.md'), templateMarkdown({ title: `${changeTitle} 设计`, heading: '设计方案', intent: changeIntent, template, resolvedParameters }));
  await writeTextFile(join(changeDir, 'test.md'), templateMarkdown({ title: `${changeTitle} 测试`, heading: '测试方案', intent: '按模板 evidence gate 验收每个阶段产物。', template, resolvedParameters }));
  await writeTextFile(join(changeDir, 'proposal.md'), templateMarkdown({ title: `${changeTitle} 变更提案`, heading: '变更提案', intent: `Package: ${safePackageId}@${safeVersion}`, template, resolvedParameters }));
  await writeTextFile(join(changeDir, 'tasks.md'), templateTasksMarkdown(compiled.lock));
  await writeJsonFile(join(changeDir, 'package.spec.json'), spec);
  await writeJsonFile(join(changeDir, 'contract.preview.json'), preview);
  await writeJsonFile(join(changeDir, 'contract.diff.json'), preview.diff);
  await writeJsonFile(join(changeDir, 'template.instantiation.json'), {
    schema_version: 1,
    status: 'template_instantiated',
    change_id: safeChangeId,
    template_id: template.template_id,
    template_hash: template.template_hash ?? null,
    template_ref: {
      template_id: template.template_id,
      template_version: template.template_version ?? '1.0.0',
      template_hash: template.template_hash ?? null,
      source: template.source ?? 'workspace',
      requested_version: template.requested_version ?? templateVersion ?? template.template_version ?? '1.0.0',
      resolved_version: template.resolved_version ?? template.template_version ?? '1.0.0',
      channel: template.channel ?? null,
      registry_record_path: template.registry_record_path ?? null,
      parameter_hash: resolvedParameters.parameter_hash
    },
    parameters: resolvedParameters,
    package_id: safePackageId,
    version: safeVersion,
    package_ref: {
      package_id: safePackageId,
      version: safeVersion,
      package_hash: compiled.packageHash
    },
    package_hash: compiled.packageHash,
    package_lock_path: compiled.packageLockPath,
    created_by: actor,
    created_at: now,
    instantiated_by: actor,
    instantiated_at: now
  });
  return {
    status: 'template_instantiated',
    change_id: safeChangeId,
    template_id: template.template_id,
    template_version: template.template_version ?? '1.0.0',
    template_source: template.source ?? 'workspace',
    requested_template_version: template.requested_version ?? templateVersion ?? template.template_version ?? '1.0.0',
    resolved_template_version: template.resolved_version ?? template.template_version ?? '1.0.0',
    parameter_hash: resolvedParameters.parameter_hash,
    package_id: safePackageId,
    version: safeVersion,
    package_hash: compiled.packageHash,
    change_dir: changeDir,
    spec_path: join(changeDir, 'package.spec.json'),
    preview_path: join(changeDir, 'contract.preview.json')
  };
}

export async function upsertAnchorProviderTrust({
  root,
  providerId,
  endpointOrigin,
  signer,
  algorithm = 'sha256-remote-receipt',
  status = 'trusted',
  keyId = null,
  publicKey = null,
  publicKeyJwksUrl = null,
  certificateChain = null,
  trustedRootCertificate = null,
  trustedRootSha256 = null,
  certificateHost = null,
  publicKeyPinHash = null,
  publicKeyJwksMaxAgeDays = 30,
  validFrom = null,
  validUntil = null,
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeProviderId = safeIdSegment(providerId, 'anchor provider id');
  const normalizedEndpointOrigin = normalizeEndpointOrigin(endpointOrigin);
  const normalizedAlgorithm = stringOrDefault(algorithm, 'sha256-remote-receipt');
  const normalizedStatus = normalizeAnchorProviderTrustStatus(status);
  const trustPath = anchorProviderTrustPath(root);
  const now = new Date().toISOString();
  const existing = await readJsonFile(trustPath, null);
  const providers = Array.isArray(existing?.providers) ? existing.providers : [];
  const existingProvider = normalizeAnchorProviderTrustRecord(providers.find((provider) => provider.provider_id === safeProviderId));
  const pinPolicy = await resolveProviderJwksPinPolicy({
    root,
    providerId: safeProviderId,
    keyId,
    endpointOrigin: normalizedEndpointOrigin,
    explicitPinHash: publicKeyPinHash
  });
  let remoteJwks = null;
  if (publicKeyJwksUrl) {
    if (pinPolicy.status === 'mismatch') {
      await recordAnchorProviderKeyRefresh({
        root,
        providerId: safeProviderId,
        keyId,
        actor,
        status: 'failed',
        reason: 'jwks_pin_policy_mismatch',
        detail: pinPolicy.detail,
        source: summarizeJwksEndpoint(publicKeyJwksUrl, {
          pinHash: publicKeyPinHash,
          maxAgeDays: publicKeyJwksMaxAgeDays,
          pinPolicyRef: pinPolicy.policy_ref
        })
      });
      throw new Error(pinPolicy.detail);
    }
    try {
      remoteJwks = await fetchRemoteJwksMaterial(publicKeyJwksUrl, {
        keyId,
        pinHash: pinPolicy.effective_pin_hash,
        pinPolicyRef: pinPolicy.policy_ref,
        maxAgeDays: publicKeyJwksMaxAgeDays,
        fetchedAt: now
      });
      await recordAnchorProviderKeyRefresh({
        root,
        providerId: safeProviderId,
        keyId,
        actor,
        status: 'refreshed',
        publicKeyHash: sha256Hex(remoteJwks.publicKey),
        source: remoteJwks.source
      });
    } catch (error) {
      await recordAnchorProviderKeyRefresh({
        root,
        providerId: safeProviderId,
        keyId,
        actor,
        status: 'failed',
        reason: classifyJwksRefreshFailure(error),
        detail: error.message,
        source: summarizeJwksEndpoint(publicKeyJwksUrl, {
          pinHash: pinPolicy.effective_pin_hash,
          pinPolicyRef: pinPolicy.policy_ref,
          maxAgeDays: publicKeyJwksMaxAgeDays
        })
      });
      throw error;
    }
  }
  const x509Material = certificateChain
    ? buildX509CertificateTrustMaterial({
        certificateChain,
        trustedRootCertificate,
        trustedRootSha256,
        certificateHost,
        verifiedAt: now
      })
    : null;
  if (x509Material) {
    await recordAnchorProviderX509Verification({
      root,
      providerId: safeProviderId,
      keyId,
      actor,
      publicKeyHash: sha256Hex(x509Material.publicKey),
      source: x509Material.source
    });
  }
  const normalizedPublicKey = remoteJwks?.publicKey ?? x509Material?.publicKey ?? (publicKey ? normalizePublicKeyMaterial(publicKey, { keyId }) : existingProvider?.public_key ?? null);
  const keyRing = upsertProviderKeyRing({
    existingProvider,
    algorithm: normalizedAlgorithm,
    keyId,
    publicKey: normalizedPublicKey,
    publicKeySource: remoteJwks?.source ?? x509Material?.source ?? null,
    status: normalizedStatus,
    validFrom: validFrom ?? now,
    validUntil: validUntil ?? x509Material?.validUntil ?? null,
    actor,
    now
  });
  const activeKey = selectActiveProviderKey(keyRing.keys, keyId ?? existingProvider?.key_id ?? null) ?? keyRing.keys.at(-1) ?? null;
  const providerRecord = {
    schema_version: 1,
    provider_id: safeProviderId,
    endpoint_origin: normalizedEndpointOrigin,
    endpoint_hash: sha256Hex({ endpoint_origin: normalizedEndpointOrigin }),
    signer: requireNonEmptyString(signer, 'anchor provider signer'),
    algorithms: [
      ...new Set([
        normalizedAlgorithm,
        ...((existingProvider?.algorithms) ?? [])
      ])
    ],
    status: normalizedStatus,
    key_id: activeKey?.key_id ?? keyId ?? null,
    public_key_hash: activeKey?.public_key_hash ?? (normalizedPublicKey ? sha256Hex(normalizedPublicKey) : null),
    public_key: activeKey?.public_key ?? normalizedPublicKey,
    public_key_source: activeKey?.public_key_source ?? remoteJwks?.source ?? x509Material?.source ?? existingProvider?.public_key_source ?? null,
    keys: keyRing.keys,
    valid_from: validFrom ?? x509Material?.validFrom ?? now,
    valid_until: validUntil ?? x509Material?.validUntil ?? null,
    updated_by: actor,
    updated_at: now
  };
  const nextProviders = [
    ...providers.filter((provider) => provider.provider_id !== safeProviderId),
    providerRecord
  ].sort((a, b) => String(a.provider_id).localeCompare(String(b.provider_id)));
  const bundle = {
    schema_version: 1,
    updated_at: now,
    updated_by: actor,
    providers: nextProviders
  };
  await writeJsonFile(trustPath, bundle);
  return {
    status: providerRecord.status,
    provider_id: safeProviderId,
    endpoint_origin: normalizedEndpointOrigin,
    signer: providerRecord.signer,
    algorithms: providerRecord.algorithms,
    key_id: providerRecord.key_id,
    key_count: providerRecord.keys.length,
    trust_path: trustPath
  };
}

export async function upsertProviderJwksPinPolicy({
  root,
  providerId,
  keyId,
  publicKeyPinHash,
  endpointOrigin = null,
  status = 'active',
  reason = '',
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeProviderId = safeIdSegment(providerId, 'anchor provider id');
  const normalizedKeyId = requireNonEmptyString(keyId, 'anchor provider key id');
  const normalizedPinHash = normalizeSha256HexOrString(publicKeyPinHash, 'public key pin hash');
  const normalizedEndpointOrigin = endpointOrigin ? normalizeEndpointOrigin(endpointOrigin) : null;
  const normalizedStatus = normalizeProviderJwksPinPolicyStatus(status);
  const now = new Date().toISOString();
  const policyPath = providerJwksPinPolicyPath(root);
  const existing = await readJsonFile(policyPath, null);
  const rules = Array.isArray(existing?.rules)
    ? existing.rules.map(normalizeProviderJwksPinPolicyRule).filter(Boolean)
    : [];
  const ruleId = providerJwksPinPolicyRuleId({
    providerId: safeProviderId,
    keyId: normalizedKeyId,
    endpointOrigin: normalizedEndpointOrigin
  });
  const previous = rules.find((rule) => rule.rule_id === ruleId) ?? null;
  const ruleBody = {
    rule_id: ruleId,
    provider_id: safeProviderId,
    key_id: normalizedKeyId,
    endpoint_origin: normalizedEndpointOrigin,
    pin_hash: normalizedPinHash,
    status: normalizedStatus,
    enforcement: 'enforced',
    reason: String(reason ?? '').trim() || null,
    updated_by: actor,
    updated_at: now,
    created_at: previous?.created_at ?? now
  };
  const rule = {
    ...ruleBody,
    rule_hash: sha256Hex(ruleBody)
  };
  const nextRules = [
    ...rules.filter((item) => item.rule_id !== ruleId),
    rule
  ].sort((a, b) => String(a.rule_id).localeCompare(String(b.rule_id)));
  const policy = {
    schema_version: existing?.schema_version ?? 1,
    policy_id: existing?.policy_id ?? 'provider-jwks-pin-policy',
    policy_type: 'provider_jwks_pin_policy',
    updated_at: now,
    updated_by: actor,
    rules: nextRules
  };
  await writeJsonFile(policyPath, policy);
  await writeProviderJwksPinPolicyMarkdown(root, policy);
  const event = await recordProviderJwksPinPolicyChange({
    root,
    actor,
    status: normalizedStatus,
    rule,
    previousRuleHash: previous?.rule_hash ?? null
  });
  return {
    status: 'provider_jwks_pin_policy_updated',
    policy_id: policy.policy_id,
    rule_id: rule.rule_id,
    rule_hash: rule.rule_hash,
    provider_id: safeProviderId,
    key_id: normalizedKeyId,
    pin_hash: normalizedPinHash,
    policy_path: policyPath,
    event_hash: event.event_hash
  };
}

export async function updateAnchorProviderKeyStatus({
  root,
  providerId,
  keyId,
  status,
  reason = '',
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeProviderId = safeIdSegment(providerId, 'anchor provider id');
  const normalizedKeyId = requireNonEmptyString(keyId, 'anchor provider key id');
  const normalizedStatus = normalizeAnchorProviderTrustStatus(status);
  const trustPath = anchorProviderTrustPath(root);
  const existing = await readJsonFile(trustPath, null);
  const providers = Array.isArray(existing?.providers) ? existing.providers : [];
  const existingProvider = normalizeAnchorProviderTrustRecord(providers.find((provider) => provider.provider_id === safeProviderId));
  if (!existingProvider) {
    throw new Error(`Anchor provider trust record not found: ${safeProviderId}`);
  }
  if (!existingProvider.keys.some((key) => key.key_id === normalizedKeyId)) {
    throw new Error(`Anchor provider key not found: ${safeProviderId}/${normalizedKeyId}`);
  }
  const now = new Date().toISOString();
  const previousKey = existingProvider.keys.find((key) => key.key_id === normalizedKeyId);
  const previousActiveKeyId = existingProvider.key_id ?? null;
  const nextKeys = existingProvider.keys.map((key) => {
    if (key.key_id !== normalizedKeyId) {
      return key;
    }
    return {
      ...key,
      status: normalizedStatus,
      status_reason: String(reason ?? '').trim() || null,
      status_updated_by: actor,
      status_updated_at: now,
      updated_by: actor,
      updated_at: now
    };
  });
  const activeKey = normalizedStatus === 'trusted'
    ? selectActiveProviderKey(nextKeys, normalizedKeyId)
    : selectActiveProviderKey(nextKeys, existingProvider.key_id === normalizedKeyId ? null : existingProvider.key_id);
  const selectedKey = activeKey ?? nextKeys.find((key) => key.key_id === normalizedKeyId) ?? nextKeys.at(-1) ?? null;
  const providerRecord = {
    ...existingProvider,
    key_id: selectedKey?.key_id ?? null,
    public_key_hash: selectedKey?.public_key_hash ?? null,
    public_key: selectedKey?.public_key ?? null,
    keys: nextKeys,
    updated_by: actor,
    updated_at: now
  };
  const nextProviders = [
    ...providers.filter((provider) => provider.provider_id !== safeProviderId),
    providerRecord
  ].sort((a, b) => String(a.provider_id).localeCompare(String(b.provider_id)));
  await writeJsonFile(trustPath, {
    schema_version: existing?.schema_version ?? 1,
    updated_at: now,
    updated_by: actor,
    providers: nextProviders
  });
  const statusEvent = await recordAnchorProviderKeyStatus({
    root,
    providerId: safeProviderId,
    keyId: normalizedKeyId,
    actor,
    status: normalizedStatus,
    reason,
    previousStatus: previousKey?.status ?? null,
    previousActiveKeyId,
    activeKeyId: providerRecord.key_id,
    publicKeyHash: selectedKey?.public_key_hash ?? null
  });
  return {
    status: 'provider_key_status_updated',
    provider_id: safeProviderId,
    key_id: normalizedKeyId,
    key_status: normalizedStatus,
    active_key_id: providerRecord.key_id,
    key_count: providerRecord.keys.length,
    status_event_hash: statusEvent.event_hash,
    trust_path: trustPath
  };
}

export async function refreshStaleAnchorProviderJwks({
  root,
  providerId = null,
  keyId = null,
  publicKeyJwksUrl = null,
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeProviderId = providerId ? safeIdSegment(providerId, 'anchor provider id') : null;
  const normalizedKeyId = keyId ? requireNonEmptyString(keyId, 'anchor provider key id') : null;
  const trustPath = anchorProviderTrustPath(root);
  const existing = await readJsonFile(trustPath, null);
  const providers = Array.isArray(existing?.providers)
    ? existing.providers.map(normalizeAnchorProviderTrustRecord).filter(Boolean)
    : [];
  const now = new Date().toISOString();
  const targets = [];
  for (const provider of providers) {
    if (safeProviderId && provider.provider_id !== safeProviderId) {
      continue;
    }
    for (const key of provider.keys ?? []) {
      if (normalizedKeyId && key.key_id !== normalizedKeyId) {
        continue;
      }
      const source = key.public_key_source ?? provider.public_key_source ?? null;
      if (!isStaleRemoteJwksSource(source, now)) {
        continue;
      }
      targets.push({ provider, key, source });
    }
  }
  const refreshed = [];
  const failures = [];
  const providerMap = new Map(providers.map((provider) => [provider.provider_id, provider]));
  for (const target of targets) {
    const refreshUrl = publicKeyJwksUrl ?? jwksRefreshUrlFromSource(target.source);
    if (!refreshUrl) {
      const failure = {
        provider_id: target.provider.provider_id,
        key_id: target.key.key_id,
        reason: 'jwks_refresh_url_unavailable',
        detail: 'Remote JWKS source does not include a refreshable endpoint path'
      };
      await recordAnchorProviderKeyRefresh({
        root,
        providerId: failure.provider_id,
        keyId: failure.key_id,
        actor,
        status: 'failed',
        reason: failure.reason,
        detail: failure.detail,
        source: target.source
      });
      failures.push(failure);
      continue;
    }
    let pinPolicy = null;
    try {
      pinPolicy = await resolveProviderJwksPinPolicy({
        root,
        providerId: target.provider.provider_id,
        keyId: target.key.key_id,
        endpointOrigin: target.source?.endpoint_origin ?? null,
        explicitPinHash: target.source?.pin_hash ?? null
      });
      if (pinPolicy.status === 'mismatch') {
        throw new Error(pinPolicy.detail);
      }
      const remoteJwks = await fetchRemoteJwksMaterial(refreshUrl, {
        keyId: target.key.key_id,
        pinHash: pinPolicy.effective_pin_hash,
        pinPolicyRef: pinPolicy.policy_ref,
        maxAgeDays: target.source?.max_age_days ?? 30,
        fetchedAt: now
      });
      await recordAnchorProviderKeyRefresh({
        root,
        providerId: target.provider.provider_id,
        keyId: target.key.key_id,
        actor,
        status: 'refreshed',
        publicKeyHash: sha256Hex(remoteJwks.publicKey),
        source: remoteJwks.source
      });
      const provider = providerMap.get(target.provider.provider_id);
      const nextKeys = provider.keys.map((key) => key.key_id === target.key.key_id
        ? {
            ...key,
            public_key: remoteJwks.publicKey,
            public_key_hash: sha256Hex(remoteJwks.publicKey),
            public_key_source: remoteJwks.source,
            updated_by: actor,
            updated_at: now
          }
        : key);
      const activeKey = selectActiveProviderKey(nextKeys, provider.key_id) ?? nextKeys.at(-1) ?? null;
      providerMap.set(provider.provider_id, {
        ...provider,
        key_id: activeKey?.key_id ?? provider.key_id ?? null,
        public_key: activeKey?.public_key ?? provider.public_key ?? null,
        public_key_hash: activeKey?.public_key_hash ?? provider.public_key_hash ?? null,
        public_key_source: activeKey?.public_key_source ?? provider.public_key_source ?? null,
        keys: nextKeys,
        updated_by: actor,
        updated_at: now
      });
      refreshed.push({
        provider_id: target.provider.provider_id,
        key_id: target.key.key_id,
        public_key_hash: sha256Hex(remoteJwks.publicKey),
        stale_after: remoteJwks.source.stale_after
      });
    } catch (error) {
      const failure = {
        provider_id: target.provider.provider_id,
        key_id: target.key.key_id,
        reason: classifyJwksRefreshFailure(error),
        detail: error.message
      };
      await recordAnchorProviderKeyRefresh({
        root,
        providerId: failure.provider_id,
        keyId: failure.key_id,
        actor,
        status: 'failed',
        reason: failure.reason,
        detail: failure.detail,
        source: summarizeJwksEndpoint(refreshUrl, {
          pinHash: pinPolicy?.effective_pin_hash ?? target.source?.pin_hash ?? null,
          pinPolicyRef: pinPolicy?.policy_ref ?? null,
          maxAgeDays: target.source?.max_age_days ?? 30
        })
      });
      failures.push(failure);
    }
  }
  if (refreshed.length > 0) {
    await writeJsonFile(trustPath, {
      schema_version: existing?.schema_version ?? 1,
      updated_at: now,
      updated_by: actor,
      providers: [...providerMap.values()].sort((a, b) => String(a.provider_id).localeCompare(String(b.provider_id)))
    });
  }
  return {
    status: failures.length > 0 ? 'stale_jwks_refresh_partial' : 'stale_jwks_refresh_complete',
    stale_key_count: targets.length,
    refreshed_count: refreshed.length,
    failed_count: failures.length,
    refreshed,
    failures,
    trust_path: trustPath
  };
}

export async function planAnchorProviderKeyRefreshRecovery({
  root,
  providerId = null,
  keyId = null,
  publicKeyJwksUrl = null,
  execute = false,
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const safeProviderId = providerId ? safeIdSegment(providerId, 'anchor provider id') : null;
  const normalizedKeyId = keyId ? requireNonEmptyString(keyId, 'anchor provider key id') : null;
  const harnessRoot = harnessPath(root);
  const trustBundle = await readAnchorProviderTrustBundle(harnessRoot);
  const refreshAudit = await collectAnchorProviderKeyRefreshAuditReport(harnessRoot);
  const unresolvedFailures = collectUnresolvedProviderKeyRefreshFailures(refreshAudit.refreshes, {
    providerId: safeProviderId,
    keyId: normalizedKeyId
  });
  const now = new Date().toISOString();
  const actions = unresolvedFailures.map((failure) =>
    buildProviderKeyRefreshRecoveryAction(failure, trustBundle, {
      explicitRefreshUrl: publicKeyJwksUrl ?? null
    })
  );
  const planHashInput = {
    actor,
    provider_id: safeProviderId,
    key_id: normalizedKeyId,
    execute,
    refresh_head_event_hash: refreshAudit.event_log.head_event_hash,
    action_refs: actions.map((action) => ({
      provider_id: action.provider_id,
      key_id: action.key_id,
      reason: action.reason,
      action: action.action,
      source_event_hash: action.source_event_hash
    }))
  };
  const planId = `jwks-refresh-recovery-${sha256Hex(planHashInput).slice(0, 16)}`;
  const planDir = join(harnessRoot, 'governance', 'recovery', 'provider-key-refresh');
  const planPath = join(planDir, `${planId}.json`);
  const planEvent = await recordAnchorProviderKeyRefreshRecovery({
    root,
    planId,
    actor,
    status: actions.length > 0 ? 'planned' : 'empty',
    actionCount: actions.length,
    executableActionCount: actions.filter((action) => action.auto_executable).length,
    unresolvedFailureCount: unresolvedFailures.length
  });
  let plan = {
    schema_version: 1,
    plan_type: 'anchor_provider_key_refresh_recovery',
    plan_id: planId,
    generated_at: now,
    actor,
    status: actions.length > 0 ? 'planned' : 'empty',
    filter: {
      provider_id: safeProviderId,
      key_id: normalizedKeyId
    },
    policy: {
      unresolved_failure_scope: 'latest_event_per_provider_key',
      automatic_actions: [
        'retry_refresh',
        'retry_with_explicit_endpoint'
      ],
      manual_actions: [
        'repair_refresh_endpoint',
        'rotate_or_rebind_key_id',
        'security_review_pin_policy',
        'manual_refresh_review'
      ]
    },
    summary: summarizeProviderKeyRefreshRecoveryActions(actions),
    actions,
    source: {
      refresh_event_log: refreshAudit.event_log.path,
      refresh_head_event_hash: refreshAudit.event_log.head_event_hash,
      trust_provider_count: trustBundle.providers.length
    },
    plan_event_hash: planEvent.event_hash,
    execution: null
  };
  await writeProviderKeyRefreshRecoveryPlan(root, plan);
  if (execute) {
    const execution = await executeProviderKeyRefreshRecoveryActions({
      root,
      actions,
      publicKeyJwksUrl,
      actor
    });
    const executionEvent = await recordAnchorProviderKeyRefreshRecovery({
      root,
      planId,
      actor,
      status: execution.status,
      actionCount: actions.length,
      executableActionCount: execution.executable_action_count,
      unresolvedFailureCount: unresolvedFailures.length,
      executedActionCount: execution.executed_action_count,
      detail: execution.detail
    });
    plan = {
      ...plan,
      status: execution.status,
      summary: {
        ...plan.summary,
        executed_action_count: execution.executed_action_count,
        execution_failed_count: execution.failed_count
      },
      execution: {
        ...execution,
        execution_event_hash: executionEvent.event_hash
      }
    };
    await writeProviderKeyRefreshRecoveryPlan(root, plan);
  }
  return {
    status: plan.status,
    plan_id: plan.plan_id,
    plan_path: planPath,
    unresolved_failure_count: unresolvedFailures.length,
    action_count: actions.length,
    executable_action_count: actions.filter((action) => action.auto_executable).length,
    executed_action_count: plan.execution?.executed_action_count ?? 0,
    failed_count: plan.execution?.failed_count ?? 0,
    actions,
    execution: plan.execution
  };
}

export async function installPackage({
  root,
  packageId,
  version = 'latest',
  scope = null,
  runtimeSchemaVersion = 1,
  request = 'Harness instance',
  environment = 'local',
  actor = 'agent',
  approver = 'human',
  instanceConfig = null
}) {
  const runtimeVersion = parsePositiveInteger(runtimeSchemaVersion, 'runtime schema version');
  const resolved = await resolvePackage({
    root,
    packageId,
    version,
    scope,
    allowDeprecated: false
  });
  const packageSchemaVersion = resolved.compatibility?.schema_version;
  if (packageSchemaVersion !== runtimeVersion) {
    throw new Error(
      `Package compatibility check failed: package schema ${packageSchemaVersion} is not compatible with runtime schema ${runtimeVersion}`
    );
  }
  const dependencyResolution = await resolvePackageDependencyGraph({
    root,
    rootPackage: resolved,
    dependencies: resolved.dependencies ?? [],
    runtimeSchemaVersion: runtimeVersion
  });
  validateDependencyGraphPolicy({
    dependencyGraph: dependencyResolution.dependencyGraph,
    policyBundle: resolved.policy_bundle ?? {}
  });
  const registryRef = {
    package_id: resolved.package_id,
    requested_version: resolved.requested_version,
    resolved_version: resolved.resolved_version,
    channel: resolved.channel,
    pin_scope: resolved.pin_scope,
    package_hash: resolved.package_hash,
    registry_record_path: resolved.registry_record_path,
    package_lock_path: resolved.package_lock_path,
    dependencies: dependencyResolution.dependencies,
    dependency_graph: dependencyResolution.dependencyGraph
  };
  const compatibility = {
    compatible: true,
    package_schema_version: packageSchemaVersion,
    runtime_schema_version: runtimeVersion,
    checked_at: new Date().toISOString()
  };
  const instance = await createInstance({
    root,
    packageLockPath: resolved.package_lock_path,
    request,
    environment,
    actor,
    approver,
    instanceConfig,
    registryRef,
    compatibility
  });
  await appendEvent(join(harnessPath(root), 'registry', 'events.jsonl'), {
    type: 'package.installed',
    actor: { actor_id: actor, actor_type: 'agent' },
    package_id: resolved.package_id,
    requested_version: resolved.requested_version,
    resolved_version: resolved.resolved_version,
    package_hash: resolved.package_hash,
    instance_id: instance.instanceId,
    instance_hash: instance.instanceHash,
    dependencies: registryRef.dependencies,
    dependency_graph: registryRef.dependency_graph,
    compatibility
  });
  return {
    status: 'installed',
    package_id: resolved.package_id,
    version: resolved.resolved_version,
    package_hash: resolved.package_hash,
    packageLockPath: resolved.package_lock_path,
    instanceId: instance.instanceId,
    instanceHash: instance.instanceHash,
    instanceLockPath: instance.instanceLockPath,
    registry_ref: registryRef,
    compatibility
  };
}

export async function anchorRegistryAuditLog({
  root,
  provider = 'local_file',
  providerUrl = null,
  subject = 'registry.events',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const registryRoot = join(harnessPath(root), 'registry');
  const eventsPath = join(registryRoot, 'events.jsonl');
  let events = [];
  try {
    events = await readEvents(eventsPath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  if (events.length === 0) {
    throw new Error('Registry audit log has no events to anchor');
  }
  const validation = await validateEventChain(eventsPath);
  if (!validation.ok) {
    throw new Error(`Registry audit log is invalid: ${validation.failures[0]?.message ?? 'validation failed'}`);
  }
  const anchorsDir = join(registryRoot, 'audit-anchors');
  const latestAnchor = await readJsonFile(join(anchorsDir, 'latest.json'), null);
  const headEvent = events.at(-1);
  const anchoredAt = new Date().toISOString();
  const anchorBody = {
    schema_version: 1,
    provider,
    subject,
    actor,
    event_log_path: eventsPath,
    event_count: events.length,
    head_seq: headEvent.seq,
    head_event_hash: headEvent.event_hash,
    previous_anchor_hash: latestAnchor?.anchor_hash ?? null,
    anchored_at: anchoredAt
  };
  const anchorHash = sha256Hex(anchorBody);
  const anchor = {
    ...anchorBody,
    anchor_id: `raa-${anchorHash.slice(0, 16)}`,
    anchor_hash: anchorHash,
    signature: {
      status: 'signed',
      algorithm: 'sha256-local',
      signer: 'harness-next-local',
      payload_hash: anchorHash,
      signature_hash: sha256Hex({ algorithm: 'sha256-local', payload_hash: anchorHash, signer: 'harness-next-local' }),
      signed_at: anchoredAt
    }
  };
  const remoteReceipt = await publishAnchorToRemoteProvider({
    providerUrl,
    anchorKind: 'registry_audit_log',
    anchor,
    actor
  });
  if (remoteReceipt) {
    anchor.remote_receipt = remoteReceipt;
  }
  await writeJsonFile(join(anchorsDir, `${anchor.anchor_id}.json`), anchor);
  await writeJsonFile(join(anchorsDir, 'latest.json'), {
    schema_version: 1,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider,
    subject,
    event_count: anchor.event_count,
    head_seq: anchor.head_seq,
    head_event_hash: anchor.head_event_hash,
    remote_receipt: summarizeRemoteAnchorReceipt(anchor.remote_receipt),
    previous_anchor_hash: anchor.previous_anchor_hash,
    anchored_at: anchor.anchored_at
  });
  return {
    status: 'anchored',
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider,
    subject,
    event_count: anchor.event_count,
    head_event_hash: anchor.head_event_hash,
    remote_receipt: summarizeRemoteAnchorReceipt(anchor.remote_receipt),
    previous_anchor_hash: anchor.previous_anchor_hash,
    anchor_path: join(anchorsDir, `${anchor.anchor_id}.json`),
    latest_anchor_path: join(anchorsDir, 'latest.json')
  };
}

export async function generateGovernanceAuditReport({
  root,
  runId = null,
  actor = 'runtime'
}) {
  await initWorkspace({ root });
  const harnessRoot = harnessPath(root);
  const anchorProviderTrust = await readAnchorProviderTrustBundle(harnessRoot);
  const providerJwksPinPolicies = await collectProviderJwksPinPolicyAuditReport({ root, harnessRoot });
  const registry = await collectRegistryAuditReport(harnessRoot, anchorProviderTrust);
  const reportAnchors = await collectGovernanceReportAnchorAuditReport(harnessRoot, anchorProviderTrust);
  const providerKeyRefreshes = await collectAnchorProviderKeyRefreshAuditReport(harnessRoot);
  const providerKeyRefreshRecoveries = await collectAnchorProviderKeyRefreshRecoveryAuditReport(harnessRoot);
  const providerKeyStatuses = await collectAnchorProviderKeyStatusAuditReport(harnessRoot);
  const providerX509Verifications = await collectAnchorProviderX509VerificationAuditReport(harnessRoot);
  const anchorReceiptVerifications = await collectAnchorReceiptVerificationAuditReport(harnessRoot);
  const formalizedEvolutionGovernance = await collectFormalizedEvolutionGovernanceAuditReport(harnessRoot);
  const cloudConfigs = await collectCloudConfigAuditReport({ root });
  cloudConfigs.default_policy_sets = collectProjectProfileDefaultPolicySetAudit({
    cloudConfigs,
    formalizedEvolutionGovernance,
    registry
  });
  const instances = await collectInstanceAuditReport(harnessRoot);
  const lifecycleRecoveries = await collectLifecycleRecoveryAuditReport({ root, harnessRoot });
  const taskScheduler = await collectTaskSchedulerAuditReport(harnessRoot);
  const runIds = runId
    ? [await resolveRunId(root, runId)]
    : await listDirNames(join(harnessRoot, 'runs'));
  const runs = [];
  for (const id of runIds) {
    runs.push(await collectRunAuditReport({ root, runId: id }));
  }
  const findings = assignAuditFindingIds(summarizeAuditFindings({
    registry,
    reportAnchors,
    providerKeyRefreshes,
    providerKeyRefreshRecoveries,
    providerKeyStatuses,
    providerJwksPinPolicies,
    providerX509Verifications,
    anchorReceiptVerifications,
    formalizedEvolutionGovernance,
    cloudConfigs,
    lifecycleRecoveries,
    taskScheduler,
    anchorProviderTrust,
    runs
  }));
  const generatedAt = new Date().toISOString();
  const body = {
    schema_version: 1,
    report_type: 'governance_audit',
    generated_at: generatedAt,
    actor,
    workspace: {
      root,
      harness_root: harnessRoot
    },
    scope: {
      run_id: runId ? runIds[0] : null,
      run_count: runs.length
    },
    registry,
    report_anchors: reportAnchors,
    anchor_provider_trust: summarizeAnchorProviderTrustBundle(anchorProviderTrust),
    anchor_provider_jwks_pin_policies: providerJwksPinPolicies,
    anchor_provider_key_refreshes: providerKeyRefreshes,
    anchor_provider_key_refresh_recoveries: providerKeyRefreshRecoveries,
    anchor_provider_key_statuses: providerKeyStatuses,
    anchor_provider_x509_verifications: providerX509Verifications,
    anchor_receipt_verifications: anchorReceiptVerifications,
    formalized_evolution_governance: formalizedEvolutionGovernance,
    cloud_configs: cloudConfigs,
    lifecycle_recoveries: lifecycleRecoveries,
    task_scheduler: taskScheduler,
    instances,
    runs,
    findings,
    coverage: summarizeAuditReportCoverage({
      registry,
      reportAnchors,
      providerKeyRefreshes,
      providerKeyRefreshRecoveries,
      providerKeyStatuses,
      providerJwksPinPolicies,
      providerX509Verifications,
      anchorReceiptVerifications,
      formalizedEvolutionGovernance,
      cloudConfigs,
      lifecycleRecoveries,
      taskScheduler,
      anchorProviderTrust,
      instances,
      runs,
      findings
    })
  };
  const reportHash = sha256Hex(body);
  const report = {
    ...body,
    report_id: `gar-${reportHash.slice(0, 16)}`,
    report_hash: reportHash
  };
  const reportsDir = join(harnessRoot, 'reports', 'governance-audit');
  const reportPath = join(reportsDir, `${report.report_id}.json`);
  await writeJsonFile(reportPath, report);
  await writeJsonFile(join(reportsDir, 'latest.json'), {
    schema_version: 1,
    report_id: report.report_id,
    report_hash: report.report_hash,
    report_path: reportPath,
    generated_at: generatedAt,
    actor,
    scope: report.scope,
    coverage: report.coverage,
    finding_count: findings.length,
    status: report.coverage.status
  });
  for (const auditedRun of runs) {
    const runDir = runPath(root, auditedRun.run_id);
    await appendEvent(join(runDir, 'events.jsonl'), {
      run_id: auditedRun.run_id,
      type: 'governance.audit_report_generated',
      actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
      result: {
        status: report.coverage.status,
        report_id: report.report_id,
        report_hash: report.report_hash,
        report_path: reportPath,
        finding_count: findings.filter((finding) => finding.run_id == null || finding.run_id === auditedRun.run_id).length
      }
    });
    await writeState(runDir);
  }
  return {
    status: report.coverage.status,
    report_id: report.report_id,
    report_hash: report.report_hash,
    report_path: reportPath,
    latest_report_path: join(reportsDir, 'latest.json'),
    finding_count: findings.length,
    coverage: report.coverage,
    findings,
    registry: report.registry,
    cloud_configs: report.cloud_configs,
    task_scheduler: report.task_scheduler,
    lifecycle_recoveries: report.lifecycle_recoveries,
    formalized_evolution_governance: report.formalized_evolution_governance
  };
}

export async function anchorGovernanceAuditReport({
  root,
  reportId = 'latest',
  provider = 'local_append_only',
  providerUrl = null,
  subject = 'governance.audit_report',
  actor = 'system'
}) {
  await initWorkspace({ root });
  const harnessRoot = harnessPath(root);
  const reportsDir = join(harnessRoot, 'reports', 'governance-audit');
  const latest = await readJsonFile(join(reportsDir, 'latest.json'), null);
  const resolvedReportId = reportId === 'latest'
    ? latest?.report_id
    : safeIdSegment(reportId, 'report id');
  const reportPath = reportId === 'latest'
    ? latest?.report_path
    : join(reportsDir, `${resolvedReportId}.json`);
  if (!resolvedReportId || !reportPath) {
    throw new Error(`Governance Audit Report not found: ${reportId}`);
  }
  const report = await readJsonFile(reportPath, null);
  if (!report) {
    throw new Error(`Governance Audit Report not found: ${resolvedReportId}`);
  }
  assertGovernanceAuditReportHash(report);

  const anchorsDir = join(reportsDir, 'anchors');
  const latestAnchor = await readJsonFile(join(anchorsDir, 'latest.json'), null);
  const anchoredAt = new Date().toISOString();
  const anchorBody = {
    schema_version: 1,
    provider,
    subject,
    actor,
    report_id: report.report_id,
    report_hash: report.report_hash,
    report_path: reportPath,
    report_status: report.coverage?.status ?? null,
    finding_count: report.findings?.length ?? report.coverage?.finding_count ?? 0,
    generated_at: report.generated_at,
    previous_anchor_hash: latestAnchor?.anchor_hash ?? null,
    anchored_at: anchoredAt
  };
  const anchorHash = sha256Hex(anchorBody);
  const anchor = {
    ...anchorBody,
    anchor_id: `gara-${anchorHash.slice(0, 16)}`,
    anchor_hash: anchorHash,
    signature: {
      status: 'signed',
      algorithm: 'sha256-local',
      signer: 'harness-next-local',
      payload_hash: anchorHash,
      signature_hash: sha256Hex({ algorithm: 'sha256-local', payload_hash: anchorHash, signer: 'harness-next-local' }),
      signed_at: anchoredAt
    }
  };
  const remoteReceipt = await publishAnchorToRemoteProvider({
    providerUrl,
    anchorKind: 'governance_audit_report',
    anchor,
    actor
  });
  if (remoteReceipt) {
    anchor.remote_receipt = remoteReceipt;
  }
  await writeJsonFile(join(anchorsDir, `${anchor.anchor_id}.json`), anchor);
  const anchorSummary = summarizeGovernanceReportAnchor(anchor);
  await writeJsonFile(join(anchorsDir, 'latest.json'), anchorSummary);

  const anchoredReport = {
    ...report,
    anchors: {
      latest: anchorSummary,
      anchor_count: await countJsonFiles(anchorsDir, { exclude: ['latest.json'] })
    }
  };
  await writeJsonFile(reportPath, anchoredReport);
  if (latest?.report_id === report.report_id) {
    await writeJsonFile(join(reportsDir, 'latest.json'), {
      ...latest,
      latest_anchor: anchorSummary
    });
  }

  for (const auditedRun of report.runs ?? []) {
    const runDir = runPath(root, auditedRun.run_id);
    await appendEvent(join(runDir, 'events.jsonl'), {
      run_id: auditedRun.run_id,
      type: 'governance.audit_report_anchored',
      actor: { actor_id: actor, actor_type: actor === 'system' ? 'system' : 'user' },
      result: {
        status: 'anchored',
        report_id: report.report_id,
        report_hash: report.report_hash,
        anchor_id: anchor.anchor_id,
        anchor_hash: anchor.anchor_hash,
        provider
      }
    });
    await writeState(runDir);
  }

  return {
    status: 'anchored',
    report_id: report.report_id,
    report_hash: report.report_hash,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider,
    subject,
    remote_receipt: summarizeRemoteAnchorReceipt(anchor.remote_receipt),
    previous_anchor_hash: anchor.previous_anchor_hash,
    anchor_path: join(anchorsDir, `${anchor.anchor_id}.json`),
    latest_anchor_path: join(anchorsDir, 'latest.json')
  };
}

export async function verifyRemoteAnchorReceipt({
  root,
  anchorKind = 'registry_audit_log',
  anchorId = 'latest',
  providerUrl,
  actor = 'cli'
}) {
  await initWorkspace({ root });
  const harnessRoot = harnessPath(root);
  const normalizedAnchorKind = normalizeReceiptAnchorKind(anchorKind);
  const anchor = await readReceiptAnchorForVerification({ harnessRoot, anchorKind: normalizedAnchorKind, anchorId });
  if (!anchor.remote_receipt) {
    throw new Error(`Anchor has no remote receipt: ${anchor.anchor_id}`);
  }
  const requestedAt = new Date().toISOString();
  const endpoint = new URL(requireNonEmptyString(providerUrl, 'receipt verification provider URL'));
  endpoint.searchParams.set('receipt_id', anchor.remote_receipt.receipt_id);
  endpoint.searchParams.set('anchor_id', anchor.anchor_id);
  endpoint.searchParams.set('anchor_hash', anchor.anchor_hash);
  const endpointSummary = summarizeReceiptVerificationEndpoint(endpoint);
  const failures = [];
  let body = {};
  let httpStatus = null;
  try {
    const response = await fetch(endpoint, { headers: { accept: 'application/json' } });
    httpStatus = response.status;
    const text = await response.text();
    if (!response.ok) {
      failures.push(`receipt.online_http_${response.status}`);
    }
    if (text.trim() !== '') {
      try {
        body = JSON.parse(text);
      } catch (error) {
        failures.push(`receipt.online_invalid_json:${error.message}`);
      }
    }
  } catch (error) {
    failures.push('receipt.online_fetch_failed');
  }
  const returnedReceipt = body.receipt && typeof body.receipt === 'object'
    ? body.receipt
    : body.remote_receipt && typeof body.remote_receipt === 'object'
      ? body.remote_receipt
      : null;
  const inclusionProof = body.inclusion_proof && typeof body.inclusion_proof === 'object' ? body.inclusion_proof : null;
  if (!returnedReceipt) {
    failures.push('receipt.online_receipt_missing');
  } else {
    failures.push(...compareRemoteReceipts(anchor.remote_receipt, returnedReceipt));
    const verification = verifyAnchorAuditRecord({ ...anchor, remote_receipt: returnedReceipt }, await readAnchorProviderTrustBundle(harnessRoot));
    failures.push(...verification.failures.map((failure) => `receipt.online_${failure}`));
  }
  const proofVerification = verifyReceiptInclusionProof({
    receipt: returnedReceipt ?? anchor.remote_receipt,
    proof: inclusionProof
  });
  failures.push(...proofVerification.failures);
  const status = failures.length === 0 ? 'verified' : 'failed';
  const event = await appendEvent(anchorReceiptVerificationEventsPath(root), {
    type: 'anchor_receipt.online_verification',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    anchor_kind: normalizedAnchorKind,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    receipt_id: anchor.remote_receipt.receipt_id,
    receipt_hash: anchor.remote_receipt.receipt_hash,
    status,
    failures,
    http_status: httpStatus,
    endpoint: endpointSummary,
    inclusion_proof: proofVerification.summary,
    requested_at: requestedAt,
    verified_at: new Date().toISOString()
  });
  return {
    status,
    anchor_kind: normalizedAnchorKind,
    anchor_id: anchor.anchor_id,
    receipt_id: anchor.remote_receipt.receipt_id,
    failure_count: failures.length,
    failures,
    inclusion_proof: proofVerification.summary,
    verification_event_hash: event.event_hash
  };
}

export async function listPackages({ root }) {
  await initWorkspace({ root });
  const registryRoot = join(harnessPath(root), 'registry', 'packages');
  const packageIds = await listDirNames(registryRoot);
  const packages = [];
  for (const packageId of packageIds) {
    const versionsDir = join(registryRoot, packageId, 'versions');
    const channelDir = join(registryRoot, packageId, 'channels');
    const versionFiles = (await listFileNames(versionsDir)).filter((name) => name.endsWith('.json'));
    const versions = [];
    for (const fileName of versionFiles) {
      const record = await readJsonFile(join(versionsDir, fileName));
      versions.push({
        version: record.version,
        package_hash: record.package_hash,
        status: record.status
      });
    }
    const latest = await readJsonFile(join(channelDir, 'latest.json'), null);
    packages.push({
      package_id: packageId,
      versions: versions.sort((a, b) => a.version.localeCompare(b.version)),
      latest: latest?.version ?? null
    });
  }
  return { packages };
}

export async function createInstance({
  root,
  packageLockPath,
  request,
  environment = 'local',
  actor = 'agent',
  approver = 'human',
  instanceConfig = null,
  repoSet = null,
  branch = null,
  workspaceRoot = null,
  targetPaths = null,
  permissions = null,
  adapterBindings = null,
  secretProfile = null,
  policyOverrides = null,
  deliverySettings = null,
  registryRef = null,
  compatibility = null,
  sourceRef = null
}) {
  await initWorkspace({ root });
  const packageLock = await readJsonFile(packageLockPath);
  const binding = normalizeInstanceBinding({
    root,
    environment,
    actor,
    approver,
    instanceConfig,
    repoSet,
    branch,
    workspaceRoot,
    targetPaths,
    permissions,
    adapterBindings,
    secretProfile,
    policyOverrides,
    deliverySettings
  });
  const body = {
    schema_version: 1,
    package_hash: packageLock.package_hash,
    package_ref: {
      package_id: packageLock.package_id,
      version: packageLock.version
    },
    package_lock_path: packageLockPath,
    ...(registryRef ? { registry_ref: registryRef } : {}),
    ...(compatibility ? { compatibility } : {}),
    ...(sourceRef ? { source_ref: sourceRef } : {}),
    request,
    repo_set: binding.repo_set,
    branch: binding.branch,
    workspace: binding.workspace,
    target_paths: binding.target_paths,
    environment: binding.environment,
    actors: binding.actors,
    approvers: binding.approvers,
    permissions: binding.permissions,
    adapter_bindings: binding.adapter_bindings,
    secret_profile: binding.secret_profile,
    policy_overrides: binding.policy_overrides,
    delivery_settings: binding.delivery_settings
  };
  const instanceHash = sha256Hex(body);
  const instanceId = `inst-${instanceHash.slice(0, 12)}`;
  const lock = {
    ...body,
    instance_id: instanceId,
    instance_hash: instanceHash
  };
  const instanceDir = join(harnessPath(root), 'instances', instanceId);
  const instanceLockPath = join(instanceDir, 'instance.lock.json');
  await writeJsonFile(instanceLockPath, lock);
  return { instanceId, instanceHash, instanceLockPath, lock };
}

export async function createInstanceWizard({
  root,
  changeId = null,
  packageLockPath = null,
  request = null,
  environment = 'local',
  actor = 'agent',
  approver = 'human',
  instanceConfig = null
}) {
  await initWorkspace({ root });
  const resolved = await resolveInstanceWizardPackageLock({ root, changeId, packageLockPath });
  const wizardRequest = stringOrDefault(
    request,
    resolved.change?.title ? `Instance for ${resolved.change.title}` : 'Harness instance wizard'
  );
  const sourceRef = {
    kind: resolved.change_id ? 'change_workspace' : 'package_lock',
    change_id: resolved.change_id ?? null,
    template_ref: resolved.change?.template_ref ?? resolved.instantiation?.template_ref ?? null,
    package_ref: {
      package_id: resolved.packageLock.package_id,
      version: resolved.packageLock.version,
      package_hash: resolved.packageLock.package_hash
    },
    package_lock_path: resolved.packageLockPath
  };
  const created = await createInstance({
    root,
    packageLockPath: resolved.packageLockPath,
    request: wizardRequest,
    environment,
    actor,
    approver,
    instanceConfig,
    sourceRef
  });
  const now = new Date().toISOString();
  const wizardRecord = {
    schema_version: 1,
    status: 'instance_wizard_completed',
    change_id: resolved.change_id ?? null,
    source_ref: sourceRef,
    instance_id: created.instanceId,
    instance_hash: created.instanceHash,
    instance_lock_path: created.instanceLockPath,
    package_lock_path: resolved.packageLockPath,
    package_ref: sourceRef.package_ref,
    created_by: actor,
    created_at: now
  };
  await writeJsonFile(join(harnessPath(root), 'instances', created.instanceId, 'wizard.json'), wizardRecord);
  if (resolved.change_id) {
    await writeJsonFile(join(harnessPath(root), 'changes', resolved.change_id, 'instance.wizard.json'), wizardRecord);
  }
  return {
    status: 'instance_wizard_completed',
    change_id: resolved.change_id ?? null,
    package_id: resolved.packageLock.package_id,
    version: resolved.packageLock.version,
    package_hash: resolved.packageLock.package_hash,
    packageLockPath: resolved.packageLockPath,
    instanceId: created.instanceId,
    instanceHash: created.instanceHash,
    instanceLockPath: created.instanceLockPath,
    wizardPath: join(harnessPath(root), 'instances', created.instanceId, 'wizard.json'),
    changeWizardPath: resolved.change_id ? join(harnessPath(root), 'changes', resolved.change_id, 'instance.wizard.json') : null,
    source_ref: sourceRef
  };
}

function normalizeInstanceBinding({
  root,
  environment,
  actor,
  approver,
  instanceConfig,
  repoSet,
  branch,
  workspaceRoot,
  targetPaths,
  permissions,
  adapterBindings,
  secretProfile,
  policyOverrides,
  deliverySettings
}) {
  const config = instanceConfig && typeof instanceConfig === 'object' ? instanceConfig : {};
  const normalizedWorkspaceRoot = config.workspace_root ?? config.workspace?.root ?? workspaceRoot ?? root;
  return {
    repo_set: normalizeRepoSet(config.repo_set ?? repoSet, root),
    branch: stringOrDefault(config.branch ?? branch, 'current'),
    workspace: {
      root: resolveWorkspacePath(root, normalizedWorkspaceRoot),
      mode: stringOrDefault(config.workspace?.mode, 'local')
    },
    target_paths: normalizeTargetPaths(root, config.target_paths ?? targetPaths),
    environment: stringOrDefault(config.environment ?? environment, 'local'),
    actors: normalizeActors(config.actors, actor),
    approvers: normalizeApprovers(config.approvers, approver),
    permissions: normalizePermissions(config.permissions ?? permissions),
    adapter_bindings: normalizeInstanceAdapterBindings(config.adapter_bindings ?? adapterBindings),
    secret_profile: normalizeSecretProfile(config.secret_profile ?? secretProfile),
    policy_overrides: normalizePolicyOverrides(config.policy_overrides ?? policyOverrides),
    delivery_settings: normalizeDeliverySettings(config.delivery_settings ?? deliverySettings)
  };
}

async function resolveInstanceWizardPackageLock({ root, changeId = null, packageLockPath = null }) {
  if (packageLockPath) {
    const packageLock = await readJsonFile(packageLockPath);
    assertPackageLockHash(packageLock);
    return {
      packageLockPath,
      packageLock,
      change_id: null,
      change: null,
      instantiation: null
    };
  }
  if (!changeId) {
    throw new Error('Instance wizard requires changeId or packageLockPath');
  }
  const safeChangeId = safeIdSegment(changeId, 'change id');
  const changeDir = join(harnessPath(root), 'changes', safeChangeId);
  const change = await readJsonFile(join(changeDir, 'change.json'), null);
  const instantiation = await readJsonFile(join(changeDir, 'template.instantiation.json'), null);
  const instantiationPackageLockPath = instantiation?.package_lock_path ?? null;
  if (instantiationPackageLockPath) {
    const packageLock = await readJsonFile(instantiationPackageLockPath);
    assertPackageLockHash(packageLock);
    return {
      packageLockPath: instantiationPackageLockPath,
      packageLock,
      change_id: safeChangeId,
      change,
      instantiation
    };
  }
  const spec = await readJsonFile(join(changeDir, 'package.spec.json'), null);
  if (!spec) {
    throw new Error(`Change workspace package spec not found: ${safeChangeId}`);
  }
  const compiled = await compilePackage({ root, spec });
  return {
    packageLockPath: compiled.packageLockPath,
    packageLock: compiled.lock,
    change_id: safeChangeId,
    change,
    instantiation
  };
}

function normalizeRepoSet(repoSet, root) {
  const repos = Array.isArray(repoSet) && repoSet.length > 0
    ? repoSet
    : [{ repo_id: 'primary', root, role: 'primary' }];
  return repos.map((repo, index) => ({
    repo_id: safeIdSegment(repo.repo_id ?? (index === 0 ? 'primary' : `repo-${index + 1}`), 'repo id'),
    root: resolveWorkspacePath(root, repo.root ?? root),
    branch: repo.branch ?? null,
    role: repo.role ?? (index === 0 ? 'primary' : 'dependency')
  }));
}

function normalizeTargetPaths(root, targetPaths) {
  const paths = Array.isArray(targetPaths) && targetPaths.length > 0 ? targetPaths : ['.'];
  return paths.map((targetPath) => normalizeRelativeWorkspacePath(root, targetPath, 'target path'));
}

function normalizeActors(actors, fallbackActor) {
  const entries = Array.isArray(actors) && actors.length > 0
    ? actors
    : [{ actor_id: fallbackActor, actor_type: 'agent' }];
  return entries.map((actor) => ({
    actor_id: String(actor.actor_id ?? 'agent'),
    actor_type: String(actor.actor_type ?? 'agent'),
    role: actor.role ?? null
  }));
}

function normalizeApprovers(approvers, fallbackApprover) {
  const entries = Array.isArray(approvers) && approvers.length > 0
    ? approvers
    : [{ actor_id: fallbackApprover, actor_type: 'human', role: 'approver' }];
  return entries.map((approver) => ({
    actor_id: String(approver.actor_id ?? 'human'),
    actor_type: String(approver.actor_type ?? 'human'),
    role: approver.role ?? 'approver'
  }));
}

function normalizePermissions(permissions) {
  const entries = Array.isArray(permissions) && permissions.length > 0
    ? permissions
    : [{ capability: '*', resource_scope: 'repo', effect: 'allow', enforceability: 'observed' }];
  return entries.map((permission) => ({
    capability: String(permission.capability ?? '*'),
    resource_scope: String(permission.resource_scope ?? 'repo'),
    effect: String(permission.effect ?? 'allow'),
    enforceability: String(permission.enforceability ?? 'observed')
  }));
}

function normalizeInstanceAdapterBindings(adapterBindings) {
  const entries = Array.isArray(adapterBindings) && adapterBindings.length > 0
    ? adapterBindings
    : [{ adapter_id: 'codeagentcli', kind: 'runtime_host', trust_level: 'local' }];
  return entries.map((binding) => ({
    adapter_id: safeIdSegment(binding.adapter_id ?? 'codeagentcli', 'adapter id'),
    kind: String(binding.kind ?? 'runtime_host'),
    trust_level: String(binding.trust_level ?? 'local'),
    operations: Array.isArray(binding.operations) ? binding.operations.map(String) : []
  }));
}

function normalizeSecretProfile(secretProfile) {
  if (!secretProfile) {
    return { profile_id: 'none', required: false, refs: [] };
  }
  return {
    profile_id: safeIdSegment(secretProfile.profile_id ?? 'default', 'secret profile id'),
    required: Boolean(secretProfile.required ?? false),
    refs: Array.isArray(secretProfile.refs) ? secretProfile.refs.map(String).sort() : []
  };
}

function normalizePolicyOverrides(policyOverrides) {
  return policyOverrides && typeof policyOverrides === 'object'
    ? structuredClone(policyOverrides)
    : { rules: [] };
}

function normalizeDeliverySettings(deliverySettings) {
  return deliverySettings && typeof deliverySettings === 'object'
    ? structuredClone(deliverySettings)
    : { mode: 'manual', auto_advance: false };
}

function resolveWorkspacePath(root, candidatePath) {
  const base = resolve(root);
  const target = resolve(base, candidatePath ?? '.');
  const relativePath = relative(base, target);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error('Instance workspace path must stay within the harness root');
  }
  return target;
}

function normalizeRelativeWorkspacePath(root, candidatePath, label) {
  const base = resolve(root);
  const target = resolve(base, candidatePath ?? '.');
  const relativePath = relative(base, target);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error(`Instance ${label} must stay within the harness root`);
  }
  return relativePath === '' ? '.' : relativePath.replaceAll('\\', '/');
}

function stringOrDefault(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value : fallback;
}

async function appendLifecycleStep({ eventsPath, lifecycleId, actor, phase, result }) {
  return appendEvent(eventsPath, {
    lifecycle_id: lifecycleId,
    type: `lifecycle.${phase}`,
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'agent' },
    result
  });
}

export async function startLifecycleRun({
  root,
  spec = null,
  packageLockPath = null,
  publish = true,
  channel = 'latest',
  source = 'lifecycle',
  request = 'Harness lifecycle run',
  runId = null,
  lifecycleId = null,
  environment = 'local',
  actor = 'lifecycle',
  approver = 'human',
  instanceConfig = null
}) {
  await initWorkspace({ root });
  const startedAt = new Date().toISOString();
  const lifecycleSeed = {
    request,
    run_id: runId ?? null,
    package_lock_path: packageLockPath ?? null,
    spec_hash: spec ? sha256Hex(spec) : null,
    started_at: startedAt
  };
  const safeLifecycleId = safeIdSegment(lifecycleId ?? `lc-${sha256Hex(lifecycleSeed).slice(0, 16)}`, 'lifecycle id');
  const lifecycleDir = join(harnessPath(root), 'lifecycle', safeLifecycleId);
  const eventsPath = join(lifecycleDir, 'events.jsonl');
  await ensureDir(lifecycleDir);
  await appendLifecycleStep({
    eventsPath,
    lifecycleId: safeLifecycleId,
    actor,
    phase: 'started',
    result: { status: 'running', request, source }
  });

  let compiled = null;
  let resolvedPackageLockPath = packageLockPath;
  if (!resolvedPackageLockPath) {
    compiled = await compilePackage({ root, spec: spec ?? defaultSpec() });
    resolvedPackageLockPath = compiled.packageLockPath;
    await appendLifecycleStep({
      eventsPath,
      lifecycleId: safeLifecycleId,
      actor,
      phase: 'package_compiled',
      result: {
        status: 'completed',
        package_id: compiled.packageId,
        version: compiled.version,
        package_hash: compiled.packageHash,
        package_lock_path: compiled.packageLockPath
      }
    });
  } else {
    const selectedLock = await readJsonFile(resolvedPackageLockPath);
    await appendLifecycleStep({
      eventsPath,
      lifecycleId: safeLifecycleId,
      actor,
      phase: 'package_selected',
      result: {
        status: 'completed',
        package_id: selectedLock.package_id,
        version: selectedLock.version,
        package_hash: selectedLock.package_hash,
        package_lock_path: resolvedPackageLockPath
      }
    });
  }

  let published = null;
  let instancePackageLockPath = resolvedPackageLockPath;
  let registryRef = null;
  if (publish) {
    published = await publishPackage({
      root,
      packageLockPath: resolvedPackageLockPath,
      channel,
      source
    });
    instancePackageLockPath = published.package_lock_path;
    registryRef = {
      package_id: published.package_id,
      version: published.version,
      channel: published.channel,
      package_hash: published.package_hash,
      package_lock_path: published.package_lock_path
    };
    await appendLifecycleStep({
      eventsPath,
      lifecycleId: safeLifecycleId,
      actor,
      phase: 'package_published',
      result: {
        status: published.status,
        package_id: published.package_id,
        version: published.version,
        channel: published.channel,
        package_hash: published.package_hash,
        package_lock_path: published.package_lock_path
      }
    });
  }

  const packageLock = await readJsonFile(instancePackageLockPath);
  const instance = await createInstance({
    root,
    packageLockPath: instancePackageLockPath,
    request,
    environment,
    actor,
    approver,
    instanceConfig,
    registryRef,
    sourceRef: {
      kind: 'lifecycle_orchestrator',
      lifecycle_id: safeLifecycleId,
      package_lock_path: instancePackageLockPath,
      source
    }
  });
  await appendLifecycleStep({
    eventsPath,
    lifecycleId: safeLifecycleId,
    actor,
    phase: 'instance_created',
    result: {
      status: 'completed',
      instance_id: instance.instanceId,
      instance_hash: instance.instanceHash,
      instance_lock_path: instance.instanceLockPath
    }
  });

  const run = await startRun({
    root,
    runId: runId ?? `run-${safeLifecycleId}`,
    request,
    packageLockPath: instancePackageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  await appendLifecycleStep({
    eventsPath,
    lifecycleId: safeLifecycleId,
    actor,
    phase: 'run_started',
    result: {
      status: 'running',
      run_id: run.runId,
      run_dir: run.runDir
    }
  });

  const lifecycle = {
    schema_version: 1,
    lifecycle_id: safeLifecycleId,
    status: 'running',
    request,
    source,
    actor,
    started_at: startedAt,
    updated_at: new Date().toISOString(),
    package: {
      package_id: packageLock.package_id,
      version: packageLock.version,
      package_hash: packageLock.package_hash,
      package_lock_path: instancePackageLockPath,
      source_package_lock_path: resolvedPackageLockPath,
      registry_record_path: published?.registry_record_path ?? null,
      channel: published?.channel ?? null,
      published: Boolean(published)
    },
    instance: {
      instance_id: instance.instanceId,
      instance_hash: instance.instanceHash,
      instance_lock_path: instance.instanceLockPath
    },
    run: {
      run_id: run.runId,
      run_dir: run.runDir,
      status: 'running'
    },
    events_path: eventsPath
  };
  await writeJsonFile(join(lifecycleDir, 'lifecycle.json'), lifecycle);
  await writeJsonFile(join(lifecycleDir, 'latest.json'), lifecycle);
  await writeJsonFile(join(harnessPath(root), 'lifecycle', 'latest.json'), {
    schema_version: 1,
    lifecycle_id: safeLifecycleId,
    lifecycle_path: join(lifecycleDir, 'lifecycle.json'),
    status: lifecycle.status,
    run_id: run.runId,
    updated_at: lifecycle.updated_at
  });
  await writeJsonFile(join(run.runDir, 'lifecycle_ref.json'), {
    schema_version: 1,
    lifecycle_id: safeLifecycleId,
    lifecycle_path: join(lifecycleDir, 'lifecycle.json'),
    events_path: eventsPath
  });

  return lifecycle;
}

export async function recoverLifecycleRun({
  root,
  lifecycleId = 'latest',
  actor = 'runtime',
  execute = false,
  retryStale = true
}) {
  await initWorkspace({ root });
  const { lifecycle, lifecyclePath, lifecycleDir, eventsPath } = await readLifecycleRecord(root, lifecycleId);
  const runId = lifecycle.run?.run_id;
  if (!runId) {
    throw new Error(`Lifecycle does not have a run to recover: ${lifecycle.lifecycle_id}`);
  }
  const startedAt = new Date().toISOString();
  const recoveryId = `lcr-${sha256Hex({
    lifecycle_id: lifecycle.lifecycle_id,
    run_id: runId,
    started_at: startedAt
  }).slice(0, 16)}`;
  const analysis = await analyzeLifecycleRecoveryForRuntime({ root, runId });
  await appendLifecycleStep({
    eventsPath,
    lifecycleId: lifecycle.lifecycle_id,
    actor,
    phase: 'recovery_started',
    result: {
      status: execute ? 'running' : 'planned',
      recovery_id: recoveryId,
      run_id: runId,
      recovery_status: analysis.status,
      recommended_actions: analysis.recommended_actions
    }
  });

  const actionResults = [];
  for (const action of analysis.recommended_actions) {
    const actionResult = await executeLifecycleRecoveryAction({
      root,
      runId,
      actor,
      action,
      execute,
      retryStale
    });
    actionResults.push(actionResult);
    await appendLifecycleStep({
      eventsPath,
      lifecycleId: lifecycle.lifecycle_id,
      actor,
      phase: 'recovery_action_completed',
      result: {
        status: actionResult.status,
        recovery_id: recoveryId,
        run_id: runId,
        action
      }
    });
  }

  const completedAt = new Date().toISOString();
  const status = summarizeLifecycleRecoveryExecutionStatus({ execute, actionResults, analysis });
  const record = {
    schema_version: 1,
    recovery_id: recoveryId,
    lifecycle_id: lifecycle.lifecycle_id,
    run_id: runId,
    status,
    mode: execute ? 'execute' : 'plan',
    actor,
    started_at: startedAt,
    completed_at: completedAt,
    analysis,
    actions: actionResults
  };
  const recoveryDir = join(lifecycleDir, 'recovery');
  await ensureDir(recoveryDir);
  const recoveryPath = join(recoveryDir, `${recoveryId}.json`);
  await writeJsonFile(recoveryPath, record);
  await writeJsonFile(join(recoveryDir, 'latest.json'), record);
  const updatedLifecycle = {
    ...lifecycle,
    updated_at: completedAt,
    latest_recovery: {
      recovery_id: recoveryId,
      status,
      mode: record.mode,
      recovery_path: recoveryPath,
      completed_at: completedAt
    }
  };
  await writeJsonFile(lifecyclePath, updatedLifecycle);
  await writeJsonFile(join(lifecycleDir, 'latest.json'), updatedLifecycle);
  await writeJsonFile(join(harnessPath(root), 'lifecycle', 'latest.json'), {
    schema_version: 1,
    lifecycle_id: lifecycle.lifecycle_id,
    lifecycle_path: lifecyclePath,
    status: updatedLifecycle.status,
    run_id: runId,
    updated_at: updatedLifecycle.updated_at
  });
  await appendLifecycleStep({
    eventsPath,
    lifecycleId: lifecycle.lifecycle_id,
    actor,
    phase: 'recovery_completed',
    result: {
      status,
      recovery_id: recoveryId,
      run_id: runId,
      action_count: actionResults.length
    }
  });
  return { ...record, recovery_path: recoveryPath };
}

async function readLifecycleRecord(root, lifecycleId) {
  const lifecycleRoot = join(harnessPath(root), 'lifecycle');
  const latest = await readJsonFile(join(lifecycleRoot, 'latest.json'), null);
  const lifecyclePath = lifecycleId === 'latest'
    ? latest?.lifecycle_path
    : join(lifecycleRoot, safeIdSegment(lifecycleId, 'lifecycle id'), 'lifecycle.json');
  const lifecycle = lifecyclePath ? await readJsonFile(lifecyclePath, null) : null;
  if (!lifecycle) {
    throw new Error(`Lifecycle record not found: ${lifecycleId}`);
  }
  return {
    lifecycle,
    lifecyclePath,
    lifecycleDir: join(lifecycleRoot, safeIdSegment(lifecycle.lifecycle_id, 'lifecycle id')),
    eventsPath: lifecycle.events_path ?? join(lifecycleRoot, safeIdSegment(lifecycle.lifecycle_id, 'lifecycle id'), 'events.jsonl')
  };
}

async function analyzeLifecycleRecoveryForRuntime({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const state = await statusRun({ root, runId: resolvedRunId });
  const runEvents = await readEventsOrEmpty(join(runDir, 'events.jsonl'));
  const queue = await readAutoDriverQueueJobs(runDir);
  const latestLease = await readLatestAutoDriverLease(runDir);
  const scheduler = await readJsonFile(join(harnessPath(root), 'scheduler', 'auto-driver', 'latest.json'), null);
  const schedulerResult = (scheduler?.results ?? []).find((result) => result.run_id === resolvedRunId) ?? null;
  const recoveryPlan = await readJsonFile(join(runDir, 'recovery', 'plan.json'), null);
  const failedQueue = queue.filter((job) => job.status === 'failed');
  const runningQueue = queue.filter((job) => job.status === 'running');
  const pendingQueue = queue.filter((job) => job.status === 'pending');
  const eventCounts = countRuntimeLifecycleRecoveryEvents(runEvents);
  const phases = [
    {
      phase_id: 'run',
      status: state.status,
      current_stage: state.current_stage ?? null,
      blocked_reason: state.blocked_reason ?? null
    },
    {
      phase_id: 'auto_driver_queue',
      status: failedQueue.length > 0
        ? 'failed'
        : runningQueue.length > 0
          ? 'running'
          : pendingQueue.length > 0
            ? 'pending'
            : latestLease?.status ?? 'idle',
      pending_count: pendingQueue.length,
      running_count: runningQueue.length,
      failed_count: failedQueue.length,
      latest_lease_status: latestLease?.status ?? null,
      heartbeat_count: eventCounts.worker_heartbeat,
      requeued_count: eventCounts.scheduler_requeued,
      stale_failure_count: eventCounts.scheduler_failed_stale_job
    },
    {
      phase_id: 'auto_driver_scheduler',
      status: schedulerResult?.status ?? scheduler?.status ?? 'idle',
      scheduler_id: scheduler?.scheduler_id ?? null,
      processed_job_count: schedulerResult?.worker?.processed_count ?? 0,
      requeued_count: schedulerResult?.reconciliation?.requeued_count ?? 0,
      failed_stale_count: schedulerResult?.reconciliation?.failed_count ?? 0
    },
    {
      phase_id: 'recovery',
      status: recoveryPlan?.status ?? 'idle',
      recovery_id: recoveryPlan?.recovery_id ?? null,
      failure_code: recoveryPlan?.failure_code ?? null,
      action_count: recoveryPlan?.next_actions?.length ?? 0
    }
  ];
  const recommendedActions = recommendedLifecycleRuntimeActions({ state, phases });
  const status = phases.some((phase) => ['failed', 'blocked'].includes(phase.status))
    ? 'needs_recovery'
    : phases.some((phase) => ['pending', 'running', 'approval_required'].includes(phase.status))
      ? 'in_progress'
      : state.status === 'completed'
        ? 'completed'
        : 'observed';
  return {
    schema_version: 1,
    run_id: resolvedRunId,
    status,
    phases,
    event_counts: eventCounts,
    recommended_actions: recommendedActions
  };
}

function countRuntimeLifecycleRecoveryEvents(events) {
  const eventTypes = {
    worker_heartbeat: 'run.auto_driver.worker_heartbeat',
    scheduler_requeued: 'run.auto_driver.scheduler_requeued',
    scheduler_failed_stale_job: 'run.auto_driver.scheduler_failed_stale_job',
    lease_expired: 'run.auto_driver.lease_expired',
    lease_renewed: 'run.auto_driver.lease_renewed',
    paused: 'run.auto_driver.paused',
    resumed: 'run.auto_driver.resumed'
  };
  return Object.fromEntries(
    Object.entries(eventTypes).map(([key, type]) => [
      key,
      events.filter((event) => event.type === type).length
    ])
  );
}

function recommendedLifecycleRuntimeActions({ state, phases }) {
  const actions = [];
  const queuePhase = phases.find((phase) => phase.phase_id === 'auto_driver_queue');
  const schedulerPhase = phases.find((phase) => phase.phase_id === 'auto_driver_scheduler');
  const recoveryPhase = phases.find((phase) => phase.phase_id === 'recovery');
  if ((queuePhase?.failed_count ?? 0) > 0 || (schedulerPhase?.failed_stale_count ?? 0) > 0) {
    actions.push('review_auto_driver_stale_failure');
  }
  if ((queuePhase?.pending_count ?? 0) > 0) {
    actions.push('run_auto_driver_scheduler');
  }
  if (state.status === 'blocked' || recoveryPhase?.recovery_id) {
    actions.push('review_recovery_plan');
  }
  if (state.status === 'approval_required' || queuePhase?.latest_lease_status === 'paused') {
    actions.push('resolve_pending_approval');
  }
  return actions;
}

async function executeLifecycleRecoveryAction({
  root,
  runId,
  actor,
  action,
  execute,
  retryStale
}) {
  if (!execute) {
    return { action, status: 'planned' };
  }
  if (action === 'run_auto_driver_scheduler') {
    const scheduler = await runAutoDriverScheduler({ root, actor: `${actor}:scheduler` });
    return {
      action,
      status: 'completed',
      scheduler_id: scheduler.scheduler_id,
      processed_job_count: scheduler.processed_job_count
    };
  }
  if (action === 'review_auto_driver_stale_failure') {
    if (!retryStale) {
      return { action, status: 'manual_required', reason: 'stale_retry_disabled' };
    }
    const job = await enqueueRunAutoDriver({ root, runId, actor, mode: 'auto-driver' });
    const scheduler = await runAutoDriverScheduler({ root, actor: `${actor}:scheduler` });
    return {
      action,
      status: 'completed',
      job_id: job.job_id,
      scheduler_id: scheduler.scheduler_id,
      processed_job_count: scheduler.processed_job_count
    };
  }
  if (action === 'review_recovery_plan') {
    const recovery = await recoverRun({ root, runId });
    const execution = await executeRecovery({ root, runId });
    return {
      action,
      status: execution.status === 'approval_required' ? 'approval_required' : 'completed',
      recovery_id: recovery.plan.recovery_id,
      execution_status: execution.status
    };
  }
  if (action === 'resolve_pending_approval') {
    try {
      const resumed = await resumeRunAutoDriver({ root, runId, actor });
      return {
        action,
        status: resumed.status,
        driver_id: resumed.driver_id ?? null
      };
    } catch (error) {
      return {
        action,
        status: 'manual_required',
        reason: error.message
      };
    }
  }
  return { action, status: 'unsupported' };
}

function summarizeLifecycleRecoveryExecutionStatus({ execute, actionResults, analysis }) {
  if (actionResults.length === 0) {
    return analysis.status === 'completed' ? 'completed' : 'no_action';
  }
  if (!execute) {
    return 'planned';
  }
  if (actionResults.some((result) => result.status === 'approval_required')) {
    return 'approval_required';
  }
  if (actionResults.some((result) => result.status === 'manual_required')) {
    return 'manual_required';
  }
  if (actionResults.some((result) => result.status === 'unsupported')) {
    return 'partial';
  }
  return 'completed';
}

export async function startRun({
  root,
  runId = `run-${new Date().toISOString().replace(/[:.]/g, '-')}`,
  request = 'Harness run',
  packageLockPath = null,
  instanceLockPath = null,
  runRequest = null
}) {
  runId = safeIdSegment(runId, 'run id');
  await initWorkspace({ root });
  let compiled = null;
  let instance = null;
  if (!packageLockPath && instanceLockPath) {
    const existingInstanceLock = await readJsonFile(instanceLockPath);
    packageLockPath =
      existingInstanceLock.registry_ref?.package_lock_path ??
      existingInstanceLock.package_lock_path ??
      null;
  }
  if (!packageLockPath) {
    compiled = await compilePackage({ root, spec: defaultSpec() });
    packageLockPath = compiled.packageLockPath;
  }
  if (!instanceLockPath) {
    instance = await createInstance({ root, packageLockPath, request });
    instanceLockPath = instance.instanceLockPath;
  }

  const packageLock = await readJsonFile(packageLockPath);
  const instanceLock = await readJsonFile(instanceLockPath);
  const runRequestFacts = normalizeRunRequestFacts({ runRequest, request, packageLock, instanceLock });
  const entryStage = packageLock.runtime_plan?.entry_stage ?? 'implementation';
  const runDir = join(harnessPath(root), 'runs', runId);
  await ensureDir(runDir);
  await ensureDir(join(runDir, 'evidence'));
  await ensureDir(join(runDir, 'checkpoints'));
  await ensureDir(join(runDir, 'reports'));
  await ensureDir(join(runDir, 'artifacts'));
  await ensureDir(join(runDir, 'approvals'));
  await ensureDir(join(runDir, 'recovery'));
  await ensureDir(join(runDir, 'traces'));
  await ensureDir(join(runDir, 'context'));
  await ensureDir(join(runDir, 'logs'));
  await copyFile(packageLockPath, join(runDir, 'package.lock.json'));
  await copyFile(instanceLockPath, join(runDir, 'instance.lock.json'));
  const runRecord = {
    schema_version: 1,
    run_id: runId,
    request,
    package_hash: packageLock.package_hash,
    instance_hash: instanceLock.instance_hash
  };
  if (runRequestFacts) {
    runRecord.run_request_hash = runRequestFacts.run_request_hash;
    runRecord.execution = runRequestFacts.execution;
    runRecord.trace = runRequestFacts.trace;
  }
  await writeJsonFile(join(runDir, 'run.json'), runRecord);
  if (runRequestFacts) {
    await writeJsonFile(join(runDir, 'run.request.json'), runRequestFacts);
  }
  await writeTextFile(
    join(runDir, 'config.yaml'),
    [
      'schema_version: 1',
      `run_id: ${JSON.stringify(runId)}`,
      `request: ${JSON.stringify(request)}`,
      `package_hash: ${JSON.stringify(packageLock.package_hash)}`,
      `instance_hash: ${JSON.stringify(instanceLock.instance_hash)}`,
      ...(runRequestFacts ? [`run_request_hash: ${JSON.stringify(runRequestFacts.run_request_hash)}`] : []),
      'authority: "events.jsonl"'
    ].join('\n') + '\n'
  );

  const eventsPath = join(runDir, 'events.jsonl');
  const startedEvent = await appendEvent(eventsPath, {
    run_id: runId,
    type: 'run.started',
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });
  await appendRuntimeLog(runDir, startedEvent);
  if (runRequestFacts) {
    await appendEvent(eventsPath, {
      run_id: runId,
      type: 'run.request.captured',
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'captured',
        run_request_hash: runRequestFacts.run_request_hash,
        input_keys: Object.keys(runRequestFacts.inputs ?? {}).sort(),
        execution_mode: runRequestFacts.execution?.mode ?? null,
        trace_provider: runRequestFacts.trace?.provider ?? null
      }
    });
  }
  await materializeContextPlan({
    root,
    runDir,
    runId,
    eventsPath,
    stageId: entryStage,
    contextPlan: packageLock.context_plan ?? { schema_version: 1, items: [] }
  });
  const stageEvent = await appendEvent(eventsPath, {
    run_id: runId,
    type: 'stage.entered',
    stage_id: entryStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });
  await appendRuntimeLog(runDir, stageEvent);
  await writeTaskGraphProjection({ runDir, packageLock });
  await writeNextActionProjection({
    runDir,
    runId,
    status: 'running',
    stageId: entryStage,
    action: {
      type: 'execute_task',
      stage_id: entryStage,
      task_id: firstTaskForStage(packageLock, entryStage)?.task_id ?? null,
      allowed_actions: ['execute-stage', 'resume-stage', 'status', 'recover', 'cancel']
    }
  });
  const state = projectRunState(await readEvents(eventsPath));
  const checkpoint = createCheckpoint({
    runId,
    eventSeq: stageEvent.seq,
    eventHash: stageEvent.event_hash,
    packageHash: packageLock.package_hash,
    instanceHash: instanceLock.instance_hash,
    state,
    reason: 'stage.entered'
  });
  await writeJsonFile(join(runDir, 'checkpoints', `${checkpoint.checkpoint_id}.json`), checkpoint);
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'checkpoint.created',
    stage_id: entryStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    checkpoint_ref: checkpoint.checkpoint_id,
    result: { status: 'created' }
  });
  await writeState(runDir);
  await writeJsonFile(join(runDir, 'latest.json'), {
    run_id: runId,
    status: 'running',
    current_stage: entryStage
  });
  await writeJsonFile(join(harnessPath(root), 'latest-run.json'), {
    run_id: runId,
    run_dir: runDir
  });

  return { runId, runDir, packageLockPath, instanceLockPath };
}

function normalizeRunRequestFacts({ runRequest, request, packageLock, instanceLock }) {
  if (!runRequest || typeof runRequest !== 'object' || Array.isArray(runRequest)) {
    return null;
  }
  const normalized = {
    schema_version: 1,
    source: runRequest.source ?? 'run_request',
    request: String(runRequest.request ?? request ?? ''),
    spec_ref: runRequest.spec_ref ?? {
      package_id: packageLock.package_id,
      version: packageLock.version
    },
    instance_ref: String(runRequest.instance_ref ?? instanceLock.instance_id ?? ''),
    inputs: isPlainObject(runRequest.inputs) ? structuredClone(runRequest.inputs) : {},
    execution: isPlainObject(runRequest.execution)
      ? structuredClone(runRequest.execution)
      : { mode: 'manual', auto_advance: false },
    trace: isPlainObject(runRequest.trace)
      ? structuredClone(runRequest.trace)
      : packageLock.trace_plan ?? { provider: 'manual', required: false }
  };
  return {
    ...normalized,
    run_request_hash: sha256Hex(normalized)
  };
}

async function materializeContextPlan({ root, runDir, runId, eventsPath, stageId, contextPlan }) {
  const plan = contextPlan ?? { schema_version: 1, items: [] };
  await writeJsonFile(join(runDir, 'context', 'plan.json'), plan);
  for (const item of plan.items ?? []) {
    await appendEvent(eventsPath, {
      run_id: runId,
      type: 'context.loaded',
      stage_id: stageId,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'loaded',
        context_id: item.context_id,
        source: item.source ?? 'repo_file',
        path: item.path ?? null,
        lifecycle: item.lifecycle ?? []
      }
    });
    if ((item.lifecycle ?? []).includes('inject')) {
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'context.injected',
        stage_id: stageId,
        actor: { actor_id: 'runtime', actor_type: 'system' },
        result: {
          status: 'injected',
          context_id: item.context_id,
          stage_refs: item.stage_refs ?? []
        }
      });
    }
    if ((item.lifecycle ?? []).includes('freeze')) {
      const frozen = await freezeContextItem({ root, runDir, item });
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'context.frozen',
        stage_id: stageId,
        actor: { actor_id: 'runtime', actor_type: 'system' },
        result: {
          status: frozen.status,
          context_id: item.context_id,
          context_hash: frozen.context_hash,
          frozen_path: frozen.frozen_path,
          source_path: frozen.source_path,
          reason: frozen.reason ?? null
        }
      });
    }
  }
}

async function freezeContextItem({ root, runDir, item }) {
  let sourcePath = null;
  let contextHash = sha256Hex(item);
  let status = 'frozen';
  let reason = null;
  if (item.path) {
    sourcePath = resolveContextSourcePath(root, item.path);
    try {
      contextHash = sha256BytesHex(await readFile(sourcePath));
    } catch (error) {
      if (error.code !== 'ENOENT' || item.required) {
        throw error;
      }
      status = 'missing_optional_source';
      reason = 'source_not_found';
      contextHash = sha256Hex({ context_id: item.context_id, path: item.path, status, reason });
    }
  }
  const frozen = {
    schema_version: 1,
    context_id: item.context_id,
    source: item.source ?? 'repo_file',
    source_path: sourcePath,
    context_hash: contextHash,
    status,
    reason,
    frozen_at: new Date().toISOString()
  };
  const frozenPath = join(runDir, 'context', 'frozen', `${item.context_id}.json`);
  await writeJsonFile(frozenPath, frozen);
  return {
    ...frozen,
    frozen_path: frozenPath
  };
}

function resolveContextSourcePath(root, candidatePath) {
  if (typeof candidatePath !== 'string' || candidatePath.trim() === '') {
    throw new Error('Context source path is required');
  }
  const base = resolve(root);
  const target = resolve(base, candidatePath);
  const relativePath = relative(base, target);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error('Context source path must stay within the harness root');
  }
  return target;
}

async function readContextPlanItem(runDir, contextId) {
  const plan = await readJsonFile(join(runDir, 'context', 'plan.json'), null);
  const item = (plan?.items ?? []).find((entry) => entry.context_id === contextId);
  if (!item) {
    throw new Error(`Context item not found: ${contextId}`);
  }
  return item;
}

async function readContextSourceForDistill({ root, runDir, item }) {
  const frozen = await readJsonFile(join(runDir, 'context', 'frozen', `${item.context_id}.json`), null);
  if (item.path) {
    const sourcePath = resolveContextSourcePath(root, item.path);
    try {
      const content = await readFile(sourcePath, 'utf8');
      return {
        source: item.source ?? 'repo_file',
        source_path: sourcePath,
        source_hash: sha256BytesHex(Buffer.from(content, 'utf8')),
        text: content
      };
    } catch (error) {
      if (error.code !== 'ENOENT' || item.required) {
        throw error;
      }
    }
  }
  return {
    source: item.source ?? frozen?.source ?? 'repo_file',
    source_path: frozen?.source_path ?? null,
    source_hash: frozen?.context_hash ?? sha256Hex(item),
    text: JSON.stringify(item, null, 2)
  };
}

function normalizeContextSummary(summary) {
  if (typeof summary !== 'string' || summary.trim() === '') {
    return null;
  }
  return summary.trim();
}

function createContextDistillationSummary(text, item) {
  const normalized = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  if (normalized) {
    return normalized.slice(0, 1600);
  }
  return `Context ${item.context_id} has no readable source content.`;
}

function resolveContextPromotionTarget(root, target, contextId) {
  const defaultPath = join(harnessPath(root), 'specs', 'references', `${contextId}.md`);
  if (typeof target !== 'string' || target.trim() === '') {
    return defaultPath;
  }
  const base = resolve(root);
  const resolvedTarget = resolve(base, target);
  const relativePath = relative(base, resolvedTarget);
  if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
    throw new Error('Context promotion target must stay within the harness root');
  }
  return resolvedTarget;
}

function renderPromotedContextMarkdown(promotion) {
  return [
    `# Promoted Context: ${promotion.context_id}`,
    '',
    `Run: ${promotion.run_id}`,
    `Source Hash: ${promotion.source_hash}`,
    `Promoted At: ${promotion.promoted_at}`,
    '',
    '## Summary',
    '',
    promotion.summary,
    ''
  ].join('\n');
}

function resolveGovernedContextTarget(root, targetKind, target, contextId) {
  if (typeof target === 'string' && target.trim() !== '') {
    const base = resolve(root);
    const resolvedTarget = resolve(base, target);
    const relativePath = relative(base, resolvedTarget);
    if (relativePath.startsWith('..') || isAbsolute(relativePath)) {
      throw new Error('Governed context target must stay within the harness root');
    }
    return resolvedTarget;
  }
  const kind = normalizeGovernedContextTargetKind(targetKind);
  const targets = {
    preference: join(harnessPath(root), 'rules', 'preference', `${contextId}.md`),
    design: join(harnessPath(root), 'rules', 'design', `${contextId}.md`),
    code: join(harnessPath(root), 'rules', 'code', `${contextId}.md`),
    spec_reference: join(harnessPath(root), 'specs', 'references', `${contextId}.approved.md`)
  };
  return targets[kind];
}

function normalizeGovernedContextTargetKind(targetKind) {
  const kind = typeof targetKind === 'string' && targetKind.trim() !== '' ? targetKind.trim() : 'preference';
  if (!['preference', 'design', 'code', 'spec_reference'].includes(kind)) {
    throw new Error(`Unsupported governed context target kind: ${kind}`);
  }
  return kind;
}

function normalizeGovernedContextDecision(decision) {
  const normalized = String(decision ?? 'approve').trim().toLowerCase();
  if (['approve', 'approved', 'accept', 'accepted'].includes(normalized)) {
    return 'approved';
  }
  if (['reject', 'rejected', 'deny', 'denied'].includes(normalized)) {
    return 'rejected';
  }
  throw new Error(`Unsupported governed context decision: ${decision}`);
}

function renderGovernedContextMarkdown({ review, promotion }) {
  return [
    `# Governed Context: ${review.context_id}`,
    '',
    `Run: ${review.run_id}`,
    `Decision: ${review.decision}`,
    `Reviewer: ${review.reviewer}`,
    `Reviewed At: ${review.reviewed_at}`,
    `Source Hash: ${review.source_hash}`,
    `Promotion Target Hash: ${promotion.target_hash ?? 'unknown'}`,
    `Governance Target Kind: ${review.target_kind}`,
    '',
    '## Reason',
    '',
    review.reason || 'Approved for governed reuse.',
    '',
    '## Summary',
    '',
    promotion.summary,
    ''
  ].join('\n');
}

async function validateContextItemDrift({ root, runDir, item }) {
  const current = await readCurrentContextSource({ root, item });
  const frozen = await readJsonFile(join(runDir, 'context', 'frozen', `${item.context_id}.json`), null);
  const distilled = await readJsonFile(join(runDir, 'context', 'distilled', `${item.context_id}.json`), null);
  const promoted = await readJsonFile(join(runDir, 'context', 'promoted', `${item.context_id}.json`), null);
  const failures = [];
  const surfaces = {
    source: summarizeSourceDrift(item, current, failures),
    frozen: compareContextHashSurface({
      contextId: item.context_id,
      surface: 'frozen',
      record: frozen,
      expectedHash: frozen?.context_hash ?? null,
      currentHash: current.hash,
      path: frozen?.source_path ?? current.path,
      failures
    }),
    distilled: compareContextHashSurface({
      contextId: item.context_id,
      surface: 'distilled',
      record: distilled,
      expectedHash: distilled?.source_hash ?? null,
      currentHash: current.hash,
      path: distilled?.source_path ?? current.path,
      failures
    }),
    promoted: await summarizePromotedContextDrift({
      contextId: item.context_id,
      promoted,
      current,
      failures
    })
  };
  return {
    schema_version: 1,
    context_id: item.context_id,
    status: failures.length === 0 ? 'pass' : 'fail',
    checked_at: new Date().toISOString(),
    surfaces,
    failures
  };
}

async function readCurrentContextSource({ root, item }) {
  if (!item.path) {
    return {
      status: 'metadata_only',
      path: null,
      hash: sha256Hex(item),
      reason: null
    };
  }
  const sourcePath = resolveContextSourcePath(root, item.path);
  try {
    return {
      status: 'available',
      path: sourcePath,
      hash: sha256BytesHex(await readFile(sourcePath)),
      reason: null
    };
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
    return {
      status: item.required ? 'missing_required_source' : 'missing_optional_source',
      path: sourcePath,
      hash: null,
      reason: 'source_not_found'
    };
  }
}

function summarizeSourceDrift(item, current, failures) {
  const status = current.status === 'missing_required_source' ? 'fail' : 'pass';
  if (status === 'fail') {
    failures.push({
      context_id: item.context_id,
      surface: 'source',
      reason: current.reason,
      path: current.path,
      expected_hash: null,
      current_hash: null
    });
  }
  return {
    status,
    source_status: current.status,
    path: current.path,
    current_hash: current.hash,
    reason: current.reason
  };
}

function compareContextHashSurface({ contextId, surface, record, expectedHash, currentHash, path, failures }) {
  if (!record) {
    return {
      status: 'not_recorded',
      expected_hash: null,
      current_hash: currentHash,
      path: path ?? null,
      reason: `${surface}_not_recorded`
    };
  }
  const status = expectedHash && currentHash && expectedHash === currentHash ? 'pass' : 'fail';
  if (status === 'fail') {
    failures.push({
      context_id: contextId,
      surface,
      reason: currentHash ? `${surface}_hash_drift` : 'source_hash_unavailable',
      path: path ?? null,
      expected_hash: expectedHash ?? null,
      current_hash: currentHash ?? null
    });
  }
  return {
    status,
    expected_hash: expectedHash ?? null,
    current_hash: currentHash ?? null,
    path: path ?? null,
    reason: status === 'pass' ? null : currentHash ? `${surface}_hash_drift` : 'source_hash_unavailable'
  };
}

async function summarizePromotedContextDrift({ contextId, promoted, current, failures }) {
  if (!promoted) {
    return {
      status: 'not_recorded',
      source_status: 'not_recorded',
      target_status: 'not_recorded',
      reason: 'promoted_not_recorded'
    };
  }
  const source = compareContextHashSurface({
    contextId,
    surface: 'promoted_source',
    record: promoted,
    expectedHash: promoted.source_hash ?? null,
    currentHash: current.hash,
    path: current.path,
    failures
  });
  const target = await comparePromotedTargetHash({ contextId, promoted, failures });
  return {
    status: source.status === 'pass' && target.status === 'pass' ? 'pass' : 'fail',
    source,
    target
  };
}

async function comparePromotedTargetHash({ contextId, promoted, failures }) {
  const targetPath = promoted.target_path;
  const expectedHash = promoted.target_hash ?? null;
  let currentHash = null;
  let reason = null;
  if (!targetPath) {
    reason = 'target_path_missing';
  } else {
    try {
      currentHash = sha256BytesHex(await readFile(targetPath));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
      reason = 'target_not_found';
    }
  }
  const status = expectedHash && currentHash && expectedHash === currentHash ? 'pass' : 'fail';
  if (status === 'fail') {
    failures.push({
      context_id: contextId,
      surface: 'promoted_target',
      reason: reason ?? 'promoted_target_hash_drift',
      path: targetPath ?? null,
      expected_hash: expectedHash,
      current_hash: currentHash
    });
  }
  return {
    status,
    expected_hash: expectedHash,
    current_hash: currentHash,
    path: targetPath ?? null,
    reason: status === 'pass' ? null : reason ?? 'promoted_target_hash_drift'
  };
}

export async function statusRun({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  return readJsonFile(join(runDir, 'state.json'));
}

export async function distillContext({ root, runId, contextId, summary = null, actor = 'runtime' }) {
  await initWorkspace({ root });
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const safeContextId = safeIdSegment(contextId, 'context id');
  const item = await readContextPlanItem(runDir, safeContextId);
  const source = await readContextSourceForDistill({ root, runDir, item });
  const distilledSummary = normalizeContextSummary(summary) ?? createContextDistillationSummary(source.text, item);
  const distilled = {
    schema_version: 1,
    run_id: resolvedRunId,
    context_id: safeContextId,
    source: item.source ?? source.source ?? 'repo_file',
    source_path: source.source_path,
    source_hash: source.source_hash,
    status: 'distilled',
    summary: distilledSummary,
    distilled_at: new Date().toISOString()
  };
  const distilledPath = join(runDir, 'context', 'distilled', `${safeContextId}.json`);
  await writeJsonFile(distilledPath, distilled);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? null;
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'context.distilled',
    stage_id: currentStage,
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'distilled',
      context_id: safeContextId,
      source_hash: source.source_hash,
      distilled_path: distilledPath
    }
  });
  await writeState(runDir);
  return {
    ...distilled,
    distilled_path: distilledPath,
    event_hash: event.event_hash
  };
}

export async function unloadContext({ root, runId, contextId, reason = '', actor = 'runtime' }) {
  await initWorkspace({ root });
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const safeContextId = safeIdSegment(contextId, 'context id');
  await readContextPlanItem(runDir, safeContextId);
  const unloaded = {
    schema_version: 1,
    run_id: resolvedRunId,
    context_id: safeContextId,
    status: 'unloaded',
    reason: String(reason ?? ''),
    unloaded_at: new Date().toISOString()
  };
  const unloadedPath = join(runDir, 'context', 'unloaded', `${safeContextId}.json`);
  await writeJsonFile(unloadedPath, unloaded);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? null;
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'context.unloaded',
    stage_id: currentStage,
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'unloaded',
      context_id: safeContextId,
      reason: unloaded.reason,
      unloaded_path: unloadedPath
    }
  });
  await writeState(runDir);
  return {
    ...unloaded,
    unloaded_path: unloadedPath,
    event_hash: event.event_hash
  };
}

export async function promoteContext({ root, runId, contextId, target = null, summary = null, actor = 'runtime' }) {
  await initWorkspace({ root });
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const safeContextId = safeIdSegment(contextId, 'context id');
  await readContextPlanItem(runDir, safeContextId);
  let distilled = await readJsonFile(join(runDir, 'context', 'distilled', `${safeContextId}.json`), null);
  if (!distilled) {
    distilled = await distillContext({ root, runId: resolvedRunId, contextId: safeContextId, summary, actor });
  }
  const targetPath = resolveContextPromotionTarget(root, target, safeContextId);
  const promotion = {
    schema_version: 1,
    run_id: resolvedRunId,
    context_id: safeContextId,
    status: 'promoted',
    target_path: targetPath,
    source_hash: distilled.source_hash,
    summary: normalizeContextSummary(summary) ?? distilled.summary,
    promoted_at: new Date().toISOString()
  };
  const promotedMarkdown = renderPromotedContextMarkdown(promotion);
  await writeTextFile(targetPath, promotedMarkdown);
  promotion.target_hash = sha256BytesHex(Buffer.from(promotedMarkdown, 'utf8'));
  const promotionPath = join(runDir, 'context', 'promoted', `${safeContextId}.json`);
  await writeJsonFile(promotionPath, promotion);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? null;
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'context.promoted',
    stage_id: currentStage,
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'promoted',
      context_id: safeContextId,
      target_path: targetPath,
      promotion_path: promotionPath,
      source_hash: promotion.source_hash
    }
  });
  await writeState(runDir);
  return {
    ...promotion,
    promotion_path: promotionPath,
    event_hash: event.event_hash
  };
}

export async function validateContextDrift({ root, runId, contextId = null, actor = 'runtime' }) {
  await initWorkspace({ root });
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const plan = await readJsonFile(join(runDir, 'context', 'plan.json'), { schema_version: 1, items: [] });
  const contextIds = contextId
    ? [safeIdSegment(contextId, 'context id')]
    : (plan.items ?? []).map((item) => item.context_id);
  const items = [];
  const failures = [];
  for (const id of contextIds) {
    const item = await readContextPlanItem(runDir, id);
    const result = await validateContextItemDrift({ root, runDir, item });
    items.push(result);
    failures.push(...result.failures);
    await writeJsonFile(join(runDir, 'context', 'drift', `${id}.json`), result);
  }
  const report = {
    schema_version: 1,
    run_id: resolvedRunId,
    status: failures.length === 0 ? 'pass' : 'fail',
    checked_at: new Date().toISOString(),
    items,
    failures
  };
  const reportPath = join(runDir, 'context', 'drift', 'latest.json');
  await writeJsonFile(reportPath, report);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? null;
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'context.drift_validated',
    stage_id: currentStage,
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: report.status,
      checked_contexts: items.length,
      failure_count: failures.length,
      report_path: reportPath
    }
  });
  await writeState(runDir);
  return {
    ...report,
    report_path: reportPath,
    event_hash: event.event_hash
  };
}

export async function governPromotedContext({
  root,
  runId,
  contextId,
  decision = 'approve',
  reviewer = 'reviewer',
  reason = '',
  targetKind = 'preference',
  target = null,
  actor = 'runtime'
}) {
  await initWorkspace({ root });
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const safeContextId = safeIdSegment(contextId, 'context id');
  await readContextPlanItem(runDir, safeContextId);
  const promoted = await readJsonFile(join(runDir, 'context', 'promoted', `${safeContextId}.json`), null);
  if (!promoted) {
    throw new Error(`Promoted context not found: ${safeContextId}`);
  }
  const normalizedDecision = normalizeGovernedContextDecision(decision);
  const normalizedTargetKind = normalizeGovernedContextTargetKind(targetKind);
  const latestDrift = await readJsonFile(join(runDir, 'context', 'drift', 'latest.json'), null);
  const contextDrift = latestDrift?.items?.find((item) => item.context_id === safeContextId) ?? null;
  const driftStatus = contextDrift?.status ?? latestDrift?.status ?? null;
  const driftFailureCount = contextDrift?.failures?.length ?? 0;
  if (normalizedDecision === 'approved' && driftStatus === 'fail') {
    throw new Error(`Cannot approve drifted promoted context: ${safeContextId}`);
  }
  const reviewedAt = new Date().toISOString();
  const targetPath = normalizedDecision === 'approved'
    ? resolveGovernedContextTarget(root, normalizedTargetKind, target, safeContextId)
    : null;
  const review = {
    schema_version: 1,
    run_id: resolvedRunId,
    context_id: safeContextId,
    status: normalizedDecision,
    decision: normalizedDecision,
    reviewer: String(reviewer ?? 'reviewer'),
    reason: String(reason ?? ''),
    target_kind: normalizedTargetKind,
    target_path: targetPath,
    promoted_target_path: promoted.target_path,
    promotion_path: promoted.promotion_path ?? join(runDir, 'context', 'promoted', `${safeContextId}.json`),
    source_hash: promoted.source_hash ?? null,
    promoted_target_hash: promoted.target_hash ?? null,
    drift_status: driftStatus,
    drift_failure_count: driftFailureCount,
    reviewed_at: reviewedAt
  };
  if (normalizedDecision === 'approved') {
    const governedMarkdown = renderGovernedContextMarkdown({ review, promotion: promoted });
    await writeTextFile(targetPath, governedMarkdown);
    review.target_hash = sha256BytesHex(Buffer.from(governedMarkdown, 'utf8'));
  }
  const reviewId = `cgr-${sha256Hex(review).slice(0, 16)}`;
  const reviewRecord = {
    ...review,
    review_id: reviewId
  };
  const reviewPath = join(runDir, 'context', 'governance', `${safeContextId}.json`);
  await writeJsonFile(reviewPath, reviewRecord);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? null;
  const event = await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'context.governed',
    stage_id: currentStage,
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: normalizedDecision,
      context_id: safeContextId,
      review_id: reviewId,
      review_path: reviewPath,
      target_kind: normalizedTargetKind,
      target_path: targetPath,
      reviewer: reviewRecord.reviewer,
      drift_status: driftStatus,
      drift_failure_count: driftFailureCount
    }
  });
  await writeState(runDir);
  return {
    ...reviewRecord,
    review_path: reviewPath,
    event_hash: event.event_hash
  };
}

export async function validateRunById({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  const gates = gatesForCurrentStage(packageLock, currentStage);
  const report = await validateRun({
    runDir,
    gates
  });
  await writeJsonFile(join(runDir, 'reports', 'validation.json'), report);
  const eventsPath = join(runDir, 'events.jsonl');
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'validation.completed',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: report.status, failures: report.failures }
  });
  if (report.status !== 'pass') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: report.failures[0]?.reason ?? 'validation_failed'
      }
    });
  }
  await writeState(runDir);
  await writeJsonFile(join(runDir, 'latest.json'), {
    run_id: resolvedRunId,
    status: report.status === 'pass' ? 'validated' : 'blocked',
    validation: report.status
  });
  return report;
}

export async function recordCommandEvidence({
  root,
  runId,
  subject,
  exitCode,
  stdout = '',
  stderr = '',
  targetPath = null,
  secretProfileId = null
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'));
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  const policy = await appendPolicyDecision(eventsPath, {
    runId: resolvedRunId,
    actor: 'codeagentcli',
    capability: 'bash_command',
    stageId: currentStage,
    rules: await mergedPolicyRules({ root, packageLock, instanceLock })
  });
  const boundary = evaluateInstanceBoundary({
    root,
    instanceLock,
    capability: 'bash_command',
    actor: 'codeagentcli',
    targetPath,
    secretProfileId
  });
  if (boundary.status === 'violation') {
    return blockForInstanceBoundary({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      stageId: currentStage,
      policy,
      boundary,
      subject,
      capability: 'bash_command',
      source: 'runtime'
    });
  }
  const approval = await approvalForPolicy({
    runDir,
    runId: resolvedRunId,
    stageId: currentStage,
    actor: 'codeagentcli',
    capability: 'bash_command',
    subject,
    policy
  });
  if (approval?.status === 'pending') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'approval.requested',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      policy_decision_id: policy.policy_decision_id,
      result: {
        status: 'pending',
        approval_id: approval.approval_id,
        capability: 'bash_command',
        subject
      }
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'approval_required',
        approval_id: approval.approval_id,
        policy_decision_id: policy.policy_decision_id
      }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: currentStage,
      reason: 'approval_required'
    });
    return {
      status: 'approval_required',
      run_id: resolvedRunId,
      policy,
      approval
    };
  }
  if (approval?.status === 'rejected') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'action.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      policy_decision_id: policy.policy_decision_id,
      result: {
        status: 'blocked',
        reason: 'approval_rejected',
        approval_id: approval.approval_id
      }
    });
    await writeState(runDir);
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      policy,
      approval
    };
  }
  if (!policyAllowsExecution(policy, approval)) {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'action.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      policy_decision_id: policy.policy_decision_id,
      result: {
        status: 'blocked',
        reason: 'policy_denied',
        effect: policy.effect
      }
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'policy_denied',
        policy_decision_id: policy.policy_decision_id
      }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: currentStage,
      reason: 'policy_denied'
    });
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      policy
    };
  }
  const event = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'command.completed',
    stage_id: currentStage,
    actor: { actor_id: 'codeagentcli', actor_type: 'runtime_host' },
    result: {
      status: exitCode === 0 ? 'success' : 'failed',
      subject,
      exit_code: exitCode,
      policy_decision_id: policy.policy_decision_id,
      ...(approval?.status === 'approved' ? { approval_id: approval.approval_id } : {})
    }
  });
  const record = createEvidenceRecord({
    runId: resolvedRunId,
    kind: 'command_result',
    producerEventId: event.event_hash,
    subject,
    payload: {
      exit_code: exitCode,
      stdout,
      stderr
    },
    gateRefs: gateRefsForRequirement(packageLock, currentStage, {
      kind: 'command_result',
      subject
    }),
    source: 'codeagentcli'
  });
  const evidencePath = await writeEvidenceRecord(join(runDir, 'evidence'), record);
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'evidence.created',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    evidence_refs: [record.evidence_id],
    result: { status: 'created', evidence_id: record.evidence_id }
  });
  await writeState(runDir);
  return { record, evidencePath };
}

export async function recordAdapterInvocation({
  root,
  runId,
  adapterId,
  operation,
  capability,
  subject,
  status,
  output = {},
  error = null,
  executeAdapter = false,
  input = {},
  targetPath = null,
  secretProfileId = null
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'));
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  const adapter = await resolveAdapterCapability({ packageLock, adapterId, operation, capability });
  const policy = await appendPolicyDecision(eventsPath, {
    runId: resolvedRunId,
    actor: adapterId,
    capability,
    stageId: currentStage,
    rules: await mergedPolicyRules({ root, packageLock, instanceLock })
  });
  const boundary = evaluateInstanceBoundary({
    root,
    instanceLock,
    capability,
    actor: adapterId,
    adapterId,
    operation,
    targetPath: targetPath ?? input?.target_path ?? input?.path ?? input?.resource ?? null,
    secretProfileId: secretProfileId ?? input?.secret_profile_id ?? null
  });
  if (boundary.status === 'violation') {
    return blockForInstanceBoundary({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      stageId: currentStage,
      policy,
      boundary,
      subject,
      capability,
      adapterId,
      operation,
      source: 'runtime'
    });
  }
  const approval = await approvalForPolicy({
    runDir,
    runId: resolvedRunId,
    stageId: currentStage,
    actor: adapterId,
    capability,
    subject,
    policy
  });
  if (approval?.status === 'pending') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'approval.requested',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      policy_decision_id: policy.policy_decision_id,
      result: {
        status: 'pending',
        approval_id: approval.approval_id,
        capability,
        subject
      }
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'approval_required',
        approval_id: approval.approval_id,
        policy_decision_id: policy.policy_decision_id
      }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: currentStage,
      reason: 'approval_required'
    });
    return {
      status: 'approval_required',
      run_id: resolvedRunId,
      policy,
      approval
    };
  }
  if (approval?.status === 'rejected') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'action.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      policy_decision_id: policy.policy_decision_id,
      result: {
        status: 'blocked',
        reason: 'approval_rejected',
        approval_id: approval.approval_id
      }
    });
    await writeState(runDir);
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      policy,
      approval
    };
  }
  if (!policyAllowsExecution(policy, approval)) {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'action.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      policy_decision_id: policy.policy_decision_id,
      result: {
        status: 'blocked',
        reason: 'policy_denied',
        effect: policy.effect,
        adapter_id: adapterId,
        operation,
        capability
      }
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'policy_denied',
        policy_decision_id: policy.policy_decision_id
      }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: currentStage,
      reason: 'policy_denied'
    });
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      policy
    };
  }

  const correlation = createAdapterCorrelation({
    runId: resolvedRunId,
    stageId: currentStage,
    adapterId,
    operation,
    capability,
    subject
  });
  let finalStatus = status;
  let finalOutput = output;
  let finalError = error;
  if (executeAdapter) {
    const executed = await executeAdapterOperation({
      root,
      adapterId,
      operation,
      input,
      context: {
        run_id: resolvedRunId,
        stage_id: currentStage,
        correlation
      }
    });
    finalStatus = executed.status;
    finalOutput = executed.output;
    finalError = executed.error;
  }

  const invocation = createAdapterInvocationRecord({
    runId: resolvedRunId,
    stageId: currentStage,
    adapterId,
    operation,
    capability,
    subject,
    status: finalStatus,
    output: finalOutput,
    error: finalError,
    correlation
  });
  const requested = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'adapter.invocation.requested',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    policy_decision_id: policy.policy_decision_id,
    result: {
      status: 'requested',
      invocation_id: invocation.invocation_id,
      adapter_id: adapterId,
      operation,
      capability,
      subject,
      correlation,
      policy_decision_id: policy.policy_decision_id
    }
  });
  const completed = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'adapter.invocation.completed',
    stage_id: currentStage,
    actor: { actor_id: adapterId, actor_type: adapter.kind ?? 'adapter' },
    policy_decision_id: policy.policy_decision_id,
    result: {
      status: finalStatus,
      invocation_id: invocation.invocation_id,
      adapter_id: adapterId,
      operation,
      capability,
      subject,
      correlation,
      requested_event_hash: requested.event_hash,
      policy_decision_id: policy.policy_decision_id,
      ...(approval?.status === 'approved' ? { approval_id: approval.approval_id } : {}),
      ...(finalError ? { error: finalError } : {})
    }
  });
  const normalizedResult = normalizeAdapterResult({
    adapterId,
    operation,
    capability,
    status: finalStatus,
    output: finalOutput,
    error: finalError
  });
  const record = createEvidenceRecord({
    runId: resolvedRunId,
    kind: 'adapter_result',
    producerEventId: completed.event_hash,
    subject,
    payload: {
      adapter_id: adapterId,
      operation,
      capability,
      status: finalStatus,
      correlation,
      normalized_result: normalizedResult,
      output_hash: adapterOutputHash(finalOutput),
      ...(finalError ? { error: finalError } : {})
    },
    gateRefs: gateRefsForRequirement(packageLock, currentStage, {
      kind: 'adapter_result',
      subject
    }),
    source: adapterId
  });
  const evidencePath = await writeEvidenceRecord(join(runDir, 'evidence'), record);
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'evidence.created',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    evidence_refs: [record.evidence_id],
    result: { status: 'created', evidence_id: record.evidence_id }
  });
  await writeState(runDir);
  return {
    status: record.validation_status,
    run_id: resolvedRunId,
    invocation,
    record,
    evidencePath,
    policy,
    approval: approval ?? null
  };
}

export async function executeCurrentStage({
  root,
  runId,
  inputs = {},
  autoAdvance = null,
  actor = 'runtime',
  resumeFromExecutionId = null,
  taskId = null,
  taskIds = null
}) {
  const resolvedRunId = await resolveRunId(root, runId ?? 'latest');
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const runRequestFacts = await readJsonFile(join(runDir, 'run.request.json'), null);
  const state = await statusRun({ root, runId: resolvedRunId });
  const currentStage = state.current_stage;
  if (!currentStage) {
    throw new Error(`Run does not have a current stage: ${resolvedRunId}`);
  }
  const stageTasks = taskPlanForStage(packageLock, currentStage);
  const targetTaskIds = normalizeTargetTaskIds({ taskId, taskIds });
  const scopedStageTasks = targetTaskIds
    ? stageTasks.filter((task) => targetTaskIds.has(task.task_id))
    : stageTasks;
  if (targetTaskIds && scopedStageTasks.length !== targetTaskIds.size) {
    const knownTaskIds = new Set(stageTasks.map((task) => task.task_id));
    const missingTaskIds = [...targetTaskIds].filter((id) => !knownTaskIds.has(id));
    throw new Error(`Task not found in stage ${currentStage}: ${missingTaskIds.join(', ')}`);
  }
  const priorExecution = targetTaskIds ? await readLatestStageExecutionRecordForStage(runDir, currentStage) : null;
  const priorTaskResults = targetTaskIds
    ? reusablePriorTaskResults(priorExecution, targetTaskIds)
    : [];
  const capabilityRefs = scopedStageTasks.flatMap((task) => task.capability_refs);
  const resumeContext = resumeFromExecutionId
    ? await loadStageExecutionResumeContext({
        runDir,
        runId: resolvedRunId,
        stageId: currentStage,
        executionId: resumeFromExecutionId
      })
    : null;
  const explicitInputs = normalizeStageExecutionInputs(inputs);
  const runRequestInputs = normalizeStageExecutionInputs(runRequestFacts?.inputs ?? {});
  const resumedInputs = normalizeStageExecutionInputs(resumeContext?.record?.inputs ?? {});
  const normalizedInputs = mergeStageExecutionInputs(runRequestInputs, resumedInputs, explicitInputs);
  const effectiveAutoAdvance = resolveStageAutoAdvance(autoAdvance, runRequestFacts);
  const startedAt = new Date().toISOString();
  const executionId = `stage-exec-${sha256Hex({
    run_id: resolvedRunId,
    stage_id: currentStage,
    started_at: startedAt,
    inputs: normalizedInputs,
    run_request_hash: runRequestFacts?.run_request_hash ?? null,
    resumed_from_execution_id: resumeContext?.record?.execution_id ?? null
  }).slice(0, 16)}`;
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'stage.execution.started',
    stage_id: currentStage,
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'running',
      execution_id: executionId,
      capability_count: capabilityRefs.length,
      capabilities: capabilityRefs,
      task_scope: targetTaskIds ? [...targetTaskIds] : null,
      resumed_from_execution_id: resumeContext?.record?.execution_id ?? null
    }
  });
  if (resumeContext) {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'stage.execution.resumed',
      stage_id: currentStage,
      actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
      result: {
        status: 'running',
        execution_id: executionId,
        resumed_from_execution_id: resumeContext.record.execution_id,
        previous_status: resumeContext.record.status,
        reusable_capability_count: resumeContext.record.capabilities?.filter(isReusableStageCapability).length ?? 0
      }
    });
  }

  const hookResults = [];
  const taskResults = [...priorTaskResults];
  const beforeStageHook = await recordRuntimeHookGatewayEvent({
    root,
    runId: resolvedRunId,
    stageId: currentStage,
    internalSlot: 'before_stage',
    eventType: 'hook.before_stage',
    capability: 'stage.execute',
    actor,
    raw: {
      execution_id: executionId,
      stage_id: currentStage,
      capability_count: capabilityRefs.length,
      capabilities: capabilityRefs
    }
  });
  hookResults.push(summarizeHookGatewayExecutionResult(beforeStageHook));
  const capabilityResults = [];
  let executionStatus = beforeStageHook.status === 'blocked' ? 'blocked' : 'completed';
  if (executionStatus !== 'blocked') {
    let capabilityIndex = 0;
    for (const task of stageTasks) {
      if (targetTaskIds && !targetTaskIds.has(task.task_id)) {
        capabilityIndex += task.capability_refs.length;
        continue;
      }
      const unmetPreviousTasks = task.previous_tasks.filter(
        (taskId) => !taskResults.some((result) => result.task_id === taskId && result.status === 'completed')
      );
      if (unmetPreviousTasks.length > 0) {
        taskResults.push({
          task_id: task.task_id,
          title: task.title,
          status: 'blocked',
          reason: 'previous_tasks_incomplete',
          previous_tasks: task.previous_tasks,
          unmet_previous_tasks: unmetPreviousTasks,
          capabilities: []
        });
        executionStatus = 'blocked';
        await appendRuntimeLifecycleEvent({
          runDir,
          eventsPath,
          runId: resolvedRunId,
          type: 'task.blocked',
          stageId: currentStage,
          taskId: task.task_id,
          actor,
          result: { status: 'blocked', reason: 'previous_tasks_incomplete', unmet_previous_tasks: unmetPreviousTasks }
        });
        break;
      }
      const constraintEvaluation = await evaluateTaskConstraints({
        root,
        runDir,
        task,
        stageId: currentStage
      });
      for (const constraint of constraintEvaluation.results) {
        await appendRuntimeLifecycleEvent({
          runDir,
          eventsPath,
          runId: resolvedRunId,
          type: 'constraint.evaluated',
          stageId: currentStage,
          taskId: task.task_id,
          actor,
          result: {
            status: constraint.status,
            expression: constraint.expression,
            timing: 'before_task',
            reason: constraint.reason ?? null
          }
        });
      }
      if (constraintEvaluation.status !== 'pass') {
        taskResults.push({
          task_id: task.task_id,
          title: task.title,
          status: 'blocked',
          reason: 'constraint_not_satisfied',
          previous_tasks: task.previous_tasks,
          constraints: constraintEvaluation.results,
          capabilities: []
        });
        executionStatus = 'blocked';
        await appendRuntimeLifecycleEvent({
          runDir,
          eventsPath,
          runId: resolvedRunId,
          type: 'task.blocked',
          stageId: currentStage,
          taskId: task.task_id,
          actor,
          result: {
            status: 'blocked',
            reason: 'constraint_not_satisfied',
            failed_constraints: constraintEvaluation.results.filter((constraint) => constraint.status !== 'pass')
          }
        });
        break;
      }
      await appendRuntimeLifecycleEvent({
        runDir,
        eventsPath,
        runId: resolvedRunId,
        type: 'task.ready',
        stageId: currentStage,
        taskId: task.task_id,
        actor,
        result: { status: 'ready', previous_tasks: task.previous_tasks, capability_count: task.capability_refs.length }
      });
      const taskStartedEvent = await appendRuntimeLifecycleEvent({
        runDir,
        eventsPath,
        runId: resolvedRunId,
        type: 'task.started',
        stageId: currentStage,
        taskId: task.task_id,
        actor,
        result: { status: 'running', capability_count: task.capability_refs.length }
      });
      await createRunCheckpointForEvent({
        runDir,
        runId: resolvedRunId,
        packageLock,
        event: taskStartedEvent,
        reason: 'before_task_start'
      });
      const taskCapabilityResults = [];
      let taskStatus = 'completed';
      for (const capability of task.capability_refs) {
        const binding = resolveCapabilityBinding(packageLock, capability);
        const input = inputForCapability(normalizedInputs, capability, binding);
        const subject = subjectForCapability(packageLock, currentStage, capability, binding);
        const previousCapability = resumeContext?.record?.capabilities?.[capabilityIndex] ?? null;
        if (isReusableStageCapability(previousCapability)) {
          capabilityResults.push({
            ...previousCapability,
            status: 'reused',
            previous_status: previousCapability.status,
            resumed_from_execution_id: resumeContext.record.execution_id
          });
          taskCapabilityResults.push(capabilityResults.at(-1));
          capabilityIndex += 1;
          continue;
        }
        const beforeCapabilityHook = await recordRuntimeHookGatewayEvent({
          root,
          runId: resolvedRunId,
          stageId: currentStage,
          internalSlot: 'before_capability',
          eventType: 'hook.before_capability',
          capability,
          actor,
          raw: {
            execution_id: executionId,
            stage_id: currentStage,
            capability,
            adapter_id: binding.adapter_id,
            operation: binding.operation,
            subject
          }
        });
        hookResults.push(summarizeHookGatewayExecutionResult(beforeCapabilityHook));
        if (beforeCapabilityHook.status === 'blocked') {
          capabilityResults.push({
            capability,
            adapter_id: binding.adapter_id,
            operation: binding.operation,
            subject,
            status: 'blocked',
            reason: 'before_capability_hook_blocked',
            before_hook_event_id: beforeCapabilityHook.hook_event_id,
            evidence_id: null,
            invocation_id: null,
            approval_id: null,
            policy_decision_id: beforeCapabilityHook.policy?.policy_decision_id ?? null
          });
          taskCapabilityResults.push(capabilityResults.at(-1));
          executionStatus = 'blocked';
          taskStatus = 'blocked';
          break;
        }
        const result = await recordAdapterInvocation({
          root,
          runId: resolvedRunId,
          adapterId: binding.adapter_id,
          operation: binding.operation,
          capability,
          subject,
          status: 'requested',
          executeAdapter: true,
          input
        });
        capabilityResults.push({
          capability,
          adapter_id: binding.adapter_id,
          operation: binding.operation,
          subject,
          status: result.status,
          evidence_id: result.record?.evidence_id ?? null,
          invocation_id: result.invocation?.invocation_id ?? null,
          approval_id: result.approval?.approval_id ?? null,
          policy_decision_id: result.policy?.policy_decision_id ?? null
        });
        taskCapabilityResults.push(capabilityResults.at(-1));
        const afterCapabilityHook = await recordRuntimeHookGatewayEvent({
          root,
          runId: resolvedRunId,
          stageId: currentStage,
          internalSlot: 'after_capability',
          eventType: 'hook.after_capability',
          capability,
          actor,
          raw: {
            execution_id: executionId,
            stage_id: currentStage,
            capability,
            adapter_id: binding.adapter_id,
            operation: binding.operation,
            subject,
            status: result.status,
            evidence_id: result.record?.evidence_id ?? null,
            invocation_id: result.invocation?.invocation_id ?? null,
            policy_decision_id: result.policy?.policy_decision_id ?? null
          }
        });
        hookResults.push(summarizeHookGatewayExecutionResult(afterCapabilityHook));
        if (['blocked', 'approval_required', 'rejected'].includes(result.status)) {
          executionStatus = result.status === 'approval_required' ? 'approval_required' : 'blocked';
          taskStatus = executionStatus;
          break;
        }
        if (!['valid', 'success'].includes(result.status)) {
          executionStatus = 'blocked';
          taskStatus = 'failed';
          break;
        }
        if (afterCapabilityHook.status === 'blocked') {
          executionStatus = 'blocked';
          taskStatus = 'blocked';
          break;
        }
        capabilityIndex += 1;
      }
      if (taskStatus === 'completed' && task.need_confirm && !taskConfirmationApproved(normalizedInputs, task.task_id)) {
        taskStatus = 'needs_confirmation';
        executionStatus = 'approval_required';
        await appendRuntimeLifecycleEvent({
          runDir,
          eventsPath,
          runId: resolvedRunId,
          type: 'task.needs_confirmation',
          stageId: currentStage,
          taskId: task.task_id,
          actor,
          result: {
            status: 'needs_confirmation',
            reason: 'need_confirm',
            capability_count: taskCapabilityResults.length
          }
        });
      }
      let acceptanceEvaluation = { status: 'pass', results: [] };
      if (taskStatus === 'completed') {
        acceptanceEvaluation = await evaluateTaskAcceptance({
          root,
          runDir,
          task,
          stageId: currentStage
        });
        for (const acceptance of acceptanceEvaluation.results) {
          await appendRuntimeLifecycleEvent({
            runDir,
            eventsPath,
            runId: resolvedRunId,
            type: 'acceptance.evaluated',
            stageId: currentStage,
            taskId: task.task_id,
            actor,
            result: {
              status: acceptance.status,
              expression: acceptance.expression,
              timing: 'after_task',
              reason: acceptance.reason ?? null
            }
          });
        }
        if (acceptanceEvaluation.status !== 'pass') {
          taskStatus = 'failed';
          executionStatus = 'blocked';
          await appendRuntimeLifecycleEvent({
            runDir,
            eventsPath,
            runId: resolvedRunId,
            type: 'task.acceptance_failed',
            stageId: currentStage,
            taskId: task.task_id,
            actor,
            result: {
              status: 'failed',
              reason: 'acceptance_not_satisfied',
              failed_acceptance: acceptanceEvaluation.results.filter((item) => item.status !== 'pass')
            }
          });
        }
      }
      const taskCompletedEvent = await appendRuntimeLifecycleEvent({
        runDir,
        eventsPath,
        runId: resolvedRunId,
        type: taskStatus === 'completed' ? 'task.completed' : taskStatus === 'needs_confirmation' ? 'task.needs_confirmation.waiting' : 'task.failed',
        stageId: currentStage,
        taskId: task.task_id,
        actor,
        result: {
          status: taskStatus,
          capability_count: taskCapabilityResults.length,
          capabilities: taskCapabilityResults.map((item) => item?.capability).filter(Boolean)
        }
      });
      await createRunCheckpointForEvent({
        runDir,
        runId: resolvedRunId,
        packageLock,
        event: taskCompletedEvent,
        reason: taskStatus === 'completed' ? 'after_task_complete' : taskStatus === 'needs_confirmation' ? 'need_confirmation' : 'on_error'
      });
      taskResults.push({
        task_id: task.task_id,
        title: task.title,
        previous_tasks: task.previous_tasks,
        need_confirm: task.need_confirm,
        reason: acceptanceEvaluation.status !== 'pass' ? 'acceptance_not_satisfied' : taskStatus,
        constraints: constraintEvaluation.results,
        acceptance: acceptanceEvaluation.results,
        status: taskStatus,
        capabilities: taskCapabilityResults
      });
      if (taskStatus !== 'completed') {
        break;
      }
    }
  }

  let validation = null;
  let advance = null;
  const pendingStageTasks = stageTasks.filter(
    (task) => !taskResults.some((result) => result.task_id === task.task_id && result.status === 'completed')
  );
  if (targetTaskIds && !['blocked', 'approval_required'].includes(executionStatus) && pendingStageTasks.length > 0) {
    executionStatus = 'task_completed';
  }
  if (!['blocked', 'approval_required', 'task_completed'].includes(executionStatus)) {
    await writeState(runDir);
    validation = await validateRunById({ root, runId: resolvedRunId });
    if (validation.status !== 'pass') {
      executionStatus = 'blocked';
    } else if (effectiveAutoAdvance) {
      advance = await advanceRun({ root, runId: resolvedRunId });
      executionStatus = advance.status;
    } else {
      executionStatus = 'validated';
    }
  }
  const afterStageHook = await recordRuntimeHookGatewayEvent({
    root,
    runId: resolvedRunId,
    stageId: currentStage,
    internalSlot: 'after_stage',
    eventType: 'hook.after_stage',
    capability: 'stage.execute',
    actor,
    raw: {
      execution_id: executionId,
      stage_id: currentStage,
      status: executionStatus,
      capability_count: capabilityResults.length,
      validation_status: validation?.status ?? null,
      advance_status: advance?.status ?? null
    }
  });
  hookResults.push(summarizeHookGatewayExecutionResult(afterStageHook));
  if (afterStageHook.status === 'blocked') {
    executionStatus = 'blocked';
  }

  const completedAt = new Date().toISOString();
  const executionRecord = {
    schema_version: 1,
    execution_id: executionId,
    run_id: resolvedRunId,
    stage_id: currentStage,
    status: executionStatus,
    actor,
    started_at: startedAt,
    completed_at: completedAt,
    auto_advance: Boolean(effectiveAutoAdvance),
    task_scope: targetTaskIds ? [...targetTaskIds] : null,
    pending_task_ids: pendingStageTasks.map((task) => task.task_id),
    input_source: {
      run_request_hash: runRequestFacts?.run_request_hash ?? null,
      run_request_input_keys: Object.keys(runRequestInputs).sort(),
      explicit_input_keys: Object.keys(explicitInputs).sort(),
      resumed_from_execution_id: resumeContext?.record?.execution_id ?? null,
      resumed_input_keys: Object.keys(resumedInputs).sort()
    },
    resumed_from: resumeContext
      ? {
          execution_id: resumeContext.record.execution_id,
          status: resumeContext.record.status,
          stage_id: resumeContext.record.stage_id
        }
      : null,
    inputs: normalizedInputs,
    hooks: hookResults,
    tasks: taskResults,
    capabilities: capabilityResults,
    validation,
    advance
  };
  const executionPath = join(runDir, 'executions', 'stages', `${executionId}.json`);
  await writeJsonFile(executionPath, executionRecord);
  await writeStageExecutionLatestPointers({
    runDir,
    executionRecord,
    executionPath
  });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'stage.execution.completed',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: {
      status: executionStatus,
      execution_id: executionId,
      execution_path: executionPath,
      capability_count: capabilityResults.length,
      task_scope: targetTaskIds ? [...targetTaskIds] : null,
      validation_status: validation?.status ?? null,
      advance_status: advance?.status ?? null,
      resumed_from_execution_id: resumeContext?.record?.execution_id ?? null
    }
  });
  await writeState(runDir);
  await writeNextActionProjection({
    runDir,
    runId: resolvedRunId,
    status: executionStatus,
    stageId: currentStage,
    action: nextActionForStageExecution({
      packageLock,
      stageId: currentStage,
      executionStatus,
      taskResults,
      validation,
      advance,
      pendingStageTasks
    })
  });
  return executionRecord;
}

export async function executeCurrentStageTask({
  root,
  runId = 'latest',
  taskId,
  inputs = {},
  autoAdvance = null,
  actor = 'runtime',
  resumeFromExecutionId = null
}) {
  if (typeof taskId !== 'string' || taskId.trim() === '') {
    throw new Error('Task id is required');
  }
  return executeCurrentStage({
    root,
    runId,
    inputs,
    autoAdvance,
    actor,
    resumeFromExecutionId,
    taskId
  });
}

export async function resumeCurrentStageExecution({
  root,
  runId = 'latest',
  executionId = 'latest',
  inputs = {},
  autoAdvance = null,
  actor = 'runtime'
}) {
  return executeCurrentStage({
    root,
    runId,
    inputs,
    autoAdvance,
    actor,
    resumeFromExecutionId: executionId
  });
}

export async function executeRunAutoDriver({
  root,
  runId = 'latest',
  actor = 'runtime',
  maxStages = null,
  leaseTtlMs = 300000
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const runRequestFacts = await readJsonFile(join(runDir, 'run.request.json'), null);
  const executionMode = runRequestFacts?.execution?.mode ?? 'manual';
  const autoAdvance = runRequestFacts?.execution?.auto_advance === true;
  const startedAt = new Date().toISOString();
  const driverId = `auto-driver-${sha256Hex({
    run_id: resolvedRunId,
    run_request_hash: runRequestFacts?.run_request_hash ?? null,
    started_at: startedAt
  }).slice(0, 16)}`;
  const stageLimit = Number.isInteger(maxStages) && maxStages > 0
    ? maxStages
    : Math.max(1, (packageLock.runtime_plan?.stages ?? []).length + 1);

  if (executionMode !== 'automatic' || !autoAdvance) {
    return {
      schema_version: 1,
      driver_id: driverId,
      run_id: resolvedRunId,
      status: 'skipped',
      reason: 'run_request_not_automatic',
      execution_mode: executionMode,
      auto_advance: autoAdvance,
      executions: []
    };
  }
  await assertAutoDriverLeaseAvailable({ runDir, eventsPath, runId: resolvedRunId, actor });

  const lease = await writeAutoDriverLease({
    runDir,
    lease: createAutoDriverLease({
      driverId,
      runId: resolvedRunId,
      actor,
      stageLimit,
      runRequestHash: runRequestFacts?.run_request_hash ?? null,
      leaseTtlMs,
      acquiredAt: startedAt
    })
  });

  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'run.auto_driver.started',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'running',
      driver_id: driverId,
      run_request_hash: runRequestFacts?.run_request_hash ?? null,
      stage_limit: stageLimit,
      lease_id: lease.lease_id,
      lease_expires_at: lease.expires_at
    }
  });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'run.auto_driver.lease_acquired',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'active',
      driver_id: driverId,
      lease_id: lease.lease_id,
      lease_expires_at: lease.expires_at,
      stage_limit: stageLimit
    }
  });

  const { executions, finalState } = await driveRunStages({
    root,
    runId: resolvedRunId,
    actor,
    stageLimit
  });

  const completedAt = new Date().toISOString();
  const pause = pauseReasonForAutoDriver({ state: finalState, executions, stageLimit });
  const driverStatus = pause ? 'paused' : finalState.status;
  const record = {
    schema_version: 1,
    driver_id: driverId,
    run_id: resolvedRunId,
    status: driverStatus,
    current_stage: finalState.current_stage ?? null,
    run_request_hash: runRequestFacts?.run_request_hash ?? null,
    execution_mode: executionMode,
    auto_advance: autoAdvance,
    lease_id: lease.lease_id,
    stage_limit: stageLimit,
    started_at: startedAt,
    completed_at: completedAt,
    pause,
    executions
  };
  const recordPath = join(runDir, 'executions', 'auto', `${driverId}.json`);
  await writeJsonFile(recordPath, record);
  if (pause) {
    await pauseAutoDriverLease({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      actor,
      lease,
      record,
      recordPath,
      pause
    });
  } else {
    await releaseAutoDriverLease({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      actor,
      lease,
      record,
      recordPath
    });
  }
  await writeState(runDir);
  return { ...record, record_path: recordPath };
}

export async function resumeRunAutoDriver({
  root,
  runId = 'latest',
  actor = 'runtime',
  maxStages = null,
  leaseTtlMs = 300000
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const runRequestFacts = await readJsonFile(join(runDir, 'run.request.json'), null);
  const executionMode = runRequestFacts?.execution?.mode ?? 'manual';
  const autoAdvance = runRequestFacts?.execution?.auto_advance === true;
  if (executionMode !== 'automatic' || !autoAdvance) {
    return {
      schema_version: 1,
      run_id: resolvedRunId,
      status: 'skipped',
      reason: 'run_request_not_automatic',
      execution_mode: executionMode,
      auto_advance: autoAdvance,
      executions: []
    };
  }
  const previousLease = await readLatestAutoDriverLease(runDir);
  if (!previousLease || previousLease.status !== 'paused') {
    throw new Error('Auto Driver does not have a paused lease to resume');
  }
  const resumedAt = new Date().toISOString();
  const stageLimit = Number.isInteger(maxStages) && maxStages > 0
    ? maxStages
    : Math.max(1, previousLease.remaining_stage_limit ?? (packageLock.runtime_plan?.stages ?? []).length + 1);
  const lease = await writeAutoDriverLease({
    runDir,
    lease: {
      ...previousLease,
      status: 'active',
      resumed_by: actor,
      resumed_at: resumedAt,
      updated_at: resumedAt,
      expires_at: new Date(Date.now() + leaseTtlMs).toISOString(),
      stage_limit: stageLimit
    }
  });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'run.auto_driver.resumed',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'active',
      driver_id: lease.driver_id,
      lease_id: lease.lease_id,
      resumed_from_status: previousLease.pause?.reason ?? previousLease.status,
      current_stage: previousLease.pause?.current_stage ?? null,
      stage_limit: stageLimit
    }
  });

  const { executions, finalState } = await driveRunStages({
    root,
    runId: resolvedRunId,
    actor,
    stageLimit,
    resumeFirst: true
  });
  const completedAt = new Date().toISOString();
  const pause = pauseReasonForAutoDriver({ state: finalState, executions, stageLimit });
  const driverStatus = pause ? 'paused' : finalState.status;
  const record = {
    schema_version: 1,
    driver_id: lease.driver_id,
    run_id: resolvedRunId,
    status: driverStatus,
    current_stage: finalState.current_stage ?? null,
    run_request_hash: runRequestFacts?.run_request_hash ?? null,
    execution_mode: executionMode,
    auto_advance: autoAdvance,
    lease_id: lease.lease_id,
    stage_limit: stageLimit,
    resumed_from_driver_id: previousLease.driver_id,
    started_at: resumedAt,
    completed_at: completedAt,
    pause,
    executions
  };
  const recordPath = join(runDir, 'executions', 'auto', `${lease.driver_id}-resume-${sha256Hex({
    run_id: resolvedRunId,
    resumed_at: resumedAt
  }).slice(0, 12)}.json`);
  await writeJsonFile(recordPath, record);
  if (pause) {
    await pauseAutoDriverLease({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      actor,
      lease,
      record,
      recordPath,
      pause
    });
  } else {
    await releaseAutoDriverLease({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      actor,
      lease,
      record,
      recordPath
    });
  }
  await writeState(runDir);
  return { ...record, record_path: recordPath };
}

export async function renewRunAutoDriverLease({
  root,
  runId = 'latest',
  leaseId = 'latest',
  actor = 'runtime',
  leaseTtlMs = 300000
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const currentLease = leaseId === 'latest'
    ? await readLatestAutoDriverLease(runDir)
    : await readJsonFile(join(runDir, 'executions', 'auto', 'leases', `${safeIdSegment(leaseId, 'auto driver lease id')}.json`), null);
  if (!currentLease) {
    throw new Error(`Auto Driver lease not found: ${leaseId}`);
  }
  if (currentLease.status !== 'active') {
    throw new Error(`Auto Driver lease is not active: ${currentLease.status}`);
  }
  const renewedAt = new Date().toISOString();
  const renewed = await writeAutoDriverLease({
    runDir,
    lease: {
      ...currentLease,
      renewed_by: actor,
      renewed_at: renewedAt,
      updated_at: renewedAt,
      expires_at: new Date(Date.now() + leaseTtlMs).toISOString()
    }
  });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'run.auto_driver.lease_renewed',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'active',
      driver_id: renewed.driver_id,
      lease_id: renewed.lease_id,
      lease_expires_at: renewed.expires_at
    }
  });
  await writeState(runDir);
  return renewed;
}

export async function enqueueRunAutoDriver({
  root,
  runId = 'latest',
  mode = 'auto-driver',
  actor = 'runtime',
  maxStages = null
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const queuedAt = new Date().toISOString();
  const job = {
    schema_version: 1,
    job_id: `adj-${sha256Hex({ run_id: resolvedRunId, mode, actor, queued_at: queuedAt }).slice(0, 16)}`,
    run_id: resolvedRunId,
    mode: mode === 'resume' || mode === 'resume-auto-driver' ? 'resume-auto-driver' : 'auto-driver',
    status: 'pending',
    actor,
    max_stages: Number.isInteger(maxStages) && maxStages > 0 ? maxStages : null,
    queued_at: queuedAt,
    updated_at: queuedAt
  };
  await writeAutoDriverQueueJob({ runDir, job });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'run.auto_driver.queued',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'pending',
      job_id: job.job_id,
      mode: job.mode,
      max_stages: job.max_stages
    }
  });
  await writeState(runDir);
  return job;
}

export async function enqueueTaskExecution({
  root,
  runId = 'latest',
  stageId = null,
  taskId = null,
  mode = 'execute-task',
  actor = 'runtime'
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const state = await statusRun({ root, runId: resolvedRunId });
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const resolvedStageId = stageId ?? state.current_stage;
  if (!resolvedStageId) {
    throw new Error(`Run does not have a current stage: ${resolvedRunId}`);
  }
  const stageTasks = taskPlanForStage(packageLock, resolvedStageId);
  const resolvedTaskId = taskId ?? firstRunnableTaskId(stageTasks);
  if (!resolvedTaskId || !stageTasks.some((task) => task.task_id === resolvedTaskId)) {
    throw new Error(`Task not found in stage ${resolvedStageId}: ${resolvedTaskId}`);
  }
  const queuedAt = new Date().toISOString();
  const job = {
    schema_version: 1,
    job_id: `tdj-${sha256Hex({
      run_id: resolvedRunId,
      stage_id: resolvedStageId,
      task_id: resolvedTaskId,
      mode,
      actor,
      queued_at: queuedAt
    }).slice(0, 16)}`,
    run_id: resolvedRunId,
    stage_id: resolvedStageId,
    task_id: resolvedTaskId,
    mode: mode === 'resume-task' ? 'resume-task' : 'execute-task',
    status: 'pending',
    actor,
    queued_at: queuedAt,
    updated_at: queuedAt
  };
  await writeTaskQueueJob({ runDir, job });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'task.scheduler.queued',
    stage_id: resolvedStageId,
    task_id: resolvedTaskId,
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'pending',
      job_id: job.job_id,
      mode: job.mode
    }
  });
  await writeState(runDir);
  return job;
}

export async function runAutoDriverWorker({
  root,
  runId = 'latest',
  actor = 'runtime-worker',
  maxJobs = 1
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const limit = Number.isInteger(maxJobs) && maxJobs > 0 ? maxJobs : 1;
  const jobs = (await readAutoDriverQueueJobs(runDir))
    .filter((job) => job.status === 'pending')
    .slice(0, limit);
  const results = [];
  for (const job of jobs) {
    const startedAt = new Date().toISOString();
    const runningJob = {
      ...job,
      status: 'running',
      started_at: startedAt,
      heartbeat_at: startedAt,
      heartbeat_by: actor,
      heartbeat_count: (job.heartbeat_count ?? 0) + 1,
      attempt_count: job.attempt_count ?? 1,
      worker: actor,
      updated_at: startedAt
    };
    await writeAutoDriverQueueJob({ runDir, job: runningJob });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.auto_driver.worker_started',
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status: 'running',
        job_id: job.job_id,
        mode: job.mode
      }
    });
    try {
      const driver = job.mode === 'resume-auto-driver'
        ? await resumeRunAutoDriver({ root, runId: resolvedRunId, actor, maxStages: job.max_stages ?? null })
        : await executeRunAutoDriver({ root, runId: resolvedRunId, actor, maxStages: job.max_stages ?? null });
      const completedAt = new Date().toISOString();
      const completedJob = {
        ...runningJob,
        status: 'completed',
        completed_at: completedAt,
        updated_at: completedAt,
        driver_id: driver.driver_id ?? null,
        driver_status: driver.status,
        result_path: driver.record_path ?? null
      };
      await writeAutoDriverQueueJob({ runDir, job: completedJob });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'run.auto_driver.worker_completed',
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'completed',
          job_id: job.job_id,
          driver_id: driver.driver_id ?? null,
          driver_status: driver.status
        }
      });
      results.push({ job: completedJob, driver });
    } catch (error) {
      const failedAt = new Date().toISOString();
      const failedJob = {
        ...runningJob,
        status: 'failed',
        failed_at: failedAt,
        updated_at: failedAt,
        error: error.message
      };
      await writeAutoDriverQueueJob({ runDir, job: failedJob });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'run.auto_driver.worker_failed',
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'failed',
          job_id: job.job_id,
          error: error.message
        }
      });
      results.push({ job: failedJob, error: error.message });
    }
    await writeState(runDir);
  }
  return {
    schema_version: 1,
    run_id: resolvedRunId,
    worker: actor,
    processed_count: results.length,
    results
  };
}

export async function runTaskWorker({
  root,
  runId = 'latest',
  actor = 'task-worker',
  maxJobs = 1,
  leaseTtlMs = 300000
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const limit = Number.isInteger(maxJobs) && maxJobs > 0 ? maxJobs : 1;
  const jobs = (await readTaskQueueJobs(runDir))
    .filter((job) => job.status === 'pending')
    .slice(0, limit);
  const results = [];
  for (const job of jobs) {
    const startedAt = new Date().toISOString();
    const completedTask = await completedTaskResultForJob({ runDir, job });
    if (completedTask) {
      const skippedJob = {
        ...job,
        status: 'skipped',
        skipped_at: startedAt,
        updated_at: startedAt,
        reason: 'task_already_completed',
        reused_from_execution_id: completedTask.reused_from_execution_id ?? null
      };
      await writeTaskQueueJob({ runDir, job: skippedJob });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'task.worker.skipped',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'skipped',
          job_id: job.job_id,
          reason: 'task_already_completed',
          reused_from_execution_id: completedTask.reused_from_execution_id ?? null
        }
      });
      results.push({ job: skippedJob, skipped: true });
      await writeState(runDir);
      continue;
    }
    const activeLease = await assertTaskLeaseAvailable({
      runDir,
      eventsPath,
      runId: resolvedRunId,
      actor,
      stageId: job.stage_id,
      taskId: job.task_id
    });
    if (activeLease) {
      const blockedJob = {
        ...job,
        status: 'blocked',
        blocked_at: startedAt,
        updated_at: startedAt,
        reason: 'task_active_lease_exists',
        conflicting_lease_id: activeLease.lease_id,
        conflicting_worker: activeLease.acquired_by ?? null
      };
      await writeTaskQueueJob({ runDir, job: blockedJob });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'task.worker.blocked',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'blocked',
          job_id: job.job_id,
          reason: 'task_active_lease_exists',
          conflicting_lease_id: activeLease.lease_id,
          conflicting_worker: activeLease.acquired_by ?? null
        }
      });
      results.push({ job: blockedJob, blocked: true });
      await writeState(runDir);
      continue;
    }
    const runningJob = {
      ...job,
      status: 'running',
      started_at: startedAt,
      heartbeat_at: startedAt,
      heartbeat_by: actor,
      heartbeat_count: (job.heartbeat_count ?? 0) + 1,
      attempt_count: job.attempt_count ?? 1,
      worker: actor,
      updated_at: startedAt
    };
    await writeTaskQueueJob({ runDir, job: runningJob });
    const lease = await writeTaskLease({
      runDir,
      lease: createTaskLease({
        job,
        actor,
        leaseTtlMs,
        acquiredAt: startedAt
      })
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'task.lease_acquired',
      stage_id: job.stage_id,
      task_id: job.task_id,
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status: 'active',
        job_id: job.job_id,
        lease_id: lease.lease_id,
        lease_expires_at: lease.expires_at
      }
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'task.worker.started',
      stage_id: job.stage_id,
      task_id: job.task_id,
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status: 'running',
        job_id: job.job_id,
        lease_id: lease.lease_id,
        mode: job.mode
      }
    });
    try {
      const execution = await executeCurrentStageTask({
        root,
        runId: resolvedRunId,
        taskId: job.task_id,
        actor,
        autoAdvance: true
      });
      const completedAt = new Date().toISOString();
      const completedJob = {
        ...runningJob,
        status: taskWorkerJobStatus(execution.status),
        completed_at: completedAt,
        updated_at: completedAt,
        lease_id: lease.lease_id,
        execution_id: execution.execution_id ?? null,
        execution_status: execution.status,
        result_path: execution.record_path ?? null
      };
      await writeTaskQueueJob({ runDir, job: completedJob });
      const releasedLease = await writeTaskLease({
        runDir,
        lease: {
          ...lease,
          status: 'released',
          released_at: completedAt,
          updated_at: completedAt,
          execution_id: execution.execution_id ?? null,
          execution_status: execution.status
        }
      });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'task.lease_released',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'released',
          job_id: job.job_id,
          lease_id: releasedLease.lease_id,
          execution_status: execution.status
        }
      });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'task.worker.completed',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: completedJob.status,
          job_id: job.job_id,
          lease_id: lease.lease_id,
          execution_id: execution.execution_id ?? null,
          execution_status: execution.status
        }
      });
      results.push({ job: completedJob, execution });
    } catch (error) {
      const failedAt = new Date().toISOString();
      const failedJob = {
        ...runningJob,
        status: 'failed',
        failed_at: failedAt,
        updated_at: failedAt,
        lease_id: lease.lease_id,
        error: error.message
      };
      await writeTaskQueueJob({ runDir, job: failedJob });
      await writeTaskLease({
        runDir,
        lease: {
          ...lease,
          status: 'failed',
          failed_at: failedAt,
          updated_at: failedAt,
          error: error.message
        }
      });
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'task.worker.failed',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'failed',
          job_id: job.job_id,
          lease_id: lease.lease_id,
          error: error.message
        }
      });
      results.push({ job: failedJob, error: error.message });
    }
    await writeState(runDir);
  }
  return {
    schema_version: 1,
    run_id: resolvedRunId,
    worker: actor,
    processed_count: results.length,
    results
  };
}

export async function recordAutoDriverWorkerHeartbeat({
  root,
  runId = 'latest',
  jobId = 'latest',
  actor = 'runtime-worker'
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const jobs = await readAutoDriverQueueJobs(runDir);
  const job = jobId === 'latest'
    ? jobs.filter((candidate) => candidate.status === 'running').at(-1)
    : jobs.find((candidate) => candidate.job_id === jobId);
  if (!job) {
    throw new Error(`Auto Driver queue job not found: ${jobId}`);
  }
  if (job.status !== 'running') {
    throw new Error(`Auto Driver queue job is not running: ${job.status}`);
  }
  const heartbeatAt = new Date().toISOString();
  const heartbeatJob = {
    ...job,
    heartbeat_at: heartbeatAt,
    heartbeat_by: actor,
    heartbeat_count: (job.heartbeat_count ?? 0) + 1,
    updated_at: heartbeatAt
  };
  await writeAutoDriverQueueJob({ runDir, job: heartbeatJob });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'run.auto_driver.worker_heartbeat',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'running',
      job_id: heartbeatJob.job_id,
      worker: heartbeatJob.worker ?? actor,
      heartbeat_count: heartbeatJob.heartbeat_count,
      heartbeat_at: heartbeatAt
    }
  });
  await writeState(runDir);
  return heartbeatJob;
}

export async function recordTaskWorkerHeartbeat({
  root,
  runId = 'latest',
  jobId = 'latest',
  actor = 'task-worker'
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const jobs = await readTaskQueueJobs(runDir);
  const job = jobId === 'latest'
    ? jobs.filter((candidate) => candidate.status === 'running').at(-1)
    : jobs.find((candidate) => candidate.job_id === jobId);
  if (!job) {
    throw new Error(`Task queue job not found: ${jobId}`);
  }
  if (job.status !== 'running') {
    throw new Error(`Task queue job is not running: ${job.status}`);
  }
  const heartbeatAt = new Date().toISOString();
  const heartbeatJob = {
    ...job,
    heartbeat_at: heartbeatAt,
    heartbeat_by: actor,
    heartbeat_count: (job.heartbeat_count ?? 0) + 1,
    updated_at: heartbeatAt
  };
  await writeTaskQueueJob({ runDir, job: heartbeatJob });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'task.worker.heartbeat',
    stage_id: heartbeatJob.stage_id,
    task_id: heartbeatJob.task_id,
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'running',
      job_id: heartbeatJob.job_id,
      worker: heartbeatJob.worker ?? actor,
      heartbeat_count: heartbeatJob.heartbeat_count,
      heartbeat_at: heartbeatAt
    }
  });
  await writeState(runDir);
  return heartbeatJob;
}

export async function renewTaskLease({
  root,
  runId = 'latest',
  leaseId = 'latest',
  actor = 'task-worker',
  leaseTtlMs = 300000
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const currentLease = leaseId === 'latest'
    ? await readLatestTaskLease(runDir)
    : await readJsonFile(join(runDir, 'executions', 'tasks', 'leases', `${safeIdSegment(leaseId, 'task lease id')}.json`), null);
  if (!currentLease) {
    throw new Error(`Task lease not found: ${leaseId}`);
  }
  if (currentLease.status !== 'active') {
    throw new Error(`Task lease is not active: ${currentLease.status}`);
  }
  const renewedAt = new Date().toISOString();
  const renewed = await writeTaskLease({
    runDir,
    lease: {
      ...currentLease,
      renewed_by: actor,
      renewed_at: renewedAt,
      updated_at: renewedAt,
      expires_at: new Date(Date.now() + leaseTtlMs).toISOString()
    }
  });
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'task.lease_renewed',
    stage_id: renewed.stage_id,
    task_id: renewed.task_id,
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'active',
      job_id: renewed.job_id,
      lease_id: renewed.lease_id,
      lease_expires_at: renewed.expires_at
    }
  });
  await writeState(runDir);
  return renewed;
}

export async function runAutoDriverScheduler({
  root,
  actor = 'auto-driver-scheduler',
  maxRuns = 10,
  maxJobsPerRun = 1,
  staleJobMs = 300000,
  retryLimit = 2
}) {
  await initWorkspace({ root });
  const startedAt = new Date().toISOString();
  const schedulerId = `ads-${sha256Hex({ actor, started_at: startedAt }).slice(0, 16)}`;
  const schedulerDir = join(harnessPath(root), 'scheduler', 'auto-driver');
  const schedulerEventsPath = join(schedulerDir, 'events.jsonl');
  await ensureDir(schedulerDir);
  await appendEvent(schedulerEventsPath, {
    scheduler_id: schedulerId,
    type: 'auto_driver.scheduler.tick_started',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'running',
      max_runs: maxRuns,
      max_jobs_per_run: maxJobsPerRun,
      stale_job_ms: staleJobMs,
      retry_limit: retryLimit
    }
  });

  const runIds = await listDirNames(join(harnessPath(root), 'runs'));
  const runLimit = Number.isInteger(maxRuns) && maxRuns > 0 ? maxRuns : 10;
  const jobsPerRun = Number.isInteger(maxJobsPerRun) && maxJobsPerRun > 0 ? maxJobsPerRun : 1;
  const results = [];
  let scannedRunCount = 0;
  let eligibleRunCount = 0;
  let processedRunCount = 0;
  let processedJobCount = 0;
  let requeuedJobCount = 0;
  let failedStaleJobCount = 0;

  for (const runId of runIds) {
    const runDir = runPath(root, runId);
    const eventsPath = join(runDir, 'events.jsonl');
    const jobs = await readAutoDriverQueueJobs(runDir);
    if (jobs.length === 0) {
      continue;
    }
    scannedRunCount += 1;
    const reconciliation = await reconcileAutoDriverQueueJobs({
      runDir,
      eventsPath,
      runId,
      actor,
      jobs,
      staleJobMs,
      retryLimit
    });
    requeuedJobCount += reconciliation.requeued_count;
    failedStaleJobCount += reconciliation.failed_count;
    const pendingJobs = (await readAutoDriverQueueJobs(runDir)).filter((job) => job.status === 'pending');
    if (pendingJobs.length === 0) {
      results.push({
        run_id: runId,
        status: 'idle',
        pending_count: 0,
        reconciliation
      });
      continue;
    }
    eligibleRunCount += 1;
    if (processedRunCount >= runLimit) {
      results.push({
        run_id: runId,
        status: 'skipped_by_run_limit',
        pending_count: pendingJobs.length,
        reconciliation
      });
      continue;
    }
    const worker = await runAutoDriverWorker({
      root,
      runId,
      actor: `${actor}:worker`,
      maxJobs: jobsPerRun
    });
    processedRunCount += 1;
    processedJobCount += worker.processed_count;
    results.push({
      run_id: runId,
      status: worker.processed_count > 0 ? 'processed' : 'idle',
      pending_count: pendingJobs.length,
      reconciliation,
      worker: {
        processed_count: worker.processed_count,
        results: worker.results.map((result) => ({
          job_id: result.job?.job_id ?? null,
          job_status: result.job?.status ?? null,
          driver_status: result.driver?.status ?? null,
          error: result.error ?? null
        }))
      }
    });
  }

  const completedAt = new Date().toISOString();
  const record = {
    schema_version: 1,
    scheduler_id: schedulerId,
    status: 'completed',
    actor,
    started_at: startedAt,
    completed_at: completedAt,
    scanned_run_count: scannedRunCount,
    eligible_run_count: eligibleRunCount,
    processed_run_count: processedRunCount,
    processed_job_count: processedJobCount,
    requeued_job_count: requeuedJobCount,
    failed_stale_job_count: failedStaleJobCount,
    stale_job_ms: staleJobMs,
    retry_limit: retryLimit,
    max_runs: runLimit,
    max_jobs_per_run: jobsPerRun,
    results
  };
  await writeJsonFile(join(schedulerDir, `${schedulerId}.json`), record);
  await writeJsonFile(join(schedulerDir, 'latest.json'), record);
  await appendEvent(schedulerEventsPath, {
    scheduler_id: schedulerId,
    type: 'auto_driver.scheduler.tick_completed',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'completed',
      scanned_run_count: scannedRunCount,
      eligible_run_count: eligibleRunCount,
      processed_run_count: processedRunCount,
      processed_job_count: processedJobCount,
      requeued_job_count: requeuedJobCount,
      failed_stale_job_count: failedStaleJobCount
    }
  });
  return record;
}

export async function runTaskScheduler({
  root,
  actor = 'task-scheduler',
  maxRuns = 10,
  maxJobsPerRun = 1,
  staleJobMs = 300000,
  retryLimit = 2
}) {
  await initWorkspace({ root });
  const startedAt = new Date().toISOString();
  const schedulerId = `tds-${sha256Hex({ actor, started_at: startedAt }).slice(0, 16)}`;
  const schedulerDir = join(harnessPath(root), 'scheduler', 'tasks');
  const schedulerEventsPath = join(schedulerDir, 'events.jsonl');
  await ensureDir(schedulerDir);
  await appendEvent(schedulerEventsPath, {
    scheduler_id: schedulerId,
    type: 'task.scheduler.tick_started',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'running',
      max_runs: maxRuns,
      max_jobs_per_run: maxJobsPerRun,
      stale_job_ms: staleJobMs,
      retry_limit: retryLimit
    }
  });

  const runIds = await listDirNames(join(harnessPath(root), 'runs'));
  const runLimit = Number.isInteger(maxRuns) && maxRuns > 0 ? maxRuns : 10;
  const jobsPerRun = Number.isInteger(maxJobsPerRun) && maxJobsPerRun > 0 ? maxJobsPerRun : 1;
  const results = [];
  let scannedRunCount = 0;
  let eligibleRunCount = 0;
  let processedRunCount = 0;
  let processedJobCount = 0;
  let requeuedJobCount = 0;
  let failedStaleJobCount = 0;
  let autoEnqueuedJobCount = 0;

  for (const runId of runIds) {
    const runDir = runPath(root, runId);
    const eventsPath = join(runDir, 'events.jsonl');
    const jobs = await readTaskQueueJobs(runDir);
    if (jobs.length === 0) {
      continue;
    }
    scannedRunCount += 1;
    const reconciliation = await reconcileTaskQueueJobs({
      runDir,
      eventsPath,
      runId,
      actor,
      jobs,
      staleJobMs,
      retryLimit
    });
    requeuedJobCount += reconciliation.requeued_count;
    failedStaleJobCount += reconciliation.failed_count;
    const pendingJobs = (await readTaskQueueJobs(runDir)).filter((job) => job.status === 'pending');
    if (pendingJobs.length === 0) {
      results.push({
        run_id: runId,
        status: 'idle',
        pending_count: 0,
        reconciliation
      });
      continue;
    }
    eligibleRunCount += 1;
    if (processedRunCount >= runLimit) {
      results.push({
        run_id: runId,
        status: 'skipped_by_run_limit',
        pending_count: pendingJobs.length,
        reconciliation
      });
      continue;
    }
    let remainingJobBudget = jobsPerRun;
    let runProcessedJobCount = 0;
    const workerResults = [];
    const autoEnqueues = [];
    while (remainingJobBudget > 0) {
      const currentPendingJobs = (await readTaskQueueJobs(runDir)).filter((job) => job.status === 'pending');
      if (currentPendingJobs.length === 0) {
        break;
      }
      const worker = await runTaskWorker({
        root,
        runId,
        actor: `${actor}:worker`,
        maxJobs: remainingJobBudget
      });
      if (worker.processed_count === 0) {
        break;
      }
      runProcessedJobCount += worker.processed_count;
      remainingJobBudget -= worker.processed_count;
      workerResults.push(...worker.results);
      const shouldAutoEnqueue = worker.results.some((result) => result.execution?.status === 'task_completed');
      if (!shouldAutoEnqueue) {
        continue;
      }
      const autoEnqueue = await enqueueNextTaskFromProjection({
        root,
        runId,
        runDir,
        actor,
        maxTasks: remainingJobBudget
      });
      autoEnqueues.push(autoEnqueue);
      autoEnqueuedJobCount += autoEnqueue.enqueued_count;
    }
    processedRunCount += 1;
    processedJobCount += runProcessedJobCount;
    results.push({
      run_id: runId,
      status: runProcessedJobCount > 0 ? 'processed' : 'idle',
      pending_count: pendingJobs.length,
      reconciliation,
      auto_enqueue: autoEnqueues.at(-1) ?? { enqueued_count: 0, reason: 'not_requested' },
      auto_enqueues: autoEnqueues,
      worker: {
        processed_count: runProcessedJobCount,
        results: workerResults.map((result) => ({
          job_id: result.job?.job_id ?? null,
          job_status: result.job?.status ?? null,
          execution_status: result.execution?.status ?? null,
          error: result.error ?? null
        }))
      }
    });
  }

  const completedAt = new Date().toISOString();
  const record = {
    schema_version: 1,
    scheduler_id: schedulerId,
    status: 'completed',
    actor,
    started_at: startedAt,
    completed_at: completedAt,
    scanned_run_count: scannedRunCount,
    eligible_run_count: eligibleRunCount,
    processed_run_count: processedRunCount,
    processed_job_count: processedJobCount,
    requeued_job_count: requeuedJobCount,
    failed_stale_job_count: failedStaleJobCount,
    auto_enqueued_job_count: autoEnqueuedJobCount,
    stale_job_ms: staleJobMs,
    retry_limit: retryLimit,
    max_runs: runLimit,
    max_jobs_per_run: jobsPerRun,
    results
  };
  await writeJsonFile(join(schedulerDir, `${schedulerId}.json`), record);
  await writeJsonFile(join(schedulerDir, 'latest.json'), record);
  await appendEvent(schedulerEventsPath, {
    scheduler_id: schedulerId,
    type: 'task.scheduler.tick_completed',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'completed',
      scanned_run_count: scannedRunCount,
      eligible_run_count: eligibleRunCount,
      processed_run_count: processedRunCount,
      processed_job_count: processedJobCount,
      requeued_job_count: requeuedJobCount,
      failed_stale_job_count: failedStaleJobCount,
      auto_enqueued_job_count: autoEnqueuedJobCount
    }
  });
  return record;
}

export async function runTaskSchedulerDaemon({
  root,
  actor = 'task-scheduler-daemon',
  intervalMs,
  maxTicks,
  lockTtlMs,
  maxRuns,
  maxJobsPerRun,
  staleJobMs,
  retryLimit
}) {
  await initWorkspace({ root });
  const startedAt = new Date().toISOString();
  const resolvedConfig = await resolveTaskSchedulerDaemonConfig({
    root,
    overrides: {
      intervalMs,
      maxTicks,
      lockTtlMs,
      maxRuns,
      maxJobsPerRun,
      staleJobMs,
      retryLimit
    }
  });
  const daemonId = `tsd-${sha256Hex({ actor, started_at: startedAt }).slice(0, 16)}`;
  const schedulerDir = join(harnessPath(root), 'scheduler', 'tasks');
  const daemonDir = join(schedulerDir, 'daemon');
  const sessionsDir = join(daemonDir, 'sessions');
  const eventsPath = join(schedulerDir, 'events.jsonl');
  await ensureDir(sessionsDir);
  if (!resolvedConfig.enabled) {
    const completedAt = new Date().toISOString();
    const record = {
      schema_version: 1,
      daemon_id: daemonId,
      status: 'disabled',
      actor,
      started_at: startedAt,
      completed_at: completedAt,
      interval_ms: resolvedConfig.intervalMs,
      max_ticks: resolvedConfig.maxTicks,
      lock_ttl_ms: resolvedConfig.lockTtlMs,
      max_runs: resolvedConfig.maxRuns,
      max_jobs_per_run: resolvedConfig.maxJobsPerRun,
      stale_job_ms: resolvedConfig.staleJobMs,
      retry_limit: resolvedConfig.retryLimit,
      config_source: resolvedConfig.config_source,
      tick_count: 0,
      ticks: [],
      error: null
    };
    await writeJsonFile(join(sessionsDir, `${daemonId}.json`), record);
    await writeJsonFile(join(daemonDir, 'latest.json'), record);
    await appendEvent(eventsPath, {
      daemon_id: daemonId,
      type: 'task.scheduler.daemon_disabled',
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status: 'disabled',
        config_source: resolvedConfig.config_source
      }
    });
    return record;
  }
  const lock = await acquireTaskSchedulerDaemonLock({
    daemonDir,
    eventsPath,
    daemonId,
    actor,
    lockTtlMs: resolvedConfig.lockTtlMs
  });
  const tickLimit = resolvedConfig.maxTicks;
  const interval = resolvedConfig.intervalMs;
  const ticks = [];
  let status = 'completed';
  let error = null;
  await appendEvent(eventsPath, {
    daemon_id: daemonId,
    type: 'task.scheduler.daemon_started',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'running',
      enabled: resolvedConfig.enabled,
      interval_ms: interval,
      max_ticks: tickLimit,
      lock_ttl_ms: resolvedConfig.lockTtlMs,
      max_runs: resolvedConfig.maxRuns,
      max_jobs_per_run: resolvedConfig.maxJobsPerRun,
      stale_job_ms: resolvedConfig.staleJobMs,
      retry_limit: resolvedConfig.retryLimit,
      config_source: resolvedConfig.config_source,
      lock_expires_at: lock.expires_at
    }
  });
  try {
    while (tickLimit === null || ticks.length < tickLimit) {
      await refreshTaskSchedulerDaemonLock({
        daemonDir,
        daemonId,
        actor,
        lockTtlMs: resolvedConfig.lockTtlMs
      });
      const tick = await runTaskScheduler({
        root,
        actor: `${actor}:tick`,
        maxRuns: resolvedConfig.maxRuns,
        maxJobsPerRun: resolvedConfig.maxJobsPerRun,
        staleJobMs: resolvedConfig.staleJobMs,
        retryLimit: resolvedConfig.retryLimit
      });
      ticks.push({
        scheduler_id: tick.scheduler_id,
        status: tick.status,
        processed_job_count: tick.processed_job_count,
        requeued_job_count: tick.requeued_job_count,
        failed_stale_job_count: tick.failed_stale_job_count,
        auto_enqueued_job_count: tick.auto_enqueued_job_count,
        started_at: tick.started_at,
        completed_at: tick.completed_at
      });
      await appendEvent(eventsPath, {
        daemon_id: daemonId,
        scheduler_id: tick.scheduler_id,
        type: 'task.scheduler.daemon_tick_completed',
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: tick.status,
          tick_index: ticks.length,
          processed_job_count: tick.processed_job_count,
          requeued_job_count: tick.requeued_job_count,
          failed_stale_job_count: tick.failed_stale_job_count,
          auto_enqueued_job_count: tick.auto_enqueued_job_count
        }
      });
      if (tickLimit !== null && ticks.length >= tickLimit) {
        break;
      }
      await sleep(interval);
    }
  } catch (caught) {
    status = 'failed';
    error = caught.message;
  } finally {
    const completedAt = new Date().toISOString();
    const record = {
      schema_version: 1,
      daemon_id: daemonId,
      status,
      actor,
      started_at: startedAt,
      completed_at: completedAt,
      enabled: resolvedConfig.enabled,
      interval_ms: interval,
      max_ticks: tickLimit,
      lock_ttl_ms: resolvedConfig.lockTtlMs,
      max_runs: resolvedConfig.maxRuns,
      max_jobs_per_run: resolvedConfig.maxJobsPerRun,
      stale_job_ms: resolvedConfig.staleJobMs,
      retry_limit: resolvedConfig.retryLimit,
      config_source: resolvedConfig.config_source,
      tick_count: ticks.length,
      ticks,
      error
    };
    await writeJsonFile(join(sessionsDir, `${daemonId}.json`), record);
    await writeJsonFile(join(daemonDir, 'latest.json'), record);
    await releaseTaskSchedulerDaemonLock({
      daemonDir,
      daemonId,
      actor,
      status
    });
    await appendEvent(eventsPath, {
      daemon_id: daemonId,
      type: 'task.scheduler.daemon_stopped',
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status,
        tick_count: ticks.length,
        error
      }
    });
    if (status === 'failed') {
      throw new Error(error);
    }
    return record;
  }
}

export async function runAutoDriverSchedulerDaemon({
  root,
  actor = 'auto-driver-daemon',
  intervalMs,
  maxTicks,
  lockTtlMs,
  maxRuns,
  maxJobsPerRun,
  staleJobMs,
  retryLimit
}) {
  await initWorkspace({ root });
  const startedAt = new Date().toISOString();
  const resolvedConfig = await resolveAutoDriverDaemonConfig({
    root,
    overrides: {
      intervalMs,
      maxTicks,
      lockTtlMs,
      maxRuns,
      maxJobsPerRun,
      staleJobMs,
      retryLimit
    }
  });
  const daemonId = `add-${sha256Hex({ actor, started_at: startedAt }).slice(0, 16)}`;
  const schedulerDir = join(harnessPath(root), 'scheduler', 'auto-driver');
  const daemonDir = join(schedulerDir, 'daemon');
  const sessionsDir = join(daemonDir, 'sessions');
  const eventsPath = join(schedulerDir, 'events.jsonl');
  await ensureDir(sessionsDir);
  if (!resolvedConfig.enabled) {
    const completedAt = new Date().toISOString();
    const record = {
      schema_version: 1,
      daemon_id: daemonId,
      status: 'disabled',
      actor,
      started_at: startedAt,
      completed_at: completedAt,
      interval_ms: resolvedConfig.intervalMs,
      max_ticks: resolvedConfig.maxTicks,
      lock_ttl_ms: resolvedConfig.lockTtlMs,
      max_runs: resolvedConfig.maxRuns,
      max_jobs_per_run: resolvedConfig.maxJobsPerRun,
      stale_job_ms: resolvedConfig.staleJobMs,
      retry_limit: resolvedConfig.retryLimit,
      config_source: resolvedConfig.config_source,
      tick_count: 0,
      ticks: [],
      error: null
    };
    await writeJsonFile(join(sessionsDir, `${daemonId}.json`), record);
    await writeJsonFile(join(daemonDir, 'latest.json'), record);
    await appendEvent(eventsPath, {
      daemon_id: daemonId,
      type: 'auto_driver.scheduler.daemon_disabled',
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status: 'disabled',
        config_source: resolvedConfig.config_source
      }
    });
    return record;
  }
  const lock = await acquireAutoDriverSchedulerDaemonLock({
    daemonDir,
    eventsPath,
    daemonId,
    actor,
    lockTtlMs: resolvedConfig.lockTtlMs
  });
  const tickLimit = resolvedConfig.maxTicks;
  const interval = resolvedConfig.intervalMs;
  const ticks = [];
  let status = 'completed';
  let error = null;
  await appendEvent(eventsPath, {
    daemon_id: daemonId,
    type: 'auto_driver.scheduler.daemon_started',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'running',
      enabled: resolvedConfig.enabled,
      interval_ms: interval,
      max_ticks: tickLimit,
      lock_ttl_ms: resolvedConfig.lockTtlMs,
      max_runs: resolvedConfig.maxRuns,
      max_jobs_per_run: resolvedConfig.maxJobsPerRun,
      stale_job_ms: resolvedConfig.staleJobMs,
      retry_limit: resolvedConfig.retryLimit,
      config_source: resolvedConfig.config_source,
      lock_expires_at: lock.expires_at
    }
  });
  try {
    while (tickLimit === null || ticks.length < tickLimit) {
      await refreshAutoDriverSchedulerDaemonLock({
        daemonDir,
        daemonId,
        actor,
        lockTtlMs: resolvedConfig.lockTtlMs
      });
      const tick = await runAutoDriverScheduler({
        root,
        actor: `${actor}:tick`,
        maxRuns: resolvedConfig.maxRuns,
        maxJobsPerRun: resolvedConfig.maxJobsPerRun,
        staleJobMs: resolvedConfig.staleJobMs,
        retryLimit: resolvedConfig.retryLimit
      });
      ticks.push({
        scheduler_id: tick.scheduler_id,
        status: tick.status,
        processed_job_count: tick.processed_job_count,
        requeued_job_count: tick.requeued_job_count,
        failed_stale_job_count: tick.failed_stale_job_count,
        started_at: tick.started_at,
        completed_at: tick.completed_at
      });
      await appendEvent(eventsPath, {
        daemon_id: daemonId,
        scheduler_id: tick.scheduler_id,
        type: 'auto_driver.scheduler.daemon_tick_completed',
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: tick.status,
          tick_index: ticks.length,
          processed_job_count: tick.processed_job_count,
          requeued_job_count: tick.requeued_job_count,
          failed_stale_job_count: tick.failed_stale_job_count
        }
      });
      if (tickLimit !== null && ticks.length >= tickLimit) {
        break;
      }
      await sleep(interval);
    }
  } catch (caught) {
    status = 'failed';
    error = caught.message;
  } finally {
    const completedAt = new Date().toISOString();
    const record = {
      schema_version: 1,
      daemon_id: daemonId,
      status,
      actor,
      started_at: startedAt,
      completed_at: completedAt,
      enabled: resolvedConfig.enabled,
      interval_ms: interval,
      max_ticks: tickLimit,
      lock_ttl_ms: resolvedConfig.lockTtlMs,
      max_runs: resolvedConfig.maxRuns,
      max_jobs_per_run: resolvedConfig.maxJobsPerRun,
      stale_job_ms: resolvedConfig.staleJobMs,
      retry_limit: resolvedConfig.retryLimit,
      config_source: resolvedConfig.config_source,
      tick_count: ticks.length,
      ticks,
      error
    };
    await writeJsonFile(join(sessionsDir, `${daemonId}.json`), record);
    await writeJsonFile(join(daemonDir, 'latest.json'), record);
    await releaseAutoDriverSchedulerDaemonLock({
      daemonDir,
      daemonId,
      actor,
      status
    });
    await appendEvent(eventsPath, {
      daemon_id: daemonId,
      type: 'auto_driver.scheduler.daemon_stopped',
      actor: { actor_id: actor, actor_type: 'system' },
      result: {
        status,
        tick_count: ticks.length,
        error
      }
    });
    if (status === 'failed') {
      throw new Error(error);
    }
    return record;
  }
}

async function resolveAutoDriverDaemonConfig({ root, overrides = {} }) {
  const defaults = {
    enabled: true,
    intervalMs: 30000,
    maxTicks: null,
    lockTtlMs: 60000,
    maxRuns: 10,
    maxJobsPerRun: 1,
    staleJobMs: 300000,
    retryLimit: 2
  };
  const config = { ...defaults };
  const sources = Object.fromEntries(Object.keys(defaults).map((key) => [key, 'builtin_default']));
  const projectProfile = await loadOptionalCloudConfig(root, 'project_profile');
  const projectDaemon = projectProfile?.config?.default_auto_driver_daemon ?? null;
  applyAutoDriverDaemonConfigLayer({
    config,
    sources,
    layer: projectDaemon,
    source: projectProfile ? `${projectProfile.source}:project_profile.default_auto_driver_daemon` : null
  });
  const runRequest = await loadOptionalCloudConfig(root, 'run_request');
  const runDaemon = runRequest?.source === 'draft'
    ? runRequest.config?.execution?.auto_driver_daemon ?? null
    : null;
  applyAutoDriverDaemonConfigLayer({
    config,
    sources,
    layer: runDaemon,
    source: runRequest ? `${runRequest.source}:run_request.execution.auto_driver_daemon` : null
  });
  applyAutoDriverDaemonConfigLayer({
    config,
    sources,
    layer: {
      interval_ms: overrides.intervalMs,
      max_ticks: overrides.maxTicks,
      lock_ttl_ms: overrides.lockTtlMs,
      max_runs: overrides.maxRuns,
      max_jobs_per_run: overrides.maxJobsPerRun,
      stale_job_ms: overrides.staleJobMs,
      retry_limit: overrides.retryLimit
    },
    source: 'explicit_argument'
  });
  return {
    ...config,
    enabled: config.enabled !== false,
    intervalMs: positiveIntegerOrDefault(config.intervalMs, defaults.intervalMs, { allowZero: true }),
    maxTicks: positiveIntegerOrNull(config.maxTicks),
    lockTtlMs: positiveIntegerOrDefault(config.lockTtlMs, defaults.lockTtlMs),
    maxRuns: positiveIntegerOrDefault(config.maxRuns, defaults.maxRuns),
    maxJobsPerRun: positiveIntegerOrDefault(config.maxJobsPerRun, defaults.maxJobsPerRun),
    staleJobMs: positiveIntegerOrDefault(config.staleJobMs, defaults.staleJobMs),
    retryLimit: positiveIntegerOrDefault(config.retryLimit, defaults.retryLimit),
    config_source: sources
  };
}

async function resolveTaskSchedulerDaemonConfig({ root, overrides = {} }) {
  const defaults = {
    enabled: true,
    intervalMs: 30000,
    maxTicks: null,
    lockTtlMs: 60000,
    maxRuns: 10,
    maxJobsPerRun: 1,
    staleJobMs: 300000,
    retryLimit: 2
  };
  const config = { ...defaults };
  const sources = Object.fromEntries(Object.keys(defaults).map((key) => [key, 'builtin_default']));
  const projectProfile = await loadOptionalCloudConfig(root, 'project_profile');
  const projectDaemon = projectProfile?.config?.default_task_scheduler_daemon ?? null;
  applySchedulerDaemonConfigLayer({
    config,
    sources,
    layer: projectDaemon,
    source: projectProfile ? `${projectProfile.source}:project_profile.default_task_scheduler_daemon` : null
  });
  const runRequest = await loadOptionalCloudConfig(root, 'run_request');
  const runDaemon = runRequest?.source === 'draft'
    ? runRequest.config?.execution?.task_scheduler_daemon ?? null
    : null;
  applySchedulerDaemonConfigLayer({
    config,
    sources,
    layer: runDaemon,
    source: runRequest ? `${runRequest.source}:run_request.execution.task_scheduler_daemon` : null
  });
  applySchedulerDaemonConfigLayer({
    config,
    sources,
    layer: {
      interval_ms: overrides.intervalMs,
      max_ticks: overrides.maxTicks,
      lock_ttl_ms: overrides.lockTtlMs,
      max_runs: overrides.maxRuns,
      max_jobs_per_run: overrides.maxJobsPerRun,
      stale_job_ms: overrides.staleJobMs,
      retry_limit: overrides.retryLimit
    },
    source: 'explicit_argument'
  });
  return {
    ...config,
    enabled: config.enabled !== false,
    intervalMs: positiveIntegerOrDefault(config.intervalMs, defaults.intervalMs, { allowZero: true }),
    maxTicks: positiveIntegerOrNull(config.maxTicks),
    lockTtlMs: positiveIntegerOrDefault(config.lockTtlMs, defaults.lockTtlMs),
    maxRuns: positiveIntegerOrDefault(config.maxRuns, defaults.maxRuns),
    maxJobsPerRun: positiveIntegerOrDefault(config.maxJobsPerRun, defaults.maxJobsPerRun),
    staleJobMs: positiveIntegerOrDefault(config.staleJobMs, defaults.staleJobMs),
    retryLimit: positiveIntegerOrDefault(config.retryLimit, defaults.retryLimit),
    config_source: sources
  };
}

async function loadOptionalCloudConfig(root, configType) {
  try {
    return await loadCloudConfig({ root, configType });
  } catch {
    return null;
  }
}

function applyAutoDriverDaemonConfigLayer({ config, sources, layer, source }) {
  if (!layer || !source) {
    return;
  }
  const mapping = {
    enabled: 'enabled',
    interval_ms: 'intervalMs',
    max_ticks: 'maxTicks',
    lock_ttl_ms: 'lockTtlMs',
    max_runs: 'maxRuns',
    max_jobs_per_run: 'maxJobsPerRun',
    stale_job_ms: 'staleJobMs',
    retry_limit: 'retryLimit'
  };
  for (const [externalKey, internalKey] of Object.entries(mapping)) {
    if (layer[externalKey] !== undefined) {
      config[internalKey] = layer[externalKey];
      sources[internalKey] = source;
    }
  }
}

function applySchedulerDaemonConfigLayer({ config, sources, layer, source }) {
  applyAutoDriverDaemonConfigLayer({ config, sources, layer, source });
}

function positiveIntegerOrDefault(value, fallback, { allowZero = false } = {}) {
  if (Number.isInteger(value) && (allowZero ? value >= 0 : value > 0)) {
    return value;
  }
  return fallback;
}

function positiveIntegerOrNull(value) {
  return Number.isInteger(value) && value > 0 ? value : null;
}

async function acquireAutoDriverSchedulerDaemonLock({
  daemonDir,
  eventsPath,
  daemonId,
  actor,
  lockTtlMs
}) {
  const lockPath = join(daemonDir, 'lock.json');
  const existing = await readJsonFile(lockPath, null);
  const now = Date.now();
  const existingExpiresAt = Date.parse(existing?.expires_at ?? '');
  if (existing?.status === 'active' && Number.isFinite(existingExpiresAt) && existingExpiresAt > now) {
    throw new Error(`Auto Driver scheduler daemon lock is active: ${existing.daemon_id}`);
  }
  const acquiredAt = new Date(now).toISOString();
  const ttl = Number.isInteger(lockTtlMs) && lockTtlMs > 0 ? lockTtlMs : 60000;
  const lock = {
    schema_version: 1,
    daemon_id: daemonId,
    status: 'active',
    actor,
    acquired_at: acquiredAt,
    heartbeat_at: acquiredAt,
    expires_at: new Date(now + ttl).toISOString(),
    replaced_daemon_id: existing?.daemon_id ?? null,
    replaced_status: existing?.status ?? null
  };
  await writeJsonFile(lockPath, lock);
  await appendEvent(eventsPath, {
    daemon_id: daemonId,
    type: 'auto_driver.scheduler.daemon_lock_acquired',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'active',
      expires_at: lock.expires_at,
      replaced_daemon_id: lock.replaced_daemon_id
    }
  });
  return lock;
}

async function acquireTaskSchedulerDaemonLock({
  daemonDir,
  eventsPath,
  daemonId,
  actor,
  lockTtlMs
}) {
  const lockPath = join(daemonDir, 'lock.json');
  const existing = await readJsonFile(lockPath, null);
  const now = Date.now();
  const existingExpiresAt = Date.parse(existing?.expires_at ?? '');
  if (existing?.status === 'active' && Number.isFinite(existingExpiresAt) && existingExpiresAt > now) {
    throw new Error(`Task scheduler daemon lock is active: ${existing.daemon_id}`);
  }
  const acquiredAt = new Date(now).toISOString();
  const ttl = Number.isInteger(lockTtlMs) && lockTtlMs > 0 ? lockTtlMs : 60000;
  const lock = {
    schema_version: 1,
    daemon_id: daemonId,
    status: 'active',
    actor,
    acquired_at: acquiredAt,
    heartbeat_at: acquiredAt,
    expires_at: new Date(now + ttl).toISOString(),
    replaced_daemon_id: existing?.daemon_id ?? null,
    replaced_status: existing?.status ?? null
  };
  await writeJsonFile(lockPath, lock);
  await appendEvent(eventsPath, {
    daemon_id: daemonId,
    type: 'task.scheduler.daemon_lock_acquired',
    actor: { actor_id: actor, actor_type: 'system' },
    result: {
      status: 'active',
      expires_at: lock.expires_at,
      replaced_daemon_id: lock.replaced_daemon_id
    }
  });
  return lock;
}

async function refreshAutoDriverSchedulerDaemonLock({
  daemonDir,
  daemonId,
  actor,
  lockTtlMs
}) {
  const lockPath = join(daemonDir, 'lock.json');
  const existing = await readJsonFile(lockPath, null);
  if (existing?.daemon_id !== daemonId || existing.status !== 'active') {
    throw new Error(`Auto Driver scheduler daemon lock lost: ${daemonId}`);
  }
  const heartbeatAt = new Date().toISOString();
  const ttl = Number.isInteger(lockTtlMs) && lockTtlMs > 0 ? lockTtlMs : 60000;
  const lock = {
    ...existing,
    actor,
    heartbeat_at: heartbeatAt,
    expires_at: new Date(Date.now() + ttl).toISOString()
  };
  await writeJsonFile(lockPath, lock);
  return lock;
}

async function refreshTaskSchedulerDaemonLock({
  daemonDir,
  daemonId,
  actor,
  lockTtlMs
}) {
  const lockPath = join(daemonDir, 'lock.json');
  const existing = await readJsonFile(lockPath, null);
  if (existing?.daemon_id !== daemonId || existing.status !== 'active') {
    throw new Error(`Task scheduler daemon lock lost: ${daemonId}`);
  }
  const heartbeatAt = new Date().toISOString();
  const ttl = Number.isInteger(lockTtlMs) && lockTtlMs > 0 ? lockTtlMs : 60000;
  const lock = {
    ...existing,
    actor,
    heartbeat_at: heartbeatAt,
    expires_at: new Date(Date.now() + ttl).toISOString()
  };
  await writeJsonFile(lockPath, lock);
  return lock;
}

async function releaseAutoDriverSchedulerDaemonLock({
  daemonDir,
  daemonId,
  actor,
  status
}) {
  const lockPath = join(daemonDir, 'lock.json');
  const existing = await readJsonFile(lockPath, null);
  if (existing?.daemon_id !== daemonId) {
    return null;
  }
  const releasedAt = new Date().toISOString();
  const lock = {
    ...existing,
    status: status === 'failed' ? 'failed' : 'released',
    actor,
    released_at: releasedAt,
    heartbeat_at: releasedAt
  };
  await writeJsonFile(lockPath, lock);
  return lock;
}

async function releaseTaskSchedulerDaemonLock({
  daemonDir,
  daemonId,
  actor,
  status
}) {
  const lockPath = join(daemonDir, 'lock.json');
  const existing = await readJsonFile(lockPath, null);
  if (existing?.daemon_id !== daemonId) {
    return null;
  }
  const releasedAt = new Date().toISOString();
  const lock = {
    ...existing,
    status: status === 'failed' ? 'failed' : 'released',
    actor,
    released_at: releasedAt,
    heartbeat_at: releasedAt
  };
  await writeJsonFile(lockPath, lock);
  return lock;
}

function sleep(ms) {
  return new Promise((resolveSleep) => {
    setTimeout(resolveSleep, ms);
  });
}

async function driveRunStages({
  root,
  runId,
  actor,
  stageLimit,
  resumeFirst = false
}) {
  const executions = [];
  let finalState = await statusRun({ root, runId });
  if (resumeFirst && finalState.current_stage && finalState.status !== 'completed' && executions.length < stageLimit) {
    const stageBefore = finalState.current_stage;
    const execution = await resumeCurrentStageExecution({
      root,
      runId,
      actor,
      autoAdvance: null
    });
    finalState = await statusRun({ root, runId });
    executions.push(summarizeAutoDriverStageExecution(execution, stageBefore, finalState, { resumed: true }));
  }
  while (executions.length < stageLimit) {
    if (!finalState.current_stage || ['completed', 'blocked', 'approval_required'].includes(finalState.status)) {
      break;
    }
    const stageBefore = finalState.current_stage;
    const execution = await executeCurrentStage({
      root,
      runId,
      actor,
      autoAdvance: null
    });
    finalState = await statusRun({ root, runId });
    executions.push(summarizeAutoDriverStageExecution(execution, stageBefore, finalState));
    if (['completed', 'blocked', 'approval_required', 'validated'].includes(finalState.status)) {
      break;
    }
    if (finalState.current_stage === stageBefore && execution.status !== 'advanced') {
      break;
    }
  }
  return { executions, finalState };
}

function summarizeAutoDriverStageExecution(execution, stageBefore, finalState, { resumed = false } = {}) {
  return {
    execution_id: execution.execution_id,
    stage_id: execution.stage_id,
    status: execution.status,
    validation_status: execution.validation?.status ?? null,
    advance_status: execution.advance?.status ?? null,
    from_stage: stageBefore,
    to_stage: finalState.current_stage ?? null,
    resumed,
    approval_id: execution.capabilities?.find((capability) => capability.approval_id)?.approval_id ?? null
  };
}

function createAutoDriverLease({
  driverId,
  runId,
  actor,
  stageLimit,
  runRequestHash,
  leaseTtlMs,
  acquiredAt
}) {
  return {
    schema_version: 1,
    lease_id: `adl-${sha256Hex({ driver_id: driverId, run_id: runId }).slice(0, 16)}`,
    driver_id: driverId,
    run_id: runId,
    status: 'active',
    acquired_by: actor,
    acquired_at: acquiredAt,
    updated_at: acquiredAt,
    expires_at: new Date(Date.now() + leaseTtlMs).toISOString(),
    stage_limit: stageLimit,
    remaining_stage_limit: stageLimit,
    run_request_hash: runRequestHash
  };
}

function createTaskLease({
  job,
  actor,
  leaseTtlMs,
  acquiredAt
}) {
  return {
    schema_version: 1,
    lease_id: `tdl-${sha256Hex({ job_id: job.job_id, run_id: job.run_id }).slice(0, 16)}`,
    job_id: job.job_id,
    run_id: job.run_id,
    stage_id: job.stage_id,
    task_id: job.task_id,
    status: 'active',
    acquired_by: actor,
    acquired_at: acquiredAt,
    updated_at: acquiredAt,
    expires_at: new Date(Date.now() + leaseTtlMs).toISOString()
  };
}

async function readLatestAutoDriverLease(runDir) {
  return readJsonFile(join(runDir, 'executions', 'auto', 'leases', 'latest.json'), null);
}

async function readLatestTaskLease(runDir) {
  return readJsonFile(join(runDir, 'executions', 'tasks', 'leases', 'latest.json'), null);
}

async function readTaskLeases(runDir) {
  return (await readJsonFilesInDir(join(runDir, 'executions', 'tasks', 'leases')))
    .filter((lease) => lease.lease_id)
    .sort((a, b) => String(a.acquired_at ?? '').localeCompare(String(b.acquired_at ?? '')));
}

async function assertAutoDriverLeaseAvailable({ runDir, eventsPath, runId, actor }) {
  const latestLease = await readLatestAutoDriverLease(runDir);
  if (!latestLease || latestLease.status !== 'active') {
    return;
  }
  const expiresAt = Date.parse(latestLease.expires_at ?? '');
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
    const expiredAt = new Date().toISOString();
    await writeAutoDriverLease({
      runDir,
      lease: {
        ...latestLease,
        status: 'expired',
        expired_at: expiredAt,
        updated_at: expiredAt
      }
    });
    await appendEvent(eventsPath, {
      run_id: runId,
      type: 'run.auto_driver.lease_expired',
      actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
      result: {
        status: 'expired',
        driver_id: latestLease.driver_id,
        lease_id: latestLease.lease_id,
        lease_expires_at: latestLease.expires_at
      }
    });
    return;
  }
  throw new Error(`Auto Driver active lease already exists: ${latestLease.lease_id}`);
}

async function assertTaskLeaseAvailable({ runDir, eventsPath, runId, actor, stageId, taskId }) {
  const activeLeases = (await readTaskLeases(runDir)).filter((lease) =>
    lease.status === 'active'
    && lease.stage_id === stageId
    && lease.task_id === taskId
  );
  for (const lease of activeLeases) {
    const expiresAt = Date.parse(lease.expires_at ?? '');
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      const expiredAt = new Date().toISOString();
      await writeTaskLease({
        runDir,
        lease: {
          ...lease,
          status: 'expired',
          expired_at: expiredAt,
          updated_at: expiredAt
        }
      });
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'task.lease_expired',
        stage_id: stageId,
        task_id: taskId,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'expired',
          job_id: lease.job_id,
          lease_id: lease.lease_id,
          lease_expires_at: lease.expires_at
        }
      });
      continue;
    }
    return lease;
  }
  return null;
}

async function writeAutoDriverLease({ runDir, lease }) {
  const leasesDir = join(runDir, 'executions', 'auto', 'leases');
  await ensureDir(leasesDir);
  await writeJsonFile(join(leasesDir, `${safeIdSegment(lease.lease_id, 'auto driver lease id')}.json`), lease);
  await writeJsonFile(join(leasesDir, 'latest.json'), lease);
  return lease;
}

async function writeTaskLease({ runDir, lease }) {
  const leasesDir = join(runDir, 'executions', 'tasks', 'leases');
  await ensureDir(leasesDir);
  await writeJsonFile(join(leasesDir, `${safeIdSegment(lease.lease_id, 'task lease id')}.json`), lease);
  await writeJsonFile(join(leasesDir, 'latest.json'), lease);
  return lease;
}

async function writeAutoDriverQueueJob({ runDir, job }) {
  const queueDir = join(runDir, 'executions', 'auto', 'queue');
  await ensureDir(queueDir);
  await writeJsonFile(join(queueDir, `${safeIdSegment(job.job_id, 'auto driver job id')}.json`), job);
  return job;
}

async function writeTaskQueueJob({ runDir, job }) {
  const queueDir = join(runDir, 'executions', 'tasks', 'queue');
  await ensureDir(queueDir);
  await writeJsonFile(join(queueDir, `${safeIdSegment(job.job_id, 'task job id')}.json`), job);
  return job;
}

async function readAutoDriverQueueJobs(runDir) {
  return (await readJsonFilesInDir(join(runDir, 'executions', 'auto', 'queue')))
    .filter((job) => job.job_id)
    .sort((a, b) => String(a.queued_at ?? '').localeCompare(String(b.queued_at ?? '')));
}

async function readTaskQueueJobs(runDir) {
  return (await readJsonFilesInDir(join(runDir, 'executions', 'tasks', 'queue')))
    .filter((job) => job.job_id)
    .sort((a, b) => String(a.queued_at ?? '').localeCompare(String(b.queued_at ?? '')));
}

async function enqueueNextTaskFromProjection({ root, runId, runDir, actor, maxTasks = 1 }) {
  const projection = await readJsonFile(join(runDir, 'next-action.json'), null);
  const nextAction = projection?.next_action;
  const requestedTaskIds = Array.isArray(nextAction?.task_ids)
    ? nextAction.task_ids.map((taskId) => String(taskId ?? '').trim()).filter(Boolean)
    : nextAction?.task_id
      ? [String(nextAction.task_id)]
      : [];
  if (nextAction?.type !== 'execute_task' || requestedTaskIds.length === 0) {
    return { enqueued_count: 0, reason: 'no_execute_task_next_action' };
  }
  const stageId = nextAction.stage_id ?? projection.stage_id ?? null;
  if (!stageId) {
    return { enqueued_count: 0, reason: 'missing_stage_id' };
  }
  const existingJobs = await readTaskQueueJobs(runDir);
  const taskLimit = Number.isInteger(maxTasks) && maxTasks > 0 ? maxTasks : 1;
  const taskIds = [...new Set(requestedTaskIds)].slice(0, taskLimit);
  const skippedByBudget = [...new Set(requestedTaskIds)].slice(taskLimit);
  const enqueuedJobs = [];
  const duplicates = [];
  for (const taskId of taskIds) {
    const duplicate = existingJobs.find((job) =>
      job.stage_id === stageId
      && job.task_id === taskId
      && ['pending', 'running'].includes(job.status)
    );
    if (duplicate) {
      duplicates.push({
        job_id: duplicate.job_id,
        stage_id: stageId,
        task_id: taskId,
        status: duplicate.status
      });
      continue;
    }
    const job = await enqueueTaskExecution({
      root,
      runId,
      stageId,
      taskId,
      actor: `${actor}:auto-enqueue`
    });
    existingJobs.push(job);
    enqueuedJobs.push({
      job_id: job.job_id,
      stage_id: stageId,
      task_id: taskId
    });
  }
  if (enqueuedJobs.length === 0 && duplicates.length > 0) {
    return {
      enqueued_count: 0,
      reason: 'task_already_queued',
      job_id: duplicates[0].job_id,
      stage_id: stageId,
      task_id: duplicates[0].task_id,
      requested_task_ids: requestedTaskIds,
      duplicate_jobs: duplicates,
      skipped_task_ids_by_budget: skippedByBudget
    };
  }
  return {
    enqueued_count: enqueuedJobs.length,
    reason: 'next_action_execute_task',
    job_id: enqueuedJobs[0]?.job_id ?? null,
    stage_id: stageId,
    task_id: enqueuedJobs[0]?.task_id ?? null,
    requested_task_ids: requestedTaskIds,
    enqueued_jobs: enqueuedJobs,
    duplicate_jobs: duplicates,
    skipped_task_ids_by_budget: skippedByBudget
  };
}

async function reconcileAutoDriverQueueJobs({
  runDir,
  eventsPath,
  runId,
  actor,
  jobs,
  staleJobMs,
  retryLimit
}) {
  const staleMs = Number.isInteger(staleJobMs) && staleJobMs > 0 ? staleJobMs : 300000;
  const retryCap = Number.isInteger(retryLimit) && retryLimit > 0 ? retryLimit : 2;
  const now = Date.now();
  const reconciledAt = new Date(now).toISOString();
  const requeued = [];
  const failed = [];
  for (const job of jobs) {
    if (job.status !== 'running') {
      continue;
    }
    const heartbeatAt = Date.parse(job.heartbeat_at ?? job.updated_at ?? job.started_at ?? '');
    if (!Number.isFinite(heartbeatAt) || now - heartbeatAt <= staleMs) {
      continue;
    }
    const attemptCount = Number.isInteger(job.attempt_count) && job.attempt_count > 0 ? job.attempt_count : 1;
    if (attemptCount < retryCap) {
      const requeuedJob = {
        ...job,
        status: 'pending',
        worker: null,
        heartbeat_by: null,
        stale_worker: job.worker ?? null,
        stale_detected_at: reconciledAt,
        requeued_at: reconciledAt,
        updated_at: reconciledAt,
        attempt_count: attemptCount + 1,
        last_error: 'stale_worker_heartbeat'
      };
      await writeAutoDriverQueueJob({ runDir, job: requeuedJob });
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'run.auto_driver.scheduler_requeued',
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'pending',
          job_id: job.job_id,
          stale_worker: job.worker ?? null,
          attempt_count: requeuedJob.attempt_count,
          stale_job_ms: staleMs
        }
      });
      requeued.push(requeuedJob);
    } else {
      const failedJob = {
        ...job,
        status: 'failed',
        failed_at: reconciledAt,
        stale_detected_at: reconciledAt,
        updated_at: reconciledAt,
        error: 'stale_worker_heartbeat_retry_exhausted',
        attempt_count: attemptCount
      };
      await writeAutoDriverQueueJob({ runDir, job: failedJob });
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'run.auto_driver.scheduler_failed_stale_job',
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'failed',
          job_id: job.job_id,
          worker: job.worker ?? null,
          attempt_count: failedJob.attempt_count,
          stale_job_ms: staleMs,
          error: failedJob.error
        }
      });
      failed.push(failedJob);
    }
  }
  return {
    requeued_count: requeued.length,
    failed_count: failed.length,
    requeued_job_ids: requeued.map((job) => job.job_id),
    failed_job_ids: failed.map((job) => job.job_id)
  };
}

async function reconcileTaskQueueJobs({
  runDir,
  eventsPath,
  runId,
  actor,
  jobs,
  staleJobMs,
  retryLimit
}) {
  const staleMs = Number.isInteger(staleJobMs) && staleJobMs > 0 ? staleJobMs : 300000;
  const retryCap = Number.isInteger(retryLimit) && retryLimit > 0 ? retryLimit : 2;
  const now = Date.now();
  const reconciledAt = new Date(now).toISOString();
  const requeued = [];
  const failed = [];
  for (const job of jobs) {
    if (job.status !== 'running') {
      continue;
    }
    const heartbeatAt = Date.parse(job.heartbeat_at ?? job.updated_at ?? job.started_at ?? '');
    if (!Number.isFinite(heartbeatAt) || now - heartbeatAt <= staleMs) {
      continue;
    }
    const attemptCount = Number.isInteger(job.attempt_count) && job.attempt_count > 0 ? job.attempt_count : 1;
    if (attemptCount < retryCap) {
      const requeuedJob = {
        ...job,
        status: 'pending',
        worker: null,
        heartbeat_by: null,
        stale_worker: job.worker ?? null,
        stale_detected_at: reconciledAt,
        requeued_at: reconciledAt,
        updated_at: reconciledAt,
        attempt_count: attemptCount + 1,
        last_error: 'stale_worker_heartbeat'
      };
      await writeTaskQueueJob({ runDir, job: requeuedJob });
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'task.scheduler.requeued',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'pending',
          job_id: job.job_id,
          stale_worker: job.worker ?? null,
          attempt_count: requeuedJob.attempt_count,
          stale_job_ms: staleMs
        }
      });
      requeued.push(requeuedJob);
    } else {
      const failedJob = {
        ...job,
        status: 'failed',
        failed_at: reconciledAt,
        stale_detected_at: reconciledAt,
        updated_at: reconciledAt,
        error: 'stale_worker_heartbeat_retry_exhausted',
        attempt_count: attemptCount
      };
      await writeTaskQueueJob({ runDir, job: failedJob });
      await appendEvent(eventsPath, {
        run_id: runId,
        type: 'task.scheduler.failed_stale_job',
        stage_id: job.stage_id,
        task_id: job.task_id,
        actor: { actor_id: actor, actor_type: 'system' },
        result: {
          status: 'failed',
          job_id: job.job_id,
          worker: job.worker ?? null,
          attempt_count: failedJob.attempt_count,
          stale_job_ms: staleMs,
          error: failedJob.error
        }
      });
      failed.push(failedJob);
    }
  }
  return {
    requeued_count: requeued.length,
    failed_count: failed.length,
    requeued_job_ids: requeued.map((job) => job.job_id),
    failed_job_ids: failed.map((job) => job.job_id)
  };
}

async function pauseAutoDriverLease({
  runDir,
  eventsPath,
  runId,
  actor,
  lease,
  record,
  recordPath,
  pause
}) {
  const pausedAt = new Date().toISOString();
  await writeAutoDriverLease({
    runDir,
    lease: {
      ...lease,
      status: 'paused',
      updated_at: pausedAt,
      paused_at: pausedAt,
      pause,
      remaining_stage_limit: Math.max(1, (lease.stage_limit ?? 1) - (record.executions?.length ?? 0)),
      latest_record_path: recordPath
    }
  });
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'run.auto_driver.paused',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'paused',
      driver_id: record.driver_id,
      lease_id: lease.lease_id,
      reason: pause.reason,
      current_stage: record.current_stage,
      stage_execution_id: pause.stage_execution_id ?? null,
      record_path: recordPath
    }
  });
}

async function releaseAutoDriverLease({
  runDir,
  eventsPath,
  runId,
  actor,
  lease,
  record,
  recordPath
}) {
  const releasedAt = new Date().toISOString();
  await writeAutoDriverLease({
    runDir,
    lease: {
      ...lease,
      status: 'released',
      updated_at: releasedAt,
      released_at: releasedAt,
      remaining_stage_limit: 0,
      latest_record_path: recordPath
    }
  });
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'run.auto_driver.lease_released',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'released',
      driver_id: record.driver_id,
      lease_id: lease.lease_id,
      record_path: recordPath
    }
  });
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'run.auto_driver.completed',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: record.status,
      driver_id: record.driver_id,
      lease_id: lease.lease_id,
      execution_count: record.executions.length,
      current_stage: record.current_stage,
      record_path: recordPath
    }
  });
}

function pauseReasonForAutoDriver({ state, executions, stageLimit }) {
  const latestExecution = executions.at(-1) ?? null;
  if (state.status === 'completed') {
    return null;
  }
  if (latestExecution?.status === 'approval_required' || state.blocked_reason === 'approval_required') {
    return {
      reason: 'approval_required',
      current_stage: state.current_stage ?? latestExecution?.stage_id ?? null,
      stage_execution_id: latestExecution?.execution_id ?? null,
      stage_execution_status: latestExecution?.status ?? null,
      approval_id: latestExecution?.approval_id ?? null,
      blocked_reason: state.blocked_reason ?? null
    };
  }
  if (latestExecution?.status === 'blocked' || state.status === 'blocked') {
    return {
      reason: state.blocked_reason ?? 'stage_blocked',
      current_stage: state.current_stage ?? latestExecution?.stage_id ?? null,
      stage_execution_id: latestExecution?.execution_id ?? null,
      stage_execution_status: latestExecution?.status ?? null,
      blocked_reason: state.blocked_reason ?? null
    };
  }
  if (executions.length >= stageLimit && state.status !== 'completed') {
    return {
      reason: 'stage_limit_reached',
      current_stage: state.current_stage ?? latestExecution?.stage_id ?? null,
      stage_execution_id: latestExecution?.execution_id ?? null,
      stage_execution_status: latestExecution?.status ?? null,
      blocked_reason: state.blocked_reason ?? null
    };
  }
  return null;
}

async function recordRuntimeHookGatewayEvent({
  root,
  runId,
  stageId,
  internalSlot,
  eventType,
  capability,
  actor = 'runtime',
  raw = {}
}) {
  return recordHookGatewayEvent({
    root,
    runId,
    stageId,
    provider: 'runtime',
    normalizedEvent: {
      schema_version: 1,
      adapter_id: 'runtime',
      type: eventType,
      host_hook: `runtime.${internalSlot}`,
      internal_slot: internalSlot,
      capability,
      actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
      raw
    }
  });
}

function summarizeHookGatewayExecutionResult(result) {
  return {
    hook_event_id: result.hook_event_id,
    status: result.status,
    internal_slot: result.internal_slot,
    evidence_id: result.evidence?.evidence_id ?? null,
    gateway_record_path: result.gateway_record_path ?? null,
    policy_decision_id: result.policy?.policy_decision_id ?? null,
    policy_effect: result.policy?.effect ?? null,
    correlation_id: result.gateway_record?.correlation?.correlation_id ?? null
  };
}

export async function recordHookGatewayEvent({
  root,
  runId,
  normalizedEvent,
  provider = 'codeagentcli',
  stageId = null
}) {
  const resolvedRunId = await resolveRunId(root, runId ?? 'latest');
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'));
  const currentStage = stageId ?? (await statusRun({ root, runId: resolvedRunId })).current_stage ?? null;
  const internalSlot = internalHookSlotForHostEvent(normalizedEvent);
  const capability = capabilityForHookGatewayEvent(normalizedEvent, internalSlot);
  const actor = normalizedEvent.actor?.actor_id ?? provider;
  const receivedAt = new Date().toISOString();
  const correlation = createHookGatewayCorrelation({
    runId: resolvedRunId,
    stageId: currentStage,
    provider,
    adapterId: normalizedEvent.adapter_id ?? provider,
    hostHook: normalizedEvent.host_hook,
    internalSlot,
    eventType: normalizedEvent.type
  });
  const hookEventId = `hook-${sha256Hex({
    run_id: resolvedRunId,
    stage_id: currentStage,
    provider,
    host_hook: normalizedEvent.host_hook,
    internal_slot: internalSlot,
    type: normalizedEvent.type,
    raw: normalizedEvent.raw ?? {},
    received_at: receivedAt
  }).slice(0, 16)}`;

  const gatewayEvent = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'hook.gateway.received',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: {
      status: 'received',
      hook_event_id: hookEventId,
      provider,
      adapter_id: normalizedEvent.adapter_id ?? provider,
      host_hook: normalizedEvent.host_hook,
      internal_slot: internalSlot,
      event_type: normalizedEvent.type,
      capability,
      correlation
    }
  });
  const policy = await appendPolicyDecision(eventsPath, {
    runId: resolvedRunId,
    actor,
    capability,
    stageId: currentStage,
    rules: await mergedPolicyRules({ root, packageLock, instanceLock })
  });
  const status = hookGatewayStatusForPolicy(policy, {
    provider,
    internalSlot,
    raw: normalizedEvent.raw ?? {}
  });
  const hostEvent = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: status === 'blocked' ? 'hook.gateway.blocked' : normalizedEvent.type,
    stage_id: currentStage,
    actor: normalizedEvent.actor ?? { actor_id: actor, actor_type: 'runtime_host' },
    policy_decision_id: policy.policy_decision_id,
    result: {
      status,
      hook_event_id: hookEventId,
      adapter_id: normalizedEvent.adapter_id ?? provider,
      provider,
      host_hook: normalizedEvent.host_hook,
      internal_slot: internalSlot,
      event_type: normalizedEvent.type,
      capability,
      correlation,
      policy_decision_id: policy.policy_decision_id,
      policy_effect: policy.effect,
      gateway_event_hash: gatewayEvent.event_hash
    },
    trace_refs: [],
    raw: normalizedEvent.raw ?? {}
  });
  const gatewayRecord = {
    schema_version: 1,
    hook_event_id: hookEventId,
    run_id: resolvedRunId,
    stage_id: currentStage,
    status,
    provider,
    adapter_id: normalizedEvent.adapter_id ?? provider,
    host_hook: normalizedEvent.host_hook,
    internal_slot: internalSlot,
    event_type: normalizedEvent.type,
    capability,
    actor: normalizedEvent.actor ?? { actor_id: actor, actor_type: 'runtime_host' },
    policy_decision_id: policy.policy_decision_id,
    policy_effect: policy.effect,
    correlation,
    raw_input_hash: sha256Hex(normalizedEvent.raw ?? {}),
    gateway_event_hash: gatewayEvent.event_hash,
    host_event_hash: hostEvent.event_hash,
    received_at: receivedAt
  };
  const gatewayRecordPath = join(runDir, 'hooks', 'gateway', `${hookEventId}.json`);
  await writeJsonFile(gatewayRecordPath, gatewayRecord);
  const evidence = createEvidenceRecord({
    runId: resolvedRunId,
    kind: 'hook_gateway',
    producerEventId: hostEvent.event_hash,
    subject: internalSlot,
    payload: {
      hook_event_id: hookEventId,
      provider,
      adapter_id: normalizedEvent.adapter_id ?? provider,
      host_hook: normalizedEvent.host_hook,
      internal_slot: internalSlot,
      event_type: normalizedEvent.type,
      capability,
      status,
      policy_decision_id: policy.policy_decision_id,
      policy_effect: policy.effect,
      correlation,
      raw_input_hash: gatewayRecord.raw_input_hash,
      gateway_record_path: gatewayRecordPath
    },
    gateRefs: gateRefsForRequirement(packageLock, currentStage, {
      kind: 'hook_gateway',
      subject: internalSlot
    }),
    source: provider
  });
  const evidencePath = await writeEvidenceRecord(join(runDir, 'evidence'), evidence);
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'evidence.created',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    evidence_refs: [evidence.evidence_id],
    result: {
      status: 'created',
      evidence_id: evidence.evidence_id,
      hook_event_id: hookEventId,
      correlation
    }
  });
  if (status === 'blocked') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'hook_policy_denied',
        hook_event_id: hookEventId,
        policy_decision_id: policy.policy_decision_id
      }
    });
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: currentStage,
      reason: 'hook_policy_denied'
    });
  }
  await writeState(runDir);
  return {
    status,
    appended: true,
    run_id: resolvedRunId,
    event_hash: hostEvent.event_hash,
    hook_event_id: hookEventId,
    internal_slot: internalSlot,
    gateway_record: gatewayRecord,
    gateway_record_path: gatewayRecordPath,
    evidence,
    evidencePath,
    policy
  };
}

function hookGatewayStatusForPolicy(policy, { provider, internalSlot, raw = {} } = {}) {
  if (policyAllowsExecution(policy)) {
    return 'observed';
  }
  if (
    provider === 'runtime' &&
    ['before_capability', 'after_capability'].includes(internalSlot) &&
    policy.effect === 'require_approval'
  ) {
    if (internalSlot === 'after_capability' && raw.status && raw.status !== 'approval_required') {
      return 'observed';
    }
    return 'approval_required';
  }
  return 'blocked';
}

export async function recordFileArtifactEvidence({
  root,
  runId,
  subject,
  path
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const eventsPath = join(runDir, 'events.jsonl');
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  if (typeof subject !== 'string' || subject.trim() === '') {
    throw new Error('Evidence subject is required');
  }
  if (typeof path !== 'string' || path.trim() === '') {
    throw new Error('Evidence artifact path is required');
  }
  const bytes = await readFile(path);
  const info = await stat(path);
  const contentHash = sha256BytesHex(bytes);
  const event = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'artifact.changed',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: {
      status: 'observed',
      subject,
      path,
      content_hash: contentHash
    }
  });
  const payload = {
    path,
    size: info.size,
    content_hash: contentHash
  };
  const artifactSeed = createEvidenceRecord({
    runId: resolvedRunId,
    kind: 'file_artifact',
    producerEventId: event.event_hash,
    subject,
    payload,
    gateRefs: gateRefsForRequirement(packageLock, currentStage, {
      kind: 'file_artifact',
      subject
    }),
    source: 'runtime'
  });
  const artifactName = safeArtifactFileName(subject);
  const artifactRelativePath = ['artifacts', artifactSeed.evidence_id, artifactName].join('/');
  await ensureDir(join(runDir, 'artifacts', artifactSeed.evidence_id));
  await copyFile(path, join(runDir, artifactRelativePath));
  const record = {
    ...artifactSeed,
    artifact_refs: [
      {
        path: artifactRelativePath,
        content_hash: contentHash,
        source_path: path
      }
    ]
  };
  const evidencePath = await writeEvidenceRecord(join(runDir, 'evidence'), record);
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'evidence.created',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    evidence_refs: [record.evidence_id],
    result: { status: 'created', evidence_id: record.evidence_id }
  });
  await writeState(runDir);
  return { record, evidencePath };
}

export async function advanceRun({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const state = await statusRun({ root, runId: resolvedRunId });
  const currentStage = state.current_stage;
  const validation = await validateRunById({ root, runId: resolvedRunId });
  if (validation.status !== 'pass') {
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      current_stage: currentStage,
      validation
    };
  }

  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'));
  const evidenceRecords = await readEvidenceRecords(join(runDir, 'evidence'));
  const outgoingTransitions = transitionsFrom(packageLock, currentStage);
  const selectedTransition = selectTransitionFor(outgoingTransitions, packageLock, {
    validation,
    evidenceRecords
  });
  const nextStage = selectedTransition?.to ?? null;
  const eventsPath = join(runDir, 'events.jsonl');
  if (!nextStage && outgoingTransitions.length > 0) {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'transition.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'no_transition_condition_matched',
        transition_count: outgoingTransitions.length
      }
    });
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'no_transition_condition_matched'
      }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: currentStage,
      reason: 'no_transition_condition_matched'
    });
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      current_stage: currentStage,
      reason: 'no_transition_condition_matched',
      candidate_transitions: outgoingTransitions
    };
  }
  if (!nextStage) {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.completed',
      stage_id: currentStage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: { status: 'completed' }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'completed',
      current_stage: currentStage
    });
    return {
      status: 'completed',
      run_id: resolvedRunId,
      from_stage: currentStage
    };
  }

  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'stage.exited',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'exited', next_stage: nextStage }
  });
  const entered = await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'stage.entered',
    stage_id: nextStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'running' }
  });
  const stageState = projectRunState(await readEvents(eventsPath));
  const checkpoint = createCheckpoint({
    runId: resolvedRunId,
    eventSeq: entered.seq,
    eventHash: entered.event_hash,
    packageHash: packageLock.package_hash,
    instanceHash: instanceLock.instance_hash,
    state: stageState,
    reason: 'stage.entered'
  });
  await writeJsonFile(join(runDir, 'checkpoints', `${checkpoint.checkpoint_id}.json`), checkpoint);
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'checkpoint.created',
    stage_id: nextStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    checkpoint_ref: checkpoint.checkpoint_id,
    result: { status: 'created' }
  });
  await writeState(runDir);
  await writeJsonFile(join(runDir, 'latest.json'), {
    run_id: resolvedRunId,
    status: 'running',
    current_stage: nextStage
  });
  return {
    status: 'advanced',
    run_id: resolvedRunId,
    from_stage: currentStage,
    to_stage: nextStage,
    transition: selectedTransition
  };
}

async function appendPolicyDecision(eventsPath, { runId, actor, capability, stageId = 'implementation', rules }) {
  const decision = createPolicyDecision({
    actor,
    capability,
    resourceScope: 'repo',
    rules
  });
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'policy.evaluated',
    stage_id: stageId,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: decision
  });
  return decision;
}

async function mergedPolicyRules({ root, packageLock, instanceLock }) {
  const formalizedRules = await loadFormalizedEvolutionPolicyRules(root);
  return [
    ...(instanceLock?.policy_overrides?.rules ?? []),
    ...formalizedRules,
    ...(packageLock?.policy_bundle?.rules ?? [])
  ];
}

async function loadFormalizedEvolutionPolicyRules(root) {
  const harnessRoot = harnessPath(root);
  const dirs = [
    join(harnessRoot, 'rules', 'policy', 'evolution'),
    join(harnessRoot, 'rules', 'evolution')
  ];
  const rules = [];
  for (const dir of dirs) {
    for (const fileName of await listFileNames(dir)) {
      if (!fileName.endsWith('.json')) {
        continue;
      }
      const record = await readJsonFile(join(dir, fileName), null);
      if (!record || record.status !== 'active') {
        continue;
      }
      const declaredRules = Array.isArray(record.policy_rules)
        ? record.policy_rules
        : Array.isArray(record.runtime_policy_rules)
          ? record.runtime_policy_rules
          : [];
      for (const rule of declaredRules) {
        if (!rule?.capability || !rule?.effect) {
          continue;
        }
        rules.push({
          ...rule,
          enforceability: rule.enforceability ?? 'enforced',
          reason: rule.reason ?? `formalized_evolution_${record.policy_id ?? record.rule_id ?? 'governance'}`,
          source: {
            kind: 'formalized_evolution',
            id: record.policy_id ?? record.rule_id ?? fileName.replace(/\.json$/, ''),
            source_candidate_id: record.source_candidate_id ?? null,
            target_path: join(dir, fileName)
          }
        });
      }
    }
  }
  return rules;
}

function evaluateInstanceBoundary({
  root,
  instanceLock,
  capability,
  actor,
  adapterId = null,
  operation = null,
  targetPath = null,
  secretProfileId = null
}) {
  const violations = [];
  const permission = resolveInstancePermission(instanceLock?.permissions ?? [], capability);
  if (!permission.allowed) {
    violations.push({
      reason: permission.reason,
      capability,
      actor,
      expected: permission.expected ?? null
    });
  }
  const adapter = resolveInstanceAdapterBinding(instanceLock?.adapter_bindings ?? [], adapterId, operation);
  if (!adapter.allowed) {
    violations.push({
      reason: adapter.reason,
      adapter_id: adapterId,
      operation,
      capability,
      expected: adapter.expected ?? null
    });
  }
  const target = resolveInstanceTargetBoundary(root, instanceLock?.target_paths ?? ['.'], targetPath);
  if (!target.allowed) {
    violations.push({
      reason: target.reason,
      target_path: target.target_path,
      allowed_target_paths: target.allowed_target_paths
    });
  }
  const secret = resolveInstanceSecretBoundary(instanceLock?.secret_profile, secretProfileId);
  if (!secret.allowed) {
    violations.push({
      reason: secret.reason,
      expected_secret_profile_id: secret.expected_secret_profile_id,
      actual_secret_profile_id: secret.actual_secret_profile_id ?? null
    });
  }
  return {
    status: violations.length > 0 ? 'violation' : 'pass',
    instance_id: instanceLock?.instance_id ?? null,
    instance_hash: instanceLock?.instance_hash ?? null,
    capability,
    adapter_id: adapterId,
    operation,
    target_path: target.target_path ?? null,
    secret_profile_id: instanceLock?.secret_profile?.profile_id ?? 'none',
    violations
  };
}

function resolveInstancePermission(permissions, capability) {
  const entries = Array.isArray(permissions) ? permissions : [];
  const matches = entries.filter((permission) => {
    return permission.capability === '*' || permission.capability === capability;
  });
  const denies = matches.filter((permission) => permission.effect === 'deny');
  if (denies.length > 0) {
    return { allowed: false, reason: 'instance_permission_denied', expected: capability };
  }
  const allows = matches.filter((permission) => permission.effect === 'allow');
  if (allows.length > 0) {
    return { allowed: true };
  }
  if (entries.length > 0) {
    return { allowed: false, reason: 'instance_permission_missing', expected: capability };
  }
  return { allowed: true };
}

function resolveInstanceAdapterBinding(adapterBindings, adapterId, operation) {
  if (!adapterId) {
    return { allowed: true };
  }
  const entries = Array.isArray(adapterBindings) ? adapterBindings : [];
  if (isDefaultUnrestrictedAdapterBinding(entries)) {
    return { allowed: true };
  }
  const matches = entries.filter((binding) => binding.adapter_id === adapterId);
  if (matches.length === 0) {
    return { allowed: false, reason: 'instance_adapter_not_bound', expected: adapterId };
  }
  const operationMatches = matches.filter((binding) => {
    const operations = binding.operations ?? [];
    return operations.length === 0 || operations.includes(operation);
  });
  if (operationMatches.length === 0) {
    return { allowed: false, reason: 'instance_adapter_operation_not_allowed', expected: operation };
  }
  return { allowed: true };
}

function isDefaultUnrestrictedAdapterBinding(adapterBindings) {
  return (
    adapterBindings.length === 1 &&
    adapterBindings[0].adapter_id === 'codeagentcli' &&
    adapterBindings[0].kind === 'runtime_host' &&
    (adapterBindings[0].operations ?? []).length === 0
  );
}

function resolveInstanceTargetBoundary(root, targetPaths, targetPath) {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') {
    return { allowed: true, target_path: null };
  }
  let normalizedTarget = null;
  try {
    normalizedTarget = normalizeRelativeWorkspacePath(root, targetPath, 'action target path');
  } catch {
    return {
      allowed: false,
      reason: 'instance_target_path_outside_workspace',
      target_path: targetPath,
      allowed_target_paths: (targetPaths ?? ['.']).map((item) => String(item))
    };
  }
  const allowedTargetPaths = (targetPaths ?? ['.']).map((item) => String(item));
  const allowed = allowedTargetPaths.some((allowedPath) => pathIsWithinTarget(normalizedTarget, allowedPath));
  return {
    allowed,
    reason: allowed ? null : 'instance_target_path_out_of_scope',
    target_path: normalizedTarget,
    allowed_target_paths: allowedTargetPaths
  };
}

function pathIsWithinTarget(candidatePath, allowedPath) {
  if (allowedPath === '.') {
    return true;
  }
  return candidatePath === allowedPath || candidatePath.startsWith(`${allowedPath}/`);
}

function resolveInstanceSecretBoundary(secretProfile, secretProfileId) {
  if (!secretProfile?.required) {
    return { allowed: true };
  }
  if (secretProfileId === secretProfile.profile_id) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: 'instance_secret_profile_required',
    expected_secret_profile_id: secretProfile.profile_id,
    actual_secret_profile_id: secretProfileId
  };
}

async function blockForInstanceBoundary({
  runDir,
  eventsPath,
  runId,
  stageId,
  policy,
  boundary,
  subject,
  capability,
  adapterId = null,
  operation = null,
  source = 'runtime'
}) {
  const blocked = await appendEvent(eventsPath, {
    run_id: runId,
    type: 'action.blocked',
    stage_id: stageId,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    policy_decision_id: policy.policy_decision_id,
    result: {
      status: 'blocked',
      reason: 'instance_policy_violation',
      capability,
      adapter_id: adapterId,
      operation,
      violations: boundary.violations
    }
  });
  const record = createEvidenceRecord({
    runId,
    kind: 'policy_violation',
    producerEventId: blocked.event_hash,
    subject: subject ?? capability,
    payload: {
      reason: 'instance_policy_violation',
      policy_decision_id: policy.policy_decision_id,
      boundary
    },
    source
  });
  const evidencePath = await writeEvidenceRecord(join(runDir, 'evidence'), record);
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'evidence.created',
    stage_id: stageId,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    evidence_refs: [record.evidence_id],
    result: {
      status: 'created',
      evidence_id: record.evidence_id,
      kind: record.kind
    }
  });
  await appendEvent(eventsPath, {
    run_id: runId,
    type: 'run.blocked',
    stage_id: stageId,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: {
      status: 'blocked',
      reason: 'instance_policy_violation',
      evidence_id: record.evidence_id,
      policy_decision_id: policy.policy_decision_id
    }
  });
  await writeState(runDir);
  await writeJsonFile(join(runDir, 'latest.json'), {
    run_id: runId,
    status: 'blocked',
    current_stage: stageId,
    reason: 'instance_policy_violation',
    evidence_id: record.evidence_id
  });
  return {
    status: 'blocked',
    run_id: runId,
    reason: 'instance_policy_violation',
    policy,
    boundary,
    record,
    evidencePath
  };
}

export async function recordApprovalDecision({
  root,
  runId,
  approvalId,
  decision,
  approver = 'human',
  reason = ''
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const approvalsDir = join(runDir, 'approvals');
  const approvalPath = join(approvalsDir, `${approvalId}.json`);
  const approval = await readJsonFile(approvalPath, null);
  if (!approval) {
    throw new Error(`Approval not found: ${approvalId}`);
  }
  if (!['approve', 'reject'].includes(decision)) {
    throw new Error(`Invalid approval decision: ${decision}`);
  }
  const status = decision === 'approve' ? 'approved' : 'rejected';
  const updated = {
    ...approval,
    status,
    approver,
    decision,
    reason,
    decided_at: new Date().toISOString()
  };
  await writeJsonFile(approvalPath, updated);
  await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'approval.decided',
    stage_id: approval.stage_id,
    actor: { actor_id: approver, actor_type: 'human' },
    policy_decision_id: approval.policy_decision_id,
    result: {
      status,
      approval_id: approvalId,
      reason
    }
  });
  await writeState(runDir);
  return updated;
}

function policyAllowsExecution(policy, approval = null) {
  if (policy.effect === 'require_approval') {
    return approval?.status === 'approved';
  }
  return ['allow', 'allow_observed', 'allow_with_evidence_requirement', 'unsupported_warn'].includes(
    policy.effect
  );
}

async function approvalForPolicy({
  runDir,
  runId,
  stageId,
  actor,
  capability,
  subject,
  policy
}) {
  if (policy.effect !== 'require_approval') {
    return null;
  }
  const approvalId = approvalIdFor({ runId, stageId, actor, capability, subject });
  const approvalPath = join(runDir, 'approvals', `${approvalId}.json`);
  const existing = await readJsonFile(approvalPath, null);
  if (existing) {
    return existing;
  }
  const approval = {
    approval_id: approvalId,
    run_id: runId,
    stage_id: stageId,
    actor,
    capability,
    subject,
    status: 'pending',
    policy_decision_id: policy.policy_decision_id,
    reason: policy.reason,
    requested_at: new Date().toISOString()
  };
  await writeJsonFile(approvalPath, approval);
  return approval;
}

function approvalIdFor({ runId, stageId, actor, capability, subject }) {
  return `ap-${sha256Hex({ run_id: runId, stage_id: stageId, actor, capability, subject }).slice(0, 16)}`;
}

async function resolveAdapterCapability({ packageLock, adapterId, operation, capability }) {
  if (typeof adapterId !== 'string' || adapterId.trim() === '') {
    throw new Error('Adapter id is required');
  }
  if (typeof operation !== 'string' || operation.trim() === '') {
    throw new Error('Adapter operation is required');
  }
  if (typeof capability !== 'string' || capability.trim() === '') {
    throw new Error('Adapter capability is required');
  }
  const binding = packageLock.capability_plan?.[capability];
  if (!binding) {
    throw new Error(`Capability is not declared in package: ${capability}`);
  }
  if (binding.adapter_id !== adapterId || binding.operation !== operation) {
    throw new Error(`Adapter invocation does not match package capability binding: ${capability}`);
  }
  const registry = await loadAdapterRegistry();
  const adapter = registry.adapters?.[adapterId];
  if (!adapter) {
    throw new Error(`Adapter manifest not found: ${adapterId}`);
  }
  const adapterCapability = adapter.capabilities.find((item) => item.operation === operation);
  if (!adapterCapability) {
    throw new Error(`Adapter operation is not covered: ${adapterId} ${operation}`);
  }
  if (binding.enforceability === 'enforced' && adapterCapability.enforceability !== 'enforced') {
    throw new Error(`Adapter cannot enforce operation: ${adapterId} ${operation}`);
  }
  return adapter;
}

function createAdapterInvocationRecord({
  runId,
  stageId,
  adapterId,
  operation,
  capability,
  subject,
  status,
  output,
  error,
  correlation
}) {
  if (!['success', 'failed'].includes(status)) {
    throw new Error(`Invalid adapter invocation status: ${status}`);
  }
  const seed = {
    run_id: runId,
    stage_id: stageId,
    adapter_id: adapterId,
    operation,
    capability,
    subject,
    status,
    output,
    error: error ?? null,
    correlation
  };
  return {
    invocation_id: `ai-${sha256Hex(seed).slice(0, 16)}`,
    ...seed
  };
}

function createAdapterCorrelation({
  runId,
  stageId,
  adapterId,
  operation,
  capability,
  subject
}) {
  const seed = {
    run_id: runId,
    stage_id: stageId,
    adapter_id: adapterId,
    operation,
    capability,
    subject
  };
  return {
    correlation_id: `corr-${sha256Hex(seed).slice(0, 16)}`,
    adapter_id: adapterId,
    operation,
    capability,
    subject
  };
}

export async function recoverRun({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const report = await readJsonFile(join(runDir, 'reports', 'validation.json'), {
    failures: [{ reason: 'validation_required' }]
  });
  const state = await statusRun({ root, runId });
  const affectedArtifacts = await affectedArtifactsFromValidation({ runDir, failures: report.failures ?? [] });
  const checkpointReplay = await checkpointReplayPlan(runDir);
  const nextActions = ['collect_required_evidence'];
  if (checkpointReplay.candidates.some((candidate) => candidate.status === 'verified')) {
    nextActions.push('replay_checkpoint_state');
  }
  if (affectedArtifacts.length > 0) {
    nextActions.push('restore_artifact_snapshots');
  }
  nextActions.push('rerun_validation');
  const requiredApproval = affectedArtifacts.length > 0;
  const plan = {
    recovery_id: `recovery-${resolvedRunId}`,
    run_id: resolvedRunId,
    failure_code: report.failures?.[0]?.reason ?? 'validation_failed',
    failed_stage: state.current_stage,
    safe_checkpoint_candidates: await checkpointIds(runDir),
    checkpoint_replay: checkpointReplay,
    data_loss_risk: requiredApproval ? 'artifact_restore' : 'none',
    affected_artifacts: affectedArtifacts,
    required_approval: requiredApproval,
    next_actions: nextActions,
    validation_after_recovery: 'harness run validate'
  };
  const recoveryPlanPath = join(runDir, 'recovery', 'plan.json');
  await writeJsonFile(recoveryPlanPath, plan);
  await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'recovery.planned',
    stage_id: state.current_stage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: { status: 'planned', failure_code: plan.failure_code }
  });
  await writeState(runDir);
  return { plan, recoveryPlanPath };
}

export async function executeRecovery({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const recoveryDir = join(runDir, 'recovery');
  let plan = await readJsonFile(join(recoveryDir, 'plan.json'), null);
  if (!plan) {
    plan = (await recoverRun({ root, runId: resolvedRunId })).plan;
  }
  const state = await statusRun({ root, runId: resolvedRunId });
  const eventsPath = join(runDir, 'events.jsonl');
  const approval = plan.required_approval
    ? await approvalForRecovery({
        runDir,
        runId: resolvedRunId,
        stageId: state.current_stage,
        plan
      })
    : null;
  if (approval?.record.status === 'pending') {
    if (approval.created) {
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'approval.requested',
        stage_id: state.current_stage,
        actor: { actor_id: 'runtime', actor_type: 'system' },
        result: {
          status: 'pending',
          approval_id: approval.record.approval_id,
          capability: 'recovery.execute',
          subject: plan.recovery_id,
          recovery_id: plan.recovery_id
        }
      });
    }
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.blocked',
      stage_id: state.current_stage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'recovery_approval_required',
        approval_id: approval.record.approval_id,
        recovery_id: plan.recovery_id
      }
    });
    await writeState(runDir);
    await writeJsonFile(join(runDir, 'latest.json'), {
      run_id: resolvedRunId,
      status: 'blocked',
      current_stage: state.current_stage,
      reason: 'recovery_approval_required'
    });
    return {
      status: 'approval_required',
      run_id: resolvedRunId,
      recovery_id: plan.recovery_id,
      approval: approval.record
    };
  }
  if (approval?.record.status === 'rejected') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'action.blocked',
      stage_id: state.current_stage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'blocked',
        reason: 'recovery_approval_rejected',
        approval_id: approval.record.approval_id,
        recovery_id: plan.recovery_id
      }
    });
    await writeState(runDir);
    return {
      status: 'blocked',
      run_id: resolvedRunId,
      recovery_id: plan.recovery_id,
      approval: approval.record
    };
  }
  const startedAt = new Date().toISOString();
  const executionId = `rex-${sha256Hex({ run_id: resolvedRunId, recovery_id: plan.recovery_id, started_at: startedAt }).slice(0, 16)}`;
  await ensureDir(join(recoveryDir, 'executions'));
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'recovery.started',
    stage_id: state.current_stage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: {
      status: 'running',
      execution_id: executionId,
      recovery_id: plan.recovery_id,
      ...(approval?.record.status === 'approved' ? { approval_id: approval.record.approval_id } : {})
    }
  });
  await writeState(runDir);

  const actions = [];
  let validation = null;
  for (const action of plan.next_actions ?? []) {
    if (action === 'collect_required_evidence') {
      const evidenceRecords = await readEvidenceRecords(join(runDir, 'evidence'));
      actions.push({
        action,
        status: evidenceRecords.length > 0 ? 'observed' : 'manual_required',
        evidence_count: evidenceRecords.length
      });
    } else if (action === 'replay_checkpoint_state') {
      const replayAction = replayCheckpointState(plan.checkpoint_replay ?? { candidates: [] });
      actions.push(replayAction);
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'recovery.checkpoint_replayed',
        stage_id: state.current_stage,
        actor: { actor_id: 'runtime', actor_type: 'system' },
        checkpoint_ref: replayAction.checkpoint_id,
        result: {
          status: replayAction.status,
          recovery_id: plan.recovery_id,
          event_seq: replayAction.event_seq,
          replayed_state_hash: replayAction.replayed_state_hash
        }
      });
      await writeState(runDir);
    } else if (action === 'restore_artifact_snapshots') {
      const restoreAction = await restoreArtifactSnapshots({ runDir, affectedArtifacts: plan.affected_artifacts ?? [] });
      actions.push(restoreAction);
      await appendEvent(eventsPath, {
        run_id: resolvedRunId,
        type: 'recovery.artifacts_restored',
        stage_id: state.current_stage,
        actor: { actor_id: 'runtime', actor_type: 'system' },
        result: {
          status: restoreAction.status,
          restored_count: restoreAction.restored_count,
          recovery_id: plan.recovery_id,
          artifacts: restoreAction.artifacts
        }
      });
      await writeState(runDir);
    } else if (action === 'rerun_validation') {
      validation = await validateRunById({ root, runId: resolvedRunId });
      actions.push({
        action,
        status: validation.status,
        failure_count: validation.failures.length
      });
    } else {
      actions.push({
        action,
        status: 'unsupported'
      });
    }
  }

  if (!validation) {
    validation = await validateRunById({ root, runId: resolvedRunId });
    actions.push({
      action: 'rerun_validation',
      status: validation.status,
      failure_count: validation.failures.length
    });
  }

  const status = validation.status === 'pass' ? 'recovered' : 'blocked';
  const execution = {
    execution_id: executionId,
    recovery_id: plan.recovery_id,
    run_id: resolvedRunId,
    status,
    started_at: startedAt,
    completed_at: new Date().toISOString(),
    ...(approval?.record.status === 'approved' ? { approval_id: approval.record.approval_id } : {}),
    actions,
    validation
  };
  await writeJsonFile(join(recoveryDir, 'executions', `${executionId}.json`), execution);
  await appendEvent(eventsPath, {
    run_id: resolvedRunId,
    type: 'recovery.executed',
    stage_id: state.current_stage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    result: {
      status,
      execution_id: executionId,
      recovery_id: plan.recovery_id,
      ...(approval?.record.status === 'approved' ? { approval_id: approval.record.approval_id } : {}),
      validation_status: validation.status
    }
  });
  if (status === 'recovered') {
    await appendEvent(eventsPath, {
      run_id: resolvedRunId,
      type: 'run.recovered',
      stage_id: state.current_stage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'validated',
        execution_id: executionId,
        recovery_id: plan.recovery_id
      }
    });
  }
  await writeState(runDir);
  const recoveredState = await readJsonFile(join(runDir, 'state.json'));
  await writeJsonFile(join(runDir, 'latest.json'), {
    run_id: resolvedRunId,
    status: recoveredState.status,
    current_stage: recoveredState.current_stage,
    recovery: status,
    validation: validation.status
  });
  return execution;
}

async function approvalForRecovery({ runDir, runId, stageId, plan }) {
  const approvalId = approvalIdFor({
    runId,
    stageId,
    actor: 'runtime',
    capability: 'recovery.execute',
    subject: plan.recovery_id
  });
  const approvalPath = join(runDir, 'approvals', `${approvalId}.json`);
  const existing = await readJsonFile(approvalPath, null);
  if (existing) {
    return { record: existing, created: false };
  }
  const approval = {
    approval_id: approvalId,
    run_id: runId,
    stage_id: stageId,
    actor: 'runtime',
    capability: 'recovery.execute',
    subject: plan.recovery_id,
    status: 'pending',
    reason: 'recovery_requires_human_approval',
    recovery_id: plan.recovery_id,
    requested_at: new Date().toISOString()
  };
  await writeJsonFile(approvalPath, approval);
  return { record: approval, created: true };
}

async function checkpointReplayPlan(runDir) {
  const checkpoints = await readCheckpointRecords(runDir);
  const events = await readEvents(join(runDir, 'events.jsonl'));
  const candidates = checkpoints
    .map((checkpoint) => {
      const prefix = events.slice(0, checkpoint.event_seq);
      const event = prefix.at(-1);
      const replayedState = projectRunState(prefix);
      const replayedStateHash = stateHash(replayedState);
      const eventHashMatches = event?.event_hash === checkpoint.event_hash;
      const stateHashMatches = replayedStateHash === checkpoint.state_hash;
      return {
        checkpoint_id: checkpoint.checkpoint_id,
        event_seq: checkpoint.event_seq,
        event_hash: checkpoint.event_hash,
        state_hash: checkpoint.state_hash,
        replayed_state_hash: replayedStateHash,
        status: eventHashMatches && stateHashMatches ? 'verified' : 'blocked',
        reason: eventHashMatches && stateHashMatches ? null : 'checkpoint_replay_mismatch'
      };
    })
    .sort((a, b) => b.event_seq - a.event_seq || a.checkpoint_id.localeCompare(b.checkpoint_id));
  return { candidates };
}

function replayCheckpointState(checkpointReplay) {
  const candidate = (checkpointReplay.candidates ?? []).find((item) => item.status === 'verified');
  if (!candidate) {
    return {
      action: 'replay_checkpoint_state',
      status: 'blocked',
      reason: 'no_verified_checkpoint'
    };
  }
  return {
    action: 'replay_checkpoint_state',
    status: 'verified',
    checkpoint_id: candidate.checkpoint_id,
    event_seq: candidate.event_seq,
    replayed_state_hash: candidate.replayed_state_hash
  };
}

async function affectedArtifactsFromValidation({ runDir, failures }) {
  const artifactFailures = failures.filter((failure) => {
    return failure.evidence_id && failure.artifact_path && failure.reason?.startsWith('evidence_artifact_');
  });
  if (artifactFailures.length === 0) {
    return [];
  }
  const records = await readEvidenceRecords(join(runDir, 'evidence'));
  const recordsById = new Map(records.map((record) => [record.evidence_id, record]));
  return artifactFailures.map((failure) => {
    const record = recordsById.get(failure.evidence_id);
    const artifact = record?.artifact_refs?.find((candidate) => candidate.path === failure.artifact_path);
    return {
      evidence_id: failure.evidence_id,
      artifact_path: failure.artifact_path,
      reason: failure.reason,
      expected_hash: artifact?.content_hash ?? null,
      source_path: artifact?.source_path ?? null
    };
  });
}

async function restoreArtifactSnapshots({ runDir, affectedArtifacts }) {
  const results = [];
  for (const artifact of affectedArtifacts) {
    if (!artifact.source_path || !artifact.expected_hash) {
      results.push({
        evidence_id: artifact.evidence_id,
        artifact_path: artifact.artifact_path,
        status: 'blocked',
        reason: 'missing_recovery_source'
      });
      continue;
    }
    try {
      const sourceBytes = await readFile(artifact.source_path);
      const sourceHash = sha256BytesHex(sourceBytes);
      if (sourceHash !== artifact.expected_hash) {
        results.push({
          evidence_id: artifact.evidence_id,
          artifact_path: artifact.artifact_path,
          status: 'blocked',
          reason: 'source_hash_mismatch'
        });
        continue;
      }
      await copyFile(artifact.source_path, join(runDir, artifact.artifact_path));
      results.push({
        evidence_id: artifact.evidence_id,
        artifact_path: artifact.artifact_path,
        status: 'restored'
      });
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
      results.push({
        evidence_id: artifact.evidence_id,
        artifact_path: artifact.artifact_path,
        status: 'blocked',
        reason: 'source_missing'
      });
    }
  }
  const restoredCount = results.filter((result) => result.status === 'restored').length;
  return {
    action: 'restore_artifact_snapshots',
    status: restoredCount === affectedArtifacts.length ? 'restored' : 'blocked',
    restored_count: restoredCount,
    artifacts: results
  };
}

export async function extractEvolutionCandidates({ root, runId }) {
  await initWorkspace({ root });
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const state = await statusRun({ root, runId: resolvedRunId });
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'));
  const evidenceRecords = await readEvidenceRecords(join(runDir, 'evidence'));
  const validation = await readJsonFile(join(runDir, 'reports', 'validation.json'), null);
  const candidateTypes = new Set(packageLock.evolution_plan?.candidate_types ?? []);
  const candidates = [];
  if ((state.status === 'completed' || state.status === 'validated') && candidateTypes.has('pattern')) {
    candidates.push(
      createEvolutionCandidate({
        root,
        runId: resolvedRunId,
        state,
        packageLock,
        validation,
        evidenceRecords,
        type: 'pattern',
        summary: `validated run ${resolvedRunId} completed with ${evidenceRecords.length} evidence record(s)`
      })
    );
  }
  if (state.status === 'blocked' && candidateTypes.has('pitfall')) {
    const failure = firstValidationFailure(validation) ?? {
      reason: state.blocked_reason ?? 'blocked',
      gate_id: null
    };
    candidates.push(
      createEvolutionCandidate({
        root,
        runId: resolvedRunId,
        state,
        packageLock,
        validation,
        evidenceRecords,
        type: 'pitfall',
        summary: `blocked run ${resolvedRunId} surfaced ${failure.reason}`,
        failure
      })
    );
  }

  const written = [];
  let appended = false;
  for (const candidate of candidates) {
    const candidatePath = evolutionCandidatePath(root, candidate.candidate_id);
    const existing = await readJsonFile(candidatePath, null);
    if (existing) {
      written.push(existing);
      continue;
    }
    await writeJsonFile(candidatePath, candidate);
    await appendEvent(join(runDir, 'events.jsonl'), {
      run_id: resolvedRunId,
      type: 'lesson.candidate.created',
      stage_id: state.current_stage,
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'proposed',
        candidate_id: candidate.candidate_id,
        candidate_type: candidate.type
      }
    });
    appended = true;
    written.push(candidate);
  }
  if (appended) {
    await writeState(runDir);
  }
  return {
    status: 'extracted',
    run_id: resolvedRunId,
    candidates: written
  };
}

export async function extractGovernanceEvolutionCandidates({
  root,
  reportId = 'latest',
  minOccurrences = 2,
  reasons = null
}) {
  await initWorkspace({ root });
  const report = await readGovernanceAuditReportForEvolution(root, reportId);
  const threshold = Math.max(1, Number.parseInt(String(minOccurrences ?? 2), 10) || 2);
  const reasonFilter = Array.isArray(reasons) && reasons.length > 0
    ? new Set(reasons.map((reason) => String(reason).trim()).filter(Boolean))
    : null;
  const groups = collectGovernanceEvolutionFindingGroups(report, reasonFilter)
    .filter((group) => group.findings.length >= threshold);
  const candidates = groups.map((group) => createGovernanceEvolutionCandidate({ report, group }));
  const written = [];
  let appended = false;
  for (const candidate of candidates) {
    const candidatePath = evolutionCandidatePath(root, candidate.candidate_id);
    const existing = await readJsonFile(candidatePath, null);
    if (existing) {
      written.push(existing);
      continue;
    }
    await writeJsonFile(candidatePath, candidate);
    await appendEvent(join(harnessPath(root), 'evo', 'events.jsonl'), {
      type: 'lesson.governance_candidate.created',
      actor: { actor_id: 'runtime', actor_type: 'system' },
      result: {
        status: 'proposed',
        candidate_id: candidate.candidate_id,
        candidate_type: candidate.type,
        report_id: report.report_id,
        report_hash: report.report_hash,
        finding_reason: candidate.failure.reason,
        finding_count: candidate.failure.occurrence_count
      }
    });
    appended = true;
    written.push(candidate);
  }
  return {
    status: 'extracted',
    report_id: report.report_id,
    report_hash: report.report_hash,
    min_occurrences: threshold,
    group_count: groups.length,
    candidate_count: written.length,
    event_appended: appended,
    candidates: written
  };
}

export async function reviewEvolutionCandidate({
  root,
  candidateId,
  decision,
  reviewer = 'reviewer',
  reason = ''
}) {
  await initWorkspace({ root });
  const safeCandidateId = safeIdSegment(candidateId, 'candidate id');
  const candidatePath = evolutionCandidatePath(root, safeCandidateId);
  const candidate = await readJsonFile(candidatePath, null);
  if (!candidate) {
    throw new Error(`Evolution candidate not found: ${safeCandidateId}`);
  }
  const normalizedDecision = normalizeEvolutionReviewDecision(decision);
  const status = normalizedDecision === 'accept' ? 'accepted' : 'rejected';
  const reviewedAt = new Date().toISOString();
  const review = {
    schema_version: 1,
    review_id: `er-${sha256Hex({ candidate_id: safeCandidateId, decision: normalizedDecision, reviewed_at: reviewedAt }).slice(0, 16)}`,
    candidate_id: safeCandidateId,
    decision: normalizedDecision,
    status,
    reviewer,
    reason,
    reviewed_at: reviewedAt
  };
  await writeJsonFile(join(harnessPath(root), 'evo', 'reviewed', `${safeCandidateId}.json`), review);
  await writeJsonFile(candidatePath, {
    ...candidate,
    status,
    review_ref: review.review_id,
    reviewed_at: reviewedAt
  });
  return review;
}

export async function promoteEvolutionCandidate({ root, candidateId, target = null }) {
  await initWorkspace({ root });
  const safeCandidateId = safeIdSegment(candidateId, 'candidate id');
  const candidatePath = evolutionCandidatePath(root, safeCandidateId);
  const candidate = await readJsonFile(candidatePath, null);
  if (!candidate) {
    throw new Error(`Evolution candidate not found: ${safeCandidateId}`);
  }
  if (candidate.status !== 'accepted') {
    throw new Error(`Evolution candidate must be accepted before promotion: ${safeCandidateId}`);
  }
  const promotionTarget = target ?? defaultEvolutionPromotionTarget(candidate.type);
  if (!validEvolutionPromotionTargets().includes(promotionTarget)) {
    throw new Error(`Invalid evolution promotion target: ${promotionTarget}`);
  }
  const review = await readJsonFile(join(harnessPath(root), 'evo', 'reviewed', `${safeCandidateId}.json`), null);
  const promotedAt = new Date().toISOString();
  const artifact = await writeEvolutionPromotionArtifact({
    root,
    candidate,
    promotionTarget,
    promotedAt,
    review
  });
  const promotion = {
    schema_version: 1,
    promotion_id: `ep-${sha256Hex({ candidate_id: safeCandidateId, target: promotionTarget, promoted_at: promotedAt }).slice(0, 16)}`,
    candidate_id: safeCandidateId,
    type: candidate.type,
    target: promotionTarget,
    status: 'promoted',
    promoted_at: promotedAt,
    artifact_path: artifact.artifact_path,
    draft_path: artifact.draft_path ?? null,
    draft_kind: artifact.draft_kind ?? null,
    review_ref: candidate.review_ref ?? review?.review_id ?? null
  };
  await writeJsonFile(join(harnessPath(root), 'evo', 'promoted', `${safeCandidateId}.json`), promotion);
  await writeJsonFile(candidatePath, {
    ...candidate,
    status: 'promoted',
    promotion_ref: promotion.promotion_id,
    promoted_at: promotedAt
  });
  return promotion;
}

export async function reviewEvolutionDraft({
  root,
  candidateId,
  draftKind,
  decision,
  reviewer = 'reviewer',
  reason = ''
}) {
  await initWorkspace({ root });
  const safeCandidateId = safeIdSegment(candidateId, 'candidate id');
  const normalizedDraftKind = normalizeEvolutionDraftKind(draftKind);
  const draftPath = evolutionDraftPath(root, normalizedDraftKind, safeCandidateId);
  const draft = await readJsonFile(draftPath, null);
  if (!draft) {
    throw new Error(`Evolution ${normalizedDraftKind} draft not found: ${safeCandidateId}`);
  }
  const normalizedDecision = normalizeEvolutionReviewDecision(decision);
  const status = normalizedDecision === 'accept' ? 'accepted' : 'rejected';
  const reviewedAt = new Date().toISOString();
  const review = {
    schema_version: 1,
    review_id: `edr-${sha256Hex({ candidate_id: safeCandidateId, draft_kind: normalizedDraftKind, decision: normalizedDecision, reviewed_at: reviewedAt }).slice(0, 16)}`,
    candidate_id: safeCandidateId,
    draft_kind: normalizedDraftKind,
    decision: normalizedDecision,
    status,
    reviewer,
    reason,
    reviewed_at: reviewedAt
  };
  await writeJsonFile(join(evolutionDraftDir(root, normalizedDraftKind, safeCandidateId), 'formalization.review.json'), review);
  await writeJsonFile(draftPath, {
    ...draft,
    formalization_gate: {
      ...(draft.formalization_gate ?? {}),
      status,
      review_ref: review.review_id,
      reviewed_by: reviewer,
      reviewed_at: reviewedAt,
      reason
    }
  });
  await appendEvent(join(harnessPath(root), 'evo', 'events.jsonl'), {
    type: 'evolution.draft.reviewed',
    actor: { actor_id: reviewer, actor_type: 'user' },
    result: {
      status,
      candidate_id: safeCandidateId,
      draft_kind: normalizedDraftKind,
      review_id: review.review_id
    }
  });
  return review;
}

export async function applyEvolutionDraft({
  root,
  candidateId,
  draftKind,
  actor = 'runtime'
}) {
  await initWorkspace({ root });
  const safeCandidateId = safeIdSegment(candidateId, 'candidate id');
  const normalizedDraftKind = normalizeEvolutionDraftKind(draftKind);
  const draftPath = evolutionDraftPath(root, normalizedDraftKind, safeCandidateId);
  const draft = await readJsonFile(draftPath, null);
  if (!draft) {
    throw new Error(`Evolution ${normalizedDraftKind} draft not found: ${safeCandidateId}`);
  }
  if (draft.formalization_gate?.status !== 'accepted') {
    throw new Error(`Evolution ${normalizedDraftKind} draft must be accepted before apply: ${safeCandidateId}`);
  }
  const appliedAt = new Date().toISOString();
  const applied = await writeFormalizedEvolutionDraft({
    root,
    draft,
    draftKind: normalizedDraftKind,
    candidateId: safeCandidateId,
    actor,
    appliedAt
  });
  const updatedDraft = {
    ...draft,
    status: 'applied',
    formalization_gate: {
      ...(draft.formalization_gate ?? {}),
      status: 'applied',
      applied_ref: applied.apply_id,
      applied_at: appliedAt,
      applied_by: actor,
      target_path: applied.target_path
    }
  };
  await writeJsonFile(draftPath, updatedDraft);
  await writeJsonFile(join(evolutionDraftDir(root, normalizedDraftKind, safeCandidateId), 'formalization.applied.json'), applied);
  const promotionPath = join(harnessPath(root), 'evo', 'promoted', `${safeCandidateId}.json`);
  const promotion = await readJsonFile(promotionPath, null);
  if (promotion) {
    await writeJsonFile(promotionPath, {
      ...promotion,
      formalization_status: 'applied',
      formalization_ref: applied.apply_id,
      formalized_at: appliedAt,
      formalized_target_path: applied.target_path
    });
  }
  await appendEvent(join(harnessPath(root), 'evo', 'events.jsonl'), {
    type: 'evolution.draft.applied',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result: {
      status: 'applied',
      candidate_id: safeCandidateId,
      draft_kind: normalizedDraftKind,
      apply_id: applied.apply_id,
      target_path: applied.target_path
    }
  });
  return applied;
}

export async function listEvidence({ root, runId }) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  return readEvidenceRecords(join(runDir, 'evidence'));
}

export async function attachTraceRef({
  root,
  runId,
  uri,
  provider = 'manual',
  label = 'trace'
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  if (typeof uri !== 'string' || uri.trim() === '') {
    throw new Error('Trace uri is required');
  }
  const trace = {
    trace_id: `trace-${sha256Hex({ run_id: resolvedRunId, uri }).slice(0, 16)}`,
    run_id: resolvedRunId,
    provider,
    label,
    uri,
    attached_at: new Date().toISOString()
  };
  await writeJsonFile(join(runDir, 'traces', `${trace.trace_id}.json`), trace);
  await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: resolvedRunId,
    type: 'trace.attached',
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    trace_refs: [trace.trace_id],
    result: { status: 'attached', trace_id: trace.trace_id, provider }
  });
  await writeState(runDir);
  return trace;
}

export async function importTraceFile({
  root,
  runId,
  path,
  provider = 'ccrt',
  label = 'trace import'
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  if (typeof path !== 'string' || path.trim() === '') {
    throw new Error('Trace import path is required');
  }
  const bytes = await readFile(path);
  const sourceText = bytes.toString('utf8');
  const sourceHash = sha256BytesHex(bytes);
  const rows = parseTraceRows(sourceText);
  if (rows.length === 0) {
    throw new Error('Trace import contains no records');
  }
  return writeTraceBundle({
    root,
    runId: resolvedRunId,
    runDir,
    currentStage,
    provider,
    label,
    rows,
    source: {
      kind: 'file',
      path,
      content_hash: sourceHash
    },
    sourceHash,
    eventType: 'trace.imported',
    status: 'imported',
    timestampField: 'imported_at'
  });
}

export async function pullTraceProvider({
  root,
  runId,
  provider = 'ccrt',
  from,
  dbPath = null,
  baseUrl = null,
  sessionId = null,
  traceId = null,
  limit = 200,
  label = 'trace pull'
}) {
  const resolvedRunId = await resolveRunId(root, runId);
  const runDir = runPath(root, resolvedRunId);
  const currentStage = (await statusRun({ root, runId: resolvedRunId })).current_stage ?? 'implementation';
  if (provider !== 'ccrt') {
    throw new Error(`Unsupported trace pull provider: ${provider}`);
  }
  const pulled = await pullCcrtTraceRows({
    from,
    dbPath,
    baseUrl,
    sessionId,
    traceId,
    limit
  });
  if (pulled.rows.length === 0) {
    throw new Error('Trace pull returned no records');
  }
  const sourceHash = sha256Hex({ source: pulled.source, rows: pulled.rows });
  return writeTraceBundle({
    root,
    runId: resolvedRunId,
    runDir,
    currentStage,
    provider,
    label,
    rows: pulled.rows,
    source: {
      ...pulled.source,
      content_hash: sourceHash
    },
    sourceHash,
    eventType: 'trace.pulled',
    status: 'pulled',
    timestampField: 'pulled_at'
  });
}

async function writeTraceBundle({
  runId,
  runDir,
  currentStage,
  provider,
  label,
  rows,
  source,
  sourceHash,
  eventType,
  status,
  timestampField
}) {
  const records = rows.map((row) => normalizeTraceRow(row, provider));
  const traceId = `trace-${sha256Hex({ run_id: runId, provider, source_hash: sourceHash }).slice(0, 16)}`;
  const bundle = {
    schema_version: 1,
    trace_id: traceId,
    run_id: runId,
    provider,
    label,
    [timestampField]: new Date().toISOString(),
    source,
    privacy: {
      raw_payload_stored: false,
      raw_payload_policy: 'hash_only'
    },
    stats: summarizeTraceRecords(records),
    records
  };
  await writeJsonFile(join(runDir, 'traces', `${traceId}.json`), bundle);
  await appendEvent(join(runDir, 'events.jsonl'), {
    run_id: runId,
    type: eventType,
    stage_id: currentStage,
    actor: { actor_id: 'runtime', actor_type: 'system' },
    trace_refs: [traceId],
    result: {
      status,
      trace_id: traceId,
      provider,
      label,
      record_count: records.length,
      source_hash: sourceHash
    }
  });
  await writeState(runDir);
  return {
    status,
    run_id: runId,
    trace_id: traceId,
    provider,
    label,
    record_count: records.length,
    source_hash: sourceHash,
    source
  };
}

function parseTraceRows(text) {
  const trimmed = stripByteOrderMark(text).trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      if (Array.isArray(parsed.traces)) {
        return parsed.traces;
      }
      if (Array.isArray(parsed.records)) {
        return parsed.records;
      }
      return [parsed];
    } catch {
      return parseJsonLines(trimmed);
    }
  }
  return parseJsonLines(trimmed);
}

function parseJsonLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function normalizeTraceRow(row, provider) {
  const sourceId = stringOrNull(row.id) ?? stringOrNull(row.trace_id);
  const requestBody = row.request_body ?? row.request?.body ?? row.request;
  const responseBody = row.response_body ?? row.response?.body ?? row.response;
  const parsedRequest = parseJsonLike(requestBody);
  const parsedResponse = parseJsonLike(responseBody);
  const model =
    stringOrNull(row.model) ??
    stringOrNull(parsedResponse.model) ??
    stringOrNull(parsedRequest.model) ??
    '';
  const tokens = {
    input: numberOrZero(row.tokens_input ?? row.input_tokens ?? usageValue(parsedResponse, 'input_tokens', 'prompt_tokens')),
    output: numberOrZero(row.tokens_output ?? row.output_tokens ?? usageValue(parsedResponse, 'output_tokens', 'completion_tokens')),
    cache:
      numberOrZero(row.tokens_cache) +
      numberOrZero(usageValue(parsedResponse, 'cache_creation_input_tokens')) +
      numberOrZero(usageValue(parsedResponse, 'cache_read_input_tokens'))
  };
  const rawRecordHash = sha256Hex(row);
  const inferredCall = inferTraceCall(requestBody);
  return {
    record_id: `tr-${sha256Hex({ provider, source_id: sourceId, raw_record_hash: rawRecordHash }).slice(0, 16)}`,
    source_id: sourceId,
    session_id: stringOrNull(row.session_id),
    agent: stringOrNull(row.agent),
    protocol: stringOrNull(row.protocol),
    timestamp: numberOrNull(row.timestamp),
    model,
    request: {
      method: stringOrNull(row.request_method ?? row.request?.method),
      path: stringOrNull(row.request_path ?? row.request?.path)
    },
    response: {
      status: numberOrNull(row.response_status ?? row.response?.status)
    },
    duration_ms: numberOrZero(row.duration_ms),
    tokens,
    call: {
      kind: stringOrNull(row.call_kind) ?? inferredCall.kind,
      label: stringOrNull(row.call_label) ?? inferredCall.label,
      reason: stringOrNull(row.call_reason) ?? inferredCall.reason
    },
    correlation: normalizeTraceCorrelation(row, parsedRequest, parsedResponse),
    hashes: {
      raw_record_hash: rawRecordHash,
      request_body_hash: sha256Hex(normalizeHashInput(requestBody)),
      response_body_hash: sha256Hex(normalizeHashInput(responseBody))
    }
  };
}

function normalizeTraceCorrelation(row, parsedRequest, parsedResponse) {
  const metadata = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const candidate = {
    correlation_id:
      stringOrNull(row.correlation_id) ??
      stringOrNull(metadata.correlation_id) ??
      stringOrNull(parsedRequest.correlation_id) ??
      stringOrNull(parsedResponse.correlation_id),
    invocation_id:
      stringOrNull(row.invocation_id) ??
      stringOrNull(metadata.invocation_id) ??
      stringOrNull(parsedRequest.invocation_id) ??
      stringOrNull(parsedResponse.invocation_id),
    evidence_id:
      stringOrNull(row.evidence_id) ??
      stringOrNull(metadata.evidence_id) ??
      stringOrNull(parsedRequest.evidence_id) ??
      stringOrNull(parsedResponse.evidence_id),
    adapter_id:
      stringOrNull(row.adapter_id) ??
      stringOrNull(metadata.adapter_id) ??
      stringOrNull(parsedRequest.adapter_id) ??
      stringOrNull(parsedResponse.adapter_id),
    operation:
      stringOrNull(row.operation) ??
      stringOrNull(metadata.operation) ??
      stringOrNull(parsedRequest.operation) ??
      stringOrNull(parsedResponse.operation),
    capability:
      stringOrNull(row.capability) ??
      stringOrNull(metadata.capability) ??
      stringOrNull(parsedRequest.capability) ??
      stringOrNull(parsedResponse.capability),
    subject:
      stringOrNull(row.subject) ??
      stringOrNull(metadata.subject) ??
      stringOrNull(parsedRequest.subject) ??
      stringOrNull(parsedResponse.subject)
  };
  const entries = Object.entries(candidate).filter(([, value]) => value != null);
  return entries.length === 0 ? null : Object.fromEntries(entries);
}

function inferTraceCall(requestBody) {
  const body = parseJsonLike(requestBody);
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const toolNames = tools
    .map((tool) => (tool && typeof tool === 'object' ? stringOrNull(tool.name) : null))
    .filter(Boolean);
  const toolSet = new Set(toolNames);
  const systemText = String(body.system ?? '').toLowerCase();
  const mainTools = ['Agent', 'AskUserQuestion', 'Bash', 'Edit', 'Write', 'Skill', 'TaskCreate', 'Workflow'];
  const limitedTools = ['Glob', 'Grep', 'Read', 'WebFetch', 'WebSearch', 'web_search'];
  if (toolNames.length === 0 && systemText.includes('generate a concise') && systemText.includes('title')) {
    return { kind: 'utility', label: 'Title', reason: 'Claude Code session title generation' };
  }
  if (toolNames.length > 0 && toolNames.every((name) => limitedTools.includes(name))) {
    return { kind: 'subagent', label: 'Subagent', reason: `Limited delegated tool set: ${toolNames.join(', ')}` };
  }
  if (mainTools.some((name) => toolSet.has(name))) {
    return { kind: 'main_agent', label: 'Main', reason: `Main CodeAgent tool set includes ${mainTools.filter((name) => toolSet.has(name)).join(', ')}` };
  }
  return { kind: 'unknown', label: 'Unknown', reason: 'No known ccrt call pattern matched' };
}

function summarizeTraceRecords(records) {
  return {
    record_count: records.length,
    tokens_input: records.reduce((sum, record) => sum + record.tokens.input, 0),
    tokens_output: records.reduce((sum, record) => sum + record.tokens.output, 0),
    tokens_cache: records.reduce((sum, record) => sum + record.tokens.cache, 0),
    duration_ms: records.reduce((sum, record) => sum + record.duration_ms, 0),
    sessions: [...new Set(records.map((record) => record.session_id).filter(Boolean))].sort(),
    agents: [...new Set(records.map((record) => record.agent).filter(Boolean))].sort(),
    models: [...new Set(records.map((record) => record.model).filter(Boolean))].sort()
  };
}

function parseJsonLike(value) {
  if (typeof value !== 'string') {
    return value && typeof value === 'object' ? value : {};
  }
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeHashInput(value) {
  if (value == null) {
    return '';
  }
  return typeof value === 'string' ? value : value;
}

function createEvolutionCandidate({
  runId,
  state,
  packageLock,
  validation,
  evidenceRecords,
  type,
  summary,
  failure = null
}) {
  const body = {
    schema_version: 1,
    type,
    status: 'proposed',
    summary,
    source: {
      run_id: runId,
      status: state.status,
      current_stage: state.current_stage ?? null,
      package_ref: {
        package_id: packageLock.package_id,
        version: packageLock.version
      },
      package_hash: packageLock.package_hash,
      validation_status: validation?.status ?? null
    },
    evidence_refs: evidenceRecords.map((record) => record.evidence_id).sort(),
    failure,
    created_at: new Date().toISOString()
  };
  const stable = {
    type,
    run_id: runId,
    status: state.status,
    current_stage: state.current_stage ?? null,
    package_hash: packageLock.package_hash,
    evidence_refs: body.evidence_refs,
    failure_reason: failure?.reason ?? null
  };
  return {
    ...body,
    candidate_id: `lc-${sha256Hex(stable).slice(0, 16)}`
  };
}

async function readGovernanceAuditReportForEvolution(root, reportId) {
  const reportsDir = join(harnessPath(root), 'reports', 'governance-audit');
  const requested = String(reportId ?? 'latest').trim() || 'latest';
  if (requested === 'latest') {
    const latest = await readJsonFile(join(reportsDir, 'latest.json'), null);
    if (!latest?.report_path) {
      throw new Error('Governance audit report is required before extracting governance evolution candidates');
    }
    const report = await readJsonFile(latest.report_path, null);
    if (!report) {
      throw new Error(`Governance audit report not found: ${latest.report_path}`);
    }
    return report;
  }
  const safeReportId = safeIdSegment(requested, 'report id');
  const report = await readJsonFile(join(reportsDir, `${safeReportId}.json`), null);
  if (!report) {
    throw new Error(`Governance audit report not found: ${safeReportId}`);
  }
  return report;
}

function collectGovernanceEvolutionFindingGroups(report, reasonFilter) {
  const groups = new Map();
  for (const finding of report.findings ?? []) {
    if (!governanceFindingIsEvolutionWorthy(finding, reasonFilter)) {
      continue;
    }
    const groupKey = governanceFindingGroupKey(finding);
    const existing = groups.get(groupKey) ?? {
      reason: finding.reason,
      subject: finding.subject,
      scope: governanceFindingScope(finding),
      findings: []
    };
    existing.findings.push(finding);
    groups.set(groupKey, existing);
  }
  return [...groups.values()].sort((a, b) => {
    const severityDelta = maxSeverityRank(b.findings) - maxSeverityRank(a.findings);
    if (severityDelta !== 0) {
      return severityDelta;
    }
    return b.findings.length - a.findings.length;
  });
}

function governanceFindingIsEvolutionWorthy(finding, reasonFilter) {
  if (!finding?.reason || !finding?.subject) {
    return false;
  }
  if (reasonFilter && !reasonFilter.has(finding.reason)) {
    return false;
  }
  return new Set([
    'anchor_receipt_online_verification_failed',
    'registry_anchor_provider_untrusted',
    'report_anchor_provider_untrusted',
    'registry_anchor_receipt_invalid',
    'report_anchor_receipt_invalid',
    'jwks_pin_mismatch',
    'jwks_pin_policy_mismatch',
    'x509_certificate_chain_invalid'
  ]).has(finding.reason);
}

function governanceFindingGroupKey(finding) {
  return [
    finding.reason,
    finding.subject,
    governanceFindingScope(finding)
  ].join('|');
}

function governanceFindingScope(finding) {
  const refs = finding.refs && typeof finding.refs === 'object' ? finding.refs : {};
  const providerScope = [refs.provider_id, refs.key_id].filter(Boolean).join('/');
  if (providerScope) {
    return `provider:${providerScope}`;
  }
  if (refs.endpoint_hash) {
    return `endpoint:${refs.endpoint_hash}`;
  }
  if (refs.endpoint_origin) {
    return `endpoint:${refs.endpoint_origin}`;
  }
  if (refs.pin_policy_rule_hash) {
    return `pin_policy:${refs.pin_policy_rule_hash}`;
  }
  if (refs.pin_hash) {
    return `pin:${refs.pin_hash}`;
  }
  if (refs.certificate_chain_hash) {
    return `x509:${refs.certificate_chain_hash}`;
  }
  if (refs.receipt_id) {
    return `receipt:${refs.receipt_id}`;
  }
  if (refs.anchor_id) {
    return `anchor:${refs.anchor_id}`;
  }
  return 'global';
}

function createGovernanceEvolutionCandidate({ report, group }) {
  const findingRefs = group.findings.map((finding) => ({
    finding_id: finding.finding_id ?? null,
    severity: finding.severity ?? 'unknown',
    subject: finding.subject,
    reason: finding.reason,
    refs: finding.refs ?? {}
  }));
  const topSeverity = highestSeverity(group.findings);
  const body = {
    schema_version: 1,
    type: 'governance',
    status: 'proposed',
    summary: governanceEvolutionSummary(group),
    source: {
      kind: 'governance_audit',
      report_id: report.report_id,
      report_hash: report.report_hash,
      status: report.coverage?.status ?? 'unknown',
      finding_reason: group.reason,
      finding_subject: group.subject,
      finding_scope: group.scope,
      finding_count: group.findings.length
    },
    evidence_refs: [],
    finding_refs: findingRefs,
    failure: {
      reason: group.reason,
      subject: group.subject,
      severity: topSeverity,
      occurrence_count: group.findings.length,
      scope: group.scope,
      refs: mergeGovernanceFindingRefs(group.findings)
    },
    recommendation: governanceEvolutionRecommendation(group),
    created_at: new Date().toISOString()
  };
  const stable = {
    type: body.type,
    report_hash: report.report_hash,
    reason: group.reason,
    subject: group.subject,
    scope: group.scope,
    finding_ids: findingRefs.map((finding) => finding.finding_id).sort()
  };
  return {
    ...body,
    candidate_id: `lc-${sha256Hex(stable).slice(0, 16)}`
  };
}

function governanceEvolutionSummary(group) {
  if (group.reason === 'anchor_receipt_online_verification_failed') {
    const inclusionFailures = group.findings.filter((finding) =>
      (finding.refs?.failures ?? []).some((failure) => String(failure).includes('inclusion'))
    ).length;
    if (inclusionFailures > 0) {
      return `governance audit found ${inclusionFailures} receipt inclusion proof failure(s) in ${group.scope}`;
    }
    return `governance audit found ${group.findings.length} receipt online verification failure(s) in ${group.scope}`;
  }
  if (group.reason === 'jwks_pin_mismatch' || group.reason === 'jwks_pin_policy_mismatch') {
    return `governance audit found repeated provider pin mismatch in ${group.scope}`;
  }
  if (group.reason === 'registry_anchor_provider_untrusted' || group.reason === 'report_anchor_provider_untrusted') {
    return `governance audit found repeated untrusted provider receipts in ${group.scope}`;
  }
  return `governance audit found repeated ${group.reason} in ${group.scope}`;
}

function governanceEvolutionRecommendation(group) {
  if (group.reason === 'anchor_receipt_online_verification_failed') {
    return 'Review the remote anchor provider receipt endpoint, inclusion proof source, and receipt signing trust before relying on this provider for audit anchoring.';
  }
  if (group.reason === 'jwks_pin_mismatch' || group.reason === 'jwks_pin_policy_mismatch') {
    return 'Review the provider JWKS pin policy and rotate or approve the pinned key through governance before refreshing trust material.';
  }
  if (group.reason === 'registry_anchor_provider_untrusted' || group.reason === 'report_anchor_provider_untrusted') {
    return 'Review provider identity, key status, and trust bundle membership before accepting anchored receipts from this provider.';
  }
  if (group.reason === 'x509_certificate_chain_invalid') {
    return 'Review certificate chain roots, validity window, and host binding before using the X.509-derived provider key.';
  }
  return 'Review the repeated governance finding and promote an accepted lesson into rules, pitfalls, or provider maintenance policy.';
}

function mergeGovernanceFindingRefs(findings) {
  const merged = {};
  for (const finding of findings) {
    const refs = finding.refs && typeof finding.refs === 'object' ? finding.refs : {};
    for (const [key, value] of Object.entries(refs)) {
      if (value == null) {
        continue;
      }
      const values = Array.isArray(value) ? value : [value];
      const existing = new Set(merged[key] ?? []);
      for (const item of values) {
        if (item != null) {
          existing.add(String(item));
        }
      }
      merged[key] = [...existing].sort();
    }
  }
  return merged;
}

function highestSeverity(findings) {
  return findings.reduce((highest, finding) =>
    severityRank(finding.severity) > severityRank(highest) ? finding.severity : highest, 'info');
}

function maxSeverityRank(findings) {
  return severityRank(highestSeverity(findings));
}

function severityRank(severity) {
  return {
    critical: 4,
    error: 3,
    warning: 2,
    info: 1
  }[severity] ?? 0;
}

function firstValidationFailure(validation) {
  if (!Array.isArray(validation?.failures) || validation.failures.length === 0) {
    return null;
  }
  const failure = validation.failures[0];
  return {
    gate_id: failure.gate_id ?? null,
    reason: failure.reason ?? 'validation_failed',
    required: failure.required ?? null
  };
}

function normalizeEvolutionReviewDecision(decision) {
  if (decision === 'accept' || decision === 'reject') {
    return decision;
  }
  throw new Error(`Invalid evolution review decision: ${decision}`);
}

function defaultEvolutionPromotionTarget(type) {
  if (type === 'pattern') {
    return 'patterns';
  }
  return 'pitfalls';
}

function validEvolutionPromotionTargets() {
  return ['patterns', 'pitfalls', 'rule_drafts', 'template_drafts', 'policy_drafts'];
}

async function writeEvolutionPromotionArtifact({
  root,
  candidate,
  promotionTarget,
  promotedAt,
  review
}) {
  if (promotionTarget === 'patterns' || promotionTarget === 'pitfalls') {
    const artifactPath = join(harnessPath(root), 'evo', promotionTarget, `${candidate.candidate_id}.md`);
    await writeTextFile(artifactPath, evolutionPromotionMarkdown({ candidate, review }));
    return { artifact_path: artifactPath };
  }
  const draftKind = evolutionDraftKind(promotionTarget);
  const draftDir = join(harnessPath(root), 'evo', 'drafts', draftKind, candidate.candidate_id);
  const artifactPath = join(draftDir, 'proposal.md');
  const draftPath = join(draftDir, 'draft.json');
  const draft = buildEvolutionDraft({ candidate, draftKind, promotedAt, review });
  await writeTextFile(artifactPath, evolutionPromotionMarkdown({ candidate, review, draftKind }));
  await writeJsonFile(draftPath, draft);
  return {
    artifact_path: artifactPath,
    draft_path: draftPath,
    draft_kind: draftKind
  };
}

function evolutionDraftKind(target) {
  if (target === 'rule_drafts') {
    return 'rules';
  }
  if (target === 'template_drafts') {
    return 'templates';
  }
  if (target === 'policy_drafts') {
    return 'policies';
  }
  throw new Error(`Invalid evolution draft target: ${target}`);
}

function normalizeEvolutionDraftKind(value) {
  const normalized = String(value ?? '').trim();
  if (['rules', 'templates', 'policies'].includes(normalized)) {
    return normalized;
  }
  if (['rule_drafts', 'template_drafts', 'policy_drafts'].includes(normalized)) {
    return evolutionDraftKind(normalized);
  }
  throw new Error(`Invalid evolution draft kind: ${value}`);
}

function evolutionDraftDir(root, draftKind, candidateId) {
  return join(harnessPath(root), 'evo', 'drafts', normalizeEvolutionDraftKind(draftKind), safeIdSegment(candidateId, 'candidate id'));
}

function evolutionDraftPath(root, draftKind, candidateId) {
  return join(evolutionDraftDir(root, draftKind, candidateId), 'draft.json');
}

function buildEvolutionDraft({ candidate, draftKind, promotedAt, review }) {
  const base = {
    schema_version: 1,
    draft_type: draftKind,
    status: 'draft',
    candidate_id: candidate.candidate_id,
    candidate_type: candidate.type,
    summary: candidate.summary,
    source: candidate.source ?? {},
    failure: candidate.failure ?? null,
    recommendation: candidate.recommendation ?? null,
    finding_refs: candidate.finding_refs ?? [],
    evidence_refs: candidate.evidence_refs ?? [],
    review_ref: candidate.review_ref ?? review?.review_id ?? null,
    review_reason: review?.reason ?? '',
    formalization_gate: {
      required: true,
      status: 'pending',
      required_action: `review_${draftKind}_draft_before_apply`
    },
    promoted_at: promotedAt
  };
  if (draftKind === 'rules') {
    return {
      ...base,
      proposed_rule: {
        rule_id: `evo-rule-${candidate.candidate_id}`,
        status: 'draft',
        source_candidate_id: candidate.candidate_id,
        intent: candidate.recommendation ?? candidate.summary,
        scope: candidate.failure?.scope ?? candidate.source?.finding_scope ?? null,
        reason: candidate.failure?.reason ?? candidate.source?.finding_reason ?? null
      }
    };
  }
  if (draftKind === 'templates') {
    return {
      ...base,
      proposed_template_update: {
        template_id: candidate.source?.package_ref?.package_id ?? null,
        change_type: candidate.type === 'pattern' ? 'capture_success_pattern' : 'mitigate_repeated_failure',
        source_candidate_id: candidate.candidate_id,
        suggested_change: candidate.recommendation ?? candidate.summary
      }
    };
  }
  return {
    ...base,
    proposed_policy: {
      policy_id: `evo-policy-${candidate.candidate_id}`,
      status: 'draft',
      source_candidate_id: candidate.candidate_id,
      finding_reason: candidate.failure?.reason ?? candidate.source?.finding_reason ?? null,
      subject: candidate.failure?.subject ?? candidate.source?.finding_subject ?? null,
      scope: candidate.failure?.scope ?? candidate.source?.finding_scope ?? null,
      suggested_control: candidate.recommendation ?? candidate.summary
    }
  };
}

async function writeFormalizedEvolutionDraft({
  root,
  draft,
  draftKind,
  candidateId,
  actor,
  appliedAt
}) {
  if (draftKind === 'rules') {
    return writeFormalizedRuleDraft({ root, draft, candidateId, actor, appliedAt });
  }
  if (draftKind === 'templates') {
    return writeFormalizedTemplateDraft({ root, draft, candidateId, actor, appliedAt });
  }
  return writeFormalizedPolicyDraft({ root, draft, candidateId, actor, appliedAt });
}

async function writeFormalizedRuleDraft({ root, draft, candidateId, actor, appliedAt }) {
  const proposed = draft.proposed_rule ?? {};
  const ruleId = safeIdSegment(proposed.rule_id ?? `evo-rule-${candidateId}`, 'rule id');
  const targetPath = join(harnessPath(root), 'rules', 'evolution', `${ruleId}.json`);
  const markdownPath = join(harnessPath(root), 'rules', 'evolution', `${ruleId}.md`);
  const body = {
    schema_version: 1,
    rule_id: ruleId,
    status: 'active',
    source: 'evolution',
    source_candidate_id: candidateId,
    intent: proposed.intent ?? draft.recommendation ?? draft.summary,
    scope: proposed.scope ?? draft.failure?.scope ?? null,
    reason: proposed.reason ?? draft.failure?.reason ?? null,
    finding_refs: draft.finding_refs ?? [],
    evidence_refs: draft.evidence_refs ?? [],
    review_ref: draft.formalization_gate?.review_ref ?? null,
    applied_by: actor,
    applied_at: appliedAt
  };
  await writeJsonFile(targetPath, body);
  await writeTextFile(markdownPath, formalizedEvolutionMarkdown('Rule', body));
  return formalizedEvolutionApplyRecord({ candidateId, draftKind: 'rules', targetPath, markdownPath, actor, appliedAt, body });
}

async function writeFormalizedTemplateDraft({ root, draft, candidateId, actor, appliedAt }) {
  const proposed = draft.proposed_template_update ?? {};
  const templateId = safeIdSegment(proposed.template_id ?? `evo-template-${candidateId}`, 'template id');
  const targetPath = join(harnessPath(root), 'templates', 'evolution-improvements', `${templateId}.json`);
  const markdownPath = join(harnessPath(root), 'templates', 'evolution-improvements', `${templateId}.md`);
  const body = {
    schema_version: 1,
    template_id: templateId,
    status: 'active',
    source: 'evolution',
    source_candidate_id: candidateId,
    change_type: proposed.change_type ?? 'improvement',
    suggested_change: proposed.suggested_change ?? draft.recommendation ?? draft.summary,
    finding_refs: draft.finding_refs ?? [],
    evidence_refs: draft.evidence_refs ?? [],
    review_ref: draft.formalization_gate?.review_ref ?? null,
    applied_by: actor,
    applied_at: appliedAt
  };
  await writeJsonFile(targetPath, body);
  await writeTextFile(markdownPath, formalizedEvolutionMarkdown('Template Improvement', body));
  return formalizedEvolutionApplyRecord({ candidateId, draftKind: 'templates', targetPath, markdownPath, actor, appliedAt, body });
}

async function writeFormalizedPolicyDraft({ root, draft, candidateId, actor, appliedAt }) {
  const proposed = draft.proposed_policy ?? {};
  const policyId = safeIdSegment(proposed.policy_id ?? `evo-policy-${candidateId}`, 'policy id');
  const targetPath = join(harnessPath(root), 'rules', 'policy', 'evolution', `${policyId}.json`);
  const markdownPath = join(harnessPath(root), 'rules', 'policy', 'evolution', `${policyId}.md`);
  const body = {
    schema_version: 1,
    policy_id: policyId,
    status: 'active',
    source: 'evolution',
    source_candidate_id: candidateId,
    finding_reason: proposed.finding_reason ?? draft.failure?.reason ?? null,
    subject: proposed.subject ?? draft.failure?.subject ?? null,
    scope: proposed.scope ?? draft.failure?.scope ?? null,
    suggested_control: proposed.suggested_control ?? draft.recommendation ?? draft.summary,
    policy_rules: proposed.policy_rules ?? defaultFormalizedEvolutionPolicyRules({ proposed, draft, candidateId }),
    finding_refs: draft.finding_refs ?? [],
    evidence_refs: draft.evidence_refs ?? [],
    review_ref: draft.formalization_gate?.review_ref ?? null,
    applied_by: actor,
    applied_at: appliedAt
  };
  await writeJsonFile(targetPath, body);
  await writeTextFile(markdownPath, formalizedEvolutionMarkdown('Policy', body));
  return formalizedEvolutionApplyRecord({ candidateId, draftKind: 'policies', targetPath, markdownPath, actor, appliedAt, body });
}

function defaultFormalizedEvolutionPolicyRules({ proposed, draft, candidateId }) {
  const reason = proposed.finding_reason ?? draft.failure?.reason ?? null;
  if (reason === 'jwks_pin_mismatch' || reason === 'jwks_pin_policy_mismatch') {
    return [{
      rule_id: `evo-runtime-policy-${candidateId}`,
      capability: 'anchor_provider_key_refresh',
      effect: 'require_approval',
      enforceability: 'enforced',
      reason: 'formalized_evolution_requires_pin_policy_review'
    }];
  }
  return [];
}

function formalizedEvolutionApplyRecord({ candidateId, draftKind, targetPath, markdownPath, actor, appliedAt, body }) {
  const applyHash = sha256Hex({
    candidate_id: candidateId,
    draft_kind: draftKind,
    target_path: targetPath,
    target_hash: sha256Hex(body)
  });
  return {
    schema_version: 1,
    apply_id: `eda-${applyHash.slice(0, 16)}`,
    status: 'applied',
    candidate_id: candidateId,
    draft_kind: draftKind,
    target_path: targetPath,
    markdown_path: markdownPath,
    target_hash: sha256Hex(body),
    applied_by: actor,
    applied_at: appliedAt
  };
}

function formalizedEvolutionMarkdown(label, body) {
  return [
    `# ${label}: ${body.rule_id ?? body.policy_id ?? body.template_id}`,
    '',
    `Status: ${body.status}`,
    `Source Candidate: ${body.source_candidate_id}`,
    `Applied At: ${body.applied_at}`,
    '',
    '## Intent',
    body.intent ?? body.suggested_control ?? body.suggested_change ?? 'none',
    '',
    '## Finding References',
    ...((body.finding_refs ?? []).length > 0
      ? body.finding_refs.map((finding) => `- ${finding.finding_id ?? 'unknown'} ${finding.reason ?? 'unknown'}`)
      : ['- none'])
  ].join('\n') + '\n';
}

function evolutionPromotionMarkdown({ candidate, review, draftKind = null }) {
  return [
    `# ${candidate.type}: ${candidate.summary}`,
    '',
    ...evolutionPromotionSourceLines(candidate),
    `Reason: ${review?.reason ?? ''}`,
    ...(draftKind
      ? [
          `Draft Kind: ${draftKind}`,
          'Formalization Gate: pending review before apply'
        ]
      : []),
    '',
    '## Recommendation',
    candidate.recommendation ?? 'none',
    '',
    '## Evidence',
    ...((candidate.evidence_refs ?? []).length > 0
      ? candidate.evidence_refs.map((evidenceId) => `- ${evidenceId}`)
      : ['- none']),
    '',
    '## Governance Findings',
    ...((candidate.finding_refs ?? []).length > 0
      ? candidate.finding_refs.map((finding) => `- ${finding.finding_id ?? 'unknown'} ${finding.reason ?? 'unknown'}`)
      : ['- none'])
  ].join('\n') + '\n';
}

function evolutionPromotionSourceLines(candidate) {
  const source = candidate.source ?? {};
  if (source.kind === 'governance_audit') {
    return [
      `Governance Report: ${source.report_id ?? 'unknown'}`,
      `Status: ${source.status ?? 'unknown'}`,
      `Finding Reason: ${source.finding_reason ?? 'unknown'}`,
      `Finding Count: ${source.finding_count ?? 0}`
    ];
  }
  return [
    `Run: ${source.run_id ?? 'unknown'}`,
    `Status: ${source.status ?? 'unknown'}`
  ];
}

function evolutionCandidatePath(root, candidateId) {
  return join(harnessPath(root), 'evo', 'candidates', `${safeIdSegment(candidateId, 'candidate id')}.json`);
}

function usageValue(body, ...keys) {
  const usage = body?.usage && typeof body.usage === 'object' ? body.usage : {};
  for (const key of keys) {
    if (typeof usage[key] === 'number') {
      return usage[key];
    }
  }
  return 0;
}

function stringOrNull(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function numberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function numberOrZero(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function stripByteOrderMark(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function taskPlanForStage(packageLock, currentStage) {
  const runtimeStage = (packageLock.runtime_plan?.stages ?? []).find(
    (stage) => stage.stage_id === currentStage
  );
  if (Array.isArray(runtimeStage?.tasks) && runtimeStage.tasks.length > 0) {
    return runtimeStage.tasks.map((task, index) => ({
      task_id: String(task.task_id ?? `${currentStage}-task-${index + 1}`),
      title: String(task.title ?? task.task_id ?? `${currentStage} task ${index + 1}`),
      previous_tasks: Array.isArray(task.previous_tasks) ? task.previous_tasks.map(String) : [],
      capability_refs: Array.isArray(task.capability_refs) ? task.capability_refs.map(String) : [],
      constraints: Array.isArray(task.constraints) ? structuredClone(task.constraints) : [],
      acceptance: Array.isArray(task.acceptance) ? structuredClone(task.acceptance) : [],
      need_confirm: Boolean(task.need_confirm ?? false),
      required: task.required !== false
    }));
  }
  return capabilityRefsForStage(packageLock, currentStage).map((capability, index) => ({
    task_id: `${currentStage}-capability-${index + 1}`,
    title: String(capability),
    previous_tasks: index === 0 ? [] : [`${currentStage}-capability-${index}`],
    capability_refs: [String(capability)],
    constraints: [],
    acceptance: [],
    need_confirm: false,
    required: true
  }));
}

function firstTaskForStage(packageLock, currentStage) {
  return taskPlanForStage(packageLock, currentStage)[0] ?? null;
}

function normalizeTargetTaskIds({ taskId, taskIds }) {
  const values = [];
  if (typeof taskId === 'string' && taskId.trim() !== '') {
    values.push(taskId.trim());
  }
  if (Array.isArray(taskIds)) {
    values.push(...taskIds.map((id) => String(id ?? '').trim()).filter(Boolean));
  }
  const unique = [...new Set(values)];
  return unique.length > 0 ? new Set(unique) : null;
}

function firstRunnableTaskId(stageTasks) {
  const firstRootTask = stageTasks.find((task) => task.previous_tasks.length === 0);
  return firstRootTask?.task_id ?? stageTasks[0]?.task_id ?? null;
}

function taskWorkerJobStatus(executionStatus) {
  if (executionStatus === 'failed') {
    return 'failed';
  }
  if (executionStatus === 'approval_required') {
    return 'paused';
  }
  if (executionStatus === 'blocked') {
    return 'blocked';
  }
  return 'completed';
}

async function evaluateTaskConstraints({ root, runDir, task, stageId }) {
  const constraints = Array.isArray(task.constraints) ? task.constraints : [];
  const results = [];
  for (const constraint of constraints) {
    const normalized = normalizeTaskConstraint(constraint);
    const result = await evaluateTaskConstraint({ root, runDir, stageId, constraint: normalized });
    results.push(result);
  }
  return {
    status: results.every((result) => result.status === 'pass' || result.required === false) ? 'pass' : 'fail',
    results
  };
}

async function evaluateTaskAcceptance({ root, runDir, task, stageId }) {
  const acceptance = Array.isArray(task.acceptance) ? task.acceptance : [];
  const results = [];
  for (const item of acceptance) {
    const normalized = normalizeTaskConstraint(item);
    const result = await evaluateTaskConstraint({ root, runDir, stageId, constraint: normalized });
    results.push(result);
  }
  return {
    status: results.every((result) => result.status === 'pass' || result.required === false) ? 'pass' : 'fail',
    results
  };
}

function normalizeTaskConstraint(constraint) {
  if (typeof constraint === 'string') {
    return { expression: constraint, required: true };
  }
  if (!constraint || typeof constraint !== 'object' || Array.isArray(constraint)) {
    return { expression: 'invalid_constraint', required: true };
  }
  return {
    ...structuredClone(constraint),
    expression: String(constraint.expression ?? constraint.constraint_id ?? 'unknown'),
    required: constraint.required !== false
  };
}

async function evaluateTaskConstraint({ root, runDir, stageId, constraint }) {
  const expression = constraint.expression;
  try {
    if (expression === 'always' || expression === 'true') {
      return { ...constraint, status: 'pass' };
    }
    if (expression === 'file_exists') {
      return constraintResult(constraint, await safeRootFileExists(root, constraint.path), 'file_missing');
    }
    if (expression === 'artifact_exists') {
      return constraintResult(
        constraint,
        await safeRunRelativeFileExists(runDir, join('artifacts', String(constraint.path ?? ''))),
        'artifact_missing'
      );
    }
    if (expression === 'evidence_exists') {
      const evidence = await readEvidenceRecords(join(runDir, 'evidence'));
      const matched = evidence.some((record) =>
        (!constraint.kind || record.kind === constraint.kind) &&
        (!constraint.subject || record.subject === constraint.subject) &&
        (!constraint.validation_status || record.validation_status === constraint.validation_status)
      );
      return constraintResult(constraint, matched, 'evidence_missing');
    }
    if (expression === 'proposal_exists') {
      return constraintResult(constraint, await changeArtifactExists(root, 'proposal.md'), 'proposal_missing');
    }
    if (expression === 'design_approved') {
      const evidence = await readEvidenceRecords(runDir);
      const matched = evidence.some((record) =>
        ['approval_decision', 'human_decision', 'adapter_result'].includes(record.kind) &&
        ['design_approved', 'design approval', 'design-approved'].includes(record.subject) &&
        record.validation_status !== 'invalid'
      );
      return constraintResult(constraint, matched, 'design_not_approved');
    }
    if (expression === 'all_artifacts_exist') {
      const artifactDir = join(runDir, 'artifacts');
      const files = await listFileNames(artifactDir);
      return constraintResult(constraint, files.length > 0, 'artifacts_missing');
    }
    return { ...constraint, stage_id: stageId, status: constraint.required === false ? 'pass' : 'fail', reason: 'unsupported_constraint' };
  } catch (error) {
    return { ...constraint, stage_id: stageId, status: constraint.required === false ? 'pass' : 'fail', reason: error.message };
  }
}

function constraintResult(constraint, passed, reason) {
  return {
    ...constraint,
    status: passed || constraint.required === false ? 'pass' : 'fail',
    reason: passed ? null : reason
  };
}

async function safeRootFileExists(root, path) {
  if (typeof path !== 'string' || path.trim() === '') {
    return false;
  }
  const absoluteRoot = resolve(root);
  const target = resolve(absoluteRoot, path);
  const pathFromRoot = relative(absoluteRoot, target);
  if (pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot)) {
    return false;
  }
  return fileExists(target);
}

async function safeRunRelativeFileExists(runDir, path) {
  const target = resolve(runDir, path);
  const pathFromRun = relative(runDir, target);
  if (pathFromRun.startsWith('..') || isAbsolute(pathFromRun)) {
    return false;
  }
  return fileExists(target);
}

async function changeArtifactExists(root, fileName) {
  const changesDir = join(harnessPath(root), 'changes');
  let changes = [];
  try {
    changes = (await readdir(changesDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
  for (const change of changes) {
    if (await fileExists(join(changesDir, change, fileName))) {
      return true;
    }
  }
  return false;
}

async function writeTaskGraphProjection({ runDir, packageLock }) {
  const stages = packageLock.runtime_plan?.stages ?? [];
  await writeJsonFile(join(runDir, 'task-graph.json'), {
    schema_version: 1,
    package_hash: packageLock.package_hash,
    stages: stages.map((stage) => ({
      stage_id: stage.stage_id,
      task_refs: stage.task_refs ?? taskPlanForStage(packageLock, stage.stage_id).map((task) => task.task_id),
      tasks: taskPlanForStage(packageLock, stage.stage_id).map((task) => ({
        task_id: task.task_id,
        title: task.title,
        previous_tasks: task.previous_tasks,
        capability_refs: task.capability_refs,
        constraints: task.constraints,
        acceptance: task.acceptance,
        need_confirm: task.need_confirm,
        required: task.required
      }))
    }))
  });
}

async function writeNextActionProjection({ runDir, runId, status, stageId, action }) {
  await writeJsonFile(join(runDir, 'next-action.json'), {
    schema_version: 1,
    run_id: runId,
    status,
    stage_id: stageId ?? null,
    next_action: action ?? {
      type: 'none',
      allowed_actions: ['status']
    },
    updated_at: new Date().toISOString()
  });
}

function nextActionForStageExecution({ packageLock, stageId, executionStatus, taskResults, validation, advance, pendingStageTasks = [] }) {
  const failedTask = taskResults.find((task) => task.status !== 'completed');
  if (failedTask?.status === 'needs_confirmation') {
    return {
      type: 'confirmation',
      stage_id: stageId,
      task_id: failedTask.task_id,
      description: 'Task requires confirmation before validation and stage advance.',
      allowed_actions: ['resume-stage', 'status', 'recover']
    };
  }
  if (executionStatus === 'approval_required') {
    return {
      type: 'approval',
      stage_id: stageId,
      task_id: failedTask?.task_id ?? null,
      allowed_actions: ['approval decide', 'resume-stage', 'status']
    };
  }
  if (failedTask) {
    if (failedTask.reason === 'acceptance_not_satisfied' || failedTask.acceptance?.some((item) => item.status !== 'pass')) {
      return {
        type: 'acceptance_failed',
        stage_id: stageId,
        task_id: failedTask.task_id,
        failed_acceptance: failedTask.acceptance?.filter((item) => item.status !== 'pass') ?? [],
        allowed_actions: ['resume-stage', 'recover', 'status']
      };
    }
    return {
      type: failedTask.status === 'blocked' ? 'blocked_task' : 'failed_task',
      stage_id: stageId,
      task_id: failedTask.task_id,
      reason: failedTask.reason ?? failedTask.status,
      allowed_actions: ['resume-stage', 'recover', 'status']
    };
  }
  if (validation?.status === 'fail') {
    return {
      type: 'collect_required_evidence',
      stage_id: stageId,
      failures: validation.failures ?? [],
      allowed_actions: ['evidence command-result', 'evidence file-artifact', 'run validate', 'run recover', 'status']
    };
  }
  if (executionStatus === 'task_completed') {
    const completedTaskIds = new Set(taskResults.filter((task) => task.status === 'completed').map((task) => task.task_id));
    const readyTasks = pendingStageTasks.filter((task) =>
      task.previous_tasks.every((previousTaskId) => completedTaskIds.has(previousTaskId))
    );
    const nextTasks = readyTasks.length > 0 ? readyTasks : pendingStageTasks.slice(0, 1);
    return {
      type: 'execute_task',
      stage_id: stageId,
      task_id: nextTasks[0]?.task_id ?? null,
      task_ids: nextTasks.map((task) => task.task_id),
      allowed_actions: ['run queue-task', 'run task-worker', 'execute-stage', 'status']
    };
  }
  if (advance?.current_stage) {
    return {
      type: 'execute_task',
      stage_id: advance.current_stage,
      task_id: firstTaskForStage(packageLock, advance.current_stage)?.task_id ?? null,
      allowed_actions: ['execute-stage', 'resume-stage', 'status']
    };
  }
  if (executionStatus === 'completed') {
    return {
      type: 'complete',
      stage_id: stageId,
      allowed_actions: ['status']
    };
  }
  return {
    type: 'validate_or_advance',
    stage_id: stageId,
    allowed_actions: ['run validate', 'run advance', 'execute-stage', 'status']
  };
}

function taskConfirmationApproved(inputs, taskId) {
  const confirmations = inputs?.confirmations;
  const direct = confirmations?.[taskId] ?? inputs?.[`confirm:${taskId}`] ?? inputs?.[`confirmation:${taskId}`];
  if (direct === true || direct === 'approved' || direct === 'yes') {
    return true;
  }
  if (direct && typeof direct === 'object') {
    return ['approved', 'yes', 'pass'].includes(String(direct.decision ?? direct.status ?? '').toLowerCase());
  }
  return false;
}

async function appendRuntimeLifecycleEvent({ runDir, eventsPath, runId, type, stageId, taskId = null, actor, result }) {
  const event = await appendEvent(eventsPath, {
    run_id: runId,
    type,
    stage_id: stageId,
    ...(taskId ? { task_id: taskId } : {}),
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    result
  });
  await appendRuntimeLog(runDir, event);
  return event;
}

async function appendRuntimeLog(runDir, event) {
  const { appendFile } = await import('node:fs/promises');
  const logEvent = {
    timestamp: event.timestamp,
    schema_version: 1,
    run_id: event.run_id,
    event_id: event.event_id,
    type: event.type,
    level: event.type?.includes('failed') || event.result?.status === 'failed' ? 'error' : event.result?.status === 'blocked' ? 'warn' : 'info',
    stage_id: event.stage_id ?? null,
    task_id: event.task_id ?? null,
    data: event.result ?? {}
  };
  await appendFile(join(runDir, 'logs', 'runtime.log'), `${JSON.stringify(logEvent)}\n`, 'utf8');
}

async function createRunCheckpointForEvent({ runDir, runId, packageLock, event, reason }) {
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'));
  const state = projectRunState(await readEvents(join(runDir, 'events.jsonl')));
  const checkpoint = createCheckpoint({
    runId,
    eventSeq: event.seq,
    eventHash: event.event_hash,
    packageHash: packageLock.package_hash,
    instanceHash: instanceLock.instance_hash,
    state,
    reason
  });
  await writeJsonFile(join(runDir, 'checkpoints', `${checkpoint.checkpoint_id}.json`), checkpoint);
  await appendRuntimeLifecycleEvent({
    runDir,
    eventsPath: join(runDir, 'events.jsonl'),
    runId,
    type: 'checkpoint.created',
    stageId: event.stage_id ?? null,
    taskId: event.task_id ?? null,
    actor: 'runtime',
    result: { status: 'created', reason, checkpoint_id: checkpoint.checkpoint_id }
  });
  return checkpoint;
}

function gatesForCurrentStage(packageLock, currentStage) {
  const allGates = packageLock.evidence_contract?.gates ?? packageLock.gates ?? [];
  const gateRefs = packageLock.stage_contracts?.[currentStage]?.gates;
  if (!Array.isArray(gateRefs)) {
    return allGates;
  }
  const gateRefSet = new Set(gateRefs);
  return allGates.filter((gate) => gateRefSet.has(gate.gate_id));
}

function gateRefsForRequirement(packageLock, currentStage, required) {
  return gatesForCurrentStage(packageLock, currentStage)
    .filter((gate) =>
      (gate.required_evidence ?? []).some(
        (item) => item.kind === required.kind && item.subject === required.subject
      )
    )
    .map((gate) => gate.gate_id);
}

function capabilityRefsForStage(packageLock, currentStage) {
  const contractCapabilities = packageLock.stage_contracts?.[currentStage]?.capabilities;
  if (Array.isArray(contractCapabilities)) {
    return contractCapabilities.map(String);
  }
  const runtimeStage = (packageLock.runtime_plan?.stages ?? []).find(
    (stage) => stage.stage_id === currentStage
  );
  if (Array.isArray(runtimeStage?.capability_refs)) {
    return runtimeStage.capability_refs.map(String);
  }
  return [];
}

function resolveCapabilityBinding(packageLock, capability) {
  const binding = packageLock.capability_plan?.[capability];
  if (!binding?.adapter_id || !binding?.operation) {
    throw new Error(`Capability binding is missing: ${capability}`);
  }
  return binding;
}

function normalizeStageExecutionInputs(inputs) {
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) {
    return {};
  }
  return structuredClone(inputs);
}

function mergeStageExecutionInputs(...sources) {
  return sources.reduce((merged, source) => ({
    ...merged,
    ...normalizeStageExecutionInputs(source)
  }), {});
}

function resolveStageAutoAdvance(autoAdvance, runRequestFacts) {
  if (typeof autoAdvance === 'boolean') {
    return autoAdvance;
  }
  const configured = runRequestFacts?.execution?.auto_advance;
  return typeof configured === 'boolean' ? configured : true;
}

function inputForCapability(inputs, capability, binding) {
  const adapterOperationKey = `${binding.adapter_id}.${binding.operation}`;
  const operationKey = binding.operation;
  const defaults = binding.defaults && typeof binding.defaults === 'object' && !Array.isArray(binding.defaults)
    ? structuredClone(binding.defaults)
    : {};
  const candidates = [
    inputs[capability],
    inputs[adapterOperationKey],
    inputs[operationKey],
    inputs.default
  ];
  const selected = candidates.find((candidate) => {
    return candidate && typeof candidate === 'object' && !Array.isArray(candidate);
  });
  return selected ? { ...defaults, ...structuredClone(selected) } : defaults;
}

async function loadStageExecutionResumeContext({ runDir, runId, stageId, executionId }) {
  const record = await readStageExecutionRecord(runDir, executionId);
  if (!record) {
    throw new Error(`Stage execution not found: ${executionId}`);
  }
  if (record.run_id !== runId) {
    throw new Error(`Stage execution belongs to a different run: ${record.run_id}`);
  }
  if (record.stage_id !== stageId) {
    throw new Error(`Stage execution belongs to a different stage: ${record.stage_id}`);
  }
  if (!['blocked', 'approval_required', 'validated'].includes(record.status)) {
    throw new Error(`Stage execution is not resumable: ${record.status}`);
  }
  return { record };
}

async function readStageExecutionRecord(runDir, executionId = 'latest') {
  const stagesDir = join(runDir, 'executions', 'stages');
  if (!executionId || executionId === 'latest') {
    const latest = await readJsonFile(join(stagesDir, 'latest.json'), null);
    if (!latest) {
      return null;
    }
    if (latest.execution_path) {
      return readJsonFile(latest.execution_path, null);
    }
    executionId = latest.execution_id;
  }
  if (!executionId) {
    return null;
  }
  return readJsonFile(join(stagesDir, `${safeIdSegment(executionId, 'stage execution id')}.json`), null);
}

async function readLatestStageExecutionRecordForStage(runDir, stageId) {
  const pointer = await readJsonFile(
    join(runDir, 'executions', 'stages', `${safeIdSegment(stageId, 'stage id')}.latest.json`),
    null
  );
  if (!pointer) {
    return null;
  }
  if (pointer.execution_path) {
    return readJsonFile(pointer.execution_path, null);
  }
  if (pointer.execution_id) {
    return readStageExecutionRecord(runDir, pointer.execution_id);
  }
  return null;
}

function reusablePriorTaskResults(priorExecution, targetTaskIds) {
  if (!priorExecution || !Array.isArray(priorExecution.tasks)) {
    return [];
  }
  return priorExecution.tasks
    .filter((task) => task?.status === 'completed' && !targetTaskIds.has(String(task.task_id)))
    .map((task) => ({
      ...structuredClone(task),
      status: 'completed',
      reused_from_execution_id: priorExecution.execution_id
    }));
}

async function completedTaskResultForJob({ runDir, job }) {
  const priorExecution = await readLatestStageExecutionRecordForStage(runDir, job.stage_id);
  if (!priorExecution || !Array.isArray(priorExecution.tasks)) {
    return null;
  }
  const task = priorExecution.tasks.find((candidate) =>
    candidate?.task_id === job.task_id && candidate.status === 'completed'
  );
  return task
    ? {
        ...structuredClone(task),
        reused_from_execution_id: priorExecution.execution_id
      }
    : null;
}

async function writeStageExecutionLatestPointers({ runDir, executionRecord, executionPath }) {
  const pointer = {
    schema_version: 1,
    run_id: executionRecord.run_id,
    stage_id: executionRecord.stage_id,
    execution_id: executionRecord.execution_id,
    status: executionRecord.status,
    execution_path: executionPath,
    updated_at: executionRecord.completed_at
  };
  await writeJsonFile(join(runDir, 'executions', 'stages', 'latest.json'), pointer);
  await writeJsonFile(
    join(runDir, 'executions', 'stages', `${safeIdSegment(executionRecord.stage_id, 'stage id')}.latest.json`),
    pointer
  );
}

function isReusableStageCapability(capability) {
  if (!capability || typeof capability !== 'object') {
    return false;
  }
  if (['blocked', 'approval_required', 'rejected', 'failed'].includes(capability.status)) {
    return false;
  }
  return Boolean(capability.evidence_id || capability.invocation_id);
}

function subjectForCapability(packageLock, currentStage, capability, binding) {
  const adapterOperationKey = `${binding.adapter_id}.${binding.operation}`;
  const requiredSubjects = gatesForCurrentStage(packageLock, currentStage)
    .flatMap((gate) => gate.required_evidence ?? [])
    .filter((required) => required.kind === 'adapter_result')
    .map((required) => required.subject)
    .filter((subject) => typeof subject === 'string' && subject.trim() !== '');
  const exact = requiredSubjects.find((subject) => {
    return subject === capability || subject === adapterOperationKey || subject === binding.operation;
  });
  return exact ?? requiredSubjects[0] ?? capability;
}

function internalHookSlotForHostEvent(normalizedEvent) {
  if (normalizedEvent?.internal_slot) {
    const internalSlot = String(normalizedEvent.internal_slot);
    if (!supportedInternalHookSlots().has(internalSlot)) {
      throw new Error(`Unsupported Hook Gateway internal slot: ${internalSlot}`);
    }
    return internalSlot;
  }
  const hostHook = normalizedEvent?.host_hook;
  const map = {
    SessionStart: 'before_run',
    UserPromptSubmit: 'before_task',
    PreToolUse: 'before_tool',
    PostToolUse: 'after_tool',
    PostToolUseFailure: 'on_failure',
    Stop: 'after_run'
  };
  const slot = map[hostHook];
  if (!slot) {
    throw new Error(`Unsupported Hook Gateway host hook: ${hostHook}`);
  }
  return slot;
}

function capabilityForHookGatewayEvent(normalizedEvent, internalSlot) {
  if (normalizedEvent?.capability) {
    return String(normalizedEvent.capability);
  }
  if (normalizedEvent?.raw?.capability) {
    return String(normalizedEvent.raw.capability);
  }
  if (normalizedEvent?.host_hook === 'PreToolUse') {
    const toolName = String(normalizedEvent.raw?.tool_name ?? normalizedEvent.raw?.toolName ?? '').toLowerCase();
    return toolName === 'bash' ? 'bash_command' : 'tool.use';
  }
  if (normalizedEvent?.host_hook === 'PostToolUse' || normalizedEvent?.host_hook === 'PostToolUseFailure') {
    return 'tool_result';
  }
  return internalSlot.startsWith('before_') || internalSlot.startsWith('after_') ? 'host_event' : 'hook_event';
}

function supportedInternalHookSlots() {
  return new Set([
    'before_run',
    'after_run',
    'before_stage',
    'after_stage',
    'before_step',
    'after_step',
    'before_capability',
    'after_capability',
    'before_tool',
    'after_tool',
    'before_checkpoint',
    'after_checkpoint',
    'before_complete',
    'on_failure'
  ]);
}

function createHookGatewayCorrelation({
  runId,
  stageId,
  provider,
  adapterId,
  hostHook,
  internalSlot,
  eventType
}) {
  const seed = {
    run_id: runId,
    stage_id: stageId,
    provider,
    adapter_id: adapterId,
    host_hook: hostHook,
    internal_slot: internalSlot,
    event_type: eventType
  };
  return {
    correlation_id: `corr-hook-${sha256Hex(seed).slice(0, 16)}`,
    kind: 'hook_gateway',
    run_id: runId,
    stage_id: stageId,
    provider,
    adapter_id: adapterId,
    host_hook: hostHook,
    internal_slot: internalSlot,
    event_type: eventType
  };
}

function transitionsFrom(packageLock, currentStage) {
  return (packageLock.runtime_plan?.transitions ?? []).filter(
    (transition) => transition.from === currentStage
  );
}

function selectTransitionFor(outgoing, packageLock, { validation, evidenceRecords }) {
  return (
    outgoing.find((transition) =>
      transitionConditionMatches(transition.condition, packageLock, {
        validation,
        evidenceRecords
      })
    ) ?? null
  );
}

function transitionConditionMatches(condition, packageLock, context) {
  if (condition == null || condition === '' || condition === 'always' || condition === 'validation.pass') {
    return context.validation.status === 'pass';
  }
  if (typeof condition === 'string' && condition.endsWith('.pass')) {
    return gateConditionMatches(condition.slice(0, -'.pass'.length), packageLock, context.evidenceRecords);
  }
  if (typeof condition !== 'object') {
    return false;
  }
  if (condition.evidence) {
    return evidenceConditionMatches(condition.evidence, context.evidenceRecords);
  }
  if (Array.isArray(condition.all)) {
    return condition.all.every((item) => transitionConditionMatches(item, packageLock, context));
  }
  if (Array.isArray(condition.any)) {
    return condition.any.some((item) => transitionConditionMatches(item, packageLock, context));
  }
  if (condition.not) {
    return !transitionConditionMatches(condition.not, packageLock, context);
  }
  return false;
}

function gateConditionMatches(gateId, packageLock, evidenceRecords) {
  const gate = (packageLock.evidence_contract?.gates ?? packageLock.gates ?? []).find(
    (item) => item.gate_id === gateId
  );
  if (!gate) {
    return false;
  }
  return (gate.required_evidence ?? []).every((required) =>
    evidenceRecords.some((record) => evidenceSatisfiesRequirement(record, required))
  );
}

function evidenceConditionMatches(required, evidenceRecords) {
  if (!required?.kind || !required?.subject) {
    return false;
  }
  return evidenceRecords.some((record) => evidenceSatisfiesRequirement(record, required));
}

function safeArtifactFileName(value) {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_') || 'artifact';
}

function harnessPath(root) {
  return join(root, '.harness');
}

function runPath(root, runId) {
  return join(harnessPath(root), 'runs', safeIdSegment(runId, 'run id'));
}

function packageVersionPath(root, packageId, version) {
  return join(harnessPath(root), 'registry', 'packages', packageId, 'versions', `${version}.json`);
}

function packageChannelPath(root, packageId, channel) {
  return join(harnessPath(root), 'registry', 'packages', packageId, 'channels', `${channel}.json`);
}

function packagePinPath(root, scope, packageId) {
  return join(harnessPath(root), 'registry', 'pins', ...scope.split('/'), `${packageId}.json`);
}

function templateVersionPath(root, templateId, version) {
  return join(harnessPath(root), 'registry', 'templates', templateId, 'versions', `${version}.json`);
}

function templateChannelPath(root, templateId, channel) {
  return join(harnessPath(root), 'registry', 'templates', templateId, 'channels', `${channel}.json`);
}

function templatePath(root, templateId) {
  return join(harnessPath(root), 'templates', safeIdSegment(templateId, 'template id'), 'template.json');
}

async function readTemplateRecord(root, templateId, versionOrChannel = null) {
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  if (versionOrChannel) {
    const requested = safeIdSegment(versionOrChannel, 'template version or channel');
    const resolved = await resolveTemplateRecordFromRegistry(root, safeTemplateId, requested, { required: false });
    if (resolved) {
      return {
        ...resolved.record,
        requested_version: requested,
        resolved_version: resolved.version,
        channel: resolved.channel,
        registry_record_path: resolved.recordPath
      };
    }
    const fallback = await readTemplateRecord(root, safeTemplateId, null);
    if ((fallback.template_version ?? '1.0.0') === requested) {
      return {
        ...fallback,
        requested_version: requested,
        resolved_version: fallback.template_version ?? '1.0.0',
        channel: null,
        registry_record_path: null
      };
    }
    throw new Error(`Harness template not found: ${safeTemplateId}@${requested}`);
  }
  const persisted = await readJsonFile(templatePath(root, safeTemplateId), null);
  if (persisted) {
    return persisted;
  }
  const builtin = BUILTIN_TEMPLATES.find((template) => template.template_id === safeTemplateId);
  if (builtin) {
    return materializeTemplateRecord(builtin);
  }
  throw new Error(`Harness template not found: ${safeTemplateId}`);
}

async function resolveTemplateRecordFromRegistry(
  root,
  templateId,
  versionOrChannel,
  { required = true, allowDeprecated = false } = {}
) {
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const requested = safeIdSegment(versionOrChannel, 'template version or channel');
  const templateDir = join(harnessPath(root), 'registry', 'templates', safeTemplateId);
  let resolvedVersion = requested;
  let channel = null;
  const channelRecord = await readJsonFile(join(templateDir, 'channels', `${requested}.json`), null);
  if (channelRecord) {
    channel = requested;
    resolvedVersion = channelRecord.template_version;
  }
  const recordPath = templateVersionPath(root, safeTemplateId, resolvedVersion);
  const record = await readJsonFile(recordPath, null);
  if (!record) {
    if (!required) {
      return null;
    }
    throw new Error(`Template not found in registry: ${safeTemplateId}@${requested}`);
  }
  assertRegistryRecordSignature(record);
  if (record.status === 'deprecated' && !allowDeprecated) {
    throw new Error(`Template version is deprecated: ${safeTemplateId}@${resolvedVersion}`);
  }
  return {
    templateId: safeTemplateId,
    requested,
    version: resolvedVersion,
    channel,
    recordPath,
    record
  };
}

function appendTemplateChannelHistory(currentChannel, entry) {
  const previous = Array.isArray(currentChannel?.history) ? currentChannel.history : [];
  return [
    ...previous,
    {
      type: entry.type,
      from_channel: entry.from_channel ?? null,
      from_version: entry.from_version ?? null,
      to_version: entry.to_version,
      reason: entry.reason ?? '',
      actor: entry.actor ?? 'system',
      at: entry.at
    }
  ];
}

async function listRegistryTemplateSummaries(root) {
  const registryRoot = join(harnessPath(root), 'registry', 'templates');
  const templateIds = await listDirNames(registryRoot);
  const summaries = [];
  for (const templateId of templateIds) {
    const versionsDir = join(registryRoot, templateId, 'versions');
    const channelDir = join(registryRoot, templateId, 'channels');
    const versionFiles = (await listFileNames(versionsDir)).filter((name) => name.endsWith('.json'));
    const versions = [];
    for (const fileName of versionFiles) {
      const record = await readJsonFile(join(versionsDir, fileName), null);
      if (!record) {
        continue;
      }
      versions.push({
        template_version: record.template_version,
        template_hash: record.template_hash,
        status: record.status ?? 'published'
      });
    }
    const channelFiles = (await listFileNames(channelDir)).filter((name) => name.endsWith('.json'));
    const channels = [];
    for (const fileName of channelFiles) {
      const channel = await readJsonFile(join(channelDir, fileName), null);
      if (!channel) {
        continue;
      }
      channels.push({
        channel: channel.channel,
        template_version: channel.template_version,
        previous_version: channel.previous_version ?? null,
        updated_at: channel.updated_at ?? null,
        history_count: Array.isArray(channel.history) ? channel.history.length : 0
      });
    }
    const latest = await readJsonFile(join(channelDir, 'latest.json'), null);
    const latestRecord = latest
      ? await readJsonFile(templateVersionPath(root, templateId, latest.template_version), null)
      : null;
    const selected = latestRecord ?? (versions.length > 0
      ? await readJsonFile(
        join(
          versionsDir,
          `${versions.sort((a, b) => a.template_version.localeCompare(b.template_version)).at(-1).template_version}.json`
        ),
        null
      )
      : null);
    if (selected) {
      summaries.push({
        ...summarizeTemplateRecord(selected, 'registry'),
        registry: {
          latest: latest?.template_version ?? null,
          channel_count: channels.length,
          channels: channels.sort((a, b) => a.channel.localeCompare(b.channel)),
          version_count: versions.length,
          versions: versions.sort((a, b) => a.template_version.localeCompare(b.template_version))
        }
      });
    }
  }
  return summaries;
}

function materializeTemplateRecord(template) {
  const body = {
    ...structuredClone(template),
    validation: template.validation ?? summarizeTemplateSpecValidation(template.spec)
  };
  return {
    ...body,
    template_hash: template.template_hash ?? sha256Hex(body)
  };
}

function summarizeTemplateRecord(template, source = template.source ?? 'workspace') {
  const record = materializeTemplateRecord({ ...template, source });
  const parameterSchema = normalizeTemplateParameterSchema(record.parameter_schema);
  const parameters = parameterSchema.fields.map((field) => ({
    name: field.name,
    type: field.type,
    required: field.required,
    default: Object.prototype.hasOwnProperty.call(field, 'default') ? field.default : record.parameter_defaults?.[field.name] ?? null,
    description: field.description ?? ''
  }));
  return {
    schema_version: record.schema_version ?? 1,
    template_id: record.template_id,
    template_version: record.template_version ?? '1.0.0',
    template_hash: record.template_hash,
    name: record.name,
    description: record.description ?? '',
    category: record.category ?? 'custom',
    tags: record.tags ?? [],
    source,
    parameter_schema: parameterSchema,
    parameter_defaults: normalizeTemplateParameterDefaults(record.parameter_defaults),
    parameter_count: parameters.length,
    required_parameter_count: parameters.filter((field) => field.required).length,
    parameters,
    validation: record.validation,
    spec: {
      package_id: record.spec?.package_id ?? null,
      version: record.spec?.version ?? null,
      entry_stage: record.spec?.entry_stage ?? null,
      stage_count: record.spec?.stages?.length ?? 0,
      gate_count: record.spec?.gates?.length ?? 0,
      capability_count: record.spec?.capability_bindings?.length ?? 0
    },
    updated_at: record.updated_at ?? record.created_at ?? null
  };
}

function normalizeTemplateParameterSchema(value) {
  if (value == null) {
    return { schema_version: 1, fields: [] };
  }
  if (Array.isArray(value)) {
    return normalizeTemplateParameterSchema({ schema_version: 1, fields: value });
  }
  if (!isPlainObject(value)) {
    throw new Error('Template parameter schema must be an object or field array');
  }
  const fields = Array.isArray(value.fields) ? value.fields : [];
  const names = new Set();
  return {
    schema_version: value.schema_version ?? 1,
    fields: fields.map((field) => {
      if (!isPlainObject(field)) {
        throw new Error('Template parameter field must be an object');
      }
      const name = normalizeTemplateParameterName(field.name);
      if (names.has(name)) {
        throw new Error(`Duplicate template parameter: ${name}`);
      }
      names.add(name);
      const type = normalizeTemplateParameterType(field.type);
      return {
        name,
        type,
        required: Boolean(field.required),
        ...(Object.prototype.hasOwnProperty.call(field, 'default') ? { default: validateTemplateParameterValue(name, type, field.default) } : {}),
        ...(field.description ? { description: String(field.description) } : {}),
        ...(Array.isArray(field.enum) ? { enum: field.enum.map((item) => validateTemplateParameterValue(name, type, item)) } : {})
      };
    })
  };
}

function normalizeTemplateParameterDefaults(value) {
  if (value == null) {
    return {};
  }
  if (!isPlainObject(value)) {
    throw new Error('Template parameter defaults must be an object');
  }
  const normalized = {};
  for (const [key, rawValue] of Object.entries(value)) {
    normalized[normalizeTemplateParameterName(key)] = rawValue;
  }
  return normalized;
}

function resolveTemplateParameters(template, providedParameters = {}) {
  const schema = normalizeTemplateParameterSchema(template.parameter_schema);
  const defaults = normalizeTemplateParameterDefaults(template.parameter_defaults);
  const provided = normalizeTemplateParameterDefaults(providedParameters);
  const values = {};
  for (const field of schema.fields) {
    if (Object.prototype.hasOwnProperty.call(field, 'default')) {
      values[field.name] = field.default;
    }
  }
  Object.assign(values, defaults, provided);
  for (const field of schema.fields) {
    if (field.required && !Object.prototype.hasOwnProperty.call(values, field.name)) {
      throw new Error(`Missing required template parameter: ${field.name}`);
    }
    if (Object.prototype.hasOwnProperty.call(values, field.name)) {
      values[field.name] = validateTemplateParameterValue(field.name, field.type, values[field.name]);
      if (field.enum && !field.enum.some((item) => JSON.stringify(item) === JSON.stringify(values[field.name]))) {
        throw new Error(`Invalid enum value for template parameter ${field.name}`);
      }
    }
  }
  for (const [name, value] of Object.entries(values)) {
    normalizeTemplateParameterName(name);
    if (!schema.fields.some((field) => field.name === name)) {
      values[name] = value;
    }
  }
  const parameterHash = sha256Hex({
    template_id: template.template_id,
    template_version: template.template_version ?? '1.0.0',
    values
  });
  return {
    schema_version: 1,
    parameter_schema: schema,
    defaults,
    provided,
    values,
    parameter_hash: parameterHash
  };
}

function applyTemplateParameters(value, parameters) {
  if (typeof value === 'string') {
    const exact = value.match(/^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/);
    if (exact && Object.prototype.hasOwnProperty.call(parameters, exact[1])) {
      return parameters[exact[1]];
    }
    return value.replace(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g, (match, name) => {
      if (!Object.prototype.hasOwnProperty.call(parameters, name)) {
        return match;
      }
      const parameterValue = parameters[name];
      return typeof parameterValue === 'string' ? parameterValue : JSON.stringify(parameterValue);
    });
  }
  if (Array.isArray(value)) {
    return value.map((item) => applyTemplateParameters(item, parameters));
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, applyTemplateParameters(item, parameters)])
    );
  }
  return value;
}

function normalizeTemplateParameterName(value) {
  if (typeof value !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw new Error(`Invalid template parameter name: ${value}`);
  }
  return value;
}

function normalizeTemplateParameterType(value) {
  const type = stringOrDefault(value, 'string');
  if (!['string', 'number', 'integer', 'boolean', 'array', 'object', 'json'].includes(type)) {
    throw new Error(`Invalid template parameter type: ${type}`);
  }
  return type;
}

function validateTemplateParameterValue(name, type, value) {
  if (value == null) {
    return value;
  }
  if (type === 'string') {
    if (typeof value !== 'string') {
      throw new Error(`Template parameter ${name} must be a string`);
    }
    return value;
  }
  if (type === 'number') {
    if (typeof value !== 'number' || Number.isNaN(value)) {
      throw new Error(`Template parameter ${name} must be a number`);
    }
    return value;
  }
  if (type === 'integer') {
    if (!Number.isInteger(value)) {
      throw new Error(`Template parameter ${name} must be an integer`);
    }
    return value;
  }
  if (type === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new Error(`Template parameter ${name} must be a boolean`);
    }
    return value;
  }
  if (type === 'array') {
    if (!Array.isArray(value)) {
      throw new Error(`Template parameter ${name} must be an array`);
    }
    return value;
  }
  if (type === 'object') {
    if (!isPlainObject(value)) {
      throw new Error(`Template parameter ${name} must be an object`);
    }
    return value;
  }
  return value;
}

function summarizeTemplateSpecValidation(spec) {
  return {
    status: 'valid',
    package_hash: null,
    spec_hash: sha256Hex(spec ?? {}),
    stage_count: spec?.stages?.length ?? 0,
    gate_count: spec?.gates?.length ?? 0,
    capability_count: spec?.capability_bindings?.length ?? 0
  };
}

function buildTemplateContractPreview(packageLock, generatedAt) {
  const diff = {
    schema_version: 1,
    status: 'new',
    previous_package_hash: null,
    next_package_hash: packageLock.package_hash,
    changed_sections: ['runtime_plan', 'stage_contracts', 'capability_plan', 'evidence_contract', 'policy_bundle'],
    sections: {}
  };
  return {
    schema_version: 1,
    status: 'compiled',
    package_id: packageLock.package_id,
    version: packageLock.version,
    package_hash: packageLock.package_hash,
    spec_hash: packageLock.spec_hash,
    spec_snapshot: packageLock.spec_snapshot,
    runtime_plan: packageLock.runtime_plan,
    stage_contracts: packageLock.stage_contracts,
    capability_plan: packageLock.capability_plan,
    evidence_contract: packageLock.evidence_contract,
    policy_bundle: packageLock.policy_bundle,
    checkpoint_plan: packageLock.checkpoint_plan,
    recovery_plan: packageLock.recovery_plan,
    context_plan: packageLock.context_plan,
    trace_plan: packageLock.trace_plan,
    evolution_plan: packageLock.evolution_plan,
    dependencies: packageLock.dependencies,
    gates: packageLock.gates,
    generated_at: generatedAt,
    diff
  };
}

function templateMarkdown({ title, heading, intent, template, resolvedParameters = null }) {
  const parameterLines = Object.entries(resolvedParameters?.values ?? {}).map(([name, value]) => {
    const rendered = typeof value === 'string' ? value : JSON.stringify(value);
    return `- ${name}: ${rendered}`;
  });
  return [
    `# ${title}`,
    '',
    `## ${heading}`,
    intent,
    '',
    '## 模板来源',
    `- Template: ${template.template_id}`,
    `- Template Version: ${template.template_version ?? '1.0.0'}`,
    `- Name: ${template.name}`,
    `- Category: ${template.category ?? 'custom'}`,
    `- Parameter Hash: ${resolvedParameters?.parameter_hash ?? 'none'}`,
    '',
    '## 模板参数',
    ...(parameterLines.length > 0 ? parameterLines : ['- none']),
    '',
    '## 控制链路',
    'Design -> Spec -> Package -> Instance -> Runtime -> Run -> Evidence -> Lessons -> Evolution',
    ''
  ].join('\n');
}

function isPlainObject(value) {
  return value && typeof value === 'object' && value.constructor === Object;
}

function templateTasksMarkdown(packageLock) {
  const stages = packageLock.runtime_plan?.stages ?? [];
  return [
    `# ${packageLock.package_id} 执行任务`,
    '',
    ...stages.map((stage) => `- [ ] ${stage.stage_id}: ${stage.title ?? stage.stage_id}`),
    '- [ ] 发布前治理审查',
    '- [ ] Package 发布与 Instance 安装',
    '- [ ] Run 验收与 Evolution 沉淀',
    ''
  ].join('\n');
}

function normalizeStringList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(',').map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

function anchorProviderTrustPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-providers.json');
}

function providerJwksPinPolicyPath(root) {
  return join(harnessPath(root), 'rules', 'security', 'provider-jwks-pin-policy.json');
}

function providerJwksPinPolicyMarkdownPath(root) {
  return join(harnessPath(root), 'rules', 'security', 'provider-jwks-pin-policy.md');
}

function providerJwksPinPolicyEventsPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-provider-jwks-pin-policies.jsonl');
}

function anchorProviderKeyRefreshEventsPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-provider-key-refreshes.jsonl');
}

function anchorProviderKeyRefreshRecoveryEventsPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-provider-key-refresh-recoveries.jsonl');
}

function anchorProviderKeyStatusEventsPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-provider-key-statuses.jsonl');
}

function anchorProviderX509VerificationEventsPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-provider-x509-verifications.jsonl');
}

function anchorReceiptVerificationEventsPath(root) {
  return join(harnessPath(root), 'governance', 'anchor-receipt-verifications.jsonl');
}

async function recordAnchorProviderKeyRefresh({
  root,
  providerId,
  keyId = null,
  actor = 'cli',
  status,
  reason = null,
  detail = null,
  publicKeyHash = null,
  source = null
}) {
  return appendEvent(anchorProviderKeyRefreshEventsPath(root), {
    type: 'anchor_provider_key.refresh',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    provider_id: providerId,
    key_id: keyId ?? null,
    status,
    reason,
    detail,
    public_key_hash: publicKeyHash,
    public_key_source: summarizePublicKeySource(source)
  });
}

async function recordAnchorProviderX509Verification({
  root,
  providerId,
  keyId = null,
  actor = 'cli',
  publicKeyHash = null,
  source = null
}) {
  return appendEvent(anchorProviderX509VerificationEventsPath(root), {
    type: 'anchor_provider_x509.verification',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    provider_id: providerId,
    key_id: keyId ?? null,
    status: source?.verification?.status ?? 'unknown',
    reason: source?.verification?.status === 'verified' ? 'chain_verified' : 'chain_unverified',
    public_key_hash: publicKeyHash,
    certificate_chain_hash: source?.certificate_chain_hash ?? null,
    certificate_count: source?.certificate_count ?? null,
    certificate_host_hash: source?.certificate_host_hash ?? null,
    leaf_subject_hash: source?.leaf_subject_hash ?? null,
    leaf_issuer_hash: source?.leaf_issuer_hash ?? null,
    leaf_fingerprint_sha256: source?.leaf_fingerprint_sha256 ?? null,
    root_fingerprint_sha256: source?.root_fingerprint_sha256 ?? null,
    trusted_root_fingerprint_sha256: source?.trusted_root_fingerprint_sha256 ?? null,
    spki_public_key_hash: source?.spki_public_key_hash ?? null,
    valid_from: source?.valid_from ?? null,
    valid_until: source?.valid_until ?? null,
    verification: summarizeX509Verification(source?.verification ?? null)
  });
}

async function recordProviderJwksPinPolicyChange({
  root,
  actor = 'cli',
  status,
  rule,
  previousRuleHash = null
}) {
  return appendEvent(providerJwksPinPolicyEventsPath(root), {
    type: 'anchor_provider_jwks_pin_policy.changed',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    policy_id: 'provider-jwks-pin-policy',
    rule_id: rule.rule_id,
    provider_id: rule.provider_id,
    key_id: rule.key_id,
    endpoint_origin: rule.endpoint_origin ?? null,
    status,
    enforcement: rule.enforcement,
    pin_hash: rule.pin_hash,
    rule_hash: rule.rule_hash,
    previous_rule_hash: previousRuleHash
  });
}

async function recordAnchorProviderKeyRefreshRecovery({
  root,
  planId,
  actor = 'cli',
  status,
  actionCount = 0,
  executableActionCount = 0,
  unresolvedFailureCount = 0,
  executedActionCount = 0,
  detail = null
}) {
  return appendEvent(anchorProviderKeyRefreshRecoveryEventsPath(root), {
    type: 'anchor_provider_key_refresh.recovery',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    plan_id: planId,
    status,
    action_count: actionCount,
    executable_action_count: executableActionCount,
    unresolved_failure_count: unresolvedFailureCount,
    executed_action_count: executedActionCount,
    detail
  });
}

async function recordAnchorProviderKeyStatus({
  root,
  providerId,
  keyId,
  actor = 'cli',
  status,
  reason = '',
  previousStatus = null,
  previousActiveKeyId = null,
  activeKeyId = null,
  publicKeyHash = null
}) {
  return appendEvent(anchorProviderKeyStatusEventsPath(root), {
    type: 'anchor_provider_key.status_changed',
    actor: { actor_id: actor, actor_type: actor === 'runtime' ? 'system' : 'user' },
    provider_id: providerId,
    key_id: keyId,
    status,
    reason: String(reason ?? '').trim() || null,
    previous_status: previousStatus,
    previous_active_key_id: previousActiveKeyId,
    active_key_id: activeKeyId,
    public_key_hash: publicKeyHash
  });
}

function classifyJwksRefreshFailure(error) {
  const message = error?.message ?? String(error);
  if (/JWKS pin policy mismatch/.test(message)) {
    return 'jwks_pin_policy_mismatch';
  }
  if (/refreshable endpoint path/.test(message)) {
    return 'jwks_refresh_url_unavailable';
  }
  if (/JWK not found in JWKS/.test(message)) {
    return 'jwks_missing_kid';
  }
  if (/pin hash mismatch/.test(message)) {
    return 'jwks_pin_mismatch';
  }
  if (/HTTP \d+/.test(message)) {
    return 'jwks_http_error';
  }
  if (/Invalid JWKS JSON|keys array is required/.test(message)) {
    return 'jwks_invalid_response';
  }
  if (/Failed to fetch JWKS/.test(message)) {
    return 'jwks_fetch_failed';
  }
  return 'jwks_refresh_failed';
}

async function resolveProviderJwksPinPolicy({
  root,
  providerId,
  keyId = null,
  endpointOrigin = null,
  explicitPinHash = null
}) {
  const policy = await readProviderJwksPinPolicy(root);
  const rule = matchProviderJwksPinPolicyRule(policy.rules, {
    providerId,
    keyId,
    endpointOrigin
  });
  const normalizedExplicit = typeof explicitPinHash === 'string' && explicitPinHash.trim() !== ''
    ? explicitPinHash.trim()
    : null;
  if (!rule) {
    return {
      status: 'unmatched',
      effective_pin_hash: normalizedExplicit,
      policy_ref: null,
      detail: null
    };
  }
  const policyRef = summarizeProviderJwksPinPolicyRef(policy, rule);
  if (normalizedExplicit && normalizedExplicit !== rule.pin_hash) {
    return {
      status: 'mismatch',
      effective_pin_hash: normalizedExplicit,
      policy_ref: policyRef,
      detail: `JWKS pin policy mismatch: provider ${providerId} key ${keyId ?? 'default'} expected ${rule.pin_hash} but request supplied ${normalizedExplicit}`
    };
  }
  return {
    status: 'matched',
    effective_pin_hash: rule.pin_hash,
    policy_ref: policyRef,
    detail: null
  };
}

async function readProviderJwksPinPolicy(root) {
  const policy = await readJsonFile(providerJwksPinPolicyPath(root), null);
  if (!policy) {
    return defaultProviderJwksPinPolicy();
  }
  const rules = Array.isArray(policy.rules)
    ? policy.rules.map(normalizeProviderJwksPinPolicyRule).filter(Boolean)
    : [];
  return {
    schema_version: policy.schema_version ?? 1,
    policy_id: policy.policy_id ?? 'provider-jwks-pin-policy',
    policy_type: policy.policy_type ?? 'provider_jwks_pin_policy',
    updated_at: policy.updated_at ?? null,
    updated_by: policy.updated_by ?? null,
    rules
  };
}

function defaultProviderJwksPinPolicy() {
  return {
    schema_version: 1,
    policy_id: 'provider-jwks-pin-policy',
    policy_type: 'provider_jwks_pin_policy',
    updated_at: null,
    updated_by: null,
    rules: []
  };
}

function normalizeProviderJwksPinPolicyRule(rule) {
  if (!rule || typeof rule !== 'object') {
    return null;
  }
  const providerId = typeof rule.provider_id === 'string' ? rule.provider_id.trim() : '';
  const keyId = typeof rule.key_id === 'string' ? rule.key_id.trim() : '';
  const pinHash = typeof rule.pin_hash === 'string' ? rule.pin_hash.trim() : '';
  if (!providerId || !keyId || !pinHash) {
    return null;
  }
  const endpointOrigin = typeof rule.endpoint_origin === 'string' && rule.endpoint_origin.trim() !== ''
    ? rule.endpoint_origin.trim()
    : null;
  const body = {
    rule_id: typeof rule.rule_id === 'string' && rule.rule_id.trim() !== ''
      ? rule.rule_id.trim()
      : providerJwksPinPolicyRuleId({ providerId, keyId, endpointOrigin }),
    provider_id: providerId,
    key_id: keyId,
    endpoint_origin: endpointOrigin,
    pin_hash: pinHash,
    status: normalizeProviderJwksPinPolicyStatus(rule.status ?? 'active'),
    enforcement: 'enforced',
    reason: typeof rule.reason === 'string' && rule.reason.trim() !== '' ? rule.reason.trim() : null,
    updated_by: typeof rule.updated_by === 'string' ? rule.updated_by : null,
    updated_at: typeof rule.updated_at === 'string' ? rule.updated_at : null,
    created_at: typeof rule.created_at === 'string' ? rule.created_at : null
  };
  return {
    ...body,
    rule_hash: typeof rule.rule_hash === 'string' ? rule.rule_hash : sha256Hex(body)
  };
}

function normalizeProviderJwksPinPolicyStatus(status) {
  const normalized = String(status ?? 'active').trim();
  if (!['active', 'disabled'].includes(normalized)) {
    throw new Error(`Invalid provider JWKS pin policy status: ${status}`);
  }
  return normalized;
}

function matchProviderJwksPinPolicyRule(rules, { providerId, keyId = null, endpointOrigin = null } = {}) {
  const activeRules = (rules ?? []).filter((rule) => rule.status === 'active' && rule.enforcement === 'enforced');
  const exact = activeRules.find((rule) =>
    rule.provider_id === providerId &&
    rule.key_id === keyId &&
    (!rule.endpoint_origin || !endpointOrigin || rule.endpoint_origin === endpointOrigin)
  );
  if (exact) {
    return exact;
  }
  return activeRules.find((rule) =>
    rule.provider_id === providerId &&
    rule.key_id === '*' &&
    (!rule.endpoint_origin || !endpointOrigin || rule.endpoint_origin === endpointOrigin)
  ) ?? null;
}

function summarizeProviderJwksPinPolicyRef(policy, rule) {
  if (!rule) {
    return null;
  }
  return {
    policy_id: policy.policy_id ?? 'provider-jwks-pin-policy',
    rule_id: rule.rule_id,
    rule_hash: rule.rule_hash,
    enforcement: rule.enforcement,
    status: rule.status
  };
}

function summarizeProviderJwksPinPolicyRefFromSource(ref) {
  if (!ref || typeof ref !== 'object') {
    return null;
  }
  return {
    policy_id: typeof ref.policy_id === 'string' ? ref.policy_id : null,
    rule_id: typeof ref.rule_id === 'string' ? ref.rule_id : null,
    rule_hash: typeof ref.rule_hash === 'string' ? ref.rule_hash : null,
    enforcement: typeof ref.enforcement === 'string' ? ref.enforcement : null,
    status: typeof ref.status === 'string' ? ref.status : null
  };
}

function providerJwksPinPolicyRuleId({ providerId, keyId, endpointOrigin = null }) {
  return `jwks-pin-${sha256Hex({
    provider_id: providerId,
    key_id: keyId,
    endpoint_origin: endpointOrigin ?? null
  }).slice(0, 16)}`;
}

function normalizeSha256HexOrString(value, label) {
  const normalized = requireNonEmptyString(value, label);
  if (!/^[A-Za-z0-9._:-]+$/.test(normalized)) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return normalized;
}

async function writeProviderJwksPinPolicyMarkdown(root, policy) {
  const lines = [
    '# Provider JWKS Pin Policy',
    '',
    `更新时间：${policy.updated_at ?? 'none'}`,
    `更新人：${policy.updated_by ?? 'unknown'}`,
    '',
    '| Provider | Key | Endpoint | Status | Pin Hash | Rule Hash |',
    '| --- | --- | --- | --- | --- | --- |',
    ...(policy.rules.length > 0
      ? policy.rules.map((rule) => `| ${rule.provider_id} | ${rule.key_id} | ${rule.endpoint_origin ?? 'any'} | ${rule.status} | ${rule.pin_hash} | ${rule.rule_hash} |`)
      : ['| none | none | none | none | none | none |']),
    ''
  ];
  await writeTextFile(providerJwksPinPolicyMarkdownPath(root), lines.join('\n'));
}

function collectUnresolvedProviderKeyRefreshFailures(refreshes = [], { providerId = null, keyId = null } = {}) {
  const latestByKey = new Map();
  for (const refresh of refreshes) {
    if (providerId && refresh.provider_id !== providerId) {
      continue;
    }
    if (keyId && refresh.key_id !== keyId) {
      continue;
    }
    const mapKey = `${refresh.provider_id ?? 'unknown'}\u0000${refresh.key_id ?? 'none'}`;
    const current = latestByKey.get(mapKey);
    if (!current || (refresh.seq ?? 0) >= (current.seq ?? 0)) {
      latestByKey.set(mapKey, refresh);
    }
  }
  return [...latestByKey.values()]
    .filter((refresh) => refresh.status === 'failed')
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}

function buildProviderKeyRefreshRecoveryAction(failure, trustBundle, { explicitRefreshUrl = null } = {}) {
  const keyRecord = findAnchorProviderTrustKey(trustBundle, failure.provider_id, failure.key_id);
  const base = {
    provider_id: failure.provider_id ?? null,
    key_id: failure.key_id ?? null,
    reason: failure.reason ?? 'jwks_refresh_failed',
    source_event_hash: failure.event_hash ?? null,
    source_seq: failure.seq ?? null,
    source_timestamp: failure.timestamp ?? null,
    source: summarizePublicKeySource(failure.public_key_source ?? null),
    key_status: keyRecord?.key?.status ?? null,
    active_key_id: keyRecord?.provider?.key_id ?? null,
    current_public_key_hash: keyRecord?.key?.public_key_hash ?? null
  };
  if (failure.reason === 'jwks_refresh_url_unavailable') {
    return {
      ...base,
      action: explicitRefreshUrl ? 'retry_with_explicit_endpoint' : 'repair_refresh_endpoint',
      severity: 'warning',
      auto_executable: Boolean(explicitRefreshUrl),
      requires_human_review: !explicitRefreshUrl,
      expected_outcome: explicitRefreshUrl
        ? 'Use the supplied JWKS URL once and persist a refreshed endpoint path if the key material validates.'
        : 'Add a refreshable endpoint path through provider trust maintenance, then rerun stale JWKS refresh.',
      command_hint: explicitRefreshUrl
        ? 'trust recover-jwks-refresh --execute --public-key-jwks-url <url>'
        : 'trust provider-add --public-key-jwks-url <url>'
    };
  }
  if (failure.reason === 'jwks_missing_kid') {
    return {
      ...base,
      action: 'rotate_or_rebind_key_id',
      severity: 'error',
      auto_executable: false,
      requires_human_review: true,
      expected_outcome: 'Confirm whether the provider rotated kid values, then register the new key id or correct the existing key binding.',
      command_hint: 'trust provider-add --key-id <new-kid> --public-key-jwks-url <url>'
    };
  }
  if (failure.reason === 'jwks_pin_mismatch' || failure.reason === 'jwks_pin_policy_mismatch') {
    return {
      ...base,
      action: 'security_review_pin_policy',
      severity: 'critical',
      auto_executable: false,
      requires_human_review: true,
      expected_outcome: 'Review whether the JWKS endpoint or key material changed legitimately before updating pin policy.',
      command_hint: 'trust provider-add --public-key-pin-sha256 <reviewed-pin>'
    };
  }
  if (['jwks_http_error', 'jwks_fetch_failed', 'jwks_invalid_response', 'jwks_refresh_failed'].includes(failure.reason)) {
    return {
      ...base,
      action: 'retry_refresh',
      severity: failure.reason === 'jwks_invalid_response' ? 'error' : 'warning',
      auto_executable: true,
      requires_human_review: false,
      expected_outcome: 'Retry the stale JWKS refresh using the sanitized source endpoint when the remote service is healthy.',
      command_hint: 'trust recover-jwks-refresh --execute'
    };
  }
  return {
    ...base,
    action: 'manual_refresh_review',
    severity: 'warning',
    auto_executable: false,
    requires_human_review: true,
    expected_outcome: 'Review the failed refresh event and decide whether to retry, rotate, disable or repair the provider key.',
    command_hint: 'trust recover-jwks-refresh'
  };
}

function findAnchorProviderTrustKey(trustBundle, providerId, keyId) {
  const provider = (trustBundle.providers ?? []).find((item) => item.provider_id === providerId) ?? null;
  if (!provider) {
    return { provider: null, key: null };
  }
  const key = (provider.keys ?? []).find((item) => item.key_id === keyId) ?? null;
  return { provider, key };
}

function summarizeProviderKeyRefreshRecoveryActions(actions = []) {
  return {
    unresolved_failure_count: actions.length,
    executable_action_count: actions.filter((action) => action.auto_executable).length,
    manual_action_count: actions.filter((action) => !action.auto_executable).length,
    critical_action_count: actions.filter((action) => action.severity === 'critical').length,
    error_action_count: actions.filter((action) => action.severity === 'error').length,
    warning_action_count: actions.filter((action) => action.severity === 'warning').length,
    actions_by_type: countBy(actions, (action) => action.action),
    reasons: countBy(actions, (action) => action.reason)
  };
}

async function executeProviderKeyRefreshRecoveryActions({
  root,
  actions,
  publicKeyJwksUrl = null,
  actor = 'cli'
}) {
  const executableActions = actions.filter((action) => action.auto_executable);
  if (executableActions.length === 0) {
    return {
      status: actions.length > 0 ? 'recovery_waiting_for_human' : 'recovery_empty',
      detail: actions.length > 0 ? 'No automatic recovery action is allowed by policy' : 'No unresolved JWKS refresh failure was found',
      executable_action_count: 0,
      executed_action_count: 0,
      failed_count: 0,
      results: []
    };
  }
  const results = [];
  for (const action of executableActions) {
    const result = await refreshStaleAnchorProviderJwks({
      root,
      providerId: action.provider_id,
      keyId: action.key_id,
      publicKeyJwksUrl: action.action === 'retry_with_explicit_endpoint' ? publicKeyJwksUrl : null,
      actor
    });
    results.push({
      provider_id: action.provider_id,
      key_id: action.key_id,
      action: action.action,
      status: result.status,
      refreshed_count: result.refreshed_count,
      failed_count: result.failed_count,
      failures: result.failures
    });
  }
  const failedCount = results.reduce((sum, result) => sum + (result.failed_count ?? 0), 0);
  const refreshedCount = results.reduce((sum, result) => sum + (result.refreshed_count ?? 0), 0);
  return {
    status: failedCount > 0 ? 'recovery_execution_partial' : 'recovery_execution_complete',
    detail: `executed ${results.length} recovery actions; refreshed ${refreshedCount}; failed ${failedCount}`,
    executable_action_count: executableActions.length,
    executed_action_count: results.length,
    failed_count: failedCount,
    refreshed_count: refreshedCount,
    results
  };
}

async function writeProviderKeyRefreshRecoveryPlan(root, plan) {
  const planDir = join(harnessPath(root), 'governance', 'recovery', 'provider-key-refresh');
  const planPath = join(planDir, `${plan.plan_id}.json`);
  await writeJsonFile(planPath, plan);
  await writeJsonFile(join(planDir, 'latest.json'), {
    schema_version: 1,
    plan_id: plan.plan_id,
    plan_path: planPath,
    status: plan.status,
    generated_at: plan.generated_at,
    action_count: plan.actions.length,
    executable_action_count: plan.summary.executable_action_count,
    manual_action_count: plan.summary.manual_action_count
  });
}

function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item) ?? 'unknown';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function summarizeJwksEndpoint(jwksUrl, { pinHash = null, maxAgeDays = null, pinPolicyRef = null } = {}) {
  const normalizedMaxAgeDays = normalizeJwksMaxAgeDays(maxAgeDays);
  const fetchedAt = new Date().toISOString();
  try {
    const url = new URL(jwksUrl);
    return {
      kind: 'remote_jwks',
      endpoint_origin: url.origin,
      endpoint_path: url.pathname,
      endpoint_hash: sha256Hex({
        protocol: url.protocol,
        host: url.host,
        pathname: url.pathname
      }),
      key_count: null,
      selected_kid: null,
      pin_hash: pinHash ?? null,
      pin_policy_ref: summarizeProviderJwksPinPolicyRefFromSource(pinPolicyRef),
      max_age_days: normalizedMaxAgeDays,
      fetched_at: fetchedAt,
      stale_after: jwksStaleAfter(fetchedAt, normalizedMaxAgeDays)
    };
  } catch {
    return {
      kind: 'remote_jwks',
      endpoint_origin: null,
      endpoint_path: null,
      endpoint_hash: null,
      key_count: null,
      selected_kid: null,
      pin_hash: pinHash ?? null,
      pin_policy_ref: summarizeProviderJwksPinPolicyRefFromSource(pinPolicyRef),
      max_age_days: normalizedMaxAgeDays,
      fetched_at: fetchedAt,
      stale_after: jwksStaleAfter(fetchedAt, normalizedMaxAgeDays)
    };
  }
}

function normalizeEndpointOrigin(value) {
  const raw = requireNonEmptyString(value, 'anchor provider endpoint origin');
  try {
    return new URL(raw).origin;
  } catch (error) {
    throw new Error(`Invalid anchor provider endpoint origin: ${raw}`);
  }
}

function normalizeAnchorProviderTrustStatus(value) {
  const status = stringOrDefault(value, 'trusted');
  if (!['trusted', 'untrusted', 'disabled', 'suspended', 'revoked'].includes(status)) {
    throw new Error(`Invalid anchor provider trust status: ${status}`);
  }
  return status;
}

function requireNonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing ${label}`);
  }
  return value.trim();
}

function normalizeScopePath(scope, label) {
  const parts = String(scope ?? '')
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((part) => safeIdSegment(part, label));
  if (parts.length === 0) {
    throw new Error(`Invalid ${label}: ${scope}`);
  }
  return parts.join('/');
}

function normalizeScopeChain(scope, label) {
  const normalized = normalizeScopePath(scope, label);
  const parts = normalized.split('/');
  const chain = [];
  for (let length = parts.length; length >= 1; length -= 1) {
    chain.push(parts.slice(0, length).join('/'));
  }
  return chain;
}

async function readPackageVersionRecord({ root, packageId, version }) {
  const safePackageId = safeIdSegment(packageId, 'package id');
  const safeVersion = safeIdSegment(version, 'package version');
  const recordPath = packageVersionPath(root, safePackageId, safeVersion);
  const record = await readJsonFile(recordPath, null);
  if (!record) {
    throw new Error(`Package not found in registry: ${safePackageId}@${safeVersion}`);
  }
  return {
    packageId: safePackageId,
    version: safeVersion,
    recordPath,
    record
  };
}

async function readTemplateVersionRecord({ root, templateId, version }) {
  const safeTemplateId = safeIdSegment(templateId, 'template id');
  const safeVersion = safeIdSegment(version, 'template version');
  const recordPath = templateVersionPath(root, safeTemplateId, safeVersion);
  const record = await readJsonFile(recordPath, null);
  if (!record) {
    throw new Error(`Template not found in registry: ${safeTemplateId}@${safeVersion}`);
  }
  assertRegistryRecordSignature(record);
  return {
    templateId: safeTemplateId,
    version: safeVersion,
    recordPath,
    record
  };
}

async function resolveRunId(root, runId) {
  if (runId && runId !== 'latest') {
    return safeIdSegment(runId, 'run id');
  }
  const latest = await readJsonFile(join(harnessPath(root), 'latest-run.json'), null);
  if (!latest?.run_id) {
    throw new Error('latest run is not available');
  }
  return safeIdSegment(latest.run_id, 'run id');
}

function safeIdSegment(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Invalid ${label}: value is required`);
  }
  if (
    value.includes('..') ||
    value.includes('/') ||
    value.includes('\\') ||
    /^[a-zA-Z]:/.test(value) ||
    !/^[A-Za-z0-9._-]+$/.test(value)
  ) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return value;
}

function parsePositiveInteger(value, label) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return number;
}

async function writeState(runDir) {
  const events = await readEvents(join(runDir, 'events.jsonl'));
  const projection = projectRunState(events);
  await writeJsonFile(join(runDir, 'state.json'), {
    ...projection,
    projection_hash: stateHash(projection)
  });
}

async function checkpointIds(runDir) {
  try {
    return (await readdir(join(runDir, 'checkpoints')))
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.replace(/\.json$/, ''))
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function readCheckpointRecords(runDir) {
  try {
    const checkpointDir = join(runDir, 'checkpoints');
    const entries = (await readdir(checkpointDir)).filter((name) => name.endsWith('.json')).sort();
    const checkpoints = [];
    for (const entry of entries) {
      checkpoints.push(await readJsonFile(join(checkpointDir, entry)));
    }
    return checkpoints;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function assertPackageLockHash(packageLock) {
  if (!packageLock || typeof packageLock !== 'object') {
    throw new Error('Package lock is required');
  }
  const body = { ...packageLock };
  delete body.package_hash;
  const expected = sha256Hex(body);
  if (packageLock.package_hash !== expected) {
    throw new Error('Package lock hash mismatch');
  }
}

async function assertRegistryPackageLock(record) {
  assertRegistryRecordSignature(record);
  if (typeof record.package_lock_path !== 'string' || record.package_lock_path.trim() === '') {
    throw new Error(`Registry package lock path is missing for ${record.package_id}@${record.version}`);
  }
  const packageLock = await readJsonFile(record.package_lock_path);
  assertPackageLockHash(packageLock);
  if (packageLock.package_hash !== record.package_hash) {
    throw new Error(`Package lock hash mismatch for registry record: ${record.package_id}@${record.version}`);
  }
  if (packageLock.package_id !== record.package_id || packageLock.version !== record.version) {
    throw new Error(`Package lock identity mismatch for registry record: ${record.package_id}@${record.version}`);
  }
}

async function resolvePackageDependencyGraph({ root, rootPackage, dependencies, runtimeSchemaVersion }) {
  const rootNode = dependencyGraphNode({
    resolved: rootPackage,
    scope: null,
    depth: 0
  });
  const nodes = new Map([[rootNode.key, rootNode]]);
  const edges = [];
  const directDependencies = [];
  await resolvePackageDependencies({
    root,
    dependencies,
    runtimeSchemaVersion,
    parent: rootNode,
    path: [rootNode.key],
    depth: 1,
    nodes,
    edges,
    directDependencies
  });
  return {
    dependencies: directDependencies,
    dependencyGraph: {
      schema_version: 1,
      root: rootNode.key,
      nodes: [...nodes.values()]
        .sort((a, b) => a.key.localeCompare(b.key))
        .map(({ key, ...node }) => node),
      edges
    }
  };
}

async function resolvePackageDependencies({
  root,
  dependencies,
  runtimeSchemaVersion,
  parent,
  path,
  depth,
  nodes,
  edges,
  directDependencies
}) {
  if (!Array.isArray(dependencies) || dependencies.length === 0) {
    return [];
  }
  const resolvedDependencies = [];
  for (const dependency of dependencies) {
    try {
      const resolved = await resolvePackage({
        root,
        packageId: dependency.package_id,
        version: dependency.version ?? 'latest',
        scope: dependency.scope ?? null,
        allowDeprecated: false
      });
      const packageSchemaVersion = resolved.compatibility?.schema_version;
      if (packageSchemaVersion !== runtimeSchemaVersion) {
        throw new Error(
          `Package dependency compatibility check failed: package schema ${packageSchemaVersion} is not compatible with runtime schema ${runtimeSchemaVersion}`
        );
      }
      const node = dependencyGraphNode({
        resolved,
        scope: dependency.scope ?? null,
        depth
      });
      if (path.includes(node.key)) {
        throw new Error(`Package dependency cycle detected: ${[...path, node.key].join(' -> ')}`);
      }
      if (!nodes.has(node.key)) {
        nodes.set(node.key, node);
      }
      edges.push({
        from: parent.key,
        to: node.key,
        package_id: resolved.package_id,
        requested_version: dependency.version ?? 'latest',
        resolved_version: resolved.resolved_version,
        scope: dependency.scope ?? null
      });
      const summary = {
        package_id: resolved.package_id,
        requested_version: resolved.requested_version,
        resolved_version: resolved.resolved_version,
        package_hash: resolved.package_hash,
        package_lock_path: resolved.package_lock_path,
        registry_record_path: resolved.registry_record_path,
        scope: dependency.scope ?? null
      };
      resolvedDependencies.push(summary);
      if (depth === 1) {
        directDependencies.push(summary);
      }
      await resolvePackageDependencies({
        root,
        dependencies: resolved.dependencies ?? [],
        runtimeSchemaVersion,
        parent: node,
        path: [...path, node.key],
        depth: depth + 1,
        nodes,
        edges,
        directDependencies
      });
    } catch (error) {
      if (/Package not found in registry/.test(error.message)) {
        throw new Error(`Package dependency not found: ${dependency.package_id}@${dependency.version ?? 'latest'}`);
      }
      throw error;
    }
  }
  return resolvedDependencies;
}

function dependencyGraphNode({ resolved, scope, depth }) {
  const key = `${resolved.package_id}@${resolved.resolved_version}`;
  return {
    key,
    package_id: resolved.package_id,
    requested_version: resolved.requested_version,
    resolved_version: resolved.resolved_version,
    package_hash: resolved.package_hash,
    package_lock_path: resolved.package_lock_path,
    registry_record_path: resolved.registry_record_path,
    scope,
    depth
  };
}

function validateDependencyGraphPolicy({ dependencyGraph, policyBundle }) {
  const policy = policyBundle?.dependency_graph;
  if (!policy || typeof policy !== 'object') {
    return;
  }
  const maxDepth = typeof policy.max_depth === 'number' && Number.isFinite(policy.max_depth)
    ? policy.max_depth
    : null;
  const deniedPackages = Array.isArray(policy.denied_packages) ? new Set(policy.denied_packages) : new Set();
  for (const node of dependencyGraph.nodes ?? []) {
    if (node.key === dependencyGraph.root) {
      continue;
    }
    if (maxDepth != null && node.depth > maxDepth) {
      throw new Error(`Package dependency graph policy max depth exceeded: ${node.package_id}@${node.resolved_version} depth ${node.depth} > ${maxDepth}`);
    }
    if (deniedPackages.has(node.package_id)) {
      throw new Error(`Package dependency graph policy denied package: ${node.package_id}`);
    }
  }
}

function signRegistryRecord(record) {
  const body = { ...record };
  delete body.signature;
  const payloadHash = sha256Hex(body);
  const algorithm = 'sha256-local';
  const signer = 'harness-next-local';
  return {
    ...body,
    signature: {
      status: 'signed',
      algorithm,
      signer,
      payload_hash: payloadHash,
      signature_hash: sha256Hex({ algorithm, payload_hash: payloadHash, signer }),
      signed_at: record.signature?.signed_at ?? new Date().toISOString()
    }
  };
}

function assertRegistryRecordSignature(record) {
  const label = registryRecordLabel(record);
  if (record.signature?.status !== 'signed') {
    throw new Error(`Registry record is not signed: ${label}`);
  }
  if (record.signature.algorithm !== 'sha256-local') {
    throw new Error(`Unsupported registry signature algorithm: ${record.signature.algorithm}`);
  }
  const body = { ...record };
  delete body.signature;
  const payloadHash = sha256Hex(body);
  if (record.signature.payload_hash !== payloadHash) {
    throw new Error(`Registry record signature payload mismatch: ${label}`);
  }
  const expectedSignatureHash = sha256Hex({
    algorithm: record.signature.algorithm,
    payload_hash: payloadHash,
    signer: record.signature.signer
  });
  if (record.signature.signature_hash !== expectedSignatureHash) {
    throw new Error(`Registry record signature hash mismatch: ${label}`);
  }
}

function registryRecordLabel(record) {
  if (record.package_id || record.version) {
    return `${record.package_id ?? 'unknown-package'}@${record.version ?? 'unknown-version'}`;
  }
  if (record.template_id || record.template_version) {
    return `${record.template_id ?? 'unknown-template'}@${record.template_version ?? 'unknown-version'}`;
  }
  return 'unknown-record';
}

async function collectRegistryAuditReport(harnessRoot, anchorProviderTrust = defaultAnchorProviderTrustBundle()) {
  const registryRoot = join(harnessRoot, 'registry');
  const eventsPath = join(registryRoot, 'events.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const latestAnchor = await readJsonFile(join(registryRoot, 'audit-anchors', 'latest.json'), null);
  const anchorFiles = (await listFileNames(join(registryRoot, 'audit-anchors')))
    .filter((name) => name.endsWith('.json') && name !== 'latest.json');
  const anchors = [];
  for (const fileName of anchorFiles) {
    const anchor = await readJsonFile(join(registryRoot, 'audit-anchors', fileName), null);
    if (anchor) {
      anchors.push(summarizeAnchorAuditRecord(anchor, 'registry_audit_log', anchorProviderTrust));
    }
  }
  const summarizedLatestAnchor = latestAnchor
    ? anchors.find((anchor) => anchor.anchor_id === latestAnchor.anchor_id) ?? summarizeAnchorAuditRecord(latestAnchor, 'registry_audit_log', anchorProviderTrust)
    : null;
  const packageSnapshots = await collectPackagePolicyAuditSnapshots(registryRoot, {
    events,
    latestAnchor: summarizedLatestAnchor
  });
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    latest_anchor: summarizedLatestAnchor,
    anchor_count: anchorFiles.length,
    anchors: anchors.sort((a, b) => String(a.anchored_at ?? '').localeCompare(String(b.anchored_at ?? ''))),
    verified_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.verification_status === 'verified').length,
    failed_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.verification_status === 'failed').length,
    unsupported_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.verification_status === 'unsupported').length,
    cryptographic_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.signature_verification_status === 'verified').length,
    trusted_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.provider_trust?.status === 'trusted').length,
    untrusted_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.provider_trust?.status === 'untrusted').length,
    package_events: events
      .filter((event) => event.type?.startsWith('package.'))
      .map((event) => ({
        seq: event.seq,
        type: event.type,
        event_hash: event.event_hash,
        package_id: event.package_id ?? null,
        requested_version: event.requested_version ?? null,
        resolved_version: event.resolved_version ?? event.version ?? null,
        package_hash: event.package_hash ?? null,
        instance_id: event.instance_id ?? null,
        dependency_count: event.dependencies?.length ?? 0,
        dependency_graph_node_count: event.dependency_graph?.nodes?.length ?? 0
      })),
    package_policy_snapshots: packageSnapshots
  };
}

async function collectGovernanceReportAnchorAuditReport(harnessRoot, anchorProviderTrust = defaultAnchorProviderTrustBundle()) {
  const anchorsDir = join(harnessRoot, 'reports', 'governance-audit', 'anchors');
  const latestAnchor = await readJsonFile(join(anchorsDir, 'latest.json'), null);
  const anchorFiles = (await listFileNames(anchorsDir))
    .filter((name) => name.endsWith('.json') && name !== 'latest.json');
  const anchors = [];
  for (const fileName of anchorFiles) {
    const anchor = await readJsonFile(join(anchorsDir, fileName), null);
    if (anchor) {
      anchors.push(summarizeAnchorAuditRecord(anchor, 'governance_audit_report', anchorProviderTrust));
    }
  }
  return {
    latest_anchor: latestAnchor
      ? anchors.find((anchor) => anchor.anchor_id === latestAnchor.anchor_id) ?? summarizeAnchorAuditRecord(latestAnchor, 'governance_audit_report', anchorProviderTrust)
      : null,
    anchor_count: anchorFiles.length,
    anchors: anchors.sort((a, b) => String(a.anchored_at ?? '').localeCompare(String(b.anchored_at ?? ''))),
    verified_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.verification_status === 'verified').length,
    failed_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.verification_status === 'failed').length,
    unsupported_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.verification_status === 'unsupported').length,
    cryptographic_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.signature_verification_status === 'verified').length,
    trusted_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.provider_trust?.status === 'trusted').length,
    untrusted_receipt_count: anchors.filter((anchor) => anchor.remote_receipt?.provider_trust?.status === 'untrusted').length
  };
}

async function collectAnchorProviderKeyRefreshAuditReport(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-key-refreshes.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    refresh_count: events.length,
    refreshed_count: events.filter((event) => event.status === 'refreshed').length,
    failed_count: events.filter((event) => event.status === 'failed').length,
    failures: events
      .filter((event) => event.status === 'failed')
      .map((event) => ({
        seq: event.seq,
        event_hash: event.event_hash,
        provider_id: event.provider_id ?? null,
        key_id: event.key_id ?? null,
        reason: event.reason ?? 'jwks_refresh_failed',
        detail: event.detail ?? null,
        public_key_source: summarizePublicKeySource(event.public_key_source ?? null),
        timestamp: event.timestamp ?? null
      })),
    refreshes: events.map((event) => ({
      seq: event.seq,
      event_hash: event.event_hash,
      provider_id: event.provider_id ?? null,
      key_id: event.key_id ?? null,
      status: event.status ?? 'unknown',
      reason: event.reason ?? null,
      public_key_hash: event.public_key_hash ?? null,
      public_key_source: summarizePublicKeySource(event.public_key_source ?? null),
      timestamp: event.timestamp ?? null
    }))
  };
}

async function collectProviderJwksPinPolicyAuditReport({ root, harnessRoot }) {
  const policy = await readProviderJwksPinPolicy(root);
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-jwks-pin-policies.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const rules = policy.rules.map((rule) => ({
    rule_id: rule.rule_id,
    rule_hash: rule.rule_hash,
    provider_id: rule.provider_id,
    key_id: rule.key_id,
    endpoint_origin: rule.endpoint_origin ?? null,
    pin_hash: rule.pin_hash,
    status: rule.status,
    enforcement: rule.enforcement,
    reason: rule.reason ?? null,
    updated_by: rule.updated_by ?? null,
    updated_at: rule.updated_at ?? null
  }));
  return {
    policy_id: policy.policy_id,
    policy_type: policy.policy_type,
    policy_path: providerJwksPinPolicyPath(root),
    rules_markdown_path: providerJwksPinPolicyMarkdownPath(root),
    updated_at: policy.updated_at,
    updated_by: policy.updated_by,
    rule_count: rules.length,
    active_rule_count: rules.filter((rule) => rule.status === 'active').length,
    disabled_rule_count: rules.filter((rule) => rule.status === 'disabled').length,
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    changes: events.map((event) => ({
      seq: event.seq,
      event_hash: event.event_hash,
      rule_id: event.rule_id ?? null,
      provider_id: event.provider_id ?? null,
      key_id: event.key_id ?? null,
      endpoint_origin: event.endpoint_origin ?? null,
      status: event.status ?? null,
      enforcement: event.enforcement ?? null,
      pin_hash: event.pin_hash ?? null,
      rule_hash: event.rule_hash ?? null,
      previous_rule_hash: event.previous_rule_hash ?? null,
      timestamp: event.timestamp ?? null
    })),
    rules
  };
}

async function collectFormalizedEvolutionGovernanceAuditReport(harnessRoot) {
  const rules = await readFormalizedEvolutionGovernanceRecords({
    dir: join(harnessRoot, 'rules', 'evolution'),
    kind: 'rule',
    idField: 'rule_id'
  });
  const policies = await readFormalizedEvolutionGovernanceRecords({
    dir: join(harnessRoot, 'rules', 'policy', 'evolution'),
    kind: 'policy',
    idField: 'policy_id'
  });
  const templates = await readFormalizedEvolutionGovernanceRecords({
    dir: join(harnessRoot, 'templates', 'evolution-improvements'),
    kind: 'template',
    idField: 'template_id'
  });
  const records = [...rules, ...policies, ...templates]
    .sort((a, b) => String(a.applied_at ?? '').localeCompare(String(b.applied_at ?? '')) || a.id.localeCompare(b.id));
  return {
    rule_count: rules.length,
    policy_count: policies.length,
    template_count: templates.length,
    active_rule_count: rules.filter((record) => record.status === 'active').length,
    active_policy_count: policies.filter((record) => record.status === 'active').length,
    active_template_count: templates.filter((record) => record.status === 'active').length,
    record_count: records.length,
    policy_rule_count: records.reduce((sum, record) => sum + (record.policy_rule_count ?? 0), 0),
    malformed_count: records.filter((record) => record.malformed).length,
    records
  };
}

async function collectCloudConfigAuditReport({ root }) {
  const center = await buildCloudConfigCenter({ root });
  const entries = center.entries.map((entry) => ({
    config_type: entry.config_type,
    title: entry.title,
    schema_file: entry.schema_file,
    draft_path: entry.draft_path,
    draft_saved_at: entry.draft_saved_at ?? null,
    draft_actor: entry.draft_actor ?? null,
    config_hash: entry.config_hash,
    source: entry.draft_saved_at ? 'draft' : 'default',
    validation: {
      ok: entry.validation?.ok === true,
      failure_count: entry.validation?.failures?.length ?? 0,
      failures: entry.validation?.failures ?? []
    },
    default_policy_set_ids: entry.config_type === 'project_profile' && entry.validation?.ok === true
      ? normalizeStringList(entry.config?.default_policy_set_ids)
      : []
  }));
  return {
    storage_root: center.storage_root,
    schema_root: center.schema_root,
    event_log: center.event_log,
    config_count: entries.length,
    valid_count: entries.filter((entry) => entry.validation.ok).length,
    invalid_count: entries.filter((entry) => !entry.validation.ok).length,
    draft_count: entries.filter((entry) => entry.source === 'draft').length,
    default_count: entries.filter((entry) => entry.source === 'default').length,
    entries
  };
}

function collectProjectProfileDefaultPolicySetAudit({ cloudConfigs, formalizedEvolutionGovernance, registry }) {
  const projectProfile = (cloudConfigs.entries ?? []).find((entry) => entry.config_type === 'project_profile') ?? null;
  const requestedPolicySetIds = projectProfile?.source === 'draft' && projectProfile.validation?.ok
    ? normalizeStringList(projectProfile.default_policy_set_ids)
    : [];
  const formalizedPolicies = new Map(
    (formalizedEvolutionGovernance.records ?? [])
      .filter((record) => record.kind === 'policy' && record.status === 'active')
      .map((record) => [record.id, record])
  );
  const packagePolicies = new Map();
  for (const snapshot of registry.package_policy_snapshots ?? []) {
    packagePolicies.set(snapshot.package_id, snapshot);
    packagePolicies.set(`${snapshot.package_id}@${snapshot.version}`, snapshot);
  }
  const resolved = [];
  const unresolved = [];
  for (const policySetId of requestedPolicySetIds) {
    const formalizedPolicy = formalizedPolicies.get(policySetId);
    if (formalizedPolicy) {
      resolved.push({
        policy_set_id: policySetId,
        source: 'formalized_evolution_policy',
        source_label: 'Formalized Evolution Policy',
        status: formalizedPolicy.status,
        policy_rule_count: formalizedPolicy.policy_rule_count ?? 0,
        target_path: formalizedPolicy.target_path ?? null,
        target_hash: formalizedPolicy.target_hash ?? null,
        source_ref: {
          kind: 'formalized_evolution_policy',
          policy_id: formalizedPolicy.id,
          target_path: formalizedPolicy.target_path ?? null,
          target_hash: formalizedPolicy.target_hash ?? null,
          applied_at: formalizedPolicy.applied_at ?? null,
          applied_by: formalizedPolicy.applied_by ?? null,
          review_ref: formalizedPolicy.review_ref ?? null
        }
      });
      continue;
    }
    const packagePolicy = packagePolicies.get(policySetId);
    if (packagePolicy) {
      resolved.push({
        policy_set_id: policySetId,
        source: 'package_policy_snapshot',
        source_label: 'Package Policy Snapshot',
        status: packagePolicy.status,
        package_id: packagePolicy.package_id,
        version: packagePolicy.version,
        package_hash: packagePolicy.package_hash ?? null,
        policy_rule_count: packagePolicy.rule_count ?? 0,
        signature_status: packagePolicy.signature_status ?? 'unknown',
        source_ref: {
          kind: 'package_policy_snapshot',
          package_id: packagePolicy.package_id,
          version: packagePolicy.version,
          package_hash: packagePolicy.package_hash ?? null,
          signature_status: packagePolicy.signature_status ?? 'unknown',
          source_path: packagePolicy.source_path ?? packagePolicy.registry_record_path ?? null,
          registry_record_path: packagePolicy.registry_record_path ?? null,
          latest_registry_event_hash: packagePolicy.latest_registry_event_hash ?? null,
          registry_events: packagePolicy.registry_events ?? [],
          registry_anchor_ref: packagePolicy.registry_anchor_ref ?? null
        }
      });
      continue;
    }
    unresolved.push(policySetId);
  }
  const resolutionSources = resolved.map((item) => ({
    policy_set_id: item.policy_set_id,
    source: item.source,
    source_label: item.source_label,
    status: item.status ?? null,
    policy_rule_count: item.policy_rule_count ?? 0,
    source_ref: item.source_ref ?? null
  }));
  return {
    source: projectProfile?.source ?? null,
    project_profile_config_hash: projectProfile?.config_hash ?? null,
    requested_count: requestedPolicySetIds.length,
    resolved_count: resolved.length,
    unresolved_count: unresolved.length,
    requested_policy_set_ids: requestedPolicySetIds,
    resolved_policy_set_ids: resolved.map((item) => item.policy_set_id),
    unresolved_policy_set_ids: unresolved,
    resolved,
    resolution_sources: resolutionSources
  };
}

async function readFormalizedEvolutionGovernanceRecords({ dir, kind, idField }) {
  const records = [];
  for (const fileName of await listFileNames(dir)) {
    if (!fileName.endsWith('.json')) {
      continue;
    }
    const path = join(dir, fileName);
    const record = await readJsonFile(path, null);
    if (!record) {
      continue;
    }
    const missing = [];
    if (!record[idField]) missing.push(idField);
    if (!record.source_candidate_id) missing.push('source_candidate_id');
    if (!record.review_ref) missing.push('review_ref');
    if (!record.applied_at) missing.push('applied_at');
    records.push({
      kind,
      id: record[idField] ?? fileName.replace(/\.json$/, ''),
      status: record.status ?? 'unknown',
      source: record.source ?? null,
      source_candidate_id: record.source_candidate_id ?? null,
      review_ref: record.review_ref ?? null,
      applied_by: record.applied_by ?? null,
      applied_at: record.applied_at ?? null,
      target_path: path,
      target_hash: sha256Hex(record),
      policy_rule_count: Array.isArray(record.policy_rules) ? record.policy_rules.length : Array.isArray(record.runtime_policy_rules) ? record.runtime_policy_rules.length : 0,
      finding_ref_count: Array.isArray(record.finding_refs) ? record.finding_refs.length : 0,
      evidence_ref_count: Array.isArray(record.evidence_refs) ? record.evidence_refs.length : 0,
      missing_fields: missing,
      malformed: missing.length > 0
    });
  }
  return records.sort((a, b) => a.id.localeCompare(b.id));
}

async function collectAnchorProviderKeyRefreshRecoveryAuditReport(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-key-refresh-recoveries.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const latestPlan = await readJsonFile(join(harnessRoot, 'governance', 'recovery', 'provider-key-refresh', 'latest.json'), null);
  const recoveryEvents = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    plan_id: event.plan_id ?? null,
    status: event.status ?? 'unknown',
    action_count: event.action_count ?? 0,
    executable_action_count: event.executable_action_count ?? 0,
    unresolved_failure_count: event.unresolved_failure_count ?? 0,
    executed_action_count: event.executed_action_count ?? 0,
    detail: event.detail ?? null,
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    latest_plan: latestPlan,
    recovery_count: recoveryEvents.length,
    planned_count: recoveryEvents.filter((event) => event.status === 'planned').length,
    executed_count: recoveryEvents.filter((event) => event.executed_action_count > 0).length,
    waiting_for_human_count: recoveryEvents.filter((event) => event.status === 'recovery_waiting_for_human').length,
    execution_partial_count: recoveryEvents.filter((event) => event.status === 'recovery_execution_partial').length,
    recoveries: recoveryEvents
  };
}

async function collectAnchorProviderKeyStatusAuditReport(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-key-statuses.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const changes = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    provider_id: event.provider_id ?? null,
    key_id: event.key_id ?? null,
    status: event.status ?? 'unknown',
    previous_status: event.previous_status ?? null,
    previous_active_key_id: event.previous_active_key_id ?? null,
    active_key_id: event.active_key_id ?? null,
    reason: event.reason ?? null,
    public_key_hash: event.public_key_hash ?? null,
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    status_change_count: events.length,
    revoked_count: events.filter((event) => event.status === 'revoked').length,
    suspended_count: events.filter((event) => event.status === 'suspended').length,
    untrusted_count: events.filter((event) => event.status === 'untrusted').length,
    disabled_count: events.filter((event) => event.status === 'disabled').length,
    trusted_count: events.filter((event) => event.status === 'trusted').length,
    changes
  };
}

async function collectAnchorProviderX509VerificationAuditReport(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-provider-x509-verifications.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const verifications = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    provider_id: event.provider_id ?? null,
    key_id: event.key_id ?? null,
    status: event.status ?? 'unknown',
    reason: event.reason ?? null,
    public_key_hash: event.public_key_hash ?? null,
    certificate_chain_hash: event.certificate_chain_hash ?? null,
    certificate_count: event.certificate_count ?? null,
    certificate_host_hash: event.certificate_host_hash ?? null,
    leaf_subject_hash: event.leaf_subject_hash ?? null,
    leaf_issuer_hash: event.leaf_issuer_hash ?? null,
    leaf_fingerprint_sha256: event.leaf_fingerprint_sha256 ?? null,
    root_fingerprint_sha256: event.root_fingerprint_sha256 ?? null,
    trusted_root_fingerprint_sha256: event.trusted_root_fingerprint_sha256 ?? null,
    spki_public_key_hash: event.spki_public_key_hash ?? null,
    valid_from: event.valid_from ?? null,
    valid_until: event.valid_until ?? null,
    verification: summarizeX509Verification(event.verification ?? null),
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    verification_count: verifications.length,
    verified_count: verifications.filter((event) => event.status === 'verified').length,
    failed_count: verifications.filter((event) => event.status !== 'verified').length,
    verifications
  };
}

async function collectAnchorReceiptVerificationAuditReport(harnessRoot) {
  const eventsPath = join(harnessRoot, 'governance', 'anchor-receipt-verifications.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const verifications = events.map((event) => ({
    seq: event.seq,
    event_hash: event.event_hash,
    anchor_kind: event.anchor_kind ?? null,
    anchor_id: event.anchor_id ?? null,
    anchor_hash: event.anchor_hash ?? null,
    receipt_id: event.receipt_id ?? null,
    receipt_hash: event.receipt_hash ?? null,
    status: event.status ?? 'unknown',
    failures: event.failures ?? [],
    endpoint: event.endpoint ?? null,
    inclusion_proof: event.inclusion_proof ?? null,
    requested_at: event.requested_at ?? null,
    verified_at: event.verified_at ?? null,
    timestamp: event.timestamp ?? null
  }));
  return {
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    verification_count: verifications.length,
    verified_count: verifications.filter((event) => event.status === 'verified').length,
    failed_count: verifications.filter((event) => event.status === 'failed').length,
    inclusion_verified_count: verifications.filter((event) => event.inclusion_proof?.status === 'verified').length,
    inclusion_failed_count: verifications.filter((event) => event.inclusion_proof?.status === 'failed').length,
    verifications
  };
}

function summarizeAnchorAuditRecord(anchor, anchorKind, anchorProviderTrust = defaultAnchorProviderTrustBundle()) {
  const verification = verifyAnchorAuditRecord(anchor, anchorProviderTrust);
  return {
    anchor_kind: anchorKind,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider: anchor.provider,
    subject: anchor.subject,
    actor: anchor.actor ?? null,
    event_count: anchor.event_count ?? null,
    head_event_hash: anchor.head_event_hash ?? null,
    report_id: anchor.report_id ?? null,
    report_hash: anchor.report_hash ?? null,
    report_status: anchor.report_status ?? null,
    finding_count: anchor.finding_count ?? null,
    previous_anchor_hash: anchor.previous_anchor_hash ?? null,
    anchored_at: anchor.anchored_at,
    verification,
    remote_receipt: anchor.remote_receipt
      ? {
          ...summarizeRemoteAnchorReceipt(anchor.remote_receipt),
          verification_status: verification.remote_receipt_status,
          signature_verification_status: verification.signature_verification_status,
          provider_trust: verification.provider_trust,
          verification_failures: verification.failures.filter((failure) => failure.startsWith('remote_receipt.') || failure.startsWith('signature.'))
        }
      : null
  };
}

function verifyAnchorAuditRecord(anchor, anchorProviderTrust = defaultAnchorProviderTrustBundle()) {
  const failures = [];
  let providerTrust = null;
  let signatureVerificationStatus = 'not_present';
  if (!anchor?.anchor_hash) {
    failures.push('anchor_hash.missing');
  } else {
    const body = anchorAuditHashBody(anchor);
    const expectedAnchorHash = sha256Hex(body);
    if (anchor.anchor_hash !== expectedAnchorHash) {
      failures.push('anchor_hash.mismatch');
    }
  }
  let remoteReceiptStatus = 'not_present';
  if (anchor?.remote_receipt) {
    remoteReceiptStatus = 'verified';
    const receipt = anchor.remote_receipt;
    providerTrust = evaluateAnchorProviderTrust(receipt, anchorProviderTrust);
    if (receipt.anchor_hash !== anchor.anchor_hash) {
      failures.push('remote_receipt.anchor_hash_mismatch');
      remoteReceiptStatus = 'failed';
    }
    const receiptBody = { ...receipt };
    delete receiptBody.receipt_hash;
    delete receiptBody.signature;
    const expectedReceiptHash = sha256Hex(receiptBody);
    if (receipt.receipt_hash !== expectedReceiptHash) {
      failures.push('remote_receipt.receipt_hash_mismatch');
      remoteReceiptStatus = 'failed';
    }
    if (!receipt.signature) {
      failures.push('signature.missing');
      remoteReceiptStatus = 'failed';
      signatureVerificationStatus = 'failed';
    } else {
      const signature = receipt.signature;
      if (signature.payload_hash !== receipt.receipt_hash) {
        failures.push('signature.payload_hash_mismatch');
        remoteReceiptStatus = 'failed';
        signatureVerificationStatus = 'failed';
      }
      if (signature.algorithm !== 'sha256-remote-receipt') {
        const matchedProvider = findAnchorProviderTrustRecord(receipt, anchorProviderTrust);
        const signatureVerification = verifyRemoteReceiptSignature({ signature, payloadHash: receipt.receipt_hash, provider: matchedProvider });
        signatureVerificationStatus = signatureVerification.status;
        failures.push(...signatureVerification.failures);
        if (signatureVerification.status === 'unsupported' && remoteReceiptStatus !== 'failed') {
          remoteReceiptStatus = 'unsupported';
        } else if (signatureVerification.status === 'failed') {
          remoteReceiptStatus = 'failed';
        }
      } else if (!verifyDeterministicRemoteReceiptSignature(signature)) {
        signatureVerificationStatus = 'failed';
        failures.push('signature.signature_hash_mismatch');
        remoteReceiptStatus = 'failed';
      } else {
        signatureVerificationStatus = 'deterministic_verified';
      }
    }
  }
  const status = failures.length === 0
    ? 'verified'
    : remoteReceiptStatus === 'unsupported' && failures.every((failure) => failure === 'signature.unsupported_algorithm')
      ? 'unsupported'
      : 'failed';
  return {
    status,
    remote_receipt_status: remoteReceiptStatus,
    signature_verification_status: signatureVerificationStatus,
    provider_trust: providerTrust,
    failure_count: failures.length,
    failures
  };
}

function anchorAuditHashBody(anchor) {
  const body = { ...anchor };
  delete body.anchor_id;
  delete body.anchor_hash;
  delete body.signature;
  delete body.remote_receipt;
  return body;
}

async function readAnchorProviderTrustBundle(harnessRoot) {
  const bundle = await readJsonFile(join(harnessRoot, 'governance', 'anchor-providers.json'), null);
  if (!bundle) {
    return defaultAnchorProviderTrustBundle();
  }
  const providers = Array.isArray(bundle.providers) ? bundle.providers : [];
  return {
    schema_version: bundle.schema_version ?? 1,
    updated_at: bundle.updated_at ?? null,
    updated_by: bundle.updated_by ?? null,
    providers: providers.map(normalizeAnchorProviderTrustRecord).filter(Boolean)
  };
}

function defaultAnchorProviderTrustBundle() {
  return {
    schema_version: 1,
    updated_at: null,
    updated_by: null,
    providers: []
  };
}

function summarizeAnchorProviderTrustBundle(bundle) {
  const providers = Array.isArray(bundle?.providers) ? bundle.providers : [];
  return {
    schema_version: bundle?.schema_version ?? 1,
    updated_at: bundle?.updated_at ?? null,
    updated_by: bundle?.updated_by ?? null,
    provider_count: providers.length,
    trusted_provider_count: providers.filter((provider) => provider.status === 'trusted').length,
    providers: providers.map((provider) => ({
      provider_id: provider.provider_id,
      endpoint_origin: provider.endpoint_origin,
      endpoint_hash: provider.endpoint_hash ?? null,
      signer: provider.signer,
      algorithms: provider.algorithms ?? [],
      status: provider.status ?? 'untrusted',
      key_id: provider.key_id ?? null,
      public_key_hash: provider.public_key_hash ?? null,
      public_key_source: summarizePublicKeySource(provider.public_key_source ?? null),
      key_count: provider.keys?.length ?? (provider.public_key_hash ? 1 : 0),
      keys: (provider.keys ?? []).map((key) => ({
        key_id: key.key_id ?? null,
        algorithm: key.algorithm ?? null,
        status: key.status ?? 'trusted',
        status_reason: key.status_reason ?? null,
        public_key_hash: key.public_key_hash ?? null,
        public_key_source: summarizePublicKeySource(key.public_key_source ?? null),
        valid_from: key.valid_from ?? null,
        valid_until: key.valid_until ?? null,
        status_updated_at: key.status_updated_at ?? null,
        updated_at: key.updated_at ?? null
      })),
      valid_from: provider.valid_from ?? null,
      valid_until: provider.valid_until ?? null,
      updated_at: provider.updated_at ?? null
    }))
  };
}

function summarizePublicKeySource(source) {
  if (!source || typeof source !== 'object') {
    return null;
  }
  return {
    kind: source.kind ?? null,
    endpoint_origin: source.endpoint_origin ?? null,
    endpoint_path: source.endpoint_path ?? null,
    endpoint_hash: source.endpoint_hash ?? null,
    key_count: source.key_count ?? null,
    selected_kid: source.selected_kid ?? null,
    pin_hash: source.pin_hash ?? null,
    pin_policy_ref: summarizeProviderJwksPinPolicyRefFromSource(source.pin_policy_ref ?? null),
    certificate_chain_hash: source.certificate_chain_hash ?? null,
    certificate_count: source.certificate_count ?? null,
    certificate_host: source.certificate_host ?? null,
    certificate_host_hash: source.certificate_host_hash ?? null,
    leaf_subject_hash: source.leaf_subject_hash ?? null,
    leaf_issuer_hash: source.leaf_issuer_hash ?? null,
    leaf_serial_number: source.leaf_serial_number ?? null,
    leaf_fingerprint_sha256: source.leaf_fingerprint_sha256 ?? null,
    leaf_subject_alt_name_hash: source.leaf_subject_alt_name_hash ?? null,
    root_subject_hash: source.root_subject_hash ?? null,
    root_fingerprint_sha256: source.root_fingerprint_sha256 ?? null,
    trusted_root_fingerprint_sha256: source.trusted_root_fingerprint_sha256 ?? null,
    spki_public_key_hash: source.spki_public_key_hash ?? null,
    valid_from: source.valid_from ?? null,
    valid_until: source.valid_until ?? null,
    verified_at: source.verified_at ?? null,
    verification: summarizeX509Verification(source.verification ?? null),
    max_age_days: source.max_age_days ?? null,
    fetched_at: source.fetched_at ?? null,
    stale_after: source.stale_after ?? null
  };
}

function summarizeX509Verification(verification) {
  if (!verification || typeof verification !== 'object') {
    return null;
  }
  return {
    status: verification.status ?? null,
    failure_count: verification.failure_count ?? 0,
    failures: verification.failures ?? [],
    trusted_root_fingerprint_sha256: verification.trusted_root_fingerprint_sha256 ?? null,
    checked_at: verification.checked_at ?? null
  };
}

function normalizeAnchorProviderTrustRecord(provider) {
  if (!provider || typeof provider !== 'object') {
    return null;
  }
  const providerId = typeof provider.provider_id === 'string' ? provider.provider_id.trim() : '';
  const endpointOrigin = typeof provider.endpoint_origin === 'string' ? provider.endpoint_origin.trim() : '';
  const signer = typeof provider.signer === 'string' ? provider.signer.trim() : '';
  if (!providerId || !endpointOrigin || !signer) {
    return null;
  }
  const algorithms = Array.isArray(provider.algorithms)
    ? provider.algorithms.filter((algorithm) => typeof algorithm === 'string' && algorithm.trim() !== '')
    : typeof provider.algorithm === 'string'
      ? [provider.algorithm]
      : [];
  const keys = normalizeProviderKeys(provider, {
    algorithm: algorithms[0] ?? null,
    keyId: provider.key_id ?? null,
    publicKey: provider.public_key ?? null,
    publicKeyHash: provider.public_key_hash ?? null,
    publicKeySource: provider.public_key_source ?? null,
    status: provider.status ?? 'untrusted',
    statusReason: provider.status_reason ?? null,
    validFrom: provider.valid_from ?? null,
    validUntil: provider.valid_until ?? null,
    updatedAt: provider.updated_at ?? null
  });
  const activeKey = selectActiveProviderKey(keys, provider.key_id ?? null) ?? keys.at(-1) ?? null;
  return {
    ...provider,
    provider_id: providerId,
    endpoint_origin: endpointOrigin,
    endpoint_hash: provider.endpoint_hash ?? sha256Hex({ endpoint_origin: endpointOrigin }),
    signer,
    algorithms,
    status: normalizeAnchorProviderTrustStatus(provider.status ?? 'untrusted'),
    key_id: activeKey?.key_id ?? provider.key_id ?? null,
    public_key_hash: activeKey?.public_key_hash ?? provider.public_key_hash ?? null,
    public_key: activeKey?.public_key ?? (provider.public_key ? normalizePublicKeyMaterial(provider.public_key, { keyId: provider.key_id ?? null }) : null),
    public_key_source: activeKey?.public_key_source ?? normalizePublicKeySource(provider.public_key_source ?? null),
    keys
  };
}

function upsertProviderKeyRing({
  existingProvider = null,
  algorithm,
  keyId = null,
  publicKey = null,
  publicKeySource = null,
  status = 'trusted',
  validFrom = null,
  validUntil = null,
  actor = 'cli',
  now = new Date().toISOString()
}) {
  const existingKeys = Array.isArray(existingProvider?.keys) ? existingProvider.keys : [];
  const normalizedKeyId = keyId ?? existingProvider?.key_id ?? (publicKey ? `${algorithm}-${sha256Hex(publicKey).slice(0, 12)}` : null);
  if (!publicKey) {
    return { keys: existingKeys };
  }
  const normalizedPublicKey = normalizePublicKeyMaterial(publicKey, { keyId: normalizedKeyId });
  const keyRecord = {
    schema_version: 1,
    key_id: normalizedKeyId,
    algorithm,
    status,
    public_key_hash: sha256Hex(normalizedPublicKey),
    public_key: normalizedPublicKey,
    public_key_source: publicKeySource,
    valid_from: validFrom,
    valid_until: validUntil ?? null,
    updated_by: actor,
    updated_at: now
  };
  return {
    keys: [
      ...existingKeys.filter((key) => key.key_id !== normalizedKeyId),
      keyRecord
    ].sort((a, b) => String(a.key_id).localeCompare(String(b.key_id)))
  };
}

function normalizeProviderKeys(provider, fallback = {}) {
  const rawKeys = Array.isArray(provider?.keys) ? provider.keys : [];
  const keys = rawKeys
    .filter((key) => key && typeof key === 'object')
    .map((key) => {
      const publicKey = key.public_key ? normalizePublicKeyMaterial(key.public_key, { keyId: key.key_id ?? fallback.keyId ?? null }) : null;
      return {
        ...key,
        key_id: key.key_id ?? null,
        algorithm: key.algorithm ?? fallback.algorithm ?? null,
        status: normalizeAnchorProviderTrustStatus(key.status ?? fallback.status ?? 'untrusted'),
        status_reason: key.status_reason ?? fallback.statusReason ?? null,
        public_key_hash: key.public_key_hash ?? (publicKey ? sha256Hex(publicKey) : null),
        public_key: publicKey,
        public_key_source: normalizePublicKeySource(key.public_key_source ?? fallback.publicKeySource ?? null),
        valid_from: key.valid_from ?? fallback.validFrom ?? null,
        valid_until: key.valid_until ?? fallback.validUntil ?? null,
        status_updated_at: key.status_updated_at ?? null,
        updated_at: key.updated_at ?? fallback.updatedAt ?? null
      };
    })
    .filter((key) => key.key_id && key.algorithm);
  if (keys.length === 0 && (fallback.publicKey || fallback.publicKeyHash)) {
    const publicKey = fallback.publicKey ? normalizePublicKeyMaterial(fallback.publicKey, { keyId: fallback.keyId ?? null }) : null;
    keys.push({
      schema_version: 1,
      key_id: fallback.keyId ?? (publicKey ? `${fallback.algorithm ?? 'key'}-${sha256Hex(publicKey).slice(0, 12)}` : null),
      algorithm: fallback.algorithm ?? null,
      status: normalizeAnchorProviderTrustStatus(fallback.status ?? 'untrusted'),
      status_reason: fallback.statusReason ?? null,
      public_key_hash: fallback.publicKeyHash ?? (publicKey ? sha256Hex(publicKey) : null),
      public_key: publicKey,
      public_key_source: normalizePublicKeySource(fallback.publicKeySource ?? null),
      valid_from: fallback.validFrom ?? null,
      valid_until: fallback.validUntil ?? null,
      status_updated_at: null,
      updated_at: fallback.updatedAt ?? null
    });
  }
  return keys.filter((key) => key.key_id && key.algorithm);
}

function selectActiveProviderKey(keys, keyId = null) {
  if (!Array.isArray(keys) || keys.length === 0) {
    return null;
  }
  if (keyId) {
    return keys.find((key) => key.key_id === keyId) ?? null;
  }
  return keys.find((key) => key.status === 'trusted') ?? keys.at(-1) ?? null;
}

function evaluateAnchorProviderTrust(receipt, bundle, now = new Date()) {
  const signature = receipt?.signature ?? null;
  const base = {
    status: 'untrusted',
    reason: 'provider_not_registered',
    provider_id: null,
    endpoint_origin: receipt?.endpoint_origin ?? null,
    signer: signature?.signer ?? null,
    algorithm: signature?.algorithm ?? null,
    key_id: null
  };
  if (!receipt) {
    return { ...base, status: 'not_present', reason: 'remote_receipt_not_present' };
  }
  const matched = findAnchorProviderTrustRecord(receipt, bundle);
  if (!matched) {
    return base;
  }
  const validFrom = matched.valid_from ? Date.parse(matched.valid_from) : null;
  const validUntil = matched.valid_until ? Date.parse(matched.valid_until) : null;
  const nowMs = now.getTime();
  const trusted = {
    ...base,
    status: 'trusted',
    reason: 'provider_trusted',
    provider_id: matched.provider_id,
    key_id: matched.selected_key?.key_id ?? matched.key_id ?? null,
    public_key_hash: matched.selected_key?.public_key_hash ?? matched.public_key_hash ?? null
  };
  if (matched.status !== 'trusted') {
    return {
      ...trusted,
      status: 'untrusted',
      reason: `provider_status_${matched.status}`
    };
  }
  if (matched.selected_key?.status && matched.selected_key.status !== 'trusted') {
    return {
      ...trusted,
      status: 'untrusted',
      reason: `key_status_${matched.selected_key.status}`
    };
  }
  if (validFrom && Number.isFinite(validFrom) && validFrom > nowMs) {
    return {
      ...trusted,
      status: 'untrusted',
      reason: 'provider_not_yet_valid'
    };
  }
  if (validUntil && Number.isFinite(validUntil) && validUntil < nowMs) {
    return {
      ...trusted,
      status: 'untrusted',
      reason: 'provider_expired'
    };
  }
  const keyValidFrom = matched.selected_key?.valid_from ? Date.parse(matched.selected_key.valid_from) : null;
  const keyValidUntil = matched.selected_key?.valid_until ? Date.parse(matched.selected_key.valid_until) : null;
  if (keyValidFrom && Number.isFinite(keyValidFrom) && keyValidFrom > nowMs) {
    return {
      ...trusted,
      status: 'untrusted',
      reason: 'key_not_yet_valid'
    };
  }
  if (keyValidUntil && Number.isFinite(keyValidUntil) && keyValidUntil < nowMs) {
    return {
      ...trusted,
      status: 'untrusted',
      reason: 'key_expired'
    };
  }
  const x509Source = matched.selected_key?.public_key_source?.kind === 'x509_certificate_chain'
    ? matched.selected_key.public_key_source
    : matched.public_key_source?.kind === 'x509_certificate_chain'
      ? matched.public_key_source
      : null;
  if (x509Source) {
    const x509Validation = validateProviderX509Source(x509Source, now);
    if (x509Validation.status !== 'verified') {
      return {
        ...trusted,
        status: 'untrusted',
        reason: 'x509_certificate_chain_invalid',
        x509_failures: x509Validation.failures
      };
    }
  }
  return trusted;
}

function findAnchorProviderTrustRecord(receipt, bundle) {
  const signature = receipt?.signature ?? null;
  const providers = Array.isArray(bundle?.providers) ? bundle.providers : [];
  for (const provider of providers) {
    const algorithms = Array.isArray(provider.algorithms) ? provider.algorithms : [];
    const endpointMatches = provider.endpoint_origin === receipt.endpoint_origin;
    const endpointHashMatches = !provider.endpoint_hash ||
      provider.endpoint_hash === receipt.endpoint_hash ||
      provider.endpoint_hash === sha256Hex({ endpoint_origin: receipt.endpoint_origin });
    const signerMatches = provider.signer === signature?.signer;
    const algorithmMatches = algorithms.includes(signature?.algorithm);
    if (!endpointMatches || !endpointHashMatches || !signerMatches || !algorithmMatches) {
      continue;
    }
    const keys = normalizeProviderKeys(provider, {
      algorithm: signature?.algorithm ?? null,
      keyId: provider.key_id ?? null,
      publicKey: provider.public_key ?? null,
      publicKeyHash: provider.public_key_hash ?? null,
      status: provider.status ?? 'untrusted',
      validFrom: provider.valid_from ?? null,
      validUntil: provider.valid_until ?? null,
      updatedAt: provider.updated_at ?? null
    }).filter((key) => key.algorithm === signature?.algorithm);
    const selectedKey = selectActiveProviderKey(keys, signature?.key_id ?? null);
    if (signature?.key_id && !selectedKey) {
      continue;
    }
    return {
      ...provider,
      selected_key: selectedKey,
      public_key: selectedKey?.public_key ?? provider.public_key ?? null,
      public_key_hash: selectedKey?.public_key_hash ?? provider.public_key_hash ?? null
    };
  }
  return null;
}

function verifyDeterministicRemoteReceiptSignature(signature) {
  const expectedSignatureHash = sha256Hex({
    algorithm: signature.algorithm,
    payload_hash: signature.payload_hash,
    signer: signature.signer
  });
  return constantTimeStringEqual(signature.signature_hash, expectedSignatureHash);
}

function verifyRemoteReceiptSignature({ signature, payloadHash, provider }) {
  if (signature.algorithm === 'ed25519-remote-receipt') {
    if (!provider?.public_key) {
      return { status: 'failed', failures: ['signature.public_key_missing'] };
    }
    const signatureValue = signature.signature ?? signature.signature_value ?? signature.signature_hash;
    if (!signatureValue) {
      return { status: 'failed', failures: ['signature.value_missing'] };
    }
    try {
      const publicKey = createProviderPublicKey(provider.public_key);
      const ok = verifySignature(
        null,
        Buffer.from(payloadHash, 'utf8'),
        publicKey,
        Buffer.from(signatureValue, 'base64')
      );
      return ok
        ? { status: 'verified', failures: [] }
        : { status: 'failed', failures: ['signature.ed25519_invalid'] };
    } catch (error) {
      return { status: 'failed', failures: [`signature.ed25519_error:${error.message}`] };
    }
  }
  return { status: 'unsupported', failures: ['signature.unsupported_algorithm'] };
}

async function fetchRemoteJwksMaterial(jwksUrl, {
  keyId = null,
  pinHash = null,
  pinPolicyRef = null,
  maxAgeDays = 30,
  fetchedAt = new Date().toISOString()
} = {}) {
  const url = new URL(requireNonEmptyString(jwksUrl, 'JWKS URL'));
  const normalizedMaxAgeDays = normalizeJwksMaxAgeDays(maxAgeDays);
  if (!['https:', 'http:'].includes(url.protocol)) {
    throw new Error(`Unsupported JWKS URL protocol: ${url.protocol}`);
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let response;
  try {
    response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: controller.signal
    });
  } catch (error) {
    throw new Error(`Failed to fetch JWKS: ${error.message}`);
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch JWKS: HTTP ${response.status}`);
  }
  const body = await response.text();
  let jwks;
  try {
    jwks = JSON.parse(body);
  } catch (error) {
    throw new Error(`Invalid JWKS JSON: ${error.message}`);
  }
  if (!Array.isArray(jwks.keys) || jwks.keys.length === 0) {
    throw new Error('Invalid JWKS JSON: keys array is required');
  }
  const publicKey = normalizePublicKeyMaterial(JSON.stringify(jwks), { keyId });
  const actualHash = sha256Hex(publicKey);
  const normalizedPinHash = typeof pinHash === 'string' && pinHash.trim() !== '' ? pinHash.trim() : null;
  if (normalizedPinHash && normalizedPinHash !== actualHash) {
    throw new Error(`JWKS public key pin hash mismatch: expected ${normalizedPinHash} but got ${actualHash}`);
  }
  const selectedJwk = parsePublicKeyJson(publicKey);
  return {
    publicKey,
    source: {
      kind: 'remote_jwks',
      endpoint_origin: url.origin,
      endpoint_path: url.pathname,
      endpoint_hash: sha256Hex({
        protocol: url.protocol,
        host: url.host,
        pathname: url.pathname
      }),
      key_count: jwks.keys.length,
      selected_kid: selectedJwk?.kid ?? keyId ?? null,
      pin_hash: normalizedPinHash,
      pin_policy_ref: summarizeProviderJwksPinPolicyRefFromSource(pinPolicyRef),
      max_age_days: normalizedMaxAgeDays,
      fetched_at: fetchedAt,
      stale_after: jwksStaleAfter(fetchedAt, normalizedMaxAgeDays)
    }
  };
}

function normalizeJwksMaxAgeDays(value) {
  if (value == null || value === '') {
    return 30;
  }
  return parsePositiveInteger(value, 'JWKS max age days');
}

function jwksStaleAfter(fetchedAt, maxAgeDays) {
  const fetchedMs = Date.parse(fetchedAt);
  if (!Number.isFinite(fetchedMs)) {
    return null;
  }
  return new Date(fetchedMs + maxAgeDays * 24 * 60 * 60 * 1000).toISOString();
}

function jwksRefreshUrlFromSource(source) {
  if (source?.kind !== 'remote_jwks' || !source.endpoint_origin || !source.endpoint_path) {
    return null;
  }
  try {
    return new URL(source.endpoint_path, source.endpoint_origin).toString();
  } catch {
    return null;
  }
}

function isStaleRemoteJwksSource(source, now = new Date().toISOString()) {
  if (source?.kind !== 'remote_jwks' || !source.stale_after) {
    return false;
  }
  const staleAfterMs = Date.parse(source.stale_after);
  const nowMs = Date.parse(now);
  return Number.isFinite(staleAfterMs) && Number.isFinite(nowMs) && staleAfterMs < nowMs;
}

function constantTimeStringEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') {
    return false;
  }
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function createProviderPublicKey(publicKey) {
  const normalized = normalizePublicKeyMaterial(publicKey);
  const jwk = parsePublicKeyJson(normalized);
  if (jwk?.kty) {
    return createPublicKey({ key: jwk, format: 'jwk' });
  }
  return createPublicKey(normalized);
}

function buildX509CertificateTrustMaterial({
  certificateChain,
  trustedRootCertificate = null,
  trustedRootSha256 = null,
  certificateHost = null,
  verifiedAt = new Date().toISOString()
} = {}) {
  const chainPem = normalizeCertificateChain(certificateChain);
  const trustedRootPem = trustedRootCertificate ? normalizeCertificateChain(trustedRootCertificate)[0] : null;
  const effectiveChain = trustedRootPem && certificateFingerprintHex(new X509Certificate(chainPem.at(-1))) !== certificateFingerprintHex(new X509Certificate(trustedRootPem))
    ? [...chainPem, trustedRootPem]
    : chainPem;
  if (effectiveChain.length === 0) {
    throw new Error('X.509 certificate chain is required');
  }
  const certificates = effectiveChain.map((pem) => new X509Certificate(pem));
  const validation = validateX509CertificateChain({
    certificates,
    trustedRootSha256,
    certificateHost,
    now: new Date(verifiedAt)
  });
  if (validation.status !== 'verified') {
    throw new Error(`X.509 certificate chain verification failed: ${validation.failures.join(', ')}`);
  }
  const leaf = certificates[0];
  const root = certificates.at(-1);
  const publicKey = leaf.publicKey.export({ type: 'spki', format: 'pem' });
  const source = {
    kind: 'x509_certificate_chain',
    certificate_chain_hash: sha256Hex(effectiveChain),
    certificate_count: effectiveChain.length,
    certificate_host_hash: certificateHost ? sha256Hex(String(certificateHost).trim().toLowerCase()) : null,
    leaf_subject_hash: sha256Hex(leaf.subject),
    leaf_issuer_hash: sha256Hex(leaf.issuer),
    leaf_serial_number: leaf.serialNumber,
    leaf_fingerprint_sha256: certificateFingerprintHex(leaf),
    leaf_subject_alt_name_hash: leaf.subjectAltName ? sha256Hex(leaf.subjectAltName) : null,
    root_subject_hash: sha256Hex(root.subject),
    root_fingerprint_sha256: certificateFingerprintHex(root),
    trusted_root_fingerprint_sha256: validation.trusted_root_fingerprint_sha256,
    spki_public_key_hash: sha256Hex(publicKey),
    valid_from: x509DateToIso(leaf.validFrom),
    valid_until: x509DateToIso(leaf.validTo),
    verified_at: verifiedAt,
    verification: validation
  };
  return {
    publicKey,
    validFrom: source.valid_from,
    validUntil: source.valid_until,
    source
  };
}

function normalizeCertificateChain(input) {
  const raw = String(input ?? '').replace(/\\n/g, '\n').trim();
  const matches = raw.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
  return matches.map((cert) => cert.trim()).filter(Boolean);
}

function validateX509CertificateChain({
  certificates,
  trustedRootSha256 = null,
  certificateHost = null,
  now = new Date()
}) {
  const failures = [];
  if (!Array.isArray(certificates) || certificates.length === 0) {
    failures.push('x509.chain_missing');
  }
  const nowMs = now.getTime();
  for (let index = 0; index < certificates.length; index += 1) {
    const certificate = certificates[index];
    const validFrom = Date.parse(certificate.validFrom);
    const validTo = Date.parse(certificate.validTo);
    if (Number.isFinite(validFrom) && validFrom > nowMs) {
      failures.push(`x509.certificate_${index}_not_yet_valid`);
    }
    if (Number.isFinite(validTo) && validTo < nowMs) {
      failures.push(`x509.certificate_${index}_expired`);
    }
    const issuer = certificates[index + 1] ?? certificate;
    if (!certificate.checkIssued(issuer)) {
      failures.push(`x509.certificate_${index}_issuer_mismatch`);
    }
    try {
      if (!certificate.verify(issuer.publicKey)) {
        failures.push(`x509.certificate_${index}_signature_invalid`);
      }
    } catch (error) {
      failures.push(`x509.certificate_${index}_signature_error:${error.message}`);
    }
  }
  const leaf = certificates[0] ?? null;
  if (leaf && certificateHost) {
    const checkedHost = leaf.checkHost(String(certificateHost).trim());
    if (!checkedHost) {
      failures.push('x509.leaf_host_mismatch');
    }
  }
  const root = certificates.at(-1) ?? null;
  const rootFingerprint = root ? certificateFingerprintHex(root) : null;
  const expectedRootFingerprint = normalizeCertificateFingerprint(trustedRootSha256);
  if (expectedRootFingerprint && rootFingerprint !== expectedRootFingerprint) {
    failures.push('x509.trusted_root_fingerprint_mismatch');
  }
  return {
    status: failures.length === 0 ? 'verified' : 'failed',
    failure_count: failures.length,
    failures,
    trusted_root_fingerprint_sha256: expectedRootFingerprint ?? rootFingerprint,
    checked_at: now.toISOString()
  };
}

function validateProviderX509Source(source, now = new Date()) {
  if (!source || source.kind !== 'x509_certificate_chain') {
    return { status: 'not_applicable', failure_count: 0, failures: [] };
  }
  if (Array.isArray(source.certificate_chain) && source.certificate_chain.length > 0) {
    try {
      return validateX509CertificateChain({
        certificates: source.certificate_chain.map((pem) => new X509Certificate(pem)),
        trustedRootSha256: source.trusted_root_fingerprint_sha256 ?? source.root_fingerprint_sha256 ?? null,
        certificateHost: source.certificate_host ?? null,
        now
      });
    } catch (error) {
      return {
        status: 'failed',
        failure_count: 1,
        failures: [`x509.parse_error:${error.message}`],
        checked_at: now.toISOString()
      };
    }
  }
  const failures = [];
  if (source.verification?.status !== 'verified') {
    failures.push(...(source.verification?.failures ?? ['x509.verification_missing']));
  }
  const validFrom = source.valid_from ? Date.parse(source.valid_from) : null;
  const validUntil = source.valid_until ? Date.parse(source.valid_until) : null;
  const nowMs = now.getTime();
  if (validFrom && Number.isFinite(validFrom) && validFrom > nowMs) {
    failures.push('x509.leaf_not_yet_valid');
  }
  if (validUntil && Number.isFinite(validUntil) && validUntil < nowMs) {
    failures.push('x509.leaf_expired');
  }
  return {
    status: failures.length === 0 ? 'verified' : 'failed',
    failure_count: failures.length,
    failures,
    trusted_root_fingerprint_sha256: source.trusted_root_fingerprint_sha256 ?? source.root_fingerprint_sha256 ?? null,
    checked_at: now.toISOString()
  };
}

function certificateFingerprintHex(certificate) {
  return String(certificate.fingerprint256 ?? '').replace(/:/g, '').toLowerCase();
}

function normalizeCertificateFingerprint(value) {
  if (value == null || value === '') {
    return null;
  }
  const normalized = String(value).replace(/:/g, '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized)) {
    throw new Error('Trusted root certificate SHA-256 fingerprint must be 64 hex characters');
  }
  return normalized;
}

function x509DateToIso(value) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function normalizePublicKeyMaterial(publicKey, { keyId = null } = {}) {
  const material = String(publicKey).replace(/\\n/g, '\n').trim();
  const parsed = parsePublicKeyJson(material);
  if (!parsed) {
    return material;
  }
  if (Array.isArray(parsed.keys)) {
    const selected = keyId
      ? parsed.keys.find((key) => key?.kid === keyId) ?? null
      : parsed.keys[0] ?? null;
    if (!selected) {
      throw new Error(`JWK not found in JWKS for key id: ${keyId}`);
    }
    return canonicalJson(selected);
  }
  if (parsed.kty) {
    return canonicalJson(parsed);
  }
  return material;
}

function parsePublicKeyJson(publicKey) {
  if (typeof publicKey !== 'string') {
    return null;
  }
  const trimmed = publicKey.trim();
  if (!trimmed.startsWith('{')) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function normalizePublicKeySource(source) {
  if (!source || typeof source !== 'object') {
    return null;
  }
  return {
    kind: typeof source.kind === 'string' ? source.kind : null,
    endpoint_origin: typeof source.endpoint_origin === 'string' ? source.endpoint_origin : null,
    endpoint_path: typeof source.endpoint_path === 'string' ? source.endpoint_path : null,
    endpoint_hash: typeof source.endpoint_hash === 'string' ? source.endpoint_hash : null,
    key_count: Number.isInteger(source.key_count) ? source.key_count : null,
    selected_kid: typeof source.selected_kid === 'string' ? source.selected_kid : null,
    pin_hash: typeof source.pin_hash === 'string' ? source.pin_hash : null,
    pin_policy_ref: summarizeProviderJwksPinPolicyRefFromSource(source.pin_policy_ref ?? null),
    certificate_chain_hash: typeof source.certificate_chain_hash === 'string' ? source.certificate_chain_hash : null,
    certificate_count: Number.isInteger(source.certificate_count) ? source.certificate_count : null,
    certificate_host: typeof source.certificate_host === 'string' ? source.certificate_host : null,
    certificate_host_hash: typeof source.certificate_host_hash === 'string' ? source.certificate_host_hash : null,
    leaf_subject_hash: typeof source.leaf_subject_hash === 'string' ? source.leaf_subject_hash : null,
    leaf_issuer_hash: typeof source.leaf_issuer_hash === 'string' ? source.leaf_issuer_hash : null,
    leaf_serial_number: typeof source.leaf_serial_number === 'string' ? source.leaf_serial_number : null,
    leaf_fingerprint_sha256: typeof source.leaf_fingerprint_sha256 === 'string' ? source.leaf_fingerprint_sha256 : null,
    leaf_subject_alt_name_hash: typeof source.leaf_subject_alt_name_hash === 'string' ? source.leaf_subject_alt_name_hash : null,
    root_subject_hash: typeof source.root_subject_hash === 'string' ? source.root_subject_hash : null,
    root_fingerprint_sha256: typeof source.root_fingerprint_sha256 === 'string' ? source.root_fingerprint_sha256 : null,
    trusted_root_fingerprint_sha256: typeof source.trusted_root_fingerprint_sha256 === 'string' ? source.trusted_root_fingerprint_sha256 : null,
    spki_public_key_hash: typeof source.spki_public_key_hash === 'string' ? source.spki_public_key_hash : null,
    valid_from: typeof source.valid_from === 'string' ? source.valid_from : null,
    valid_until: typeof source.valid_until === 'string' ? source.valid_until : null,
    verified_at: typeof source.verified_at === 'string' ? source.verified_at : null,
    verification: summarizeX509Verification(source.verification ?? null),
    max_age_days: Number.isInteger(source.max_age_days) ? source.max_age_days : null,
    fetched_at: typeof source.fetched_at === 'string' ? source.fetched_at : null,
    stale_after: typeof source.stale_after === 'string' ? source.stale_after : null
  };
}

function collectPackagePolicyRegistryEvents(record, events) {
  const packageId = record.package_id ?? null;
  const version = record.version ?? null;
  const packageHash = record.package_hash ?? null;
  if (!packageId || !version) {
    return [];
  }
  return events
    .filter((event) => {
      if (!event.type?.startsWith('package.') || event.package_id !== packageId) {
        return false;
      }
      const eventVersion = event.resolved_version ?? event.version ?? null;
      if (eventVersion !== version) {
        return false;
      }
      return !event.package_hash || !packageHash || event.package_hash === packageHash;
    })
    .map((event) => ({
      seq: event.seq,
      type: event.type,
      event_hash: event.event_hash,
      package_id: event.package_id,
      requested_version: event.requested_version ?? null,
      resolved_version: event.resolved_version ?? event.version ?? null,
      package_hash: event.package_hash ?? null,
      instance_id: event.instance_id ?? null,
      timestamp: event.timestamp ?? null
    }));
}

function summarizePackagePolicyRegistryAnchorRef(latestAnchor, latestEvent) {
  if (!latestAnchor || !latestEvent?.seq) {
    return null;
  }
  const anchoredEventCount = latestAnchor.event_count ?? 0;
  return {
    anchor_id: latestAnchor.anchor_id ?? null,
    anchor_hash: latestAnchor.anchor_hash ?? null,
    provider: latestAnchor.provider ?? null,
    status: anchoredEventCount >= latestEvent.seq ? 'anchored' : 'lagging',
    anchored_event_count: anchoredEventCount,
    source_event_seq: latestEvent.seq,
    source_event_hash: latestEvent.event_hash ?? null,
    head_event_hash: latestAnchor.head_event_hash ?? null,
    anchored_at: latestAnchor.anchored_at ?? null,
    remote_receipt: latestAnchor.remote_receipt ?? null
  };
}

async function collectPackagePolicyAuditSnapshots(registryRoot, { events = [], latestAnchor = null } = {}) {
  const packagesRoot = join(registryRoot, 'packages');
  const packageIds = await listDirNames(packagesRoot);
  const snapshots = [];
  for (const packageId of packageIds) {
    const versionsDir = join(packagesRoot, packageId, 'versions');
    const versionFiles = (await listFileNames(versionsDir)).filter((name) => name.endsWith('.json'));
    for (const fileName of versionFiles) {
      const record = await readJsonFile(join(versionsDir, fileName), null);
      if (!record) {
        continue;
      }
      const policy = record.policy_bundle ?? { rules: [] };
      const registryEvents = collectPackagePolicyRegistryEvents(record, events);
      const latestRegistryEvent = registryEvents.at(-1) ?? null;
      snapshots.push({
        package_id: record.package_id ?? packageId,
        version: record.version ?? fileName.replace(/\.json$/, ''),
        package_hash: record.package_hash ?? null,
        status: record.status ?? 'unknown',
        signature_status: record.signature?.status ?? 'unsigned',
        rule_count: Array.isArray(policy.rules) ? policy.rules.length : 0,
        registry_record_path: join(versionsDir, fileName),
        registry_events: registryEvents,
        latest_registry_event_hash: latestRegistryEvent?.event_hash ?? null,
        registry_anchor_ref: summarizePackagePolicyRegistryAnchorRef(latestAnchor, latestRegistryEvent),
        dependency_graph_policy: policy.dependency_graph
          ? {
              max_depth: policy.dependency_graph.max_depth ?? null,
              denied_packages: policy.dependency_graph.denied_packages ?? []
            }
          : null
      });
    }
  }
  return snapshots.sort((a, b) => `${a.package_id}@${a.version}`.localeCompare(`${b.package_id}@${b.version}`));
}

async function collectInstanceAuditReport(harnessRoot) {
  const instanceIds = await listDirNames(join(harnessRoot, 'instances'));
  const instances = [];
  for (const instanceId of instanceIds) {
    const instance = await readJsonFile(join(harnessRoot, 'instances', instanceId, 'instance.lock.json'), null);
    if (!instance) {
      continue;
    }
    instances.push({
      instance_id: instance.instance_id ?? instanceId,
      instance_hash: instance.instance_hash ?? null,
      package_ref: instance.package_ref ?? null,
      registry_ref: instance.registry_ref
        ? {
            package_id: instance.registry_ref.package_id,
            resolved_version: instance.registry_ref.resolved_version,
            package_hash: instance.registry_ref.package_hash
          }
        : null,
      repo_count: instance.repo_set?.length ?? 0,
      target_paths: instance.target_paths ?? [],
      permission_count: instance.permissions?.length ?? 0,
      enforced_permission_count: (instance.permissions ?? []).filter((permission) => permission.enforceability === 'enforced').length,
      adapter_count: instance.adapter_bindings?.length ?? 0,
      secret_profile_id: instance.secret_profile?.profile_id ?? 'none',
      secret_required: Boolean(instance.secret_profile?.required),
      delivery_mode: instance.delivery_settings?.mode ?? 'manual',
      auto_advance: Boolean(instance.delivery_settings?.auto_advance)
    });
  }
  return instances.sort((a, b) => a.instance_id.localeCompare(b.instance_id));
}

async function collectLifecycleRecoveryAuditReport({ root, harnessRoot }) {
  const lifecycleRoot = join(harnessRoot, 'lifecycle');
  const lifecycleIds = (await listDirNames(lifecycleRoot)).filter((id) => id !== 'archive');
  const records = [];
  for (const lifecycleId of lifecycleIds) {
    const lifecycleDir = join(lifecycleRoot, lifecycleId);
    const lifecycle = await readJsonFile(join(lifecycleDir, 'lifecycle.json'), null);
    if (!lifecycle) {
      continue;
    }
    const runId = lifecycle.run?.run_id ?? null;
    const eventsPath = lifecycle.events_path ?? join(lifecycleDir, 'events.jsonl');
    const events = await readEventsOrEmpty(eventsPath);
    const validation = events.length > 0
      ? await validateEventChain(eventsPath)
      : { ok: true, failures: [] };
    const latestRecovery = await readJsonFile(join(lifecycleDir, 'recovery', 'latest.json'), null);
    const analysis = latestRecovery?.analysis ?? (runId
      ? await analyzeLifecycleRecoveryForRuntime({ root, runId })
      : null);
    const phases = analysis?.phases ?? [];
    records.push({
      lifecycle_id: lifecycle.lifecycle_id ?? lifecycleId,
      run_id: runId,
      status: analysis?.status ?? lifecycle.status ?? 'unknown',
      lifecycle_status: lifecycle.status ?? 'unknown',
      latest_recovery_status: latestRecovery?.status ?? null,
      latest_recovery_id: latestRecovery?.recovery_id ?? null,
      latest_recovery_mode: latestRecovery?.mode ?? null,
      phase_count: phases.length,
      phases: phases.map((phase) => ({
        phase_id: phase.phase_id,
        status: phase.status,
        current_stage: phase.current_stage ?? null,
        blocked_reason: phase.blocked_reason ?? null,
        pending_count: phase.pending_count ?? 0,
        running_count: phase.running_count ?? 0,
        failed_count: phase.failed_count ?? 0,
        stale_failure_count: phase.stale_failure_count ?? 0,
        failed_stale_count: phase.failed_stale_count ?? 0,
        latest_lease_status: phase.latest_lease_status ?? null,
        recovery_id: phase.recovery_id ?? null,
        failure_code: phase.failure_code ?? null,
        action_count: phase.action_count ?? 0
      })),
      recommended_actions: analysis?.recommended_actions ?? [],
      latest_actions: (latestRecovery?.actions ?? []).map((action) => ({
        action: action.action,
        status: action.status,
        executed: Boolean(action.executed),
        detail: action.detail ?? null
      })),
      event_log: {
        path: eventsPath,
        status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
        event_count: events.length,
        head_seq: events.at(-1)?.seq ?? null,
        head_event_hash: events.at(-1)?.event_hash ?? null,
        failure_count: validation.failures.length,
        failures: validation.failures
      }
    });
  }
  return {
    lifecycle_count: records.length,
    phase_count: records.reduce((sum, record) => sum + record.phase_count, 0),
    needs_recovery_count: records.filter((record) => record.status === 'needs_recovery').length,
    in_progress_count: records.filter((record) => record.status === 'in_progress').length,
    completed_count: records.filter((record) => record.status === 'completed').length,
    latest_recovery_count: records.filter((record) => record.latest_recovery_id).length,
    recommended_action_count: records.reduce((sum, record) => sum + (record.recommended_actions?.length ?? 0), 0),
    failed_phase_count: records.reduce((sum, record) => sum + record.phases.filter((phase) => ['failed', 'blocked'].includes(phase.status)).length, 0),
    waiting_phase_count: records.reduce((sum, record) => sum + record.phases.filter((phase) => ['pending', 'running', 'approval_required'].includes(phase.status)).length, 0),
    records: records.sort((a, b) => a.lifecycle_id.localeCompare(b.lifecycle_id))
  };
}

async function collectTaskSchedulerAuditReport(harnessRoot) {
  const schedulerDir = join(harnessRoot, 'scheduler', 'tasks');
  const eventsPath = join(schedulerDir, 'events.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const latest = await readJsonFile(join(schedulerDir, 'latest.json'), null);
  const latestDaemon = await readJsonFile(join(schedulerDir, 'daemon', 'latest.json'), null);
  const daemonLock = await readJsonFile(join(schedulerDir, 'daemon', 'lock.json'), null);
  const ticks = (await readJsonFilesInDir(schedulerDir))
    .filter((record) => record.scheduler_id && record.scheduler_id !== latest?.scheduler_id)
    .sort((a, b) => String(a.started_at ?? '').localeCompare(String(b.started_at ?? '')));
  return {
    latest: latest
      ? {
          scheduler_id: latest.scheduler_id,
          status: latest.status ?? 'unknown',
          actor: latest.actor ?? null,
          started_at: latest.started_at ?? null,
          completed_at: latest.completed_at ?? null,
          scanned_run_count: latest.scanned_run_count ?? 0,
          eligible_run_count: latest.eligible_run_count ?? 0,
          processed_run_count: latest.processed_run_count ?? 0,
          processed_job_count: latest.processed_job_count ?? 0,
          requeued_job_count: latest.requeued_job_count ?? 0,
          failed_stale_job_count: latest.failed_stale_job_count ?? 0,
          auto_enqueued_job_count: latest.auto_enqueued_job_count ?? 0,
          max_runs: latest.max_runs ?? null,
          max_jobs_per_run: latest.max_jobs_per_run ?? null
        }
      : null,
    daemon: latestDaemon
      ? {
          daemon_id: latestDaemon.daemon_id,
          status: latestDaemon.status ?? 'unknown',
          actor: latestDaemon.actor ?? null,
          started_at: latestDaemon.started_at ?? null,
          completed_at: latestDaemon.completed_at ?? null,
          failed_at: latestDaemon.failed_at ?? null,
          error: latestDaemon.error ?? null,
          tick_count: latestDaemon.tick_count ?? 0,
          interval_ms: latestDaemon.interval_ms ?? null,
          max_ticks: latestDaemon.max_ticks ?? null,
          max_runs: latestDaemon.max_runs ?? null,
          max_jobs_per_run: latestDaemon.max_jobs_per_run ?? null,
          config_source: latestDaemon.config_source ?? null
        }
      : null,
    daemon_lock: daemonLock
      ? {
          daemon_id: daemonLock.daemon_id ?? null,
          status: daemonLock.status ?? 'unknown',
          owner: daemonLock.owner ?? null,
          acquired_at: daemonLock.acquired_at ?? null,
          expires_at: daemonLock.expires_at ?? null,
          released_at: daemonLock.released_at ?? null
        }
      : null,
    tick_count: ticks.length + (latest ? 1 : 0),
    failed_stale_job_count: latest?.failed_stale_job_count ?? 0,
    auto_enqueued_job_count: latest?.auto_enqueued_job_count ?? 0,
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    }
  };
}

async function collectRunAuditReport({ root, runId }) {
  const runDir = runPath(root, runId);
  const eventsPath = join(runDir, 'events.jsonl');
  const events = await readEventsOrEmpty(eventsPath);
  const validation = events.length > 0
    ? await validateEventChain(eventsPath)
    : { ok: true, failures: [] };
  const run = await readJsonFile(join(runDir, 'run.json'), null);
  const state = await readJsonFile(join(runDir, 'state.json'), null);
  const packageLock = await readJsonFile(join(runDir, 'package.lock.json'), null);
  const instanceLock = await readJsonFile(join(runDir, 'instance.lock.json'), null);
  const evidence = await readEvidenceRecords(join(runDir, 'evidence'));
  const traces = await readJsonFilesInDir(join(runDir, 'traces'));
  const recoveryPlan = await readJsonFile(join(runDir, 'recovery', 'plan.json'), null);
  const recoveryExecutions = await readJsonFilesInDir(join(runDir, 'recovery', 'executions'));
  const taskQueue = await readJsonFilesInDir(join(runDir, 'executions', 'tasks', 'queue'));
  const taskLeases = await readJsonFilesInDir(join(runDir, 'executions', 'tasks', 'leases'));
  const approvals = await readJsonFilesInDir(join(runDir, 'approvals'));
  const contextPlan = await readJsonFile(join(runDir, 'context', 'plan.json'), null);
  const contextDrift = await readJsonFile(join(runDir, 'context', 'drift', 'latest.json'), null);
  const contextGovernance = await readJsonFilesInDir(join(runDir, 'context', 'governance'));
  const policyViolations = evidence.filter((record) => record.kind === 'policy_violation');
  const promotedContextIds = events
    .filter((event) => event.type === 'context.promoted')
    .map((event) => event.result?.context_id)
    .filter(Boolean);
  const governedContextIds = new Set(contextGovernance.map((record) => record.context_id).filter(Boolean));
  return {
    run_id: runId,
    request: run?.request ?? null,
    status: state?.status ?? 'unknown',
    current_stage: state?.current_stage ?? null,
    blocked_reason: state?.blocked_reason ?? null,
    package_ref: instanceLock?.package_ref ?? null,
    package_hash: run?.package_hash ?? packageLock?.package_hash ?? null,
    instance_hash: run?.instance_hash ?? instanceLock?.instance_hash ?? null,
    event_log: {
      path: eventsPath,
      status: events.length === 0 ? 'empty' : validation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      head_seq: events.at(-1)?.seq ?? null,
      head_event_hash: events.at(-1)?.event_hash ?? null,
      failure_count: validation.failures.length,
      failures: validation.failures
    },
    event_types: summarizeEventTypes(events),
    evidence: {
      count: evidence.length,
      valid_count: evidence.filter((record) => record.validation_status === 'valid').length,
      invalid_count: evidence.filter((record) => record.validation_status && record.validation_status !== 'valid').length,
      policy_violation_count: policyViolations.length,
      records: evidence.map(summarizeEvidenceAuditRecord)
    },
    traces: {
      count: traces.length,
      record_count: traces.reduce((sum, trace) => sum + (trace.records?.length ?? 0), 0),
      bundles: traces.map((trace) => ({
        trace_id: trace.trace_id,
        provider: trace.provider,
        label: trace.label ?? null,
        record_count: trace.records?.length ?? 0,
        raw_payload_stored: Boolean(trace.privacy?.raw_payload_stored)
      }))
    },
    recovery: {
      plan: recoveryPlan
        ? {
            recovery_id: recoveryPlan.recovery_id,
            failure_code: recoveryPlan.failure_code,
            failed_stage: recoveryPlan.failed_stage ?? null,
            required_approval: Boolean(recoveryPlan.required_approval),
            next_action_count: recoveryPlan.next_actions?.length ?? 0
          }
        : null,
      execution_count: recoveryExecutions.length,
      executions: recoveryExecutions.map((execution) => ({
        execution_id: execution.execution_id,
        status: execution.status,
        action_count: execution.actions?.length ?? 0,
        validation_status: execution.validation?.status ?? null
      }))
    },
    task_runtime: summarizeRunTaskRuntimeAudit({
      taskQueue,
      taskLeases,
      eventTypes: summarizeEventTypes(events)
    }),
    approvals: {
      count: approvals.length,
      pending_count: approvals.filter((approval) => approval.status === 'pending').length,
      approved_count: approvals.filter((approval) => approval.status === 'approved').length,
      rejected_count: approvals.filter((approval) => approval.status === 'rejected').length
    },
    context: {
      item_count: contextPlan?.items?.length ?? 0,
      drift_status: contextDrift?.status ?? null,
      drift_failure_count: contextDrift?.failures?.length ?? 0,
      drift_failures: contextDrift?.failures ?? [],
      promoted_count: promotedContextIds.length,
      governance_review_count: contextGovernance.length,
      governance_approved_count: contextGovernance.filter((record) => record.decision === 'approved').length,
      governance_rejected_count: contextGovernance.filter((record) => record.decision === 'rejected').length,
      unreviewed_promoted_contexts: [...new Set(promotedContextIds)].filter((id) => !governedContextIds.has(id)),
      governance: contextGovernance.map((record) => ({
        review_id: record.review_id,
        context_id: record.context_id,
        decision: record.decision,
        reviewer: record.reviewer,
        target_kind: record.target_kind,
        target_path: record.target_path ?? null,
        target_hash: record.target_hash ?? null,
        drift_status: record.drift_status ?? null,
        drift_failure_count: record.drift_failure_count ?? 0,
        reviewed_at: record.reviewed_at
      }))
    },
    policy_violations: policyViolations.map((record) => ({
      evidence_id: record.evidence_id,
      subject: record.subject,
      reason: record.payload?.reason ?? null,
      capability: record.payload?.boundary?.capability ?? null,
      adapter_id: record.payload?.boundary?.adapter_id ?? null,
      operation: record.payload?.boundary?.operation ?? null,
      target_path: record.payload?.boundary?.target_path ?? null,
      violations: record.payload?.boundary?.violations ?? []
    }))
  };
}

function summarizeRunTaskRuntimeAudit({ taskQueue, taskLeases, eventTypes }) {
  const queue = Array.isArray(taskQueue) ? taskQueue : [];
  const leases = (Array.isArray(taskLeases) ? taskLeases : []).filter((lease) => lease.lease_id && lease.lease_id !== 'latest');
  const failedStaleJobs = queue.filter((job) =>
    job.status === 'failed'
    && (job.last_error === 'stale_worker_heartbeat'
      || job.error === 'stale_worker_heartbeat'
      || job.error === 'stale_worker_heartbeat_retry_exhausted')
  );
  const blockedLeaseJobs = queue.filter((job) =>
    job.status === 'blocked' && job.reason === 'task_active_lease_exists'
  );
  const skippedCompletedJobs = queue.filter((job) =>
    job.status === 'skipped' && job.reason === 'task_already_completed'
  );
  const expiredLeases = leases.filter((lease) => lease.status === 'expired');
  const leaseConflictCount = Math.max(blockedLeaseJobs.length, eventTypes['task.worker.blocked'] ?? 0);
  const duplicateSkipCount = Math.max(skippedCompletedJobs.length, eventTypes['task.worker.skipped'] ?? 0);
  const expiredLeaseCount = Math.max(expiredLeases.length, eventTypes['task.lease_expired'] ?? 0);
  return {
    queue_count: queue.length,
    pending_count: queue.filter((job) => job.status === 'pending').length,
    running_count: queue.filter((job) => job.status === 'running').length,
    completed_count: queue.filter((job) => job.status === 'completed').length,
    failed_count: queue.filter((job) => job.status === 'failed').length,
    blocked_count: queue.filter((job) => job.status === 'blocked').length,
    skipped_count: queue.filter((job) => job.status === 'skipped').length,
    stale_failed_count: failedStaleJobs.length,
    lease_conflict_count: leaseConflictCount,
    duplicate_skip_count: duplicateSkipCount,
    lease_count: leases.length,
    active_lease_count: leases.filter((lease) => lease.status === 'active').length,
    released_lease_count: leases.filter((lease) => lease.status === 'released').length,
    expired_lease_count: expiredLeaseCount,
    auto_enqueued_count: eventTypes['task.scheduler.queued'] ?? 0,
    worker_failed_count: eventTypes['task.worker.failed'] ?? 0,
    failed_stale_job_ids: failedStaleJobs.map((job) => job.job_id).filter(Boolean).sort(),
    lease_conflict_job_ids: blockedLeaseJobs.map((job) => job.job_id).filter(Boolean).sort(),
    expired_lease_ids: expiredLeases.map((lease) => lease.lease_id).filter(Boolean).sort(),
    duplicate_skip_job_ids: skippedCompletedJobs.map((job) => job.job_id).filter(Boolean).sort()
  };
}

function summarizeEvidenceAuditRecord(record) {
  return {
    evidence_id: record.evidence_id,
    kind: record.kind,
    subject: record.subject,
    validation_status: record.validation_status,
    producer_event_id: record.producer_event_id ?? null,
    payload_hash: sha256Hex(record.payload ?? {})
  };
}

function summarizeEventTypes(events) {
  const counts = {};
  for (const event of events) {
    counts[event.type ?? 'unknown'] = (counts[event.type ?? 'unknown'] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function summarizeAuditFindings({
  registry,
  reportAnchors,
  providerKeyRefreshes,
  providerKeyRefreshRecoveries,
  providerKeyStatuses,
  providerJwksPinPolicies,
  providerX509Verifications,
  anchorReceiptVerifications,
  formalizedEvolutionGovernance,
  cloudConfigs,
  lifecycleRecoveries,
  taskScheduler,
  anchorProviderTrust,
  runs
}) {
  const findings = [];
  if (registry.event_log.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'registry.event_log',
      reason: 'registry_event_log_invalid',
      detail: registry.event_log.failures[0]?.message ?? 'Registry event log validation failed',
      refs: {
        event_log_path: registry.event_log.path ?? null,
        head_event_hash: registry.event_log.head_event_hash ?? null
      }
    });
  }
  if (registry.event_log.event_count > 0 && (registry.latest_anchor?.event_count ?? 0) < registry.event_log.event_count) {
    findings.push({
      severity: 'warning',
      subject: 'registry.audit_anchor',
      reason: 'registry_anchor_lag',
      detail: `anchored ${registry.latest_anchor?.event_count ?? 0} of ${registry.event_log.event_count} registry events`,
      refs: {
        anchor_id: registry.latest_anchor?.anchor_id ?? null,
        anchored_event_count: registry.latest_anchor?.event_count ?? 0,
        registry_event_count: registry.event_log.event_count
      }
    });
  }
  if (providerKeyRefreshes?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'anchor_provider_key_refresh.event_log',
      reason: 'anchor_provider_key_refresh_log_invalid',
      detail: providerKeyRefreshes.event_log.failures[0]?.message ?? 'Anchor provider key refresh log validation failed',
      refs: {
        event_log_path: providerKeyRefreshes.event_log.path ?? null,
        head_event_hash: providerKeyRefreshes.event_log.head_event_hash ?? null
      }
    });
  }
  for (const failure of providerKeyRefreshes?.failures ?? []) {
    findings.push({
      severity: failure.reason === 'jwks_pin_mismatch' || failure.reason === 'jwks_pin_policy_mismatch' ? 'critical' : failure.reason === 'jwks_missing_kid' ? 'error' : 'warning',
      subject: 'anchor_provider_key_refresh',
      reason: failure.reason,
      detail: failure.detail ?? failure.provider_id ?? 'JWKS refresh failed',
      refs: {
        provider_id: failure.provider_id ?? null,
        key_id: failure.key_id ?? null,
        event_hash: failure.event_hash ?? null,
        endpoint_origin: failure.public_key_source?.endpoint_origin ?? null,
        endpoint_hash: failure.public_key_source?.endpoint_hash ?? null,
        pin_hash: failure.public_key_source?.pin_hash ?? null,
        pin_policy_rule_id: failure.public_key_source?.pin_policy_ref?.rule_id ?? null,
        pin_policy_rule_hash: failure.public_key_source?.pin_policy_ref?.rule_hash ?? null
      }
    });
  }
  if (providerJwksPinPolicies?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'anchor_provider_jwks_pin_policy.event_log',
      reason: 'anchor_provider_jwks_pin_policy_log_invalid',
      detail: providerJwksPinPolicies.event_log.failures[0]?.message ?? 'Provider JWKS pin policy log validation failed',
      refs: {
        event_log_path: providerJwksPinPolicies.event_log.path ?? null,
        head_event_hash: providerJwksPinPolicies.event_log.head_event_hash ?? null
      }
    });
  }
  if (providerKeyRefreshRecoveries?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'anchor_provider_key_refresh_recovery.event_log',
      reason: 'anchor_provider_key_refresh_recovery_log_invalid',
      detail: providerKeyRefreshRecoveries.event_log.failures[0]?.message ?? 'Anchor provider key refresh recovery log validation failed',
      refs: {
        event_log_path: providerKeyRefreshRecoveries.event_log.path ?? null,
        head_event_hash: providerKeyRefreshRecoveries.event_log.head_event_hash ?? null
      }
    });
  }
  const latestRecoveryPlan = providerKeyRefreshRecoveries?.latest_plan ?? null;
  if (latestRecoveryPlan && (latestRecoveryPlan.manual_action_count ?? 0) > 0) {
    findings.push({
      severity: 'warning',
      subject: 'anchor_provider_key_refresh_recovery',
      reason: 'jwks_refresh_recovery_waiting_for_human',
      detail: `manual recovery actions required: ${latestRecoveryPlan.manual_action_count}`,
      refs: {
        plan_id: latestRecoveryPlan.plan_id ?? null,
        plan_path: latestRecoveryPlan.plan_path ?? null,
        action_count: latestRecoveryPlan.action_count ?? 0,
        manual_action_count: latestRecoveryPlan.manual_action_count ?? 0
      }
    });
  }
  if (providerKeyRefreshRecoveries?.execution_partial_count > 0) {
    findings.push({
      severity: 'error',
      subject: 'anchor_provider_key_refresh_recovery',
      reason: 'jwks_refresh_recovery_execution_partial',
      detail: 'At least one JWKS refresh recovery execution still has failed actions',
      refs: {
        latest_plan_id: latestRecoveryPlan?.plan_id ?? null,
        event_log_path: providerKeyRefreshRecoveries.event_log.path ?? null
      }
    });
  }
  if (providerKeyStatuses?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'anchor_provider_key_status.event_log',
      reason: 'anchor_provider_key_status_log_invalid',
      detail: providerKeyStatuses.event_log.failures[0]?.message ?? 'Anchor provider key status log validation failed',
      refs: {
        event_log_path: providerKeyStatuses.event_log.path ?? null,
        head_event_hash: providerKeyStatuses.event_log.head_event_hash ?? null
      }
    });
  }
  if (providerX509Verifications?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'anchor_provider_x509.event_log',
      reason: 'anchor_provider_x509_log_invalid',
      detail: providerX509Verifications.event_log.failures[0]?.message ?? 'Anchor provider X.509 verification log validation failed',
      refs: {
        event_log_path: providerX509Verifications.event_log.path ?? null,
        head_event_hash: providerX509Verifications.event_log.head_event_hash ?? null
      }
    });
  }
  if (anchorReceiptVerifications?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'anchor_receipt_verification.event_log',
      reason: 'anchor_receipt_verification_log_invalid',
      detail: anchorReceiptVerifications.event_log.failures[0]?.message ?? 'Anchor receipt online verification log validation failed',
      refs: {
        event_log_path: anchorReceiptVerifications.event_log.path ?? null,
        head_event_hash: anchorReceiptVerifications.event_log.head_event_hash ?? null
      }
    });
  }
  for (const record of formalizedEvolutionGovernance?.records ?? []) {
    if (record.malformed) {
      findings.push({
        severity: 'warning',
        subject: `formalized_evolution_${record.kind}`,
        reason: 'formalized_evolution_governance_metadata_incomplete',
        detail: `${record.kind} ${record.id} is missing ${record.missing_fields.join(', ')}`,
        refs: {
          kind: record.kind,
          id: record.id,
          target_path: record.target_path,
          target_hash: record.target_hash,
          missing_fields: record.missing_fields
        }
      });
    }
  }
  if (cloudConfigs?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'cloud_config.event_log',
      reason: 'cloud_config_event_log_invalid',
      detail: cloudConfigs.event_log.failures?.[0]?.message ?? 'Cloud config event log validation failed',
      refs: {
        event_log_path: cloudConfigs.event_log.path ?? null,
        latest_event_hash: cloudConfigs.event_log.latest_event_hash ?? null
      }
    });
  }
  for (const entry of cloudConfigs?.entries ?? []) {
    if (!entry.validation.ok) {
      findings.push({
        severity: 'error',
        subject: `cloud_config.${entry.config_type}`,
        reason: 'cloud_config_schema_invalid',
        detail: `${entry.title} failed schema validation`,
        refs: {
          config_type: entry.config_type,
          schema_file: entry.schema_file,
          draft_path: entry.draft_path,
          config_hash: entry.config_hash,
          failures: entry.validation.failures
        }
      });
    }
  }
  const defaultPolicySets = cloudConfigs?.default_policy_sets ?? null;
  if ((defaultPolicySets?.unresolved_count ?? 0) > 0) {
    findings.push({
      severity: 'error',
      subject: 'cloud_config.project_profile.default_policy_set_ids',
      reason: 'project_profile_default_policy_set_unresolved',
      detail: `ProjectProfile references unresolved default policy set(s): ${defaultPolicySets.unresolved_policy_set_ids.join(', ')}`,
      refs: {
        project_profile_config_hash: defaultPolicySets.project_profile_config_hash ?? null,
        requested_policy_set_ids: defaultPolicySets.requested_policy_set_ids,
        resolved_policy_set_ids: defaultPolicySets.resolved_policy_set_ids,
        unresolved_policy_set_ids: defaultPolicySets.unresolved_policy_set_ids,
        resolution_sources: defaultPolicySets.resolution_sources ?? []
      }
    });
  }
  for (const lifecycle of lifecycleRecoveries?.records ?? []) {
    if (lifecycle.event_log?.status === 'invalid') {
      findings.push({
        severity: 'critical',
        run_id: lifecycle.run_id ?? null,
        subject: 'lifecycle.recovery.event_log',
        reason: 'lifecycle_event_log_invalid',
        detail: lifecycle.event_log.failures?.[0]?.message ?? 'Lifecycle event log validation failed',
        refs: {
          lifecycle_id: lifecycle.lifecycle_id,
          event_log_path: lifecycle.event_log.path ?? null,
          head_event_hash: lifecycle.event_log.head_event_hash ?? null
        }
      });
    }
    if (lifecycle.status === 'needs_recovery') {
      findings.push({
        severity: 'error',
        run_id: lifecycle.run_id ?? null,
        subject: 'lifecycle.recovery',
        reason: 'lifecycle_recovery_needs_recovery',
        detail: `${lifecycle.lifecycle_id} has failed recovery phase(s)`,
        refs: {
          lifecycle_id: lifecycle.lifecycle_id,
          recovery_id: lifecycle.latest_recovery_id ?? null,
          phase_ids: lifecycle.phases.filter((phase) => ['failed', 'blocked'].includes(phase.status)).map((phase) => phase.phase_id),
          recommended_actions: lifecycle.recommended_actions ?? []
        }
      });
    }
    if (['manual_required', 'approval_required', 'partial'].includes(lifecycle.latest_recovery_status)) {
      findings.push({
        severity: lifecycle.latest_recovery_status === 'partial' ? 'error' : 'warning',
        run_id: lifecycle.run_id ?? null,
        subject: 'lifecycle.recovery.execution',
        reason: `lifecycle_recovery_${lifecycle.latest_recovery_status}`,
        detail: lifecycle.latest_recovery_id ?? lifecycle.lifecycle_id,
        refs: {
          lifecycle_id: lifecycle.lifecycle_id,
          recovery_id: lifecycle.latest_recovery_id ?? null,
          mode: lifecycle.latest_recovery_mode ?? null,
          action_statuses: lifecycle.latest_actions.map((action) => ({
            action: action.action,
            status: action.status
          }))
        }
      });
    }
  }
  if (taskScheduler?.event_log?.status === 'invalid') {
    findings.push({
      severity: 'critical',
      subject: 'task_scheduler.event_log',
      reason: 'task_scheduler_event_log_invalid',
      detail: taskScheduler.event_log.failures?.[0]?.message ?? 'Task scheduler event log validation failed',
      refs: {
        event_log_path: taskScheduler.event_log.path ?? null,
        head_event_hash: taskScheduler.event_log.head_event_hash ?? null
      }
    });
  }
  if (taskScheduler?.daemon?.status === 'failed') {
    findings.push({
      severity: 'error',
      subject: 'task_scheduler.daemon',
      reason: 'task_scheduler_daemon_failed',
      detail: taskScheduler.daemon.error ?? taskScheduler.daemon.daemon_id ?? 'Task scheduler daemon failed',
      refs: {
        daemon_id: taskScheduler.daemon.daemon_id ?? null,
        actor: taskScheduler.daemon.actor ?? null,
        failed_at: taskScheduler.daemon.failed_at ?? null,
        error: taskScheduler.daemon.error ?? null
      }
    });
  }
  for (const verification of anchorReceiptVerifications?.verifications ?? []) {
    if (verification.status !== 'verified') {
      findings.push({
        severity: 'error',
        subject: 'anchor_receipt_verification',
        reason: 'anchor_receipt_online_verification_failed',
        detail: `${verification.anchor_kind}/${verification.anchor_id} receipt online verification failed`,
        refs: {
          anchor_kind: verification.anchor_kind,
          anchor_id: verification.anchor_id,
          receipt_id: verification.receipt_id,
          event_hash: verification.event_hash,
          endpoint_origin: verification.endpoint?.endpoint_origin ?? null,
          endpoint_path: verification.endpoint?.endpoint_path ?? null,
          endpoint_hash: verification.endpoint?.endpoint_hash ?? null,
          failures: verification.failures ?? []
        }
      });
    }
  }
  for (const staleKey of collectStaleRemoteJwksKeys(anchorProviderTrust)) {
    findings.push({
      severity: 'warning',
      subject: 'anchor_provider_key',
      reason: 'jwks_cache_stale',
      detail: `${staleKey.provider_id}/${staleKey.key_id} stale after ${staleKey.stale_after}`,
      refs: {
        provider_id: staleKey.provider_id,
        key_id: staleKey.key_id,
        endpoint_origin: staleKey.endpoint_origin,
        endpoint_path: staleKey.endpoint_path,
        endpoint_hash: staleKey.endpoint_hash,
        fetched_at: staleKey.fetched_at,
        stale_after: staleKey.stale_after,
        max_age_days: staleKey.max_age_days
      }
    });
  }
  for (const invalidKey of collectInvalidProviderX509Keys(anchorProviderTrust)) {
    findings.push({
      severity: invalidKey.failures.some((failure) => failure.includes('expired') || failure.includes('not_yet_valid')) ? 'error' : 'critical',
      subject: 'anchor_provider_key',
      reason: 'x509_certificate_chain_invalid',
      detail: `${invalidKey.provider_id}/${invalidKey.key_id} X.509 certificate chain verification failed`,
      refs: {
        provider_id: invalidKey.provider_id,
        key_id: invalidKey.key_id,
        certificate_chain_hash: invalidKey.certificate_chain_hash,
        leaf_fingerprint_sha256: invalidKey.leaf_fingerprint_sha256,
        root_fingerprint_sha256: invalidKey.root_fingerprint_sha256,
        failures: invalidKey.failures
      }
    });
  }
  for (const anchor of registry.anchors ?? []) {
    if (anchor.verification?.status === 'failed') {
      findings.push({
        severity: 'error',
        subject: 'registry.audit_anchor',
        reason: 'registry_anchor_receipt_invalid',
        detail: anchor.verification.failures.join(', '),
        refs: {
          anchor_id: anchor.anchor_id,
          anchor_hash: anchor.anchor_hash,
          receipt_id: anchor.remote_receipt?.receipt_id ?? null,
          verification_failures: anchor.verification.failures
        }
      });
    } else if (anchor.verification?.status === 'unsupported') {
      findings.push({
        severity: 'warning',
        subject: 'registry.audit_anchor',
        reason: 'registry_anchor_signature_unsupported',
        detail: anchor.verification.failures.join(', '),
        refs: {
          anchor_id: anchor.anchor_id,
          anchor_hash: anchor.anchor_hash,
          receipt_id: anchor.remote_receipt?.receipt_id ?? null,
          verification_failures: anchor.verification.failures
        }
      });
    }
    if (anchor.remote_receipt?.provider_trust?.status === 'untrusted') {
      findings.push({
        severity: 'warning',
        subject: 'registry.audit_anchor',
        reason: 'registry_anchor_provider_untrusted',
        detail: anchor.remote_receipt.provider_trust.reason,
        refs: {
          anchor_id: anchor.anchor_id,
          anchor_hash: anchor.anchor_hash,
          receipt_id: anchor.remote_receipt?.receipt_id ?? null,
          endpoint_origin: anchor.remote_receipt.provider_trust.endpoint_origin,
          signer: anchor.remote_receipt.provider_trust.signer,
          algorithm: anchor.remote_receipt.provider_trust.algorithm
        }
      });
    }
  }
  for (const anchor of reportAnchors.anchors ?? []) {
    if (anchor.verification?.status === 'failed') {
      findings.push({
        severity: 'error',
        subject: 'governance.audit_report_anchor',
        reason: 'report_anchor_receipt_invalid',
        detail: anchor.verification.failures.join(', '),
        refs: {
          anchor_id: anchor.anchor_id,
          anchor_hash: anchor.anchor_hash,
          report_id: anchor.report_id,
          report_hash: anchor.report_hash,
          receipt_id: anchor.remote_receipt?.receipt_id ?? null,
          verification_failures: anchor.verification.failures
        }
      });
    } else if (anchor.verification?.status === 'unsupported') {
      findings.push({
        severity: 'warning',
        subject: 'governance.audit_report_anchor',
        reason: 'report_anchor_signature_unsupported',
        detail: anchor.verification.failures.join(', '),
        refs: {
          anchor_id: anchor.anchor_id,
          anchor_hash: anchor.anchor_hash,
          report_id: anchor.report_id,
          report_hash: anchor.report_hash,
          receipt_id: anchor.remote_receipt?.receipt_id ?? null,
          verification_failures: anchor.verification.failures
        }
      });
    }
    if (anchor.remote_receipt?.provider_trust?.status === 'untrusted') {
      findings.push({
        severity: 'warning',
        subject: 'governance.audit_report_anchor',
        reason: 'report_anchor_provider_untrusted',
        detail: anchor.remote_receipt.provider_trust.reason,
        refs: {
          anchor_id: anchor.anchor_id,
          anchor_hash: anchor.anchor_hash,
          report_id: anchor.report_id,
          report_hash: anchor.report_hash,
          receipt_id: anchor.remote_receipt?.receipt_id ?? null,
          endpoint_origin: anchor.remote_receipt.provider_trust.endpoint_origin,
          signer: anchor.remote_receipt.provider_trust.signer,
          algorithm: anchor.remote_receipt.provider_trust.algorithm
        }
      });
    }
  }
  for (const run of runs) {
    if (run.event_log.status === 'invalid') {
      findings.push({
        severity: 'critical',
        run_id: run.run_id,
        subject: 'run.event_log',
        reason: 'run_event_log_invalid',
        detail: run.event_log.failures[0]?.message ?? 'Run event log validation failed',
        refs: {
          event_log_path: run.event_log.path,
          head_event_hash: run.event_log.head_event_hash ?? null
        }
      });
    }
    if (run.status === 'blocked') {
      findings.push({
        severity: 'warning',
        run_id: run.run_id,
        subject: 'run.state',
        reason: 'run_blocked',
        detail: run.blocked_reason ?? 'Run is blocked',
        refs: {
          run_id: run.run_id
        }
      });
    }
    if ((run.task_runtime?.stale_failed_count ?? 0) > 0) {
      findings.push({
        severity: 'error',
        run_id: run.run_id,
        subject: 'task_scheduler.stale_worker',
        reason: 'task_scheduler_stale_job_failed',
        detail: `${run.task_runtime.stale_failed_count} task job(s) failed after stale worker heartbeat`,
        refs: {
          run_id: run.run_id,
          job_ids: run.task_runtime.failed_stale_job_ids ?? []
        }
      });
    }
    if ((run.task_runtime?.lease_conflict_count ?? 0) > 0) {
      findings.push({
        severity: 'warning',
        run_id: run.run_id,
        subject: 'task_worker.lease',
        reason: 'task_worker_lease_conflict',
        detail: `${run.task_runtime.lease_conflict_count} task lease conflict(s) detected`,
        refs: {
          run_id: run.run_id,
          job_ids: run.task_runtime.lease_conflict_job_ids ?? []
        }
      });
    }
    if ((run.task_runtime?.expired_lease_count ?? 0) > 0) {
      findings.push({
        severity: 'warning',
        run_id: run.run_id,
        subject: 'task_worker.lease',
        reason: 'task_lease_expired',
        detail: `${run.task_runtime.expired_lease_count} task lease(s) expired`,
        refs: {
          run_id: run.run_id,
          lease_ids: run.task_runtime.expired_lease_ids ?? []
        }
      });
    }
    if ((run.task_runtime?.duplicate_skip_count ?? 0) > 0) {
      findings.push({
        severity: 'warning',
        run_id: run.run_id,
        subject: 'task_worker.duplicate',
        reason: 'task_duplicate_completed_skipped',
        detail: `${run.task_runtime.duplicate_skip_count} completed task duplicate job(s) skipped`,
        refs: {
          run_id: run.run_id,
          job_ids: run.task_runtime.duplicate_skip_job_ids ?? []
        }
      });
    }
    for (const violation of run.policy_violations) {
      findings.push({
        severity: 'error',
        run_id: run.run_id,
        subject: 'policy_violation',
        reason: violation.reason ?? violation.violations[0]?.reason ?? 'policy_violation',
        detail: violation.target_path ?? violation.subject ?? violation.evidence_id,
        refs: {
          evidence_id: violation.evidence_id,
          target_path: violation.target_path ?? null,
          capability: violation.capability ?? null,
          adapter_id: violation.adapter_id ?? null,
          operation: violation.operation ?? null
        }
      });
    }
    if (run.context.drift_status === 'fail') {
      findings.push({
        severity: 'error',
        run_id: run.run_id,
        subject: 'context.drift',
        reason: 'context_drift_failed',
        detail: `${run.context.drift_failure_count} context drift failures`,
        refs: {
          context_ids: [...new Set((run.context.drift_failures ?? []).map((failure) => failure.context_id).filter(Boolean))],
          drift_failure_count: run.context.drift_failure_count
        }
      });
    }
    for (const contextId of run.context.unreviewed_promoted_contexts ?? []) {
      findings.push({
        severity: 'warning',
        run_id: run.run_id,
        subject: 'context.governance',
        reason: 'promoted_context_unreviewed',
        detail: contextId,
        refs: {
          context_id: contextId
        }
      });
    }
    for (const governance of run.context.governance ?? []) {
      if (governance.decision === 'rejected') {
        findings.push({
          severity: 'warning',
          run_id: run.run_id,
          subject: 'context.governance',
          reason: 'promoted_context_rejected',
          detail: governance.context_id,
          refs: {
            review_id: governance.review_id ?? null,
            context_id: governance.context_id,
            target_kind: governance.target_kind ?? null
          }
        });
      }
    }
    if (run.recovery.plan?.required_approval && run.approvals.approved_count === 0) {
      findings.push({
        severity: 'warning',
        run_id: run.run_id,
        subject: 'recovery.approval',
        reason: 'recovery_approval_pending',
        detail: run.recovery.plan.recovery_id,
        refs: {
          recovery_id: run.recovery.plan.recovery_id
        }
      });
    }
  }
  return findings;
}

function assignAuditFindingIds(findings) {
  return findings.map((finding, index) => ({
    finding_id: `gaf-${sha256Hex({ ...finding, index }).slice(0, 16)}`,
    ...finding
  }));
}

function collectStaleRemoteJwksKeys(bundle, now = new Date()) {
  const providers = Array.isArray(bundle?.providers) ? bundle.providers : [];
  const nowMs = now.getTime();
  const staleKeys = [];
  for (const provider of providers) {
    for (const key of provider.keys ?? []) {
      const source = key.public_key_source ?? null;
      if (source?.kind !== 'remote_jwks' || !source.stale_after) {
        continue;
      }
      const staleAfterMs = Date.parse(source.stale_after);
      if (!Number.isFinite(staleAfterMs) || staleAfterMs >= nowMs) {
        continue;
      }
      staleKeys.push({
        provider_id: provider.provider_id,
        key_id: key.key_id,
        endpoint_origin: source.endpoint_origin ?? null,
        endpoint_path: source.endpoint_path ?? null,
        endpoint_hash: source.endpoint_hash ?? null,
        fetched_at: source.fetched_at ?? null,
        stale_after: source.stale_after,
        max_age_days: source.max_age_days ?? null
      });
    }
  }
  return staleKeys;
}

function countProviderKeysWithPinPolicyRef(bundle) {
  const providers = Array.isArray(bundle?.providers) ? bundle.providers : [];
  let count = 0;
  for (const provider of providers) {
    for (const key of provider.keys ?? []) {
      if (key.public_key_source?.kind === 'remote_jwks' && key.public_key_source?.pin_policy_ref?.rule_hash) {
        count += 1;
      }
    }
  }
  return count;
}

function collectProviderX509Keys(bundle) {
  const providers = Array.isArray(bundle?.providers) ? bundle.providers : [];
  const keys = [];
  for (const provider of providers) {
    for (const key of provider.keys ?? []) {
      const source = key.public_key_source ?? null;
      if (source?.kind !== 'x509_certificate_chain') {
        continue;
      }
      keys.push({
        provider_id: provider.provider_id,
        key_id: key.key_id,
        certificate_chain_hash: source.certificate_chain_hash ?? null,
        leaf_fingerprint_sha256: source.leaf_fingerprint_sha256 ?? null,
        root_fingerprint_sha256: source.root_fingerprint_sha256 ?? null,
        source
      });
    }
  }
  return keys;
}

function collectInvalidProviderX509Keys(bundle, now = new Date()) {
  const invalid = [];
  for (const key of collectProviderX509Keys(bundle)) {
    const validation = validateProviderX509Source(key.source, now);
    if (validation?.status !== 'verified') {
      invalid.push({
        ...key,
        failures: validation?.failures ?? ['x509.verification_missing']
      });
    }
  }
  return invalid;
}

function assertGovernanceAuditReportHash(report) {
  if (!report?.report_hash) {
    throw new Error('Governance Audit Report is missing report_hash');
  }
  const body = governanceAuditReportHashBody(report);
  const expectedHash = sha256Hex(body);
  if (report.report_hash !== expectedHash) {
    throw new Error(`Governance Audit Report hash mismatch: ${report.report_id ?? 'unknown'}`);
  }
}

function governanceAuditReportHashBody(report) {
  const body = { ...report };
  delete body.report_id;
  delete body.report_hash;
  delete body.anchors;
  return body;
}

function normalizeReceiptAnchorKind(anchorKind) {
  const value = String(anchorKind ?? 'registry_audit_log').trim();
  if (['registry', 'registry_audit_log'].includes(value)) {
    return 'registry_audit_log';
  }
  if (['report', 'governance_audit_report'].includes(value)) {
    return 'governance_audit_report';
  }
  throw new Error(`Invalid receipt anchor kind: ${value}`);
}

async function readReceiptAnchorForVerification({ harnessRoot, anchorKind, anchorId }) {
  const anchorsDir = anchorKind === 'registry_audit_log'
    ? join(harnessRoot, 'registry', 'audit-anchors')
    : join(harnessRoot, 'reports', 'governance-audit', 'anchors');
  const requestedAnchorId = String(anchorId ?? 'latest').trim() || 'latest';
  const anchorPath = requestedAnchorId === 'latest'
    ? join(anchorsDir, 'latest.json')
    : join(anchorsDir, `${safeIdSegment(requestedAnchorId, 'anchor id')}.json`);
  const anchor = await readJsonFile(anchorPath, null);
  if (!anchor) {
    throw new Error(`Receipt anchor not found: ${requestedAnchorId}`);
  }
  if (requestedAnchorId === 'latest' && anchor.anchor_id) {
    const fullAnchor = await readJsonFile(join(anchorsDir, `${safeIdSegment(anchor.anchor_id, 'anchor id')}.json`), null);
    return fullAnchor ?? anchor;
  }
  return anchor;
}

function compareRemoteReceipts(expected, actual) {
  const failures = [];
  for (const field of ['receipt_id', 'anchor_id', 'anchor_hash', 'receipt_hash']) {
    if (expected?.[field] !== actual?.[field]) {
      failures.push(`receipt.online_${field}_mismatch`);
    }
  }
  const body = { ...actual };
  delete body.receipt_hash;
  delete body.signature;
  if (actual?.receipt_hash && actual.receipt_hash !== sha256Hex(body)) {
    failures.push('receipt.online_receipt_hash_mismatch');
  }
  return failures;
}

function verifyReceiptInclusionProof({ receipt, proof }) {
  const failures = [];
  if (!proof || typeof proof !== 'object') {
    failures.push('receipt.inclusion_proof_missing');
    return {
      status: 'failed',
      failures,
      summary: {
        status: 'failed',
        failure_count: failures.length,
        failures
      }
    };
  }
  const auditPath = Array.isArray(proof.audit_path) ? proof.audit_path : [];
  const treeSize = Number.isInteger(proof.tree_size) ? proof.tree_size : null;
  const leafIndex = Number.isInteger(proof.leaf_index) ? proof.leaf_index : Number.isInteger(proof.log_index) ? proof.log_index : null;
  const expectedLeafHash = sha256Hex({ receipt_hash: receipt?.receipt_hash ?? null });
  const leafHash = typeof proof.leaf_hash === 'string' ? proof.leaf_hash : expectedLeafHash;
  if (leafHash !== expectedLeafHash) {
    failures.push('receipt.inclusion_leaf_hash_mismatch');
  }
  if (!treeSize || treeSize < 1) {
    failures.push('receipt.inclusion_tree_size_invalid');
  }
  if (!Number.isInteger(leafIndex) || leafIndex < 0 || (treeSize && leafIndex >= treeSize)) {
    failures.push('receipt.inclusion_leaf_index_invalid');
  }
  let current = leafHash;
  for (const step of auditPath) {
    const position = step?.position;
    const siblingHash = step?.hash;
    if (!['left', 'right'].includes(position) || typeof siblingHash !== 'string') {
      failures.push('receipt.inclusion_audit_path_invalid');
      continue;
    }
    current = position === 'left'
      ? sha256Hex({ left: siblingHash, right: current })
      : sha256Hex({ left: current, right: siblingHash });
  }
  const rootHash = typeof proof.root_hash === 'string' ? proof.root_hash : null;
  if (!rootHash || current !== rootHash) {
    failures.push('receipt.inclusion_root_hash_mismatch');
  }
  const status = failures.length === 0 ? 'verified' : 'failed';
  const summary = {
    status,
    failure_count: failures.length,
    failures,
    tree_size: treeSize,
    leaf_index: leafIndex,
    leaf_hash: leafHash,
    root_hash: rootHash,
    proof_hash: sha256Hex({
      tree_size: treeSize,
      leaf_index: leafIndex,
      leaf_hash: leafHash,
      root_hash: rootHash,
      audit_path: auditPath
    })
  };
  return { status, failures, summary };
}

function summarizeReceiptVerificationEndpoint(endpoint) {
  const url = endpoint instanceof URL ? endpoint : new URL(String(endpoint));
  return {
    endpoint_origin: url.origin,
    endpoint_path: url.pathname,
    endpoint_hash: sha256Hex({
      protocol: url.protocol,
      host: url.host,
      pathname: url.pathname
    })
  };
}

async function publishAnchorToRemoteProvider({ providerUrl, anchorKind, anchor, actor }) {
  const endpoint = stringOrDefault(providerUrl, process.env.HARNESS_ANCHOR_PROVIDER_URL ?? null);
  if (!endpoint) {
    return null;
  }
  const parsedEndpoint = new URL(endpoint);
  const publishedAt = new Date().toISOString();
  const payload = {
    schema_version: 1,
    anchor_kind: anchorKind,
    actor,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    previous_anchor_hash: anchor.previous_anchor_hash ?? null,
    published_at: publishedAt,
    anchor
  };
  const response = await fetch(parsedEndpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const responseText = await response.text();
  let body = {};
  if (responseText.trim() !== '') {
    try {
      body = JSON.parse(responseText);
    } catch (error) {
      throw new Error(`Remote anchor provider returned non-JSON response: ${error.message}`);
    }
  }
  if (!response.ok) {
    throw new Error(`Remote anchor provider rejected ${anchor.anchor_id}: HTTP ${response.status}`);
  }
  if (body.anchor_hash && body.anchor_hash !== anchor.anchor_hash) {
    throw new Error(`Remote anchor provider receipt hash mismatch for ${anchor.anchor_id}`);
  }
  const responseHashBody = { ...body };
  delete responseHashBody.receipt_hash;
  delete responseHashBody.signature;
  const receiptBody = {
    schema_version: 1,
    provider_kind: 'remote_append_only_http',
    endpoint_origin: parsedEndpoint.origin,
    endpoint_hash: sha256Hex({
      protocol: parsedEndpoint.protocol,
      host: parsedEndpoint.host,
      pathname: parsedEndpoint.pathname
    }),
    http_status: response.status,
    receipt_id: body.receipt_id ?? body.id ?? `receipt-${sha256Hex({ anchor_hash: anchor.anchor_hash, published_at: publishedAt }).slice(0, 16)}`,
    log_index: body.log_index ?? body.index ?? null,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    committed_at: body.committed_at ?? body.timestamp ?? publishedAt,
    published_at: publishedAt,
    response_hash: sha256Hex(responseHashBody)
  };
  const receiptHash = body.receipt_hash ?? sha256Hex(receiptBody);
  return {
    ...receiptBody,
    receipt_hash: receiptHash,
    signature: body.signature && typeof body.signature === 'object'
      ? {
          status: body.signature.status ?? 'signed',
          algorithm: body.signature.algorithm ?? null,
          signer: body.signature.signer ?? null,
          key_id: body.signature.key_id ?? null,
          payload_hash: body.signature.payload_hash ?? receiptHash,
          signature_hash: body.signature.signature_hash ?? null,
          signature_value: body.signature.signature_value ?? body.signature.signature ?? null,
          signed_at: body.signature.signed_at ?? receiptBody.committed_at
        }
      : {
          status: 'signed',
          algorithm: 'sha256-remote-receipt',
          signer: 'remote-anchor-provider',
          payload_hash: receiptHash,
          signature_hash: sha256Hex({ algorithm: 'sha256-remote-receipt', payload_hash: receiptHash, signer: 'remote-anchor-provider' }),
          signed_at: receiptBody.committed_at
        }
  };
}

function summarizeRemoteAnchorReceipt(receipt) {
  if (!receipt) {
    return null;
  }
  return {
    provider_kind: receipt.provider_kind,
    endpoint_origin: receipt.endpoint_origin,
    endpoint_hash: receipt.endpoint_hash,
    receipt_id: receipt.receipt_id,
    receipt_hash: receipt.receipt_hash,
    log_index: receipt.log_index,
    committed_at: receipt.committed_at,
    signature: receipt.signature
      ? {
          status: receipt.signature.status,
          algorithm: receipt.signature.algorithm,
          signer: receipt.signature.signer ?? null,
          key_id: receipt.signature.key_id ?? null,
          signature_hash: receipt.signature.signature_hash ?? (receipt.signature.signature_value ? sha256Hex(receipt.signature.signature_value) : null)
        }
      : null
  };
}

function summarizeGovernanceReportAnchor(anchor) {
  return {
    schema_version: 1,
    anchor_id: anchor.anchor_id,
    anchor_hash: anchor.anchor_hash,
    provider: anchor.provider,
    subject: anchor.subject,
    report_id: anchor.report_id,
    report_hash: anchor.report_hash,
    report_status: anchor.report_status,
    finding_count: anchor.finding_count,
    remote_receipt: summarizeRemoteAnchorReceipt(anchor.remote_receipt),
    previous_anchor_hash: anchor.previous_anchor_hash,
    anchored_at: anchor.anchored_at
  };
}

function summarizeAuditReportCoverage({
  registry,
  reportAnchors = { anchor_count: 0, verified_receipt_count: 0, failed_receipt_count: 0, unsupported_receipt_count: 0, cryptographic_receipt_count: 0 },
  providerKeyRefreshes = { refresh_count: 0, refreshed_count: 0, failed_count: 0 },
  providerKeyRefreshRecoveries = { recovery_count: 0, planned_count: 0, executed_count: 0, waiting_for_human_count: 0, execution_partial_count: 0 },
  providerKeyStatuses = { status_change_count: 0 },
  providerJwksPinPolicies = { rule_count: 0, active_rule_count: 0, disabled_rule_count: 0, event_log: { event_count: 0 } },
  providerX509Verifications = { verification_count: 0, verified_count: 0, failed_count: 0, event_log: { event_count: 0 } },
  anchorReceiptVerifications = { verification_count: 0, verified_count: 0, failed_count: 0, inclusion_verified_count: 0, inclusion_failed_count: 0, event_log: { event_count: 0 } },
  formalizedEvolutionGovernance = { rule_count: 0, policy_count: 0, template_count: 0, active_rule_count: 0, active_policy_count: 0, active_template_count: 0, record_count: 0, policy_rule_count: 0, malformed_count: 0 },
  cloudConfigs = { config_count: 0, valid_count: 0, invalid_count: 0, draft_count: 0, default_count: 0, event_log: { event_count: 0 } },
  lifecycleRecoveries = { lifecycle_count: 0, phase_count: 0, needs_recovery_count: 0, in_progress_count: 0, completed_count: 0, latest_recovery_count: 0, recommended_action_count: 0, failed_phase_count: 0, waiting_phase_count: 0 },
  taskScheduler = { tick_count: 0, failed_stale_job_count: 0, auto_enqueued_job_count: 0, event_log: { event_count: 0 } },
  anchorProviderTrust = defaultAnchorProviderTrustBundle(),
  instances,
  runs,
  findings
}) {
  const severityCounts = {
    critical: findings.filter((finding) => finding.severity === 'critical').length,
    error: findings.filter((finding) => finding.severity === 'error').length,
    warning: findings.filter((finding) => finding.severity === 'warning').length
  };
  return {
    status: severityCounts.critical > 0 || severityCounts.error > 0 ? 'fail' : severityCounts.warning > 0 ? 'warn' : 'pass',
    registry_event_count: registry.event_log.event_count,
    anchored_event_count: registry.latest_anchor?.event_count ?? 0,
    registry_anchor_count: registry.anchor_count,
    registry_anchor_receipt_verified_count: registry.verified_receipt_count ?? 0,
    registry_anchor_receipt_failed_count: registry.failed_receipt_count ?? 0,
    registry_anchor_receipt_unsupported_count: registry.unsupported_receipt_count ?? 0,
    registry_anchor_receipt_cryptographic_count: registry.cryptographic_receipt_count ?? 0,
    registry_anchor_receipt_trusted_count: registry.trusted_receipt_count ?? 0,
    registry_anchor_receipt_untrusted_count: registry.untrusted_receipt_count ?? 0,
    report_anchor_count: reportAnchors.anchor_count ?? 0,
    report_anchor_receipt_verified_count: reportAnchors.verified_receipt_count ?? 0,
    report_anchor_receipt_failed_count: reportAnchors.failed_receipt_count ?? 0,
    report_anchor_receipt_unsupported_count: reportAnchors.unsupported_receipt_count ?? 0,
    report_anchor_receipt_cryptographic_count: reportAnchors.cryptographic_receipt_count ?? 0,
    report_anchor_receipt_trusted_count: reportAnchors.trusted_receipt_count ?? 0,
    report_anchor_receipt_untrusted_count: reportAnchors.untrusted_receipt_count ?? 0,
    anchor_receipt_online_verification_count: anchorReceiptVerifications.verification_count ?? 0,
    anchor_receipt_online_verified_count: anchorReceiptVerifications.verified_count ?? 0,
    anchor_receipt_online_failed_count: anchorReceiptVerifications.failed_count ?? 0,
    anchor_receipt_inclusion_verified_count: anchorReceiptVerifications.inclusion_verified_count ?? 0,
    anchor_receipt_inclusion_failed_count: anchorReceiptVerifications.inclusion_failed_count ?? 0,
    anchor_provider_key_refresh_count: providerKeyRefreshes.refresh_count ?? 0,
    anchor_provider_key_refresh_success_count: providerKeyRefreshes.refreshed_count ?? 0,
    anchor_provider_key_refresh_failed_count: providerKeyRefreshes.failed_count ?? 0,
    anchor_provider_key_refresh_recovery_count: providerKeyRefreshRecoveries.recovery_count ?? 0,
    anchor_provider_key_refresh_recovery_planned_count: providerKeyRefreshRecoveries.planned_count ?? 0,
    anchor_provider_key_refresh_recovery_executed_count: providerKeyRefreshRecoveries.executed_count ?? 0,
    anchor_provider_key_refresh_recovery_waiting_count: providerKeyRefreshRecoveries.waiting_for_human_count ?? 0,
    anchor_provider_key_refresh_recovery_partial_count: providerKeyRefreshRecoveries.execution_partial_count ?? 0,
    anchor_provider_key_status_change_count: providerKeyStatuses.status_change_count ?? 0,
    anchor_provider_key_status_revoked_count: providerKeyStatuses.revoked_count ?? 0,
    anchor_provider_key_status_suspended_count: providerKeyStatuses.suspended_count ?? 0,
    anchor_provider_key_status_untrusted_count: providerKeyStatuses.untrusted_count ?? 0,
    anchor_provider_key_status_disabled_count: providerKeyStatuses.disabled_count ?? 0,
    anchor_provider_key_status_trusted_count: providerKeyStatuses.trusted_count ?? 0,
    anchor_provider_jwks_pin_policy_rule_count: providerJwksPinPolicies.rule_count ?? 0,
    anchor_provider_jwks_pin_policy_active_rule_count: providerJwksPinPolicies.active_rule_count ?? 0,
    anchor_provider_jwks_pin_policy_disabled_rule_count: providerJwksPinPolicies.disabled_rule_count ?? 0,
    anchor_provider_jwks_pin_policy_change_count: providerJwksPinPolicies.event_log?.event_count ?? 0,
    anchor_provider_jwks_pin_policy_protected_key_count: countProviderKeysWithPinPolicyRef(anchorProviderTrust),
    anchor_provider_remote_jwks_stale_key_count: collectStaleRemoteJwksKeys(anchorProviderTrust).length,
    anchor_provider_x509_key_count: collectProviderX509Keys(anchorProviderTrust).length,
    anchor_provider_x509_verified_key_count: collectProviderX509Keys(anchorProviderTrust).filter((key) => key.source?.verification?.status === 'verified').length,
    anchor_provider_x509_failed_key_count: collectInvalidProviderX509Keys(anchorProviderTrust).length,
    anchor_provider_x509_verification_count: providerX509Verifications.verification_count ?? 0,
    anchor_provider_x509_verification_event_count: providerX509Verifications.event_log?.event_count ?? 0,
    anchor_provider_x509_verification_failed_count: providerX509Verifications.failed_count ?? 0,
    formalized_evolution_governance_count: formalizedEvolutionGovernance.record_count ?? 0,
    formalized_evolution_rule_count: formalizedEvolutionGovernance.rule_count ?? 0,
    formalized_evolution_policy_count: formalizedEvolutionGovernance.policy_count ?? 0,
    formalized_evolution_template_count: formalizedEvolutionGovernance.template_count ?? 0,
    formalized_evolution_active_rule_count: formalizedEvolutionGovernance.active_rule_count ?? 0,
    formalized_evolution_active_policy_count: formalizedEvolutionGovernance.active_policy_count ?? 0,
    formalized_evolution_active_template_count: formalizedEvolutionGovernance.active_template_count ?? 0,
    formalized_evolution_policy_rule_count: formalizedEvolutionGovernance.policy_rule_count ?? 0,
    formalized_evolution_malformed_count: formalizedEvolutionGovernance.malformed_count ?? 0,
    cloud_config_count: cloudConfigs.config_count ?? 0,
    cloud_config_valid_count: cloudConfigs.valid_count ?? 0,
    cloud_config_invalid_count: cloudConfigs.invalid_count ?? 0,
    cloud_config_draft_count: cloudConfigs.draft_count ?? 0,
    cloud_config_default_count: cloudConfigs.default_count ?? 0,
    cloud_config_event_count: cloudConfigs.event_log?.event_count ?? 0,
    project_profile_default_policy_set_count: cloudConfigs.default_policy_sets?.requested_count ?? 0,
    project_profile_default_policy_set_resolved_count: cloudConfigs.default_policy_sets?.resolved_count ?? 0,
    project_profile_default_policy_set_unresolved_count: cloudConfigs.default_policy_sets?.unresolved_count ?? 0,
    lifecycle_recovery_count: lifecycleRecoveries.lifecycle_count ?? 0,
    lifecycle_recovery_phase_count: lifecycleRecoveries.phase_count ?? 0,
    lifecycle_recovery_needs_recovery_count: lifecycleRecoveries.needs_recovery_count ?? 0,
    lifecycle_recovery_in_progress_count: lifecycleRecoveries.in_progress_count ?? 0,
    lifecycle_recovery_completed_count: lifecycleRecoveries.completed_count ?? 0,
    lifecycle_recovery_latest_execution_count: lifecycleRecoveries.latest_recovery_count ?? 0,
    lifecycle_recovery_recommended_action_count: lifecycleRecoveries.recommended_action_count ?? 0,
    lifecycle_recovery_failed_phase_count: lifecycleRecoveries.failed_phase_count ?? 0,
    lifecycle_recovery_waiting_phase_count: lifecycleRecoveries.waiting_phase_count ?? 0,
    task_scheduler_tick_count: taskScheduler.tick_count ?? 0,
    task_scheduler_event_count: taskScheduler.event_log?.event_count ?? 0,
    task_scheduler_latest_failed_stale_job_count: taskScheduler.failed_stale_job_count ?? 0,
    task_scheduler_latest_auto_enqueued_job_count: taskScheduler.auto_enqueued_job_count ?? 0,
    task_scheduler_daemon_status: taskScheduler.daemon?.status ?? null,
    task_scheduler_daemon_failed_count: taskScheduler.daemon?.status === 'failed' ? 1 : 0,
    package_policy_count: registry.package_policy_snapshots.length,
    instance_count: instances.length,
    run_count: runs.length,
    run_event_count: runs.reduce((sum, run) => sum + run.event_log.event_count, 0),
    evidence_count: runs.reduce((sum, run) => sum + run.evidence.count, 0),
    trace_count: runs.reduce((sum, run) => sum + run.traces.count, 0),
    trace_record_count: runs.reduce((sum, run) => sum + run.traces.record_count, 0),
    recovery_plan_count: runs.filter((run) => run.recovery.plan).length,
    context_drift_failure_count: runs.reduce((sum, run) => sum + run.context.drift_failure_count, 0),
    context_governance_review_count: runs.reduce((sum, run) => sum + run.context.governance_review_count, 0),
    context_governance_approved_count: runs.reduce((sum, run) => sum + run.context.governance_approved_count, 0),
    context_governance_rejected_count: runs.reduce((sum, run) => sum + run.context.governance_rejected_count, 0),
    unreviewed_promoted_context_count: runs.reduce((sum, run) => sum + (run.context.unreviewed_promoted_contexts?.length ?? 0), 0),
    policy_violation_count: runs.reduce((sum, run) => sum + run.policy_violations.length, 0),
    task_queue_job_count: runs.reduce((sum, run) => sum + (run.task_runtime?.queue_count ?? 0), 0),
    task_queue_failed_count: runs.reduce((sum, run) => sum + (run.task_runtime?.failed_count ?? 0), 0),
    task_scheduler_stale_failed_job_count: runs.reduce((sum, run) => sum + (run.task_runtime?.stale_failed_count ?? 0), 0),
    task_lease_count: runs.reduce((sum, run) => sum + (run.task_runtime?.lease_count ?? 0), 0),
    task_lease_active_count: runs.reduce((sum, run) => sum + (run.task_runtime?.active_lease_count ?? 0), 0),
    task_lease_expired_count: runs.reduce((sum, run) => sum + (run.task_runtime?.expired_lease_count ?? 0), 0),
    task_lease_conflict_count: runs.reduce((sum, run) => sum + (run.task_runtime?.lease_conflict_count ?? 0), 0),
    task_duplicate_skip_count: runs.reduce((sum, run) => sum + (run.task_runtime?.duplicate_skip_count ?? 0), 0),
    finding_count: findings.length,
    severity_counts: severityCounts
  };
}

async function readEventsOrEmpty(eventsPath) {
  try {
    return await readEvents(eventsPath);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function readJsonFilesInDir(path) {
  const files = (await listFileNames(path)).filter((name) => name.endsWith('.json'));
  const records = [];
  for (const fileName of files) {
    const record = await readJsonFile(join(path, fileName), null);
    if (record) {
      records.push(record);
    }
  }
  return records;
}

async function listDirNames(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function listFileNames(path) {
  try {
    return (await readdir(path, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function countJsonFiles(path, { exclude = [] } = {}) {
  const excluded = new Set(exclude);
  return (await listFileNames(path)).filter((name) => name.endsWith('.json') && !excluded.has(name)).length;
}

async function writeTextFile(path, text) {
  const { writeFile } = await import('node:fs/promises');
  const { ensureParentDir } = await import('../core/fs.mjs');
  await ensureParentDir(path);
  await writeFile(path, text, 'utf8');
}

async function writeTextFileIfMissing(path, text) {
  if (await fileExists(path)) {
    return;
  }
  await writeTextFile(path, text);
}

async function writeJsonFileIfMissing(path, value) {
  if (await fileExists(path)) {
    return;
  }
  await writeJsonFile(path, value);
}

async function fileExists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}
