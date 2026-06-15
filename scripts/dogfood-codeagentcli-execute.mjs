#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compilePackage,
  createInstance,
  initWorkspace,
  listEvidence,
  recordAdapterInvocation,
  startRun,
  statusRun,
  validateRunById
} from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function parseDogfoodArgs(argv) {
  const args = {
    root: null,
    pluginDir: SOURCE_ROOT,
    command: 'codeagentcli',
    commandArgs: [],
    prompt: '/harness-next:harness run status --root . --run-id latest',
    outputFormat: 'json',
    runId: 'run-codeagentcli-execute-dogfood',
    packageId: 'codeagentcli-execute-dogfood',
    subject: 'codeagentcli external status',
    timeoutMs: 120000,
    captureHooks: false,
    writeInputs: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) {
        throw new Error(`Missing value for ${token}`);
      }
      return argv[index];
    };
    if (token === '--root') args.root = next();
    else if (token === '--plugin-dir') args.pluginDir = next();
    else if (token === '--command') args.command = next();
    else if (token === '--command-arg') args.commandArgs.push(next());
    else if (token === '--prompt') args.prompt = next();
    else if (token === '--output-format') args.outputFormat = next();
    else if (token === '--run-id') args.runId = next();
    else if (token === '--package-id') args.packageId = next();
    else if (token === '--subject') args.subject = next();
    else if (token === '--timeout-ms') args.timeoutMs = Number.parseInt(next(), 10);
    else if (token === '--capture-hooks') args.captureHooks = true;
    else if (token === '--write-inputs') args.writeInputs = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function runCodeAgentCliExecuteDogfood(options) {
  if (!options.root) {
    throw new Error('Missing required --root');
  }
  const root = resolve(options.root);
  const pluginDir = resolve(options.pluginDir ?? SOURCE_ROOT);
  const timeoutMs = Number.isInteger(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 120000;
  await initWorkspace({ root });
  const spec = buildDogfoodSpec({
    packageId: options.packageId,
    subject: options.subject
  });
  if (options.writeInputs) {
    await writeDogfoodInputs({ root, spec, options });
  }
  const compiled = await compilePackage({ root, spec });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'codeagentcli execute dogfood',
    instanceConfig: {
      permissions: [
        {
          capability: 'codeagentcli.execute',
          resource_scope: 'repo',
          effect: 'allow',
          enforceability: 'enforced'
        }
      ],
      adapter_bindings: [
        { adapter_id: 'codeagentcli', kind: 'runtime_host', operations: ['execute'] }
      ]
    }
  });
  const run = await startRun({
    root,
    runId: options.runId,
    request: 'codeagentcli execute dogfood',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const invocation = await recordAdapterInvocation({
    root,
    runId: options.runId,
    adapterId: 'codeagentcli',
    operation: 'execute',
    capability: 'codeagentcli.execute',
    subject: options.subject,
    executeAdapter: true,
    input: {
      command: options.command,
      args: options.commandArgs ?? [],
      plugin_dir: pluginDir,
      prompt: options.prompt,
      output_format: options.outputFormat,
      timeout_ms: timeoutMs,
      capture_hooks: options.captureHooks,
      debug_file: join('.harness', 'runs', `${options.runId}-codeagentcli-debug.log`)
    }
  });
  const validation = await validateRunById({ root, runId: options.runId });
  const state = await statusRun({ root, runId: options.runId });
  const evidence = await listEvidence({ root, runId: options.runId });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));
  const adapterEvidence = evidence.find((record) =>
    record.kind === 'adapter_result' &&
    record.subject === options.subject &&
    record.payload?.normalized_result?.kind === 'codeagentcli_execute'
  ) ?? null;
  const hookBlockedCount = events.filter((event) => event.type === 'hook.gateway.blocked').length;
  const result = {
    status: validation.status === 'pass' && invocation.status === 'valid' && adapterEvidence && hookBlockedCount === 0
      ? 'pass'
      : 'fail',
    root,
    plugin_dir: pluginDir,
    run_id: options.runId,
    package_id: compiled.lock.package_id,
    package_hash: compiled.packageHash,
    instance_id: instance.lock.instance_id,
    invocation_status: invocation.status,
    validation_status: validation.status,
    validation_failures: validation.failures ?? [],
    state,
    hook_gateway_blocked_count: hookBlockedCount,
    adapter_evidence_id: adapterEvidence?.evidence_id ?? null,
    normalized_result: adapterEvidence?.payload?.normalized_result ?? invocation.record?.payload?.normalized_result ?? null
  };
  if (result.status !== 'pass') {
    process.exitCode = 1;
  }
  return result;
}

function buildDogfoodSpec({ packageId, subject }) {
  return {
    package_id: packageId,
    version: '1.0.0',
    title: 'CodeAgentCLI Execute Dogfood',
    entry_stage: 'runtime-host',
    stages: [
      {
        stage_id: 'runtime-host',
        title: 'Runtime Host',
        type: 'implementation',
        capabilities: ['codeagentcli.execute'],
        gates: ['codeagentcli-execute-evidence']
      }
    ],
    gates: [
      {
        gate_id: 'codeagentcli-execute-evidence',
        title: 'CodeAgentCLI Execute Evidence',
        required_evidence: [{ kind: 'adapter_result', subject }]
      }
    ],
    capability_bindings: [
      {
        capability_id: 'codeagentcli.execute',
        adapter_id: 'codeagentcli',
        operation: 'execute',
        enforceability: 'enforced'
      }
    ],
    policy: {
      rules: [
        {
          capability: 'codeagentcli.execute',
          resource_scope: 'repo',
          effect: 'allow',
          enforceability: 'enforced'
        }
      ]
    }
  };
}

async function writeDogfoodInputs({ root, spec, options }) {
  const dir = join(root, '.harness', 'dogfood', 'codeagentcli-execute');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'spec.json'), `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
  await writeFile(join(dir, 'input.json'), `${JSON.stringify({
    command: options.command,
    command_args: options.commandArgs ?? [],
    plugin_dir: resolve(options.pluginDir ?? SOURCE_ROOT),
    prompt: options.prompt,
    output_format: options.outputFormat,
    timeout_ms: options.timeoutMs,
    capture_hooks: options.captureHooks
  }, null, 2)}\n`, 'utf8');
}

function helpText() {
  return [
    'Usage: node scripts/dogfood-codeagentcli-execute.mjs --root <external-repo> [options]',
    '',
    'Options:',
    '  --plugin-dir <path>       Harness_Next plugin directory. Default: current repository root.',
    '  --command <cmd>           Runtime host command. Default: codeagentcli.',
    '  --command-arg <arg>       Extra command argument before CodeAgentCLI flags. Repeatable.',
    '  --prompt <text>           Prompt passed to codeagentcli.',
    '  --run-id <id>             Dogfood run id.',
    '  --package-id <id>         Dogfood package id.',
    '  --subject <text>          Adapter evidence subject.',
    '  --timeout-ms <number>     Runtime host timeout.',
    '  --capture-hooks           Allow nested CodeAgentCLI hooks to append to the run.',
    '  --write-inputs            Persist generated dogfood spec/input under .harness/dogfood/.'
  ].join('\n');
}

function isMainModule(metaUrl, argvPath) {
  return argvPath && resolve(fileURLToPath(metaUrl)) === resolve(argvPath);
}

if (isMainModule(import.meta.url, process.argv[1])) {
  const args = parseDogfoodArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(`${helpText()}\n`);
  } else {
    runCodeAgentCliExecuteDogfood(args)
      .then((result) => {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      })
      .catch((error) => {
        process.stderr.write(`${error.stack ?? error.message}\n`);
        process.exitCode = 1;
      });
  }
}
