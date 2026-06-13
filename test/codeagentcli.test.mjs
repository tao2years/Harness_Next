import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  normalizeHostEvent,
  resolvePluginRoot
} from '../src/adapter/codeagentcli.mjs';
import { isMainModule, parseCliArgs } from '../scripts/harness-next.mjs';

test('normalizeHostEvent maps CodeAgentCLI hook names to Harness events', () => {
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'SessionStart', source: 'startup' }).type,
    'host.session_started'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'UserPromptSubmit', prompt: 'refactor' }).type,
    'host.prompt_submitted'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }).type,
    'action.requested'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }).type,
    'tool.completed'
  );
  assert.equal(
    normalizeHostEvent({ hook_event_name: 'PostToolUseFailure', tool_name: 'Bash' }).type,
    'tool.failed'
  );
  assert.equal(normalizeHostEvent({ hook_event_name: 'Stop' }).type, 'host.session_stopped');
});

test('normalizeHostEvent rejects unknown host hook names', () => {
  assert.throws(
    () => normalizeHostEvent({ hook_event_name: 'before_stage' }),
    /Unsupported CodeAgentCLI hook/
  );
});

test('resolvePluginRoot prefers CODEAGENT3_PLUGIN_ROOT and falls back to CLAUDE_PLUGIN_ROOT', () => {
  assert.equal(
    resolvePluginRoot({
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin/cac',
      CLAUDE_PLUGIN_ROOT: 'D:/plugin/claude'
    }),
    'D:/plugin/cac'
  );
  assert.equal(
    resolvePluginRoot({
      CLAUDE_PLUGIN_ROOT: 'D:/plugin/claude'
    }),
    'D:/plugin/claude'
  );
});

test('parseCliArgs dispatches supported harness commands', () => {
  assert.deepEqual(parseCliArgs(['init', '--root', 'D:/repo']), {
    command: 'init',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['run', '--root', 'D:/repo', '--request', 'refactor']), {
    command: 'run',
    root: 'D:/repo',
    request: 'refactor'
  });
  assert.deepEqual(parseCliArgs(['validate', '--root', 'D:/repo', '--run-id', 'run-1']), {
    command: 'validate',
    root: 'D:/repo',
    runId: 'run-1'
  });
  assert.deepEqual(parseCliArgs([
    'evidence',
    'command-result',
    '--root',
    'D:/repo',
    '--run-id',
    'latest',
    '--subject',
    'npm test',
    '--exit-code',
    '0',
    '--stdout',
    'pass'
  ]), {
    command: 'evidence',
    subcommand: 'command-result',
    root: 'D:/repo',
    runId: 'latest',
    subject: 'npm test',
    exitCode: 0,
    stdout: 'pass'
  });
});

test('isMainModule handles Windows file paths', () => {
  assert.equal(
    isMainModule('file:///D:/harness_repos/Harness_Next/scripts/harness-next.mjs', 'D:\\harness_repos\\Harness_Next\\scripts\\harness-next.mjs'),
    true
  );
});

test('plugin manifest, command file and hook file reference existing runtime scripts', async () => {
  assert.equal(existsSync('.cac-plugin/plugin.json'), true);
  assert.equal(existsSync('commands/harness.md'), true);
  assert.equal(existsSync('hooks/hooks.json'), true);
  assert.equal(existsSync('scripts/harness-next.mjs'), true);
  assert.equal(existsSync('scripts/hook-bridge.mjs'), true);

  const manifest = JSON.parse(await readFile('.cac-plugin/plugin.json', 'utf8'));
  const hooks = JSON.parse(await readFile('hooks/hooks.json', 'utf8'));
  const command = await readFile('commands/harness.md', 'utf8');
  assert.equal(manifest.name, 'harness-next');
  assert.match(command, /\$ARGUMENTS/);
  assert.match(command, /harness-next\.mjs/);
  assert.equal(typeof hooks.description, 'string');
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /hook-bridge\.mjs/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /CODEAGENT3_PLUGIN_ROOT/);
  assert.equal(hooks.hooks.PreToolUse[0].hooks[0].shell, 'powershell');
});
