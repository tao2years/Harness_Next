#!/usr/bin/env node
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compilePackage,
  createInstance,
  executeRecovery,
  initWorkspace,
  listEvidence,
  recordAdapterInvocation,
  recoverRun,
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
    writeInputs: false,
    writeReport: false,
    reportPath: null,
    writeCloudSync: false,
    cloudSyncPath: null,
    includeRecoveryDemo: false,
    executeRecoveryDemo: false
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
    else if (token === '--write-report') args.writeReport = true;
    else if (token === '--report-path') args.reportPath = next();
    else if (token === '--write-cloud-sync') args.writeCloudSync = true;
    else if (token === '--cloud-sync-path') args.cloudSyncPath = next();
    else if (token === '--include-recovery-demo') args.includeRecoveryDemo = true;
    else if (token === '--execute-recovery-demo') {
      args.includeRecoveryDemo = true;
      args.executeRecoveryDemo = true;
    }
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
  if (options.includeRecoveryDemo) {
    result.recovery_demo = await runRecoveryDemo({
      root,
      runId: `${options.runId}-recovery-demo`,
      packageLockPath: compiled.packageLockPath,
      instanceLockPath: instance.instanceLockPath,
      executeRecoveryDemo: options.executeRecoveryDemo
    });
  }
  if (options.writeReport || options.reportPath) {
    result.report_path = await writeAcceptanceReport({ root, result, options });
  }
  if (options.writeCloudSync || options.cloudSyncPath) {
    result.cloud_sync_path = await writeCloudSyncSummary({ root, result, options });
  }
  if (result.status !== 'pass') {
    process.exitCode = 1;
  }
  return result;
}

async function runRecoveryDemo({ root, runId, packageLockPath, instanceLockPath, executeRecoveryDemo }) {
  await startRun({
    root,
    runId,
    request: 'codeagentcli execute dogfood recovery demo',
    packageLockPath,
    instanceLockPath
  });
  const validation = await validateRunById({ root, runId });
  const recovery = await recoverRun({ root, runId });
  const execution = executeRecoveryDemo ? await executeRecovery({ root, runId }) : null;
  const state = await statusRun({ root, runId });
  return {
    run_id: runId,
    validation_status: validation.status,
    validation_failures: validation.failures ?? [],
    recovery_id: recovery.plan.recovery_id,
    failure_code: recovery.plan.failure_code,
    required_approval: recovery.plan.required_approval,
    next_actions: recovery.plan.next_actions ?? [],
    recovery_plan_path: recovery.recoveryPlanPath,
    execution_status: execution?.status ?? null,
    execution_id: execution?.execution_id ?? null,
    execution_actions: execution?.actions ?? [],
    state
  };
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

async function writeAcceptanceReport({ root, result, options }) {
  const reportPath = resolve(options.reportPath ?? join(root, '.harness', 'dogfood', 'codeagentcli-execute', `${result.run_id}-acceptance.md`));
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, buildAcceptanceReportMarkdown({ result, options }), 'utf8');
  return reportPath;
}

async function writeCloudSyncSummary({ root, result, options }) {
  const cloudSyncPath = resolve(options.cloudSyncPath ?? join(root, '.harness', 'dogfood', 'codeagentcli-execute', `${result.run_id}-cloud-sync.json`));
  await mkdir(dirname(cloudSyncPath), { recursive: true });
  const payload = await buildCloudSyncSummary({ root, result, options, cloudSyncPath });
  await writeFile(cloudSyncPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return cloudSyncPath;
}

async function buildCloudSyncSummary({ root, result, options, cloudSyncPath }) {
  const runDir = join(root, '.harness', 'runs', result.run_id);
  const traceBundles = await readJsonFiles(join(runDir, 'traces'));
  const eventCount = result.state?.event_count ?? 0;
  const traceCorrelationId = result.normalized_result?.refs?.find((ref) => ref.kind === 'trace_correlation_id')?.value ?? null;
  const promptHash = result.normalized_result?.refs?.find((ref) => ref.kind === 'prompt_hash')?.value ?? null;
  return {
    schema_version: 1,
    kind: 'harness_next.dogfood_cloud_sync',
    generated_at: new Date().toISOString(),
    source: {
      root: result.root,
      plugin_dir: result.plugin_dir,
      command: options.command,
      output_format: options.outputFormat
    },
    run: {
      run_id: result.run_id,
      status: result.state?.status ?? null,
      current_stage: result.state?.current_stage ?? null,
      event_count: eventCount,
      last_event_hash: result.state?.last_event_hash ?? null,
      projection_hash: result.state?.projection_hash ?? null
    },
    package: {
      package_id: result.package_id,
      package_hash: result.package_hash
    },
    instance: {
      instance_id: result.instance_id
    },
    validation: {
      status: result.validation_status,
      failures: result.validation_failures ?? []
    },
    evidence: {
      adapter_evidence_id: result.adapter_evidence_id,
      normalized_kind: result.normalized_result?.kind ?? null,
      summary: result.normalized_result?.summary ?? null,
      exit_code: result.normalized_result?.metrics?.exit_code ?? null,
      duration_ms: result.normalized_result?.metrics?.duration_ms ?? null,
      trace_correlation_id: traceCorrelationId,
      prompt_hash: promptHash
    },
    trace: summarizeTraceBundles(traceBundles),
    recovery: result.recovery_demo ? {
      run_id: result.recovery_demo.run_id,
      validation_status: result.recovery_demo.validation_status,
      failure_code: result.recovery_demo.failure_code,
      recovery_id: result.recovery_demo.recovery_id,
      required_approval: result.recovery_demo.required_approval,
      next_actions: result.recovery_demo.next_actions,
      execution_status: result.recovery_demo.execution_status,
      execution_id: result.recovery_demo.execution_id
    } : null,
    artifacts: {
      markdown_report_path: result.report_path ?? null,
      cloud_sync_path: cloudSyncPath
    },
    sync: {
      endpoint_hint: 'POST /projects/{project_id}/harness/runs/{run_id}/sync',
      mode: 'append_only_mirror',
      raw_payload_stored: false
    }
  };
}

async function readJsonFiles(dir) {
  try {
    const files = await readdir(dir);
    const records = [];
    for (const file of files.filter((item) => item.endsWith('.json'))) {
      records.push(JSON.parse(await readFile(join(dir, file), 'utf8')));
    }
    return records;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

function summarizeTraceBundles(traceBundles) {
  const bundles = traceBundles.map((bundle) => ({
    trace_id: bundle.trace_id ?? null,
    provider: bundle.provider ?? null,
    label: bundle.label ?? null,
    source_kind: bundle.source?.kind ?? null,
    source_hash: bundle.source_hash ?? bundle.source?.content_hash ?? null,
    record_count: Array.isArray(bundle.records) ? bundle.records.length : 0,
    correlation_count: Array.isArray(bundle.records)
      ? bundle.records.filter((record) => record.correlation?.correlation_id).length
      : 0
  }));
  return {
    bundle_count: bundles.length,
    record_count: bundles.reduce((total, bundle) => total + bundle.record_count, 0),
    correlation_count: bundles.reduce((total, bundle) => total + bundle.correlation_count, 0),
    bundles
  };
}

function buildAcceptanceReportMarkdown({ result, options }) {
  const traceCorrelationId = result.normalized_result?.refs?.find((ref) => ref.kind === 'trace_correlation_id')?.value ?? '';
  const promptHash = result.normalized_result?.refs?.find((ref) => ref.kind === 'prompt_hash')?.value ?? '';
  const lines = [
    '# CodeAgentCLI Dogfood 验收报告',
    '',
    `生成时间：${new Date().toISOString()}`,
    '',
    '## 1. 结论',
    '',
    result.status === 'pass'
      ? '本次 dogfood 主链通过。'
      : '本次 dogfood 主链未通过，需要查看 validation failures 和 recovery demo。',
    '',
    '## 2. 主链结果',
    '',
    '| 字段 | 值 |',
    '| --- | --- |',
    `| root | \`${result.root}\` |`,
    `| plugin_dir | \`${result.plugin_dir}\` |`,
    `| run_id | \`${result.run_id}\` |`,
    `| package_id | \`${result.package_id}\` |`,
    `| package_hash | \`${result.package_hash}\` |`,
    `| instance_id | \`${result.instance_id}\` |`,
    `| invocation_status | \`${result.invocation_status}\` |`,
    `| validation_status | \`${result.validation_status}\` |`,
    `| run_state | \`${result.state?.status ?? ''}\` |`,
    `| hook_gateway_blocked_count | \`${result.hook_gateway_blocked_count}\` |`,
    `| adapter_evidence_id | \`${result.adapter_evidence_id ?? ''}\` |`,
    `| normalized_result.kind | \`${result.normalized_result?.kind ?? ''}\` |`,
    `| normalized_result.summary | \`${result.normalized_result?.summary ?? ''}\` |`,
    `| exit_code | \`${result.normalized_result?.metrics?.exit_code ?? ''}\` |`,
    `| duration_ms | \`${result.normalized_result?.metrics?.duration_ms ?? ''}\` |`,
    `| trace_correlation_id | \`${traceCorrelationId}\` |`,
    `| prompt_hash | \`${promptHash}\` |`,
    '',
    '## 3. 执行输入摘要',
    '',
    '| 字段 | 值 |',
    '| --- | --- |',
    `| command | \`${options.command}\` |`,
    `| output_format | \`${options.outputFormat}\` |`,
    `| timeout_ms | \`${options.timeoutMs}\` |`,
    `| capture_hooks | \`${Boolean(options.captureHooks)}\` |`,
    '',
    '## 4. Recovery Demo',
    ''
  ];
  if (result.recovery_demo) {
    lines.push(
      '| 字段 | 值 |',
      '| --- | --- |',
      `| run_id | \`${result.recovery_demo.run_id}\` |`,
      `| validation_status | \`${result.recovery_demo.validation_status}\` |`,
      `| recovery_id | \`${result.recovery_demo.recovery_id}\` |`,
      `| failure_code | \`${result.recovery_demo.failure_code}\` |`,
      `| required_approval | \`${result.recovery_demo.required_approval}\` |`,
      `| next_actions | \`${result.recovery_demo.next_actions.join(', ')}\` |`,
      `| execution_status | \`${result.recovery_demo.execution_status ?? ''}\` |`,
      `| recovery_plan_path | \`${result.recovery_demo.recovery_plan_path}\` |`,
      ''
    );
  } else {
    lines.push('未启用。运行脚本时传入 `--include-recovery-demo` 可生成缺失 evidence 的恢复计划演示。', '');
  }
  lines.push(
    '## 5. 剩余缺口',
    '',
    '- 真实 ccrt query 归档仍需接入本机 ccrt 服务数据。',
    '- Workbench 一键补证据、恢复、跳转 evidence / trace / event 仍需继续补齐。',
    '- 云端配置下发、鉴权、同步、审计回传仍未完成。',
    ''
  );
  return `${lines.join('\n')}\n`;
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
    '  --write-inputs            Persist generated dogfood spec/input under .harness/dogfood/.',
    '  --write-report            Persist a Markdown acceptance report under .harness/dogfood/.',
    '  --report-path <path>       Markdown acceptance report path.',
    '  --write-cloud-sync        Persist a cloud sync JSON summary under .harness/dogfood/.',
    '  --cloud-sync-path <path>   Cloud sync JSON summary path.',
    '  --include-recovery-demo    Add a missing-evidence recovery plan demo run.',
    '  --execute-recovery-demo    Execute the recovery demo plan after creating it.'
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
