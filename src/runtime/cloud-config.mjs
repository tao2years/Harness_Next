import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir, readJsonFile, writeJsonFile } from '../core/fs.mjs';
import { sha256Hex } from '../core/hash.mjs';
import { appendEvent, readEvents, validateEventChain } from './events.mjs';

const SOURCE_ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const SCHEMA_ROOT = join(SOURCE_ROOT, 'schemas', 'cloud-config');

export const CLOUD_CONFIG_TYPES = {
  project_profile: {
    title: 'ProjectProfile',
    schema_file: 'project-profile.schema.json',
    draft_file: 'project-profile.json'
  },
  harness_spec: {
    title: 'HarnessSpec',
    schema_file: 'harness-spec.schema.json',
    draft_file: 'harness-spec.json'
  },
  instance_config: {
    title: 'InstanceConfig',
    schema_file: 'instance-config.schema.json',
    draft_file: 'instance-config.json'
  },
  run_request: {
    title: 'RunRequest',
    schema_file: 'run-request.schema.json',
    draft_file: 'run-request.json'
  }
};

export async function buildCloudConfigCenter({ root }) {
  const entries = [];
  for (const [configType, definition] of Object.entries(CLOUD_CONFIG_TYPES)) {
    const schema = await readCloudConfigSchema(configType);
    const defaultConfig = await resolvedDefaultCloudConfig(configType, { root });
    const draft = await readJsonFile(cloudConfigDraftPath(root, configType), null);
    const config = draft?.config ?? defaultConfig;
    const validation = validateCloudConfig(configType, config, schema);
    entries.push({
      config_type: configType,
      title: definition.title,
      schema_file: definition.schema_file,
      draft_path: cloudConfigDraftPath(root, configType),
      draft_saved_at: draft?.saved_at ?? null,
      draft_actor: draft?.actor ?? null,
      config_hash: draft?.config_hash ?? sha256Hex(config),
      validation,
      config,
      schema
    });
  }
  const eventsPath = cloudConfigEventsPath(root);
  const events = await readEvents(eventsPath);
  const eventValidation = events.length > 0 ? await validateEventChain(eventsPath) : { ok: true, failures: [] };
  return {
    schema_version: 1,
    storage_root: cloudConfigRoot(root),
    schema_root: SCHEMA_ROOT,
    entries,
    event_log: {
      path: eventsPath,
      status: eventValidation.ok ? 'valid' : 'invalid',
      event_count: events.length,
      latest_event_hash: events.at(-1)?.event_hash ?? null,
      failures: eventValidation.failures
    }
  };
}

export async function saveCloudConfigDraft({ root, configType, config, actor = 'workbench' }) {
  assertCloudConfigType(configType);
  const schema = await readCloudConfigSchema(configType);
  const validation = validateCloudConfig(configType, config, schema);
  if (!validation.ok) {
    throw new Error(`Cloud config validation failed: ${validation.failures.join('; ')}`);
  }
  await ensureDir(cloudConfigRoot(root));
  const configHash = sha256Hex(config);
  const savedAt = new Date().toISOString();
  const record = {
    schema_version: 1,
    config_type: configType,
    title: CLOUD_CONFIG_TYPES[configType].title,
    schema_file: CLOUD_CONFIG_TYPES[configType].schema_file,
    config_hash: configHash,
    saved_at: savedAt,
    actor,
    config
  };
  const draftPath = cloudConfigDraftPath(root, configType);
  await writeJsonFile(draftPath, record);
  const event = await appendEvent(cloudConfigEventsPath(root), {
    type: 'cloud_config.draft.saved',
    actor: { actor_id: actor, actor_type: 'user' },
    config_type: configType,
    config_hash: configHash,
    result: {
      status: 'saved',
      draft_path: draftPath
    }
  });
  return {
    status: 'saved',
    config_type: configType,
    config_hash: configHash,
    draft_path: draftPath,
    event_hash: event.event_hash,
    validation
  };
}

export async function loadCloudConfig({ root, configType }) {
  assertCloudConfigType(configType);
  const schema = await readCloudConfigSchema(configType);
  const draft = await readJsonFile(cloudConfigDraftPath(root, configType), null);
  const config = draft?.config ?? await resolvedDefaultCloudConfig(configType, { root });
  const validation = validateCloudConfig(configType, config, schema);
  if (!validation.ok) {
    throw new Error(`Cloud config validation failed: ${validation.failures.join('; ')}`);
  }
  return {
    config_type: configType,
    config_hash: draft?.config_hash ?? sha256Hex(config),
    draft_path: draft ? cloudConfigDraftPath(root, configType) : null,
    source: draft ? 'draft' : 'default',
    config,
    validation
  };
}

export async function readCloudConfigSchema(configType) {
  assertCloudConfigType(configType);
  const schemaPath = join(SCHEMA_ROOT, CLOUD_CONFIG_TYPES[configType].schema_file);
  return JSON.parse(await readFile(schemaPath, 'utf8'));
}

export function validateCloudConfig(configType, config, schema = null) {
  assertCloudConfigType(configType);
  const effectiveSchema = schema ?? null;
  if (!effectiveSchema) {
    throw new Error('Cloud config schema is required');
  }
  const failures = validateSchema(effectiveSchema, config, CLOUD_CONFIG_TYPES[configType].title, effectiveSchema);
  return {
    ok: failures.length === 0,
    failures
  };
}

export function defaultCloudConfig(configType, { root = '.' } = {}) {
  return defaultCloudConfigFromProfile(configType, {
    root,
    projectProfile: defaultProjectProfile(root),
    harnessSpec: null
  });
}

async function resolvedDefaultCloudConfig(configType, { root = '.' } = {}) {
  assertCloudConfigType(configType);
  const projectProfile = await resolveEffectiveProjectProfile(root);
  const harnessSpec = await resolveEffectiveHarnessSpec(root, projectProfile);
  return defaultCloudConfigFromProfile(configType, { root, projectProfile, harnessSpec });
}

async function resolveEffectiveProjectProfile(root) {
  const fallback = defaultProjectProfile(root);
  const draft = await readJsonFile(cloudConfigDraftPath(root, 'project_profile'), null);
  if (!draft?.config) {
    return fallback;
  }
  const schema = await readCloudConfigSchema('project_profile');
  const validation = validateCloudConfig('project_profile', draft.config, schema);
  return validation.ok ? draft.config : fallback;
}

async function resolveEffectiveHarnessSpec(root, projectProfile) {
  const fallback = defaultCloudConfigFromProfile('harness_spec', {
    root,
    projectProfile,
    harnessSpec: null
  });
  const draft = await readJsonFile(cloudConfigDraftPath(root, 'harness_spec'), null);
  if (!draft?.config) {
    return fallback;
  }
  const schema = await readCloudConfigSchema('harness_spec');
  const validation = validateCloudConfig('harness_spec', draft.config, schema);
  return validation.ok ? draft.config : fallback;
}

function defaultCloudConfigFromProfile(configType, { root = '.', projectProfile, harnessSpec }) {
  assertCloudConfigType(configType);
  if (configType === 'project_profile') {
    return defaultProjectProfile(root);
  }
  const fallbackProfile = defaultProjectProfile(root);
  const runtime = projectProfile.default_runtime ?? fallbackProfile.default_runtime;
  const trace = projectProfile.default_trace ?? fallbackProfile.default_trace;
  const autoDriverDaemon = projectProfile.default_auto_driver_daemon ?? fallbackProfile.default_auto_driver_daemon;
  const taskSchedulerDaemon = projectProfile.default_task_scheduler_daemon ?? fallbackProfile.default_task_scheduler_daemon;
  const targetPaths = projectProfile.workspace?.default_target_paths?.length
    ? projectProfile.workspace.default_target_paths
    : fallbackProfile.workspace.default_target_paths;
  const owners = projectProfile.team?.owners?.length ? projectProfile.team.owners : fallbackProfile.team.owners;
  const runtimeCapability = `${runtime.adapter_id}.execute`;
  if (configType === 'harness_spec') {
    return {
      schema_version: 1,
      package_id: 'workbench-lifecycle-flow',
      version: '1.0.0',
      title: '标准工程交付流程',
      description: '面向软件工程生命周期的 Harness 编排',
      entry_stage: 'design',
      stages: [
        {
          stage_id: 'design',
          title: '设计',
          type: 'design',
          inputs: ['request', 'repo_context'],
          outputs: ['design_doc'],
          capabilities: [runtimeCapability],
          gates: ['design-doc'],
          checkpoint: { trigger: 'after_stage' },
          recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
        },
        {
          stage_id: 'implementation',
          title: '实现',
          type: 'implementation',
          inputs: ['design_doc'],
          outputs: ['implementation_summary', 'diff'],
          capabilities: [runtimeCapability],
          gates: ['tests'],
          checkpoint: { trigger: 'after_stage' },
          recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
        }
      ],
      transitions: [
        { from: 'design', to: 'implementation', condition: 'validation.pass' }
      ],
      gates: [
        {
          gate_id: 'design-doc',
          title: '设计文档已产出',
          required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }]
        },
        {
          gate_id: 'tests',
          title: '测试通过',
          required_evidence: [{ kind: 'command_result', subject: 'npm test' }]
        }
      ],
      capability_bindings: [
        {
          capability_id: runtimeCapability,
          adapter_id: runtime.adapter_id,
          operation: 'execute',
          enforceability: 'observed'
        }
      ],
      policy: {
        rules: [
          {
            capability: runtimeCapability,
            resource_scope: 'repo',
            effect: 'allow_observed',
            enforceability: 'observed'
          }
        ]
      },
      trace,
      context: { items: [] },
      evolution: { candidate_types: ['pattern', 'pitfall', 'template_improvement'] },
      dependencies: []
    };
  }
  if (configType === 'instance_config') {
    return {
      repo_set: [{ repo_id: 'primary', path: projectRepoPath(projectProfile, root) }],
      target_paths: targetPaths,
      actors: owners.map((owner) => ({ actor_id: owner, role: 'owner' })),
      permissions: [
        { capability: runtimeCapability, effect: 'allow', enforceability: 'observed' }
      ],
      adapter_bindings: [
        { adapter_id: runtime.adapter_id, kind: 'runtime_host', operations: ['execute'] }
      ],
      secret_profile: { profile_id: 'none', required: false },
      policy_overrides: { rules: [] },
      delivery_settings: { mode: 'supervised', auto_advance: true }
    };
  }
  return {
    request: '按 Harness 编排执行当前工程任务',
    spec_ref: {
      package_id: harnessSpec?.package_id ?? 'workbench-lifecycle-flow',
      version: harnessSpec?.version ?? '1.0.0'
    },
    instance_ref: 'project-main',
    inputs: {
      request: '按 Harness 编排执行当前工程任务'
    },
    execution: {
      mode: 'supervised',
      auto_advance: true,
      require_approval_on_risky_action: true,
      auto_driver_daemon: autoDriverDaemon,
      task_scheduler_daemon: taskSchedulerDaemon
    },
    trace
  };
}

function defaultProjectProfile(root) {
  return {
    project_id: 'local-project',
    name: 'Local Project',
    primary_repo: {
      provider: 'local',
      url: root,
      default_branch: 'current'
    },
    workspace: {
      default_target_paths: ['.']
    },
    team: {
      owners: ['owner'],
      approver_groups: ['maintainers']
    },
    default_runtime: {
      adapter_id: 'codeagentcli',
      command: 'codeagentcli',
      plugin_dir: SOURCE_ROOT
    },
    default_trace: {
      provider: 'ccrt',
      required: false
    },
    default_auto_driver_daemon: {
      enabled: true,
      interval_ms: 30000,
      lock_ttl_ms: 60000,
      max_runs: 10,
      max_jobs_per_run: 1,
      stale_job_ms: 300000,
      retry_limit: 2
    },
    default_task_scheduler_daemon: {
      enabled: true,
      interval_ms: 30000,
      lock_ttl_ms: 60000,
      max_runs: 10,
      max_jobs_per_run: 1,
      stale_job_ms: 300000,
      retry_limit: 2
    },
    default_policy_set_ids: ['org-default', 'repo-safe-mutation']
  };
}

function projectRepoPath(projectProfile, root) {
  if (projectProfile.primary_repo?.provider === 'local' && projectProfile.primary_repo.url) {
    return projectProfile.primary_repo.url;
  }
  return root;
}

function cloudConfigRoot(root) {
  return join(root, '.harness', 'cloud-config');
}

function cloudConfigDraftPath(root, configType) {
  assertCloudConfigType(configType);
  return join(cloudConfigRoot(root), CLOUD_CONFIG_TYPES[configType].draft_file);
}

function cloudConfigEventsPath(root) {
  return join(cloudConfigRoot(root), 'events.jsonl');
}

function assertCloudConfigType(configType) {
  if (!CLOUD_CONFIG_TYPES[configType]) {
    throw new Error(`Unsupported cloud config type: ${configType}`);
  }
}

function validateSchema(schema, value, path, root) {
  if (schema.$ref) {
    return validateSchema(resolveRef(root, schema.$ref), value, path, root);
  }
  if (schema.anyOf) {
    const branchFailures = schema.anyOf.map((branch) => validateSchema(branch, value, path, root));
    return branchFailures.some((failures) => failures.length === 0)
      ? []
      : [`${path} did not match any allowed shape: ${branchFailures.flat().join('; ')}`];
  }

  const failures = [];
  if (value === undefined) {
    return failures;
  }
  if (schema.const !== undefined && value !== schema.const) {
    failures.push(`${path} expected ${JSON.stringify(schema.const)} but got ${JSON.stringify(value)}`);
  }
  if (schema.enum && !schema.enum.includes(value)) {
    failures.push(`${path} expected one of ${schema.enum.join(', ')} but got ${JSON.stringify(value)}`);
  }
  if (schema.type && !matchesType(schema.type, value)) {
    failures.push(`${path} expected type ${JSON.stringify(schema.type)} but got ${typeOf(value)}`);
    return failures;
  }
  if (typeof value === 'string' && schema.minLength && value.length < schema.minLength) {
    failures.push(`${path} expected minLength ${schema.minLength}`);
  }
  if (typeof value === 'number' && Number.isInteger(value) && schema.minimum !== undefined && value < schema.minimum) {
    failures.push(`${path} expected minimum ${schema.minimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      failures.push(`${path} expected at least ${schema.minItems} item(s)`);
    }
    if (schema.items) {
      value.forEach((item, index) => {
        failures.push(...validateSchema(schema.items, item, `${path}[${index}]`, root));
      });
    }
  }
  if (isPlainObject(value)) {
    for (const requiredKey of schema.required ?? []) {
      if (value[requiredKey] === undefined) {
        failures.push(`${path}.${requiredKey} is required`);
      }
    }
    const properties = schema.properties ?? {};
    for (const [key, childValue] of Object.entries(value)) {
      if (properties[key]) {
        failures.push(...validateSchema(properties[key], childValue, `${path}.${key}`, root));
      } else if (schema.additionalProperties === false) {
        failures.push(`${path}.${key} is not allowed`);
      }
    }
  }
  return failures;
}

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) {
    throw new Error(`Unsupported schema ref: ${ref}`);
  }
  return ref.slice(2).split('/').reduce((current, part) => current?.[part], root);
}

function matchesType(expected, value) {
  const allowed = Array.isArray(expected) ? expected : [expected];
  return allowed.some((type) => typeOf(value) === type);
}

function typeOf(value) {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'array';
  }
  if (Number.isInteger(value)) {
    return 'integer';
  }
  return typeof value;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
