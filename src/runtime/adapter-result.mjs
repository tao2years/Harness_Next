import { sha256Hex } from '../core/hash.mjs';

export function normalizeAdapterResult({ adapterId, operation, capability, status, output = {}, error = null }) {
  const base = {
    schema_version: 1,
    adapter_id: adapterId,
    operation,
    capability,
    status,
    kind: `${adapterId}_${operation}`.replace(/[^A-Za-z0-9_-]+/g, '_'),
    summary: `${adapterId}.${operation} ${status}`,
    refs: [],
    metrics: {},
    diagnostics: []
  };
  const normalized = normalizeKnownAdapterResult(base, output);
  if (error) {
    normalized.diagnostics.push({
      level: 'error',
      message: typeof error.message === 'string' ? error.message : JSON.stringify(error)
    });
  }
  return normalized;
}

export function adapterOutputHash(output = {}) {
  return sha256Hex(output);
}

function normalizeKnownAdapterResult(base, output) {
  if (base.adapter_id === 'git' && base.operation === 'commit') {
    return {
      ...base,
      kind: 'git_commit',
      summary: stringOrDefault(output.message, output.commit_sha ?? 'git commit'),
      refs: [
        ...(output.commit_sha ? [{ kind: 'commit_sha', value: String(output.commit_sha) }] : []),
        ...(output.branch ? [{ kind: 'branch', value: String(output.branch) }] : [])
      ]
    };
  }
  if (base.adapter_id === 'ci' && base.operation === 'run_check') {
    return {
      ...base,
      kind: 'ci_check',
      summary: stringOrDefault(output.check, 'ci check'),
      refs: [
        ...(output.conclusion ? [{ kind: 'ci_conclusion', value: String(output.conclusion) }] : []),
        ...(output.url ? [{ kind: 'external_url', value: String(output.url) }] : [])
      ],
      metrics: {
        ...(Number.isFinite(output.duration_ms) ? { duration_ms: output.duration_ms } : {})
      }
    };
  }
  if (base.adapter_id === 'codeagentcli' && base.operation === 'execute') {
    return {
      ...base,
      kind: 'codeagentcli_execute',
      summary: `codeagentcli ${stringOrDefault(output.conclusion, base.status)}`,
      refs: [
        ...(output.conclusion ? [{ kind: 'host_conclusion', value: String(output.conclusion) }] : []),
        ...(output.prompt_hash ? [{ kind: 'prompt_hash', value: String(output.prompt_hash) }] : []),
        ...(output.trace_correlation?.correlation_id ? [{ kind: 'trace_correlation_id', value: String(output.trace_correlation.correlation_id) }] : []),
        ...(output.trace_correlation?.session_id ? [{ kind: 'ccrt_session_id', value: String(output.trace_correlation.session_id) }] : []),
        ...(output.trace_correlation?.trace_id ? [{ kind: 'ccrt_trace_id', value: String(output.trace_correlation.trace_id) }] : []),
        ...(output.timed_out ? [{ kind: 'timeout', value: String(output.timeout_ms ?? 'true') }] : []),
        ...(output.error_code != null ? [{ kind: 'error_code', value: String(output.error_code) }] : []),
        ...(output.signal ? [{ kind: 'signal', value: String(output.signal) }] : []),
        ...(output.command ? [{ kind: 'runtime_command', value: String(output.command) }] : []),
        ...(output.output_format ? [{ kind: 'output_format', value: String(output.output_format) }] : []),
        ...(output.plugin_dir ? [{ kind: 'plugin_dir_hash', value: sha256Hex(String(output.plugin_dir)) }] : [])
      ],
      metrics: {
        ...(Number.isFinite(output.duration_ms) ? { duration_ms: output.duration_ms } : {}),
        ...(Number.isInteger(output.exit_code) ? { exit_code: output.exit_code } : {})
      },
      diagnostics: [
        ...base.diagnostics,
        ...(output.conclusion && output.conclusion !== 'success'
          ? [{ level: output.conclusion === 'timeout' ? 'warning' : 'error', message: `codeagentcli ${output.conclusion}` }]
          : []),
        ...(output.message ? [{ level: 'error', message: String(output.message) }] : [])
      ]
    };
  }
  if (base.adapter_id === 'mcp') {
    return {
      ...base,
      kind: 'mcp_call',
      summary: stringOrDefault(output.tool ?? output.resource, 'mcp call'),
      refs: [
        ...(output.tool ? [{ kind: 'mcp_tool', value: String(output.tool) }] : []),
        ...(output.resource ? [{ kind: 'mcp_resource', value: String(output.resource) }] : [])
      ],
      metrics: {
        ...(Number.isFinite(output.duration_ms) ? { duration_ms: output.duration_ms } : {}),
        ...(Number.isFinite(output.bytes) ? { bytes: output.bytes } : {})
      }
    };
  }
  if (base.adapter_id === 'human_approval') {
    return {
      ...base,
      kind: 'human_decision',
      summary: stringOrDefault(output.decision, 'human decision'),
      refs: [
        ...(output.decision ? [{ kind: 'decision', value: String(output.decision) }] : []),
        ...(output.approver ? [{ kind: 'approver', value: String(output.approver) }] : []),
        ...(output.approver_group ? [{ kind: 'approver', value: String(output.approver_group) }] : []),
        ...(output.approval_id ? [{ kind: 'approval_id', value: String(output.approval_id) }] : [])
      ]
    };
  }
  return base;
}

function stringOrDefault(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : String(fallback);
}
