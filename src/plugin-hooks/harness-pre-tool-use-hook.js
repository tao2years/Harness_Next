#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const hookDir = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.dirname(hookDir)
const projectRoot = process.cwd()

function readStdinJson() {
  try {
    const input = readFileSync(0, 'utf8').trim()
    return input ? JSON.parse(input) : null
  } catch {
    return null
  }
}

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

function renderRuntimeCommand(command) {
  return String(command || '').replaceAll('<plugin-root>', pluginRoot)
}

function normalizePath(value) {
  if (!value || typeof value !== 'string') return ''
  return path.resolve(projectRoot, value).split(path.sep).join('/').toLowerCase()
}

function isProtectedHarnessFactPath(value) {
  const normalized = normalizePath(value)
  if (!normalized.includes('/.harness/runs/')) return false
  if (/\/\.harness\/runs\/(latest|index)\.json$/.test(normalized)) return true
  if (/\/\.harness\/runs\/latest\.json$/.test(normalized)) return true
  if (/\/\.harness\/runs\/[^/]+\/(state|next-action|workflow)\.json$/.test(normalized)) return true
  if (/\/\.harness\/runs\/[^/]+\/workflow\.ya?ml$/.test(normalized)) return true
  if (/\/\.harness\/runs\/[^/]+\/(logs|checkpoints|reports|context|recovery)\//.test(normalized)) return true
  return false
}

function collectPathValues(value, paths = []) {
  if (!value || typeof value !== 'object') return paths
  for (const [key, child] of Object.entries(value)) {
    if (typeof child === 'string' && /(^|_)(file|path|notebook)(_|$)/i.test(key)) {
      paths.push(child)
    } else if (Array.isArray(child)) {
      for (const item of child) collectPathValues(item, paths)
    } else if (child && typeof child === 'object') {
      collectPathValues(child, paths)
    }
  }
  return paths
}

function commandReferencesProtectedFact(command) {
  if (!command || typeof command !== 'string') return false
  const normalized = command.replaceAll('\\', '/').toLowerCase()
  if (!normalized.includes('.harness/runs/')) return false
  return /(^|[/"'\s])\.harness\/runs\/((latest|index)\.json|[^ "';&|<>]+\/(state\.json|next-action\.json|workflow\.ya?ml|(logs|checkpoints|reports|context|recovery)\/[^ "';&|<>]+))/.test(normalized)
}

function isHarnessRuntimeLauncherCommand(command) {
  if (!command || typeof command !== 'string') return false
  return command.replaceAll('\\', '/').toLowerCase().includes('/runtime/harness-launcher.js')
}

function latestRunId() {
  const latest = readJson(path.join(projectRoot, '.harness', 'runs', 'latest.json'))
  return latest?.active_run_id || latest?.latest_run_id || null
}

function currentRunSnapshot() {
  const runId = latestRunId()
  if (!runId) return null
  const runDir = path.join(projectRoot, '.harness', 'runs', runId)
  return {
    runId,
    runDir,
    state: readJson(path.join(runDir, 'state.json')),
    nextAction: readJson(path.join(runDir, 'next-action.json'))?.next_action,
    turnControl: readJson(path.join(runDir, 'turn-control.json')),
  }
}

function isMutatingFileTool(toolName) {
  return /^(write|edit|multiedit|notebookedit)$/i.test(toolName)
}

function isShellTool(toolName) {
  return /^bash$/i.test(toolName)
}

function handoffBlockMessage(snapshot) {
  const next = snapshot.nextAction || {}
  const submit = renderRuntimeCommand(next.actions?.submit?.command)
  const status = renderRuntimeCommand(next.actions?.status?.command)
  return [
    'Harness step handoff required. Stop now and let the Stop hook inject the next step.',
    '',
    `Run: ${snapshot.runId}`,
    `Stage: ${next.stage || snapshot.turnControl?.stage || snapshot.state?.current_stage || 'unknown'}`,
    `Step: ${next.step || snapshot.turnControl?.step || snapshot.state?.current_step || 'unknown'}`,
    '',
    'Do not continue into the next Harness step in the same assistant turn.',
    'The next step must start from the Stop hook instruction.',
    '',
    'Next action command refs:',
    submit ? `Submit: ${submit}` : '',
    status ? `Status: ${status}` : launcherCommand(`status --project-root . --run ${snapshot.runId}`),
  ].filter(Boolean).join('\n')
}

const event = readStdinJson()
if (!event) process.exit(0)

const toolName = event.tool_name || event.toolName || event.name || ''
const toolInput = event.tool_input || event.toolInput || event.input || {}
const snapshot = currentRunSnapshot()

if (snapshot?.turnControl?.handoff_required) {
  respondBlock(handoffBlockMessage(snapshot), 'Harness step handoff required')
  process.exit(0)
}

const paths = collectPathValues(toolInput)
const blockedPath = isMutatingFileTool(toolName) ? paths.find(isProtectedHarnessFactPath) : null

if (blockedPath) {
  respondBlock([
    'Harness Runtime fact file edits are blocked.',
    '',
    `Blocked path: ${blockedPath}`,
    '',
    'Runtime owns .harness/runs state, next-action, workflow snapshots, checkpoints, and logs.',
    'Write expected artifacts under .harness/runs/<run-id>/artifacts, then submit through Harness Runtime.',
    '',
    'Submit/status commands:',
    launcherCommand('submit --project-root . --summary "completed <step-id>"'),
    launcherCommand('status --project-root .'),
  ].join('\n'), 'Harness blocked direct Runtime fact file edit')
  process.exit(0)
}

if (isShellTool(toolName) && !isHarnessRuntimeLauncherCommand(toolInput.command) && commandReferencesProtectedFact(toolInput.command)) {
  respondBlock([
    'Harness Runtime fact file edits through shell commands are blocked.',
    '',
    'Runtime owns .harness/runs state, next-action, workflow snapshots, checkpoints, and logs.',
    'Use the generated Harness Runtime command instead of editing these files directly.',
    '',
    'Submit/status commands:',
    launcherCommand('submit --project-root . --summary "completed <step-id>"'),
    launcherCommand('status --project-root .'),
  ].join('\n'), 'Harness blocked shell edit of Runtime fact file')
}
