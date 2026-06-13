import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  normalizeHostEvent,
  resolvePluginRoot
} from '../src/adapter/codeagentcli.mjs';
import { isMainModule, parseCliArgs } from '../scripts/harness-next.mjs';
import { runHookBridge } from '../scripts/hook-bridge.mjs';
import { initWorkspace, startRun } from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';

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
  assert.deepEqual(parseCliArgs(['run', 'start', '--root', 'D:/repo']), {
    command: 'run',
    subcommand: 'start',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['run', 'status', '--root', 'D:/repo']), {
    command: 'status',
    subcommand: 'status',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['compile', '--root', 'D:/repo']), {
    command: 'compile',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['evidence', 'list', '--root', 'D:/repo']), {
    command: 'evidence',
    subcommand: 'list',
    root: 'D:/repo'
  });
  assert.deepEqual(parseCliArgs(['trace', 'attach', '--root', 'D:/repo', '--uri', 'ccrt://trace/1']), {
    command: 'trace',
    subcommand: 'attach',
    root: 'D:/repo',
    uri: 'ccrt://trace/1'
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

test('parseCliArgs rejects missing values and invalid exit codes', () => {
  assert.throws(() => parseCliArgs(['run', '--root']), /Missing value for --root/);
  assert.throws(
    () => parseCliArgs(['evidence', 'command-result', '--exit-code', 'abc']),
    /Invalid --exit-code/
  );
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
  assert.deepEqual(
    manifest.capabilities.map((capability) => capability.operation),
    ['bash_command', 'file_edit', 'mcp_call']
  );
  assert.match(command, /\$ARGUMENTS/);
  assert.match(command, /harness-next\.mjs/);
  assert.match(command, /run start/);
  assert.match(command, /trace attach/);
  assert.equal(typeof hooks.description, 'string');
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /hook-bridge\.mjs/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$env:CODEAGENT3_PLUGIN_ROOT/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /\$env:HARNESS_ROOT/);
  assert.match(hooks.hooks.PreToolUse[0].hooks[0].command, /Join-Path/);
  assert.equal(hooks.hooks.PreToolUse[0].hooks[0].shell, 'powershell');
});

test('runHookBridge appends host event to latest Harness run when HARNESS_ROOT is set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-bridge-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook', request: 'hook bridge validation' });

  const result = await runHookBridge({
    stdin: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.ok, true);
  assert.equal(result.appended, true);
  assert.equal(events.at(-1).type, 'action.requested');
  assert.equal(events.at(-1).actor.actor_id, 'codeagentcli');
  assert.equal(events.at(-2).type, 'policy.evaluated');
  assert.equal(events.at(-1).result.policy_decision_id, events.at(-2).result.policy_decision_id);
});

test('runHookBridge accepts stdin JSON with a byte order mark', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-bom-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook-bom', request: 'hook bom validation' });

  const result = await runHookBridge({
    stdin: `\uFEFF${JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' })}`,
    env: {
      CODEAGENT3_PLUGIN_ROOT: 'D:/plugin',
      HARNESS_ROOT: root
    }
  });
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(result.appended, true);
  assert.equal(events.at(-1).type, 'action.requested');
});

test('hook-bridge script entry appends host event when run by node on Windows paths', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-hook-spawn-'));
  await initWorkspace({ root });
  const run = await startRun({ root, runId: 'run-hook-spawn', request: 'hook spawn validation' });
  const scriptPath = join(process.cwd(), 'scripts', 'hook-bridge.mjs');

  const child = spawnSync(process.execPath, [scriptPath], {
    cwd: root,
    input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash' }),
    encoding: 'utf8',
    env: {
      ...process.env,
      CODEAGENT3_PLUGIN_ROOT: process.cwd()
    }
  });
  assert.equal(child.status, 0, child.stderr);
  const output = JSON.parse(child.stdout);
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(output.ok, true);
  assert.equal(output.appended, true);
  assert.equal(events.at(-1).type, 'action.requested');
  assert.equal(events.at(-2).type, 'policy.evaluated');
});
