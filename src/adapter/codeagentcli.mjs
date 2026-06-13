const HOOK_EVENT_MAP = {
  SessionStart: 'host.session_started',
  UserPromptSubmit: 'host.prompt_submitted',
  PreToolUse: 'action.requested',
  PostToolUse: 'tool.completed',
  PostToolUseFailure: 'tool.failed',
  Stop: 'host.session_stopped'
};

export function normalizeHostEvent(input) {
  const hookName = input.hook_event_name ?? input.hookEventName ?? input.event;
  const type = HOOK_EVENT_MAP[hookName];
  if (!type) {
    throw new Error(`Unsupported CodeAgentCLI hook: ${hookName}`);
  }
  return {
    schema_version: 1,
    adapter_id: 'codeagentcli',
    type,
    host_hook: hookName,
    actor: {
      actor_id: 'codeagentcli',
      actor_type: 'runtime_host'
    },
    raw: input
  };
}

export function resolvePluginRoot(env = process.env, fallback = process.cwd()) {
  return env.CODEAGENT3_PLUGIN_ROOT ?? env.CLAUDE_PLUGIN_ROOT ?? fallback;
}
