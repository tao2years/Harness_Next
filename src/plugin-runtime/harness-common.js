export function parseArgs(argv) {
  const flags = { _: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) {
      flags._.push(arg)
      continue
    }
    const key = arg.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase())
    const next = argv[index + 1]
    if (!next || next.startsWith('--')) {
      flags[key] = true
    } else {
      flags[key] = next
      index += 1
    }
  }
  return flags
}

export function printStatus(status, { verbose = false } = {}) {
  if (!status.has_harness) {
    console.log('Harness Status\n- Status: not initialized')
    return
  }
  if (!verbose) {
    console.log([
      'Harness Status',
      `- Run: ${status.run_id}`,
      `- Workflow: ${status.workflow_id}@${status.workflow_version}`,
      `- Status: ${status.status}`,
      `- Current Stage: ${status.current_stage ?? 'none'}`,
      `- Current Step: ${status.current_step ?? 'none'}`,
      `- Errors: ${status.errors.length ? status.errors.map(error => error.message).join('; ') : 'none'}`,
      '',
      'Agent note: do not infer or execute another workflow step from status output.',
      'Use the current Harness runtime guidance from run/submit output to continue the active step.',
    ].join('\n'))
    return
  }
  const completed = [
    ...status.completed_stages.map(stage => `${stage}`),
    ...status.completed_steps.map(step => `${step}`),
  ].join(', ') || 'none'
  const running = status.running_steps?.join(', ') || 'none'
  const blocked = status.blocked_steps?.join(', ') || 'none'
  const pending = status.pending_steps?.join(', ') || 'none'
  const failed = status.failed_steps?.join(', ') || 'none'
  const nextAction = status.next_action?.type || 'continue'
  console.log([
    'Harness Status',
    `- Run: ${status.run_id}`,
    `- Latest Run: ${status.latest_run_id}`,
    `- Active Run: ${status.active_run_id ?? 'none'}`,
    `- Workflow: ${status.workflow_id}@${status.workflow_version}`,
    `- Status: ${status.status}`,
    `- Current Stage: ${status.current_stage ?? 'none'}`,
    `- Current Step: ${status.current_step ?? 'none'}`,
    `- Completed: ${completed}`,
    `- Running Steps: ${running}`,
    `- Blocked Steps: ${blocked}`,
    `- Pending Steps: ${pending}`,
    `- Failed Steps: ${failed}`,
    `- Errors: ${status.errors.length ? status.errors.map(error => error.message).join('; ') : 'none'}`,
    `- Next Action: ${nextAction}`,
  ].join('\n'))
}

function launcherPath() {
  return process.argv[1] || 'harness-launcher.js'
}

function stepGuidance(status) {
  const next = status?.next_action
  if (!next || !['agent_task', 'agent_prompt', 'manual_confirm', 'failure'].includes(next.type)) return []
  const outputs = (next.expected_outputs || []).map(output => output.display_path || output.path).filter(Boolean)
  const lines = [
    '',
    'Harness Current Step Guidance',
    `- Run: ${status.run_id}`,
    `- Step: ${next.stage || status.current_stage}/${next.step || status.current_step}`,
  ]
  if (next.type === 'manual_confirm') {
    lines.push(
      '- Review artifact(s):',
      ...(outputs.length ? outputs.map(output => `  ${output}`) : ['  (none)']),
      '- Required action: ask the user for confirmation with AskUserQuestion.',
      '- Run the confirm command only after the user approves.',
      '',
      'Confirm command:',
      `node "${launcherPath()}" resume --project-root . --run ${status.run_id} --confirm`,
    )
    return lines
  }
  if (next.type === 'failure') {
    lines.push(
      `- Failure: ${next.message || 'Unknown Harness runtime failure.'}`,
      '- Required action: inspect runtime status/logs, then resume or cancel.',
    )
    return lines
  }
  lines.push(
    '',
    'NEXT ASSISTANT ACTION IS MANDATORY',
    'Do not stop after this Bash result. Continue the current Harness step in this same assistant turn.',
    'Exploration alone is not completion. A status update alone is not completion.',
    'The current Harness step is complete only after you write the artifact(s) below and run the submit command.',
    '',
    `- Task: ${String(next.message || '').trim()}`,
    `- Write artifact(s): ${outputs.join(', ') || '(none)'}`,
    '',
    'Execution checklist:',
    '1. Inspect only what is needed for this current step.',
    '2. Write the requested artifact file(s) exactly at the path(s) above.',
    '3. Run the submit command below in Bash before ending the turn.',
    '',
    'Submit command:',
    `node "${launcherPath()}" submit --project-root . --run ${status.run_id} --summary "completed ${next.step}"`,
  )
  return lines
}

function needsStopHandoff(status) {
  return status?.status === 'paused' && ['agent_task', 'agent_prompt'].includes(status?.next_action?.type)
}

export function printRunStarted(statusOrRunId, { visualizer = null } = {}) {
  const status = typeof statusOrRunId === 'object' ? statusOrRunId : null
  const runId = status?.run_id || statusOrRunId
  console.log([
    `Harness run started: ${runId}`,
    ...(visualizer?.url ? ['', `Harness Visualizer: ${visualizer.url}`] : []),
    ...stepGuidance(status),
  ].join('\n'))
}

export function printStepSubmitted(status) {
  const runId = status?.run_id || status
  if (status?.status === 'completed') {
    console.log([
      'Harness step submitted.',
      `Run: ${runId}`,
      'Harness workflow completed. No further Stop hook handoff is required.',
    ].join('\n'))
    return
  }
  if (needsStopHandoff(status)) {
    const next = status.next_action
    console.log([
      'Harness step submitted.',
      `Run: ${runId}`,
      '',
      'Harness step boundary reached.',
      `Next step: ${next.stage || status.current_stage}/${next.step || status.current_step}`,
      'Stop now. Do not work on the next Harness step in this same assistant turn.',
      'The Stop hook will provide the next step instruction after this turn stops.',
    ].join('\n'))
    return
  }
  console.log([
    'Harness step submitted.',
    `Run: ${runId}`,
    ...stepGuidance(status),
  ].join('\n'))
}

export function printRuntimeAction(message, runId) {
  console.log([
    message,
    `Run: ${runId}`,
    'Use harness-status or the latest runtime command output to find the next required action.',
  ].join('\n'))
}

export function requireFlag(flags, name) {
  if (!flags[name]) throw new Error(`Missing required flag --${name.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`)}`)
  return flags[name]
}
