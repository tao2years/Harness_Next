#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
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

function writeJson(filePath, value) {
  try {
    writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  } catch {
    // Hooks must not fail just because coordination bookkeeping failed.
  }
}

function respondBlock(reason, systemMessage) {
  process.stdout.write(JSON.stringify({ decision: 'block', reason, systemMessage }))
}

function launcherCommand(args) {
  return `node "${path.join(pluginRoot, 'runtime', 'harness-launcher.js')}" ${args}`
}

function outputDisplay(output) {
  if (typeof output === 'string') return path.join('.harness', 'runs', runId, output).split(path.sep).join('/')
  return output?.display_path || output?.path || '(unknown)'
}

function runPath(...parts) {
  return path.join('.harness', 'runs', runId, ...parts).split(path.sep).join('/')
}

function clearTurnControl(runDir, reason) {
  const existing = readJson(path.join(runDir, 'turn-control.json')) || {}
  writeJson(path.join(runDir, 'turn-control.json'), {
    ...existing,
    handoff_required: false,
    cleared_by: 'Stop',
    reason,
    updated_at: new Date().toISOString(),
  })
}

const latest = readJson(path.join(projectRoot, '.harness', 'runs', 'latest.json'))
const runId = latest?.active_run_id || latest?.latest_run_id
if (!runId) process.exit(0)

const runDir = path.join(projectRoot, '.harness', 'runs', runId)
const state = readJson(path.join(runDir, 'state.json'))
const next = readJson(path.join(runDir, 'next-action.json'))?.next_action
const turnControl = readJson(path.join(runDir, 'turn-control.json'))
if (!state || !next) process.exit(0)
if (['completed', 'cancelled'].includes(state.status)) process.exit(0)
if (!turnControl?.handoff_required) process.exit(0)

if (next.type === 'agent_task' || next.type === 'agent_prompt') {
  const outputs = (next.expected_outputs || []).map(outputDisplay)
  const prompt = [
    'Harness next step required.',
    `Run: ${runId}`,
    `Step: ${next.stage}/${next.step}`,
    '',
    `Task: ${String(next.message || '').trim()}`,
    `Write artifact(s): ${outputs.join(', ') || '(none)'}`,
    '',
    'Continue this Harness step now:',
    '1. Inspect only what is needed for this step.',
    '2. Write the requested artifact file(s).',
    '3. Run the submit command below before ending the turn.',
    '',
    'Submit command:',
    launcherCommand(`submit --project-root . --run ${runId} --summary "completed ${next.step}"`),
  ].join('\n')
  clearTurnControl(runDir, `agent-step-${next.step}`)
  respondBlock(prompt, `Harness next step | Run: ${runId} | Step: ${next.step}`)
  process.exit(0)
}

if (next.type === 'failure' || state.status === 'failed') {
  const prompt = [
    'Harness blocked stop: runtime failure needs recovery.',
    `Run: ${runId}`,
    `Step: ${next.stage || state.current_stage || 'unknown'}/${next.step || state.current_step || 'unknown'}`,
    `Failure: ${next.message || state.errors?.at?.(-1)?.message || 'Unknown Harness runtime failure.'}`,
    `Runtime log: ${runPath('logs', 'runtime.log')}`,
    '',
    'Useful commands:',
    launcherCommand(`status --project-root . --run ${runId}`),
    launcherCommand(`resume --project-root . --run ${runId}`),
    launcherCommand(`cancel --project-root . --run ${runId}`),
    '',
    'Do not hand-edit .harness state files.',
  ].join('\n')
  clearTurnControl(runDir, 'runtime-failure')
  respondBlock(prompt, `Harness runtime failed | Run: ${runId} | Step: ${next.step || state.current_step || 'unknown'}`)
  process.exit(0)
}

if (next.type === 'manual_confirm') {
  const outputs = (next.expected_outputs || []).map(outputDisplay)
  const prompt = [
    'Harness confirmation required.',
    `Run: ${runId}`,
    `Step: ${next.stage}/${next.step}`,
    '',
    'Review artifact(s):',
    ...(outputs.length ? outputs : ['(none)']),
    '',
    'Next assistant action:',
    'Use AskUserQuestion to ask the user whether to approve the artifact and continue.',
    'Do not continue or run the confirmation command until the user approves in AskUserQuestion.',
    'If approved, run the confirmation command below.',
    'If changes are requested, revise the artifact and submit the step again.',
    '',
    'Confirmation command:',
    launcherCommand(`resume --project-root . --run ${runId} --confirm`),
  ].join('\n')
  clearTurnControl(runDir, `manual-confirm-${next.step}`)
  respondBlock(prompt, `Harness confirmation required | Run: ${runId} | Step: ${next.step}`)
}
