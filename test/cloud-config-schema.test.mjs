import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const SCHEMA_ROOT = join(process.cwd(), 'schemas', 'cloud-config');

test('cloud config JSON Schemas accept representative cloud-facing user configuration', async () => {
  const projectProfileSchema = await readSchema('project-profile.schema.json');
  const harnessSpecSchema = await readSchema('harness-spec.schema.json');
  const instanceConfigSchema = await readSchema('instance-config.schema.json');
  const runRequestSchema = await readSchema('run-request.schema.json');

  assert.deepEqual(validateSchema(projectProfileSchema, projectProfileExample()), []);
  assert.deepEqual(validateSchema(harnessSpecSchema, harnessSpecExample()), []);
  assert.deepEqual(validateSchema(instanceConfigSchema, instanceConfigExample()), []);
  assert.deepEqual(validateSchema(runRequestSchema, runRequestExample()), []);
});

test('cloud config JSON Schemas reject unsafe or incomplete user configuration', async () => {
  const projectProfileSchema = await readSchema('project-profile.schema.json');
  const harnessSpecSchema = await readSchema('harness-spec.schema.json');
  const instanceConfigSchema = await readSchema('instance-config.schema.json');
  const runRequestSchema = await readSchema('run-request.schema.json');
  const legacyShortCommand = ['ca', 'c'].join('');

  assert.match(
    validateSchema(projectProfileSchema, {
      ...projectProfileExample(),
      default_runtime: {
        ...projectProfileExample().default_runtime,
        command: legacyShortCommand
      }
    }).join('\n'),
    /default_runtime\.command/
  );
  assert.match(
    validateSchema(harnessSpecSchema, {
      ...harnessSpecExample(),
      stages: []
    }).join('\n'),
    /stages/
  );
  assert.match(
    validateSchema(instanceConfigSchema, {
      ...instanceConfigExample(),
      delivery_settings: { mode: 'manual' }
    }).join('\n'),
    /delivery_settings\.auto_advance/
  );
  assert.match(
    validateSchema(runRequestSchema, {
      ...runRequestExample(),
      execution: { mode: 'freeform', auto_advance: true }
    }).join('\n'),
    /execution\.mode/
  );
});

async function readSchema(fileName) {
  return JSON.parse(await readFile(join(SCHEMA_ROOT, fileName), 'utf8'));
}

function projectProfileExample() {
  return {
    project_id: 'moco',
    name: 'MOCO',
    primary_repo: {
      provider: 'github',
      url: 'git@github.com:tao2years/MOCO.git',
      default_branch: 'main'
    },
    workspace: {
      default_target_paths: ['.']
    },
    team: {
      owners: ['taos'],
      approver_groups: ['maintainers']
    },
    default_runtime: {
      adapter_id: 'codeagentcli',
      command: 'codeagentcli',
      plugin_dir: 'D:\\harness_repos\\Harness_Next'
    },
    default_trace: {
      provider: 'ccrt',
      required: false
    },
    default_auto_driver_daemon: {
      enabled: true,
      interval_ms: 30000,
      lock_ttl_ms: 60000,
      max_ticks: 2,
      max_runs: 10,
      max_jobs_per_run: 1,
      stale_job_ms: 300000,
      retry_limit: 2
    },
    default_task_scheduler_daemon: {
      enabled: true,
      interval_ms: 30000,
      lock_ttl_ms: 60000,
      max_ticks: 2,
      max_runs: 10,
      max_jobs_per_run: 1,
      stale_job_ms: 300000,
      retry_limit: 2
    },
    default_policy_set_ids: ['org-default', 'repo-safe-mutation']
  };
}

function harnessSpecExample() {
  return {
    schema_version: 1,
    package_id: 'refactor-standard',
    version: '1.0.0',
    title: '重构标准流程',
    description: '面向代码重构的工程生命周期流程',
    entry_stage: 'design',
    stages: [
      {
        stage_id: 'design',
        title: '设计',
        type: 'design',
        description: '明确目标、约束、方案',
        inputs: ['request', 'repo_context'],
        outputs: ['design_doc'],
        capabilities: ['agent.design'],
        gates: ['design-reviewed'],
        checkpoint: { trigger: 'after_stage' },
        recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
      },
      {
        stage_id: 'implementation',
        title: '实现',
        type: 'implementation',
        capabilities: ['ci.run_check'],
        gates: ['ci-pass'],
        checkpoint: { trigger: 'after_stage' },
        recovery: { routes: ['collect_required_evidence', 'rerun_validation'] }
      }
    ],
    transitions: [
      { from: 'design', to: 'implementation', condition: 'validation.pass' }
    ],
    gates: [
      {
        gate_id: 'design-reviewed',
        title: '设计已审查',
        required_evidence: [{ kind: 'file_artifact', subject: 'design.md' }]
      },
      {
        gate_id: 'ci-pass',
        title: '单元测试通过',
        required_evidence: [{ kind: 'adapter_result', subject: 'ci check', status: 'success' }]
      }
    ],
    capability_bindings: [
      {
        capability_id: 'agent.design',
        adapter_id: 'codeagentcli',
        operation: 'execute',
        enforceability: 'observed'
      },
      {
        capability_id: 'ci.run_check',
        adapter_id: 'ci',
        operation: 'run_check',
        enforceability: 'observed',
        defaults: { check: 'unit' },
        timeout_ms: 120000,
        retry: { max_attempts: 2 }
      }
    ],
    policy: {
      rules: [
        {
          capability: 'stage.execute',
          resource_scope: 'repo',
          effect: 'allow_observed',
          enforceability: 'observed'
        },
        {
          capability: 'agent.design',
          resource_scope: 'repo',
          effect: 'allow_observed',
          enforceability: 'observed'
        },
        {
          capability: 'ci.run_check',
          resource_scope: 'repo',
          effect: 'allow_observed',
          enforceability: 'observed'
        }
      ]
    },
    trace: { provider: 'ccrt', required: false },
    context: {
      items: [
        {
          context_id: 'repo-readme',
          source: 'repo_file',
          path: 'README.md',
          lifecycle: ['load', 'inject']
        }
      ]
    },
    evolution: { candidate_types: ['pattern', 'pitfall', 'template_improvement'] },
    dependencies: []
  };
}

function instanceConfigExample() {
  return {
    repo_set: [{ repo_id: 'primary', path: '.' }],
    target_paths: ['src', 'test'],
    actors: [{ actor_id: 'taos', role: 'owner' }],
    permissions: [
      { capability: 'codeagentcli.execute', effect: 'allow', enforceability: 'observed' }
    ],
    adapter_bindings: [
      { adapter_id: 'codeagentcli', kind: 'runtime_host', operations: ['execute'] },
      { adapter_id: 'ci', kind: 'ci', operations: ['run_check'] }
    ],
    secret_profile: { profile_id: 'default', required: false },
    policy_overrides: { rules: [] },
    delivery_settings: { mode: 'manual', auto_advance: true }
  };
}

function runRequestExample() {
  return {
    request: '重构本项目，补齐 Harness runtime 闭环',
    spec_ref: {
      package_id: 'refactor-standard',
      version: '1.0.0'
    },
    instance_ref: 'project-main',
    inputs: {
      request: '重构本项目',
      'ci.run_check': { check: 'unit' }
    },
    execution: {
      mode: 'supervised',
      auto_advance: true,
      require_approval_on_risky_action: true,
      auto_driver_daemon: {
        enabled: true,
        interval_ms: 10000,
        lock_ttl_ms: 60000,
        max_ticks: 2,
        max_runs: 5,
        max_jobs_per_run: 2,
        stale_job_ms: 120000,
        retry_limit: 3
      },
      task_scheduler_daemon: {
        enabled: true,
        interval_ms: 10000,
        lock_ttl_ms: 60000,
        max_ticks: 2,
        max_runs: 5,
        max_jobs_per_run: 2,
        stale_job_ms: 120000,
        retry_limit: 3
      }
    },
    trace: { provider: 'ccrt' }
  };
}

function validateSchema(schema, value, path = schema.title ?? 'value', root = schema) {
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
  if (Number.isInteger(value) && schema.minimum != null && value < schema.minimum) {
    failures.push(`${path} expected minimum ${schema.minimum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) {
      failures.push(`${path} expected minItems ${schema.minItems}`);
    }
    if (schema.items) {
      value.forEach((item, index) => failures.push(...validateSchema(schema.items, item, `${path}[${index}]`, root)));
    }
  }
  if (isPlainObject(value)) {
    for (const required of schema.required ?? []) {
      if (!(required in value)) {
        failures.push(`${path}.${required} is required`);
      }
    }
    const properties = schema.properties ?? {};
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!(key in properties)) {
          failures.push(`${path}.${key} is not allowed`);
        }
      }
    }
    for (const [key, propertySchema] of Object.entries(properties)) {
      if (key in value) {
        failures.push(...validateSchema(propertySchema, value[key], `${path}.${key}`, root));
      }
    }
  }
  return failures;
}

function resolveRef(root, ref) {
  assert.equal(ref.startsWith('#/'), true);
  return ref
    .slice(2)
    .split('/')
    .reduce((current, segment) => current[segment], root);
}

function matchesType(expected, value) {
  const types = Array.isArray(expected) ? expected : [expected];
  return types.some((type) => {
    if (type === 'array') return Array.isArray(value);
    if (type === 'integer') return Number.isInteger(value);
    if (type === 'object') return isPlainObject(value);
    if (type === 'null') return value === null;
    return typeof value === type;
  });
}

function typeOf(value) {
  if (Array.isArray(value)) return 'array';
  if (value === null) return 'null';
  return typeof value;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
