import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sha256Hex } from '../core/hash.mjs';

const execFileAsync = promisify(execFile);
const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export async function executeAdapterOperation({ root, adapterId, operation, input = {}, context = null }) {
  try {
    const output = await executeKnownAdapterOperation({ root, adapterId, operation, input, context });
    const status = deriveAdapterExecutionStatus({ adapterId, operation, output });
    return {
      status,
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

function deriveAdapterExecutionStatus({ adapterId, operation, output }) {
  if (adapterId === 'codeagentcli' && operation === 'execute') {
    return output?.conclusion === 'success' ? 'success' : 'failed';
  }
  return 'success';
}

async function executeKnownAdapterOperation({ root, adapterId, operation, input, context }) {
  if (adapterId === 'git' && operation === 'commit') {
    return executeGitCommit({ root, input });
  }
  if (adapterId === 'ci' && operation === 'run_check') {
    return executeCiRunCheck({ root, input });
  }
  if (adapterId === 'codeagentcli' && operation === 'execute') {
    return executeCodeAgentCliExecute({ root, input, context });
  }
  if (adapterId === 'mcp' && operation === 'invoke') {
    return executeMcpInvoke({ root, input });
  }
  if (adapterId === 'mcp' && operation === 'read_resource') {
    return executeMcpReadResource({ root, input });
  }
  if (adapterId === 'human_approval' && operation === 'record_decision') {
    return executeHumanApprovalRecordDecision({ input });
  }
  if (adapterId === 'human_approval' && operation === 'request_decision') {
    return executeHumanApprovalRequestDecision({ input });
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

async function executeCodeAgentCliExecute({ root, input, context }) {
  const prompt = stringOrDefault(input.prompt ?? input.request ?? input.query, null);
  if (!prompt) {
    throw new Error('codeagentcli execute requires input.prompt');
  }
  const command = stringOrDefault(input.command, 'codeagentcli');
  const cwd = resolveExecutionCwd(root, input.cwd);
  const pluginDir = resolvePluginDir(input.plugin_dir ?? input.pluginDir);
  const args = Array.isArray(input.args) ? input.args.map((arg) => String(arg)) : [];
  if (input.dangerously_skip_permissions !== false) {
    args.push('--dangerously-skip-permissions');
  }
  args.push('--plugin-dir', pluginDir);
  if (input.max_budget_usd !== undefined && input.max_budget_usd !== null && input.max_budget_usd !== '') {
    args.push('--max-budget-usd', String(input.max_budget_usd));
  }
  if (input.debug_file) {
    args.push('--debug-file', resolve(cwd, String(input.debug_file)));
  }
  args.push('-p', prompt);
  if (input.output_format !== false) {
    args.push('--output-format', stringOrDefault(input.output_format, 'json'));
  }
  if (Array.isArray(input.passthrough_args)) {
    args.push(...input.passthrough_args.map((arg) => String(arg)));
  }
  const timeoutMs = Number.isInteger(input.timeout_ms) && input.timeout_ms > 0 ? input.timeout_ms : 30 * 60 * 1000;
  const traceCorrelation = buildCodeAgentCliTraceCorrelation({ input, prompt, context });
  const started = Date.now();
  try {
    const result = await execFileAsync(command, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
      env: mergeEnv(input.env, {
        ...(input.capture_hooks === true ? {} : { HARNESS_HOOK_BRIDGE_DISABLED: '1' }),
        ...traceCorrelation.env
      })
    });
    return {
      command,
      cwd,
      plugin_dir: pluginDir,
      prompt_hash: sha256Hex(prompt),
      trace_correlation: traceCorrelation.summary,
      output_format: input.output_format === false ? 'raw' : stringOrDefault(input.output_format, 'json'),
      conclusion: 'success',
      exit_code: 0,
      duration_ms: Date.now() - started,
      stdout: summarizeText(result.stdout),
      stderr: summarizeText(result.stderr)
    };
  } catch (error) {
    const timedOut = isProcessTimeoutError(error);
    return {
      command,
      cwd,
      plugin_dir: pluginDir,
      prompt_hash: sha256Hex(prompt),
      trace_correlation: traceCorrelation.summary,
      output_format: input.output_format === false ? 'raw' : stringOrDefault(input.output_format, 'json'),
      conclusion: timedOut ? 'timeout' : 'failed',
      exit_code: Number.isInteger(error.code) ? error.code : 1,
      duration_ms: Date.now() - started,
      stdout: summarizeText(error.stdout),
      stderr: summarizeText(error.stderr),
      message: error.message,
      timeout_ms: timeoutMs,
      timed_out: timedOut,
      signal: typeof error.signal === 'string' ? error.signal : null,
      error_code: error.code ?? null
    };
  }
}

function isProcessTimeoutError(error) {
  return (
    error?.killed === true ||
    error?.code === 'ETIMEDOUT' ||
    error?.signal === 'SIGTERM' ||
    /timed out|timeout/i.test(String(error?.message ?? ''))
  );
}

function resolveExecutionCwd(root, requestedCwd) {
  const absoluteRoot = resolve(root);
  if (!requestedCwd) {
    return absoluteRoot;
  }
  const absoluteCwd = resolve(absoluteRoot, String(requestedCwd));
  const pathFromRoot = relative(absoluteRoot, absoluteCwd);
  if (pathFromRoot.startsWith('..') || isAbsolutePath(pathFromRoot)) {
    throw new Error('codeagentcli execute cwd must stay within the harness root');
  }
  return absoluteCwd;
}

function resolvePluginDir(pluginDir) {
  return resolve(pluginDir ? String(pluginDir) : SOURCE_ROOT);
}

function buildCodeAgentCliTraceCorrelation({ input, prompt, context }) {
  const correlation = context?.correlation ?? {};
  const provider = stringOrDefault(input.trace_provider ?? input.traceProvider ?? input.trace?.provider, 'ccrt');
  const sessionId = stringOrDefault(
    input.ccrt_session_id ?? input.trace_session_id ?? input.session_id ?? input.trace?.session_id,
    null
  );
  const traceId = stringOrDefault(input.ccrt_trace_id ?? input.trace_id ?? input.trace?.trace_id, null);
  const ccrtTarget = stringOrDefault(input.ccrt_target ?? input.trace?.target, null);
  const promptHash = sha256Hex(prompt);
  const summary = {
    provider,
    correlation_id: correlation.correlation_id ?? null,
    run_id: context?.run_id ?? null,
    stage_id: context?.stage_id ?? null,
    adapter_id: correlation.adapter_id ?? 'codeagentcli',
    operation: correlation.operation ?? 'execute',
    capability: correlation.capability ?? 'codeagentcli.execute',
    subject: correlation.subject ?? null,
    prompt_hash: promptHash,
    session_id: sessionId,
    trace_id: traceId,
    target: ccrtTarget
  };
  const metadata = Object.fromEntries(
    Object.entries(summary).filter(([, value]) => value !== null && value !== undefined && value !== '')
  );
  return {
    summary: metadata,
    env: {
      HARNESS_TRACE_PROVIDER: provider,
      HARNESS_TRACE_CORRELATION_ID: correlation.correlation_id ?? '',
      HARNESS_TRACE_RUN_ID: context?.run_id ?? '',
      HARNESS_TRACE_STAGE_ID: context?.stage_id ?? '',
      HARNESS_TRACE_ADAPTER_ID: correlation.adapter_id ?? 'codeagentcli',
      HARNESS_TRACE_OPERATION: correlation.operation ?? 'execute',
      HARNESS_TRACE_CAPABILITY: correlation.capability ?? 'codeagentcli.execute',
      HARNESS_TRACE_SUBJECT: correlation.subject ?? '',
      HARNESS_TRACE_PROMPT_HASH: promptHash,
      CCRT_CORRELATION_ID: correlation.correlation_id ?? '',
      ...(sessionId ? { CCRT_SESSION_ID: sessionId } : {}),
      ...(traceId ? { CCRT_TRACE_ID: traceId } : {}),
      ...(ccrtTarget ? { CCRT_TARGET: ccrtTarget } : {}),
      HARNESS_TRACE_METADATA_JSON: JSON.stringify(metadata)
    }
  };
}

function mergeEnv(env, defaults = {}) {
  const merged = { ...process.env, ...defaults };
  if (!env || typeof env !== 'object' || Array.isArray(env)) {
    return merged;
  }
  for (const [key, value] of Object.entries(env)) {
    if (typeof key === 'string' && key.trim() !== '' && value !== undefined && value !== null) {
      merged[key] = String(value);
    }
  }
  return merged;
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

async function executeMcpReadResource({ root, input }) {
  const resource = stringOrDefault(input.resource, null);
  const resourcePath = stringOrDefault(input.path, resource);
  if (!resource) {
    throw new Error('MCP read_resource requires input.resource');
  }
  if (!resourcePath) {
    throw new Error('MCP read_resource requires input.path');
  }
  const absoluteRoot = resolve(root);
  const absolutePath = resolve(absoluteRoot, resourcePath);
  const pathFromRoot = relative(absoluteRoot, absolutePath);
  if (pathFromRoot.startsWith('..') || pathFromRoot === '' || isAbsolutePath(pathFromRoot)) {
    throw new Error('MCP read_resource path must stay within the harness root');
  }
  const started = Date.now();
  const content = await readFile(absolutePath, 'utf8');
  return {
    resource,
    path: pathFromRoot,
    bytes: Buffer.byteLength(content),
    duration_ms: Date.now() - started,
    content: summarizeText(content)
  };
}

function isAbsolutePath(value) {
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('\\\\') || value.startsWith('/');
}

async function executeHumanApprovalRecordDecision({ input }) {
  const decision = stringOrDefault(input.decision, null);
  const approver = stringOrDefault(input.approver, null);
  if (!['approved', 'rejected'].includes(decision)) {
    throw new Error('Human approval record_decision requires decision approved or rejected');
  }
  if (!approver) {
    throw new Error('Human approval record_decision requires input.approver');
  }
  return {
    decision,
    approver,
    reason: stringOrDefault(input.reason, ''),
    scope: stringOrDefault(input.scope, ''),
    decided_at: new Date().toISOString()
  };
}

async function executeHumanApprovalRequestDecision({ input }) {
  const request = stringOrDefault(input.request, null);
  const approverGroup = stringOrDefault(input.approver_group, null);
  if (!request) {
    throw new Error('Human approval request_decision requires input.request');
  }
  if (!approverGroup) {
    throw new Error('Human approval request_decision requires input.approver_group');
  }
  const scope = stringOrDefault(input.scope, '');
  return {
    decision: 'pending',
    approval_id: `ap-${sha256Hex({ request, approver_group: approverGroup, scope }).slice(0, 16)}`,
    approver_group: approverGroup,
    request,
    scope,
    requested_at: new Date().toISOString()
  };
}
