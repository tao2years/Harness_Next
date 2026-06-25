#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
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

function compact(text, limit = 500) {
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  if (value.length <= limit) return value
  return `${value.slice(0, limit - 3)}...`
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

function outputExists(output) {
  if (typeof output === 'string') return existsSync(path.join(runDir, 'artifacts', output))
  if (output?.absolute_path) return existsSync(output.absolute_path)
  if (output?.display_path) return existsSync(path.join(projectRoot, output.display_path))
  if (output?.target === 'change') return existsSync(path.join(projectRoot, '.harness', 'changes', state.change_id || runId, output.path || ''))
  if (output?.path) return existsSync(path.join(runDir, 'artifacts', output.path))
  return false
}

function activeStepGuard(runDir, next, turnControl, mode) {
  const signature = `${runId}:${next.stage || 'unknown'}:${next.step || 'unknown'}:${next.type || 'unknown'}:${mode}`
  const guard = turnControl?.active_step_guard || {}
  if (guard.signature === signature && Number(guard.count || 0) >= 1) return false
  writeJson(path.join(runDir, 'turn-control.json'), {
    ...turnControl,
    handoff_required: false,
    active_step_guard: {
      signature,
      count: guard.signature === signature ? Number(guard.count || 0) + 1 : 1,
      updated_at: new Date().toISOString(),
    },
  })
  return true
}

function recentlyClearedHandoff(turnControl, graceMs = 30000) {
  if (turnControl?.cleared_by !== 'Stop' || !turnControl?.updated_at) return false
  const updatedAt = Date.parse(turnControl.updated_at)
  return Number.isFinite(updatedAt) && Date.now() - updatedAt < graceMs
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
if (!turnControl?.handoff_required) {
  if (recentlyClearedHandoff(turnControl)) process.exit(0)
  const expectedOutputs = next.expected_outputs || []
  const hasExpectedOutput = expectedOutputs.some(outputExists)
  if ((next.type === 'agent_task' || next.type === 'agent_prompt') &&
    state.steps?.[next.step]?.status === 'blocked' &&
    !hasExpectedOutput &&
    activeStepGuard(runDir, next, turnControl, 'continue')) {
    respondBlock([
      'Harness current step is still incomplete.',
      `Run: ${runId}`,
      `Step: ${next.stage}/${next.step}`,
      `Write artifact: ${expectedOutputs.map(outputDisplay).join(', ') || '(none)'}`,
      'Continue this same step. Do not move to another Harness step.',
    ].join('\n'), `Harness current step incomplete | Run: ${runId} | Step: ${next.step}`)
  } else if ((next.type === 'agent_task' || next.type === 'agent_prompt') &&
    state.steps?.[next.step]?.status === 'blocked' &&
    hasExpectedOutput &&
    activeStepGuard(runDir, next, turnControl, 'submit')) {
    respondBlock([
      'Harness current step artifact exists but the step is not submitted.',
      `Run: ${runId}`,
      `Step: ${next.stage}/${next.step}`,
      '',
      'Submit command:',
      launcherCommand(`submit --project-root . --run ${runId} --summary "completed ${next.step}"`),
    ].join('\n'), `Harness submit current step | Run: ${runId} | Step: ${next.step}`)
  }
  process.exit(0)
}

if (next.type === 'agent_task' || next.type === 'agent_prompt') {
  const outputs = (next.expected_outputs || []).map(outputDisplay)
  const prompt = [
    'Harness current step guidance.',
    `Run: ${runId}`,
    `Step: ${next.stage}/${next.step}`,
    `Task: ${compact(next.message)}`,
    `Write artifact: ${outputs.join(', ') || '(none)'}`,
    '',
    'Continue now in this same Harness step:',
    '1. Do the task above.',
    '2. Write the artifact file.',
    '3. Run the submit command when the artifact is ready.',
    '',
    'Submit command after artifact is ready:',
    launcherCommand(`submit --project-root . --run ${runId} --summary "completed ${next.step}"`),
  ].join('\n')
  clearTurnControl(runDir, `injected-${next.step}`)
  respondBlock(prompt, `Harness current step | Run: ${runId} | Step: ${next.step}`)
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
    'Harness blocked stop: user confirmation is required.',
    `Run: ${runId}`,
    `Step: ${next.stage}/${next.step}`,
    `Review artifact(s): ${outputs.join(', ') || '(none)'}`,
    '',
    'Confirmation command:',
    launcherCommand(`resume --project-root . --run ${runId} --confirm`),
  ].join('\n')
  clearTurnControl(runDir, `manual-confirm-${next.step}`)
  respondBlock(prompt, `Harness confirmation required | Run: ${runId} | Step: ${next.step}`)
}
