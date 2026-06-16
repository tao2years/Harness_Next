#!/usr/bin/env node
import { cancelRun, getStatus, pauseRun, resumeRun, runWorkflow, submitCurrentStep } from './lib/runtime/runner.js'
import { parseArgs, printStatus, requireFlag } from './harness-common.js'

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
    console.log(`Harness run started: ${result.runId}`)
    printStatus(await getStatus({ projectRoot, runId: result.runId }))
    return
  }

  if (command === 'status') {
    printStatus(await getStatus({ projectRoot, runId: flags.run }))
    return
  }

  if (command === 'pause') {
    await pauseRun({ projectRoot, runId: flags.run })
    printStatus(await getStatus({ projectRoot, runId: flags.run }))
    return
  }

  if (command === 'resume') {
    await resumeRun({ projectRoot, runId: flags.run, confirm: Boolean(flags.confirm) })
    printStatus(await getStatus({ projectRoot, runId: flags.run }))
    return
  }

  if (command === 'submit') {
    await submitCurrentStep({ projectRoot, runId: flags.run, summary: flags.summary || '' })
    printStatus(await getStatus({ projectRoot, runId: flags.run }))
    return
  }

  if (command === 'cancel') {
    await cancelRun({ projectRoot, runId: flags.run })
    printStatus(await getStatus({ projectRoot, runId: flags.run }))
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
