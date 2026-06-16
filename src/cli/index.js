#!/usr/bin/env node
import { buildPlugin } from '../builder/build-plugin.js'
import { cancelRun, getStatus, pauseRun, resumeRun, runWorkflow } from '../runtime/runner.js'
import { loadWorkflow } from '../workflow/load.js'
import { validateWorkflow } from '../workflow/validate.js'
import { printStatus } from '../plugin-runtime/harness-common.js'

function usage() {
  return `Harness MVP

USAGE:
  harness validate <workflow.yaml>
  harness build-plugin <workflow.yaml> --out <dir> [--name <plugin-name>]
  harness run <workflow.yaml> --input "request" [--project-root <dir>]
  harness status [--project-root <dir>]
  harness pause [--project-root <dir>]
  harness resume [--project-root <dir>] [--confirm]
  harness cancel [--project-root <dir>]
`
}

function parseFlags(argv) {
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

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  const flags = parseFlags(rest)
  const projectRoot = flags.projectRoot || process.cwd()

  if (!command || command === '--help' || command === '-h') {
    console.log(usage())
    return
  }

  if (command === 'validate') {
    const workflowPath = flags._[0]
    if (!workflowPath) throw new Error('validate requires <workflow.yaml>')
    const result = validateWorkflow(await loadWorkflow(workflowPath))
    if (!result.valid) {
      console.error(`Invalid workflow:\n${result.errors.map(error => `- ${error}`).join('\n')}`)
      process.exitCode = 1
      return
    }
    console.log('Workflow is valid.')
    return
  }

  if (command === 'build-plugin') {
    const workflowPath = flags._[0]
    if (!workflowPath) throw new Error('build-plugin requires <workflow.yaml>')
    if (!flags.out) throw new Error('build-plugin requires --out <dir>')
    const result = await buildPlugin({ workflowPath, outDir: flags.out, pluginName: flags.name })
    console.log(`Plugin generated: ${result.outDir}`)
    return
  }

  if (command === 'run') {
    const workflowPath = flags._[0]
    if (!workflowPath) throw new Error('run requires <workflow.yaml>')
    const result = await runWorkflow({ workflowPath, input: flags.input || '', projectRoot })
    console.log(`Harness run: ${result.runId}`)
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

  if (command === 'cancel') {
    await cancelRun({ projectRoot, runId: flags.run })
    printStatus(await getStatus({ projectRoot, runId: flags.run }))
    return
  }

  throw new Error(`Unknown command: ${command}`)
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
