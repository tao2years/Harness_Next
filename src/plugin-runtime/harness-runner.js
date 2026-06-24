#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cancelRun, getStatus, pauseRun, resumeRun, runWorkflow, submitCurrentStep } from './lib/runtime/runner.js'
import { parseArgs, printStatus, requireFlag, unknownCommandMessage, usage } from './harness-common.js'

const runtimeDir = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.dirname(runtimeDir)

async function main() {
  const [command = 'status', ...rest] = process.argv.slice(2)
  if (command === '--help' || command === '-h') {
    console.log(usage())
    return
  }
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
    printStatus(await getStatus({ projectRoot, runId: result.runId }), { pluginRoot })
    return
  }

  if (command === 'status') {
    printStatus(await getStatus({ projectRoot, runId: flags.run }), { pluginRoot })
    return
  }

  if (command === 'pause') {
    await pauseRun({ projectRoot, runId: flags.run })
    printStatus(await getStatus({ projectRoot, runId: flags.run }), { pluginRoot })
    return
  }

  if (command === 'resume') {
    await resumeRun({ projectRoot, runId: flags.run, confirm: Boolean(flags.confirm) })
    printStatus(await getStatus({ projectRoot, runId: flags.run }), { pluginRoot })
    return
  }

  if (command === 'submit') {
    await submitCurrentStep({ projectRoot, runId: flags.run, summary: flags.summary || '' })
    printStatus(await getStatus({ projectRoot, runId: flags.run }), { pluginRoot })
    return
  }

  if (command === 'cancel') {
    await cancelRun({ projectRoot, runId: flags.run })
    printStatus(await getStatus({ projectRoot, runId: flags.run }), { pluginRoot })
    return
  }

  const error = new Error(unknownCommandMessage(command))
  error.isUsageError = true
  throw error
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
