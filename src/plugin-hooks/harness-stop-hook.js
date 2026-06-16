#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const hookDir = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.dirname(hookDir)
const projectRoot = process.cwd()

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function respondBlock(reason, systemMessage) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason, systemMessage }))
}

function launcherCommand(args) {
  return `node "${path.join(pluginRoot, 'runtime', 'harness-launcher.js')}" ${args}`
}

const latest = readJson(path.join(projectRoot, '.harness', 'runs', 'latest.json'))
const runId = latest?.active_run_id || latest?.latest_run_id
if (!runId) process.exit(0)

const runDir = path.join(projectRoot, '.harness', 'runs', runId)
const state = readJson(path.join(runDir, 'state.json'))
const next = readJson(path.join(runDir, 'next-action.json'))?.next_action
if (!state || !next) process.exit(0)
if (['completed', 'cancelled'].includes(state.status)) process.exit(0)

if (next.type === 'agent_task' || next.type === 'agent_prompt') {
  const outputs = (next.expected_outputs || []).map(output => path.join('.harness', 'runs', runId, output).split(path.sep).join('/'))
  const prompt = [
    'Harness has an active workflow step that must be completed before stopping.',
    '',
    `Run: ${runId}`,
    `Stage: ${next.stage}`,
    `Step: ${next.step}`,
    '',
    'Task:',
    next.message,
    '',
    'User input:',
    next.user_input || state.user_input || '',
    '',
    'Required behavior:',
    '1. Inspect the target project and existing artifacts before editing.',
    '2. Perform the requested work for this step.',
    `3. Write the expected artifact file(s): ${outputs.join(', ') || '(none)'}.`,
    '4. Submit the step through Harness Runtime.',
    '',
    'Submit command:',
    launcherCommand(`submit --project-root . --summary "completed ${next.step}"`),
    '',
    'After submitting, allow the Stop hook to route the next step. Do not hand-edit .harness state files.',
  ].join('\n')
  respondBlock(prompt, `Harness next action required | Run: ${runId} | Step: ${next.step}`)
  process.exit(0)
}

if (next.type === 'failure' || state.status === 'failed') {
  const prompt = [
    'Harness runtime failed and needs recovery before the workflow can continue.',
    '',
    `Run: ${runId}`,
    `Stage: ${next.stage || state.current_stage || 'unknown'}`,
    `Step: ${next.step || state.current_step || 'unknown'}`,
    '',
    'Failure:',
    next.message || state.errors?.at?.(-1)?.message || 'Unknown Harness runtime failure.',
    '',
    'Required behavior:',
    '1. Inspect the target project, runtime log, state, and expected workflow step.',
    `2. Read: ${path.join('.harness', 'runs', runId, 'logs', 'runtime.log').split(path.sep).join('/')}`,
    '3. Fix the concrete project or workflow issue if it is safe to do so.',
    '4. Continue with one of the runtime commands below.',
    '',
    'Useful commands:',
    launcherCommand('status --project-root .'),
    launcherCommand('resume --project-root .'),
    launcherCommand('cancel --project-root .'),
    '',
    'Do not hand-edit .harness state files.',
  ].join('\n')
  respondBlock(prompt, `Harness runtime failed | Run: ${runId} | Step: ${next.step || state.current_step || 'unknown'}`)
  process.exit(0)
}

if (next.type === 'manual_confirm') {
  const prompt = [
    'Harness is waiting for explicit user confirmation before continuing.',
    '',
    `Run: ${runId}`,
    `Stage: ${next.stage}`,
    `Step: ${next.step}`,
    next.message || 'Please ask the user whether to continue.',
    '',
    'If the user approves, run:',
    launcherCommand('resume --project-root . --confirm'),
  ].join('\n')
  respondBlock(prompt, `Harness confirmation required | Run: ${runId} | Step: ${next.step}`)
}
