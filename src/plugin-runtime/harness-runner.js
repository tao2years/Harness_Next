#!/usr/bin/env node
import { cancelRun, getStatus, pauseRun, resumeRun, runWorkflow, submitCurrentStep } from './lib/runtime/runner.js'
import { parseArgs, printRunStarted, printRuntimeAction, printStatus, printStepSubmitted, requireFlag } from './harness-common.js'
import { ensureVisualizer } from './harness-visualizer.js'

async function main() {
  const [command = 'status', ...rest] = process.argv.slice(2)
  const flags = parseArgs(rest)
  const projectRoot = flags.projectRoot || process.cwd()

  if (command === 'run') {
    const result = await runWorkflow({
      workflowPath: requireFlag(flags, 'workflow'),
      input: flags.input || '',
      projectRoot,
      promptMode: flags.promptMode || 'auto',
    })
    const visualizer = await ensureVisualizer({ projectRoot, runId: result.runId })
    printRunStarted(await getStatus({ projectRoot, runId: result.runId }), { visualizer })
    return
  }

  if (command === 'status') {
    printStatus(await getStatus({ projectRoot, runId: flags.run }), { verbose: Boolean(flags.verbose) })
    return
  }

  if (command === 'pause') {
    await pauseRun({ projectRoot, runId: flags.run })
    const status = await getStatus({ projectRoot, runId: flags.run })
    printRuntimeAction('Harness run paused.', status.run_id)
    return
  }

  if (command === 'resume') {
    await resumeRun({ projectRoot, runId: flags.run, confirm: Boolean(flags.confirm) })
    const status = await getStatus({ projectRoot, runId: flags.run })
    printRuntimeAction('Harness run resumed.', status.run_id)
    return
  }

  if (command === 'submit') {
    await submitCurrentStep({ projectRoot, runId: flags.run, summary: flags.summary || '' })
    const status = await getStatus({ projectRoot, runId: flags.run })
    printStepSubmitted(status)
    return
  }

  if (command === 'cancel') {
    await cancelRun({ projectRoot, runId: flags.run })
    const status = await getStatus({ projectRoot, runId: flags.run })
    printRuntimeAction('Harness run cancelled.', status.run_id)
    return
  }

  throw new Error(`Unknown harness runtime command: ${command}`)
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
