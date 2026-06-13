import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function executeAdapterOperation({ root, adapterId, operation, input = {} }) {
  try {
    const output = await executeKnownAdapterOperation({ root, adapterId, operation, input });
    return {
      status: 'success',
      output,
      error: null
    };
  } catch (error) {
    return {
      status: 'failed',
      output: {},
      error: {
        message: error.message,
        adapter_id: adapterId,
        operation
      }
    };
  }
}

async function executeKnownAdapterOperation({ root, adapterId, operation, input }) {
  if (adapterId === 'git' && operation === 'commit') {
    return executeGitCommit({ root, input });
  }
  if (adapterId === 'ci' && operation === 'run_check') {
    return executeCiRunCheck({ root, input });
  }
  if (adapterId === 'mcp' && operation === 'invoke') {
    return executeMcpInvoke({ root, input });
  }
  throw new Error(`Adapter executor is not implemented: ${adapterId}.${operation}`);
}

async function executeGitCommit({ root, input }) {
  const message = stringOrDefault(input.message, 'Harness managed commit');
  await execFileAsync('git', ['add', '-A'], { cwd: root });
  const commit = await execFileAsync('git', ['commit', '-m', message], { cwd: root });
  const commitSha = (await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: root })).stdout.trim();
  const branch = (await execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root })).stdout.trim();
  return {
    commit_sha: commitSha,
    branch,
    message,
    stdout: commit.stdout,
    stderr: commit.stderr
  };
}

function stringOrDefault(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

async function executeCiRunCheck({ root, input }) {
  const command = stringOrDefault(input.command, null);
  if (!command) {
    throw new Error('CI run_check requires input.command');
  }
  const args = Array.isArray(input.args) ? input.args.map((arg) => String(arg)) : [];
  const check = stringOrDefault(input.check, command);
  const started = Date.now();
  try {
    const result = await execFileAsync(command, args, {
      cwd: root,
      maxBuffer: 10 * 1024 * 1024
    });
    return {
      check,
      conclusion: 'success',
      exit_code: 0,
      duration_ms: Date.now() - started,
      stdout: summarizeText(result.stdout),
      stderr: summarizeText(result.stderr)
    };
  } catch (error) {
    return {
      check,
      conclusion: 'failed',
      exit_code: Number.isInteger(error.code) ? error.code : 1,
      duration_ms: Date.now() - started,
      stdout: summarizeText(error.stdout),
      stderr: summarizeText(error.stderr),
      message: error.message
    };
  }
}

function summarizeText(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.length > 4000 ? `${value.slice(0, 4000)}...` : value;
}

async function executeMcpInvoke({ root, input }) {
  const tool = stringOrDefault(input.tool, null);
  const command = stringOrDefault(input.command, null);
  if (!tool) {
    throw new Error('MCP invoke requires input.tool');
  }
  if (!command) {
    throw new Error('MCP invoke requires input.command');
  }
  const args = Array.isArray(input.args) ? input.args.map((arg) => String(arg)) : [];
  const started = Date.now();
  try {
    const result = await execFileAsync(command, args, {
      cwd: root,
      maxBuffer: 10 * 1024 * 1024
    });
    return {
      tool,
      exit_code: 0,
      duration_ms: Date.now() - started,
      stdout: summarizeText(result.stdout),
      stderr: summarizeText(result.stderr)
    };
  } catch (error) {
    return {
      tool,
      exit_code: Number.isInteger(error.code) ? error.code : 1,
      duration_ms: Date.now() - started,
      stdout: summarizeText(error.stdout),
      stderr: summarizeText(error.stderr),
      message: error.message
    };
  }
}
