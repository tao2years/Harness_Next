#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const hookDir = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.dirname(hookDir)
const projectRoot = process.cwd()

function readStdin() {
  try {
    return readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function readPayload() {
  const input = readStdin().trim()
  if (!input) return {}
  try {
    return JSON.parse(input)
  } catch {
    return {}
  }
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function normalize(filePath) {
  if (!filePath) return ''
  return filePath.split(path.sep).join('/').replace(/\\/g, '/')
}

function relativeToProject(filePath) {
  const normalized = normalize(path.resolve(filePath))
  const root = normalize(projectRoot)
  if (normalized === root) return ''
  if (normalized.startsWith(`${root}/`)) return normalized.slice(root.length + 1)
  return normalize(filePath)
}

function respondBlock(reason) {
  process.stdout.write(JSON.stringify({
    decision: 'block',
    reason,
    systemMessage: 'Harness Runtime private fact access is blocked.',
  }))
}

function launcherCommand(args) {
  return `node "${path.join(pluginRoot, 'runtime', 'harness-launcher.js')}" ${args}`
}

function candidatePaths(payload) {
  const input = payload.tool_input || payload.toolInput || payload.input || {}
  return [
    input.file_path,
    input.filePath,
    input.path,
    input.filename,
    input.target_file,
    input.targetFile,
  ].filter(Boolean)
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

function toolName(payload) {
  return String(payload.tool_name || payload.toolName || payload.name || '').toLowerCase()
}

function isReadTool(payload) {
  const name = toolName(payload)
  return name === 'read' || name === 'grep' || name === 'glob'
}

function isWriteTool(payload) {
  const name = toolName(payload)
  return name === 'write' || name === 'edit' || name === 'multiedit' || name === 'notebookedit'
}

function commandLooksUnsafe(payload) {
  const input = payload.tool_input || payload.toolInput || payload.input || {}
  const command = String(input.command || input.cmd || '')
  return /\.harness[\\/]+runs[\\/]+[^"'`\s]+[\\/]+(?:state\.json|next-action\.json|workflow\.ya?ml|turn-control\.json)/i.test(command)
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
    state: readJson(path.join(runDir, 'state.json')),
    nextAction: readJson(path.join(runDir, 'next-action.json'))?.next_action,
    turnControl: readJson(path.join(runDir, 'turn-control.json')),
  }
}

function handoffBlockMessage(snapshot) {
  const next = snapshot.nextAction || {}
  return [
    'Harness step handoff required. Stop now and let the Stop hook inject the next step.',
    '',
    `Run: ${snapshot.runId}`,
    `Step: ${next.stage || snapshot.turnControl?.stage || snapshot.state?.current_stage || 'unknown'}/${next.step || snapshot.turnControl?.step || snapshot.state?.current_step || 'unknown'}`,
    '',
    'Do not continue into the next Harness step in the same assistant turn.',
    'The next step must start from the Stop hook instruction.',
    '',
    'Useful command:',
    launcherCommand(`status --project-root . --run ${snapshot.runId}`),
  ].join('\n')
}

function shouldBlockForHandoff(snapshot) {
  if (!snapshot?.turnControl?.handoff_required) return false
  const type = snapshot.nextAction?.type || snapshot.turnControl?.next_action_type
  return !['agent_task', 'agent_prompt'].includes(type)
}

function isRuntimePrivateReadPath(filePath) {
  const relative = relativeToProject(filePath)
  if (!relative.startsWith('.harness/runs/')) return false
  return /\/(?:state\.json|next-action\.json|workflow\.ya?ml|turn-control\.json)$/.test(relative) ||
    relative.includes('/checkpoints/') ||
    relative.includes('/reports/') ||
    relative.includes('/trace/') ||
    relative.includes('/recovery/')
}

function isRuntimeFactWritePath(filePath) {
  const relative = relativeToProject(filePath)
  if (!relative.startsWith('.harness/runs/')) return false
  if (relative.includes('/artifacts/')) return false
  return /\/(?:state\.json|next-action\.json|workflow\.ya?ml|turn-control\.json)$/.test(relative) ||
    relative.includes('/checkpoints/') ||
    relative.includes('/logs/') ||
    relative.includes('/reports/') ||
    relative.includes('/trace/') ||
    relative.includes('/recovery/')
}

const payload = readPayload()
const snapshot = currentRunSnapshot()

if (shouldBlockForHandoff(snapshot)) {
  respondBlock(handoffBlockMessage(snapshot))
  process.exit(0)
}

const toolInput = payload.tool_input || payload.toolInput || payload.input || {}
const candidates = [...candidatePaths(payload), ...collectPathValues(toolInput)]
const blockedByPath = candidates.some(filePath => {
  if (isReadTool(payload)) return isRuntimePrivateReadPath(filePath)
  if (isWriteTool(payload)) return isRuntimeFactWritePath(filePath)
  return isRuntimePrivateReadPath(filePath) || isRuntimeFactWritePath(filePath)
})
const unsafeShell = toolName(payload) === 'bash' && !isHarnessRuntimeLauncherCommand(toolInput.command) && commandLooksUnsafe(payload)

if (blockedByPath || unsafeShell) {
  respondBlock([
    'Harness Runtime private fact access is blocked.',
    '',
    'Runtime owns .harness/runs state, next-action, workflow snapshots, checkpoints, reports, trace, and recovery files.',
    'Agents may read .harness/runs/<run-id>/logs/runtime.log for failure recovery.',
    'Write workflow deliverables under .harness/changes/<change-id>/ or permitted run artifacts, then use the Harness submit command.',
  ].join('\n'))
}
