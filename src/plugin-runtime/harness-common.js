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

function renderCommand(command, pluginRoot) {
  if (!command) return null
  return command.replaceAll('<plugin-root>', pluginRoot || '<plugin-root>')
}

function expectedArtifactFiles(status) {
  const runId = status.run_id || status.latest_run_id || '<run-id>'
  return (status.next_action?.expected_outputs || []).map(output => {
    if (output.startsWith('.harness/')) return output
    return `.harness/runs/${runId}/${output.replace(/^\/+/, '')}`
  })
}

function stepGuidance(status, options = {}) {
  const nextAction = status.next_action
  if (!nextAction) return []
  const lines = []
  if (nextAction.type === 'agent_task' || nextAction.type === 'agent_prompt') {
    const artifacts = expectedArtifactFiles(status)
    const submitCommand = renderCommand(nextAction.actions?.submit?.command, options.pluginRoot)
    lines.push(
      '',
      'Harness Current Step Guidance',
      `- Work only on current step: ${status.current_stage ?? 'none'}/${status.current_step ?? 'none'}`,
      `- Expected artifact files: ${artifacts.length ? artifacts.join(', ') : 'none'}`,
      `- Submit command: ${submitCommand || 'read .harness/runs/<run-id>/next-action.json next_action.actions.submit.command'}`,
      '- After submit: stop immediately and let the Stop hook inject the next step.',
      '- Runtime facts are read-only; do not edit .harness/runs/*/state.json or next-action.json.',
    )
  } else if (nextAction.type === 'manual_confirm') {
    const resumeCommand = renderCommand(nextAction.actions?.resume?.command, options.pluginRoot)
    lines.push(
      '',
      'Harness Manual Gate',
      `- Current gate: ${status.current_stage ?? 'none'}/${status.current_step ?? 'none'}`,
      `- Resume command: ${resumeCommand || 'read .harness/runs/<run-id>/next-action.json next_action.actions.resume.command'}`,
    )
  }
  return lines
}

export function printStatus(status, options = {}) {
  if (!status.has_harness) {
    console.log('Harness Status\n- Status: not initialized')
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
    ...stepGuidance(status, options),
  ].join('\n'))
}

export function usage() {
  return [
    'Harness Runtime',
    '',
    'Usage:',
    '  harness run --workflow <workflow.yaml> --project-root . --prompt-mode agent --input "<request>"',
    '  harness status --project-root . [--run <run-id>]',
    '  harness submit --project-root . [--run <run-id>] --summary "<summary>"',
    '  harness pause --project-root . [--run <run-id>]',
    '  harness resume --project-root . [--run <run-id>] [--confirm]',
    '  harness cancel --project-root . [--run <run-id>]',
    '',
    'Do not edit .harness/runs/*/state.json, next-action.json, workflow.yaml, checkpoints, logs, reports, context, or recovery files manually.',
    'Write expected artifacts under .harness/runs/<run-id>/artifacts/**, then run next_action.actions.submit.command.',
  ].join('\n')
}

export function unknownCommandMessage(command) {
  return [
    `Unknown command: ${command}`,
    '',
    'Supported commands:',
    '  run',
    '  status',
    '  submit',
    '  pause',
    '  resume',
    '  cancel',
    '',
    'Harness Runtime facts are read-only for agents.',
    'Do not edit .harness/runs/*/state.json manually.',
    'To complete the current step, run next_action.actions.submit.command.',
  ].join('\n')
}

export function requireFlag(flags, name) {
  if (!flags[name]) throw new Error(`Missing required flag --${name.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`)}`)
  return flags[name]
}
