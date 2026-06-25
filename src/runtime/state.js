import path from 'node:path'

import { latestPath, runDir } from './run-dir.js'
import { readJson, writeJson } from './files.js'

export function statePath(projectRoot, runId) {
  return path.join(runDir(projectRoot, runId), 'state.json')
}

export async function readState(projectRoot, runId) {
  return readJson(statePath(projectRoot, runId))
}

export async function writeState(projectRoot, state) {
  state.updated_at = new Date().toISOString()
  await writeJson(statePath(projectRoot, state.run_id), state)
}

export async function readLatest(projectRoot) {
  return readJson(latestPath(projectRoot), {
    latest_run_id: null,
    active_run_id: null,
    updated_at: null,
  })
}

export async function resolveRunId(projectRoot, explicitRunId) {
  if (explicitRunId) return explicitRunId
  const latest = await readLatest(projectRoot)
  return latest.active_run_id || latest.latest_run_id
}

export function createInitialState({ runId, workflow, userInput }) {
  const stages = {}
  const steps = {}
  for (const stage of workflow.stages) stages[stage.id] = { status: 'pending' }
  for (const step of workflow.steps) steps[step.id] = { status: 'pending', outputs: [] }

  const now = new Date().toISOString()
  return {
    run_id: runId,
    change_id: runId,
    workflow_id: workflow.id,
    workflow_version: String(workflow.version ?? ''),
    status: 'created',
    current_stage: null,
    current_step: null,
    user_input: userInput,
    started_at: now,
    updated_at: now,
    stages,
    steps,
    errors: [],
    checkpoints: [],
  }
}
