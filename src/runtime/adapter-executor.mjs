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
