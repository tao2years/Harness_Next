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
      'Stop after submitting work; the Harness Stop hook will inject the next actionable step.',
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

export function printRunStarted(runId) {
  console.log([
    `Harness run started: ${runId}`,
    'Stop now. The Harness Stop hook will inject the first actionable step.',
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
  console.log([
    'Harness step submitted.',
    `Run: ${runId}`,
    'Stop now. The Harness Stop hook will inject the next actionable step.',
  ].join('\n'))
}

export function printRuntimeAction(message, runId) {
  console.log([
    message,
    `Run: ${runId}`,
    'Stop now. The Harness Stop hook will inject any next actionable step.',
  ].join('\n'))
}

export function requireFlag(flags, name) {
  if (!flags[name]) throw new Error(`Missing required flag --${name.replace(/[A-Z]/g, char => `-${char.toLowerCase()}`)}`)
  return flags[name]
}
