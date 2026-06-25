import { copyFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { loadWorkflow } from '../workflow/load.js'
import { assertValidWorkflow } from '../workflow/validate.js'
import { createCheckpoint } from './checkpoint.js'
import { runCommandCrossPlatform } from './cross-platform.js'
import { ensureDir, readJson, toPosixPath, writeJson, writeText } from './files.js'
import { appendLog } from './logs.js'
import { ensureHarness, latestPath, nextRunId, runDir, writeLatest } from './run-dir.js'
import { createInitialState, readLatest, readState, resolveRunId, writeState } from './state.js'

function orderedSteps(workflow) {
  const byId = new Map(workflow.steps.map(step => [step.id, step]))
  return workflow.stages.flatMap(stage => stage.steps.map(stepId => byId.get(stepId)).filter(Boolean))
}

function stepIndex(workflow, stepId) {
  return orderedSteps(workflow).findIndex(step => step.id === stepId)
}

function artifactRelative(output) {
  return toPosixPath(path.join('artifacts', output))
}

function expectedOutputPaths(step) {
  return (Array.isArray(step.outputs) ? step.outputs : []).map(output => artifactRelative(output))
}

function runtimeCommand(action, args = []) {
  return `node "<plugin-root>/runtime/harness-launcher.js" ${[action, '--project-root', '.', ...args].join(' ')}`
}

function runtimeActions(state, step, expectedOutputs = []) {
  const runArg = ['--run', state.run_id]
  const stepSummary = step ? `completed ${step.id}` : 'completed step'
  return {
    status: {
      name: 'status',
      type: 'runtime_command',
      command: runtimeCommand('status', runArg),
      writes_runtime_facts: false,
    },
    submit: step ? {
      name: 'submit',
      type: 'runtime_command',
      command: runtimeCommand('submit', [...runArg, '--summary', `"${stepSummary}"`]),
      requires_outputs: expectedOutputs,
      writes_runtime_facts: true,
    } : undefined,
    cancel: {
      name: 'cancel',
      type: 'runtime_command',
      command: runtimeCommand('cancel', runArg),
      writes_runtime_facts: true,
    },
    resume: {
      name: 'resume',
      type: 'runtime_command',
      command: runtimeCommand('resume', runArg),
      writes_runtime_facts: true,
    },
  }
}

function confirmationActions(state, step, expectedOutputs = []) {
  const actions = runtimeActions(state, step, expectedOutputs)
  return {
    ...actions,
    resume: {
      ...actions.resume,
      command: `${actions.resume.command} --confirm`,
    },
  }
}

function compactActions(actions, names) {
  return Object.fromEntries(names.map(name => [name, actions[name]]).filter(([, value]) => value))
}

async function writeNextAction(runDirPath, state, nextAction) {
  await writeJson(path.join(runDirPath, 'next-action.json'), {
    run_id: state.run_id,
    status: state.status,
    next_action: nextAction,
  })
}

async function writeTurnControl(runDirPath, state, nextAction, reason) {
  await writeJson(path.join(runDirPath, 'turn-control.json'), {
    run_id: state.run_id,
    handoff_required: true,
    reason,
    stage: nextAction?.stage ?? state.current_stage,
    step: nextAction?.step ?? state.current_step,
    next_action_type: nextAction?.type ?? null,
    created_at: new Date().toISOString(),
  })
}

function runningStepAction(workflow, step) {
  return {
    type: 'running_step',
    stage: step.stage,
    step: step.id,
    workflow_id: workflow.id,
    workflow_version: workflow.version ?? '',
    message: `Running step ${step.name || step.id}.`,
    expected_outputs: expectedOutputPaths(step),
    allowed_actions: ['status', 'pause', 'cancel'],
    actions: compactActions(runtimeActions({ run_id: '<run-id>' }, null), ['status', 'cancel']),
  }
}

async function completeOutputs(runDirPath, state, step, content) {
  const outputs = Array.isArray(step.outputs) ? step.outputs : []
  const written = []
  for (const output of outputs) {
    const artifactPath = path.join(runDirPath, 'artifacts', output)
    await writeText(artifactPath, content(output))
    written.push(artifactRelative(output))
  }
  state.steps[step.id].outputs = written
}

function promptArtifact({ workflow, step, userInput }) {
  return output => [
    `# ${step.name}`,
    '',
    `Workflow: ${workflow.id}@${workflow.version ?? ''}`,
    `Step: ${step.id}`,
    `Output: ${output}`,
    '',
    '## User Input',
    '',
    userInput,
    '',
    '## Prompt',
    '',
    step.command.prompt,
  ].join('\n')
}

async function executeShell({ projectRoot, runDirPath, state, step }) {
  const command = await resolveShellCommand(projectRoot, step.command.command)
  await appendLog(runDirPath, {
    run_id: state.run_id,
    type: 'shell_started',
    step: step.id,
    command,
    configured_command: step.command.command,
  })
  const result = await runCommandCrossPlatform(command, {
    cwd: projectRoot,
    onStdout: text => appendLog(runDirPath, { run_id: state.run_id, type: 'stdout', step: step.id, message: text.trimEnd() }),
    onStderr: text => appendLog(runDirPath, { run_id: state.run_id, type: 'stderr', step: step.id, message: text.trimEnd() }),
  })
  if (result.code !== 0) {
    throw new Error(`shell command failed for step ${step.id} with exit code ${result.code}: ${result.stderr}`)
  }
  await completeOutputs(runDirPath, state, step, output => [
    `# ${step.name}`,
    '',
    `Command: ${command}`,
    `Output: ${output}`,
    '',
    '## stdout',
    '',
    result.stdout.trimEnd(),
    '',
    '## stderr',
    '',
    result.stderr.trimEnd(),
  ].join('\n'))
}

async function waitForStepConfirmation({ workflow, runDirPath, state, step, message }) {
  state.status = 'paused'
  state.steps[step.id].status = 'waiting_confirm'
  const expectedOutputs = expectedOutputPaths(step)
  const nextAction = {
    type: 'manual_confirm',
    stage: step.stage,
    step: step.id,
    message: message || `Review and confirm step ${step.name || step.id}.`,
    workflow_id: workflow.id,
    workflow_version: workflow.version ?? '',
    expected_outputs: expectedOutputs,
    artifact_dir: 'artifacts',
    allowed_actions: ['confirm', 'cancel'],
    actions: compactActions(confirmationActions(state, step, expectedOutputs), ['resume', 'cancel', 'status']),
  }
  await writeNextAction(runDirPath, state, nextAction)
  await createCheckpoint(runDirPath, state, `confirm-${step.id}`)
  await appendLog(runDirPath, { run_id: state.run_id, type: 'step_waiting_confirm', stage: step.stage, step: step.id })
  return false
}

async function fileExists(filePath) {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

export async function resolveShellCommand(projectRoot, configuredCommand) {
  const command = String(configuredCommand || '').trim()
  if (command !== 'harness:auto-validate') return command
  if (await fileExists(path.join(projectRoot, 'package.json'))) return 'npm test'
  if (await fileExists(path.join(projectRoot, 'pom.xml'))) return 'mvn test'
  if (await fileExists(path.join(projectRoot, 'go.mod'))) return 'go test ./...'
  if (await fileExists(path.join(projectRoot, 'pyproject.toml'))) return 'python -m pytest'
  if (await fileExists(path.join(projectRoot, 'requirements.txt'))) return 'python -m pytest'
  throw new Error('harness:auto-validate could not find package.json, pom.xml, go.mod, pyproject.toml, or requirements.txt')
}

async function executeStep({ workflow, projectRoot, runDirPath, state, step, userInput, promptMode }) {
  state.status = 'running'
  state.current_stage = step.stage
  state.current_step = step.id
  state.stages[step.stage].status = 'running'
  state.steps[step.id].status = 'running'
  await writeState(projectRoot, state)
  await createCheckpoint(runDirPath, state, `before-${step.id}`)
  await writeState(projectRoot, state)
  await appendLog(runDirPath, { run_id: state.run_id, type: 'step_started', stage: step.stage, step: step.id })
  await writeNextAction(runDirPath, state, runningStepAction(workflow, step))

  if (step.command.type === 'prompt' && promptMode === 'agent') {
    state.status = 'paused'
    state.steps[step.id].status = 'blocked'
    const nextAction = {
      type: 'agent_task',
      stage: step.stage,
      step: step.id,
      message: step.command.prompt,
      user_input: userInput,
      workflow_id: workflow.id,
      workflow_version: workflow.version ?? '',
      expected_outputs: expectedOutputPaths(step),
      artifact_dir: 'artifacts',
      requires_confirm_after_submit: Boolean(step.need_confirm),
      allowed_actions: ['submit', 'cancel'],
      actions: compactActions(runtimeActions(state, step, expectedOutputPaths(step)), ['submit', 'cancel', 'status']),
    }
    await writeNextAction(runDirPath, state, nextAction)
    await createCheckpoint(runDirPath, state, `pause-${step.id}`)
    await writeState(projectRoot, state)
    await appendLog(runDirPath, { run_id: state.run_id, type: 'step_waiting_agent', stage: step.stage, step: step.id })
    return false
  }

  if (step.command.type === 'manual') {
    await waitForStepConfirmation({
      workflow,
      runDirPath,
      state,
      step,
      message: step.command.message || `Confirm step ${step.name || step.id}`,
    })
    await writeState(projectRoot, state)
    return false
  }

  if (step.command.type === 'prompt') {
    await completeOutputs(runDirPath, state, step, promptArtifact({ workflow, step, userInput }))
  } else if (step.command.type === 'shell') {
    await executeShell({ projectRoot, runDirPath, state, step })
  }

  if (step.need_confirm) {
    await waitForStepConfirmation({
      workflow,
      runDirPath,
      state,
      step,
      message: `Review the generated artifact(s) for ${step.name || step.id} before continuing.`,
    })
    await writeState(projectRoot, state)
    return false
  }

  state.steps[step.id].status = 'completed'
  await appendLog(runDirPath, { run_id: state.run_id, type: 'step_completed', stage: step.stage, step: step.id })
  await createCheckpoint(runDirPath, state, `after-${step.id}`)
  await writeState(projectRoot, state)
  return true
}

function refreshStageStatuses(workflow, state) {
  for (const stage of workflow.stages) {
    const statuses = stage.steps.map(stepId => state.steps[stepId]?.status)
    if (statuses.some(status => status === 'failed')) state.stages[stage.id].status = 'failed'
    else if (statuses.some(status => ['running', 'blocked', 'waiting_confirm'].includes(status))) state.stages[stage.id].status = 'running'
    else if (statuses.every(status => status === 'completed')) state.stages[stage.id].status = 'completed'
    else state.stages[stage.id].status = 'pending'
  }
}

async function continueRun({ workflow, projectRoot, runDirPath, state, input, startAt = 0, promptMode = 'auto' }) {
  const steps = orderedSteps(workflow)
  for (let index = Math.max(0, startAt); index < steps.length; index += 1) {
    if (state.status === 'cancelled') break
    const step = steps[index]
    if (state.steps[step.id]?.status === 'completed') continue
    try {
      const advanced = await executeStep({ workflow, projectRoot, runDirPath, state, step, userInput: input, promptMode })
      refreshStageStatuses(workflow, state)
      await writeState(projectRoot, state)
      if (!advanced) return state
    } catch (error) {
      state.status = 'failed'
      state.steps[step.id].status = 'failed'
      state.stages[step.stage].status = 'failed'
      state.errors.push({ step: step.id, message: error.message, timestamp: new Date().toISOString() })
      await writeNextAction(runDirPath, state, {
        type: 'failure',
        stage: step.stage,
        step: step.id,
        message: error.message,
        allowed_actions: ['resume', 'cancel'],
        actions: compactActions(runtimeActions(state, step, expectedOutputPaths(step)), ['resume', 'cancel', 'status']),
      })
      await createCheckpoint(runDirPath, state, 'failure')
      await writeState(projectRoot, state)
      await appendLog(runDirPath, { run_id: state.run_id, type: 'step_failed', step: step.id, message: error.message })
      return state
    }
  }

  state.status = 'completed'
  state.current_stage = null
  state.current_step = null
  refreshStageStatuses(workflow, state)
  await writeNextAction(runDirPath, state, {
    type: 'continue',
    message: 'Workflow completed.',
    allowed_actions: ['status'],
    actions: compactActions(runtimeActions(state, null), ['status']),
  })
  await writeState(projectRoot, state)
  await appendLog(runDirPath, { run_id: state.run_id, type: 'workflow_completed', message: 'Workflow completed.' })
  return state
}

export async function runWorkflow({ workflowPath, input = '', projectRoot = process.cwd(), promptMode = 'auto' }) {
  const root = path.resolve(projectRoot)
  const document = assertValidWorkflow(await loadWorkflow(workflowPath))
  const workflow = document.workflow
  await ensureHarness(root)
  const runId = await nextRunId(root)
  const runDirPath = runDir(root, runId)
  await Promise.all([
    ensureDir(path.join(runDirPath, 'artifacts')),
    ensureDir(path.join(runDirPath, 'logs')),
    ensureDir(path.join(runDirPath, 'checkpoints')),
  ])
  await copyFile(path.resolve(workflowPath), path.join(runDirPath, 'workflow.yaml'))
  let state = createInitialState({ runId, workflow, userInput: input })
  await writeLatest(root, { latest_run_id: runId, active_run_id: runId })
  await writeState(root, state)
  await createCheckpoint(runDirPath, state, 'run-start')
  await writeState(root, state)
  await appendLog(runDirPath, { run_id: runId, type: 'workflow_started', message: `Started ${workflow.id}` })
  state = await continueRun({ workflow, projectRoot: root, runDirPath, state, input, promptMode })
  return { runId, state, runDir: runDirPath }
}

export async function getStatus({ projectRoot = process.cwd(), runId } = {}) {
  const root = path.resolve(projectRoot)
  const latest = await readLatest(root)
  const resolvedRunId = await resolveRunId(root, runId)
  if (!resolvedRunId) {
    return { has_harness: false, latest_run_id: null, active_run_id: null, status: 'not_initialized' }
  }
  const state = await readState(root, resolvedRunId)
  const nextAction = await readJson(path.join(runDir(root, resolvedRunId), 'next-action.json'), null)
  const completedStages = Object.entries(state.stages).filter(([, value]) => value.status === 'completed').map(([id]) => id)
  const completedSteps = Object.entries(state.steps).filter(([, value]) => value.status === 'completed').map(([id]) => id)
  const stepsByStatus = status => Object.entries(state.steps).filter(([, value]) => value.status === status).map(([id]) => id)
  return {
    has_harness: true,
    latest_run_id: latest.latest_run_id,
    active_run_id: latest.active_run_id,
    run_id: state.run_id,
    workflow_id: state.workflow_id,
    workflow_version: state.workflow_version,
    status: state.status,
    current_stage: state.current_stage,
    current_step: state.current_step,
    stages: state.stages,
    steps: state.steps,
    completed_stages: completedStages,
    completed_steps: completedSteps,
    running_steps: stepsByStatus('running'),
    blocked_steps: stepsByStatus('blocked'),
    waiting_steps: stepsByStatus('waiting_confirm'),
    pending_steps: stepsByStatus('pending'),
    failed_steps: stepsByStatus('failed'),
    errors: state.errors,
    next_action: nextAction?.next_action ?? { type: 'continue' },
  }
}

export async function pauseRun({ projectRoot = process.cwd(), runId } = {}) {
  const root = path.resolve(projectRoot)
  const resolvedRunId = await resolveRunId(root, runId)
  if (!resolvedRunId) throw new Error('No active Harness run to pause.')
  const state = await readState(root, resolvedRunId)
  const runDirPath = runDir(root, resolvedRunId)
  state.status = 'paused'
  await writeNextAction(runDirPath, state, {
    type: 'pause',
    message: 'Run paused by user.',
    allowed_actions: ['resume', 'cancel'],
    actions: compactActions(runtimeActions(state, null), ['resume', 'cancel', 'status']),
  })
  await createCheckpoint(runDirPath, state, 'pause')
  await writeState(root, state)
  await appendLog(runDirPath, { run_id: resolvedRunId, type: 'workflow_paused', message: 'Run paused by user.' })
  return state
}

export async function resumeRun({ projectRoot = process.cwd(), runId, confirm = false } = {}) {
  const root = path.resolve(projectRoot)
  const resolvedRunId = await resolveRunId(root, runId)
  if (!resolvedRunId) throw new Error('No Harness run to resume.')
  const runDirPath = runDir(root, resolvedRunId)
  const document = assertValidWorkflow(await loadWorkflow(path.join(runDirPath, 'workflow.yaml')))
  const workflow = document.workflow
  const state = await readState(root, resolvedRunId)
  const steps = orderedSteps(workflow)

  let startAt = state.current_step ? stepIndex(workflow, state.current_step) : 0
  const currentStep = steps[startAt]
  if (confirm && currentStep && state.steps[currentStep.id]?.status === 'waiting_confirm') {
    if (currentStep.command.type === 'manual') {
      await completeOutputs(runDirPath, state, currentStep, output => [
        `# ${currentStep.name}`,
        '',
        `Manual step confirmed at ${new Date().toISOString()}.`,
        `Output: ${output}`,
      ].join('\n'))
    }
    state.steps[currentStep.id].status = 'completed'
    await appendLog(runDirPath, { run_id: resolvedRunId, type: 'step_confirmed', stage: currentStep.stage, step: currentStep.id })
    await createCheckpoint(runDirPath, state, `after-${currentStep.id}`)
    startAt += 1
  }

  state.status = 'running'
  await writeLatest(root, { latest_run_id: resolvedRunId, active_run_id: resolvedRunId })
  await writeState(root, state)
  await appendLog(runDirPath, { run_id: resolvedRunId, type: 'workflow_resumed', message: 'Run resumed.' })
  const updated = await continueRun({ workflow, projectRoot: root, runDirPath, state, input: state.user_input, startAt, promptMode: 'agent' })
  return updated
}

export async function submitCurrentStep({ projectRoot = process.cwd(), runId, summary = '' } = {}) {
  const root = path.resolve(projectRoot)
  const resolvedRunId = await resolveRunId(root, runId)
  if (!resolvedRunId) throw new Error('No Harness run to submit.')
  const runDirPath = runDir(root, resolvedRunId)
  const document = assertValidWorkflow(await loadWorkflow(path.join(runDirPath, 'workflow.yaml')))
  const workflow = document.workflow
  const state = await readState(root, resolvedRunId)
  const steps = orderedSteps(workflow)
  const index = state.current_step ? stepIndex(workflow, state.current_step) : -1
  const step = steps[index]

  if (!step) throw new Error('No current Harness step to submit.')
  if (step.command.type !== 'prompt' || state.steps[step.id]?.status !== 'blocked') {
    throw new Error(`Current step is not waiting for agent output: ${step.id}`)
  }

  const outputs = expectedOutputPaths(step)
  const missing = []
  for (const relativeOutput of outputs) {
    try {
      await stat(path.join(runDirPath, relativeOutput))
    } catch {
      missing.push(relativeOutput)
    }
  }
  if (missing.length) {
    throw new Error(`Missing expected artifact(s): ${missing.join(', ')}`)
  }

  state.steps[step.id].outputs = outputs
  await appendLog(runDirPath, {
    run_id: resolvedRunId,
    type: 'step_submitted',
    stage: step.stage,
    step: step.id,
    message: summary || 'Agent output submitted.',
  })

  if (step.need_confirm) {
    await waitForStepConfirmation({
      workflow,
      runDirPath,
      state,
      step,
      message: `Review the generated artifact(s) for ${step.name || step.id} before continuing.`,
    })
    refreshStageStatuses(workflow, state)
    await writeState(root, state)
    await writeTurnControl(runDirPath, state, (await readJson(path.join(runDirPath, 'next-action.json'), null))?.next_action, 'step_submitted_confirm_required')
    return state
  }

  state.steps[step.id].status = 'completed'
  state.status = 'running'
  await createCheckpoint(runDirPath, state, `after-${step.id}`)
  refreshStageStatuses(workflow, state)
  await writeState(root, state)
  const updated = await continueRun({
    workflow,
    projectRoot: root,
    runDirPath,
    state,
    input: state.user_input,
    startAt: index + 1,
    promptMode: 'agent',
  })
  const nextAction = await readJson(path.join(runDirPath, 'next-action.json'), null)
  if (updated.status === 'paused' && nextAction?.next_action?.type !== 'pause') {
    await writeTurnControl(runDirPath, updated, nextAction.next_action, 'step_submitted')
  }
  return updated
}

export async function cancelRun({ projectRoot = process.cwd(), runId } = {}) {
  const root = path.resolve(projectRoot)
  const resolvedRunId = await resolveRunId(root, runId)
  if (!resolvedRunId) throw new Error('No Harness run to cancel.')
  const state = await readState(root, resolvedRunId)
  const runDirPath = runDir(root, resolvedRunId)
  state.status = 'cancelled'
  await writeNextAction(runDirPath, state, {
    type: 'cancelled',
    message: 'Run cancelled by user.',
    allowed_actions: ['status'],
    actions: compactActions(runtimeActions(state, null), ['status']),
  })
  await createCheckpoint(runDirPath, state, 'cancel')
  await writeState(root, state)
  const latest = await readJson(latestPath(root), {})
  await writeLatest(root, { latest_run_id: latest.latest_run_id || resolvedRunId, active_run_id: null })
  await appendLog(runDirPath, { run_id: resolvedRunId, type: 'workflow_cancelled', message: 'Run cancelled by user.' })
  return state
}
