#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureParentDir } from '../src/core/fs.mjs';
import { startMockCloudSyncServer } from './mock-cloud-sync-server.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    execute: false,
    output: null,
    projectId: 'demo',
    runId: 'latest',
    mockPort: 8787
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--output') args.output = next();
    else if (token === '--project-id') args.projectId = next();
    else if (token === '--run-id') args.runId = next();
    else if (token === '--mock-port') args.mockPort = Number(next());
    else if (token === '--execute') args.execute = true;
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function runAcceptance(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = resolve(options.root ?? process.cwd());
  const output = resolve(options.output ?? join(root, 'docs', 'review', '2026-06-15-harness-next-acceptance-run.md'));
  const steps = acceptanceSteps({ root, projectId: options.projectId ?? 'demo', runId: options.runId ?? 'latest', mockPort: options.mockPort ?? 8787 });
  const results = [];
  let mockCloud = null;
  try {
    for (const step of steps) {
      if (!options.execute) {
        results.push({ ...step, status: 'planned' });
        continue;
      }
      if (step.id === 'mock-cloud-server') {
        const startedAt = new Date().toISOString();
        mockCloud = await startMockCloudSyncServer({ root, port: options.mockPort ?? 8787 });
        results.push({
          ...step,
          status: 'pass',
          started_at: startedAt,
          completed_at: new Date().toISOString(),
          exit_code: 0,
          stdout_tail: JSON.stringify({ endpoint: mockCloud.endpoint, store_root: mockCloud.store_root }, null, 2),
          stderr_tail: ''
        });
      } else {
        results.push(await runStep(step, root));
      }
      const latest = results.at(-1);
      if (latest.status !== 'pass') {
        break;
      }
    }
  } finally {
    if (mockCloud?.server) {
      await new Promise((resolveClose) => mockCloud.server.close(resolveClose));
    }
  }
  await ensureParentDir(output);
  await writeFile(output, renderRunReport({ root, executed: options.execute === true, results }), 'utf8');
  return {
    status: options.execute ? (results.every((result) => result.status === 'pass') ? 'pass' : 'fail') : 'planned',
    output,
    step_count: results.length
  };
}

function acceptanceSteps({ root, projectId, runId, mockPort }) {
  const endpoint = `http://127.0.0.1:${mockPort}/projects/{project_id}/harness/runs/{run_id}/sync`;
  return [
    {
      id: 'mock-cloud-server',
      title: 'start local mock cloud receiver',
      command: 'internal',
      args: [`listen:${mockPort}`]
    },
    {
      id: 'plugin-validate',
      title: 'codeagentcli plugin validate',
      command: 'codeagentcli',
      args: ['plugin', 'validate', root]
    },
    {
      id: 'npm-test',
      title: 'npm test',
      command: 'npm',
      args: ['test']
    },
    {
      id: 'acceptance-plan',
      title: 'generate acceptance plan',
      command: 'npm',
      args: ['run', 'acceptance:plan', '--', '--root', root]
    },
    {
      id: 'cloud-config-release',
      title: 'publish local cloud config release',
      command: 'npm',
      args: ['run', 'cloud-config:release', '--', '--root', root]
    },
    {
      id: 'cloud-sync-mock',
      title: 'cloud sync to local mock receiver',
      command: 'npm',
      args: ['run', 'cloud-sync:run', '--', '--root', root, '--run-id', runId, '--project-id', projectId, '--endpoint', endpoint]
    },
    {
      id: 'cloud-api-smoke',
      title: 'cloud api config release sync audit smoke',
      command: 'npm',
      args: ['run', 'cloud-api:smoke', '--', '--root', root, '--run-id', runId, '--project-id', projectId]
    },
    {
      id: 'workbench-report',
      title: 'generate workbench report',
      command: 'npm',
      args: ['run', 'workbench:report', '--', '--root', root]
    },
    {
      id: 'acceptance-report',
      title: 'generate acceptance report',
      command: 'npm',
      args: ['run', 'acceptance:report', '--', '--root', root, '--run-id', runId]
    }
  ];
}

async function runStep(step, cwd) {
  const startedAt = new Date().toISOString();
  const result = await execFileCapture(step.command, step.args, cwd);
  return {
    ...step,
    status: result.code === 0 ? 'pass' : 'fail',
    started_at: startedAt,
    completed_at: new Date().toISOString(),
    exit_code: result.code,
    stdout_tail: tail(result.stdout),
    stderr_tail: tail(result.stderr)
  };
}

function execFileCapture(command, args, cwd) {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { cwd, shell: process.platform === 'win32' });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('close', (code) => {
      resolvePromise({ code, stdout, stderr });
    });
  });
}

function renderRunReport({ root, executed, results }) {
  const rows = results.map((result) =>
    `| ${result.id} | ${result.status} | ${result.exit_code ?? ''} | \`${result.command} ${result.args.join(' ')}\` |`
  ).join('\n');
  return `# Harness_Next 统一验收执行记录

生成时间：${new Date().toISOString()}

工作区：\`${root}\`

模式：${executed ? 'execute' : 'dry-run'}

| Step | Status | Exit | Command |
| --- | --- | --- | --- |
${rows}

## 说明

- 默认 dry-run 只输出计划，不执行命令。
- 只有传入 \`--execute\` 才会真正运行验收步骤。
- 该脚本用于大阶段统一验收，不用于每个小改动后碎片化验证。
`;
}

function tail(text) {
  return String(text ?? '').split(/\r?\n/).slice(-20).join('\n');
}

function usage() {
  return [
    'Usage: node scripts/run-acceptance.mjs --root <repo> [--execute]',
    '',
    'Dry-run by default. Pass --execute to run the unified acceptance sequence.'
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  runAcceptance(parseArgs(process.argv.slice(2)))
    .then((result) => {
      if (result.help) {
        console.log(result.help);
      } else {
        console.log(JSON.stringify(result, null, 2));
      }
    })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 1;
    });
}
