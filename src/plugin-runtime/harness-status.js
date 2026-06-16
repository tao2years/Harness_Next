#!/usr/bin/env node
import { getStatus } from './lib/runtime/runner.js'
import { parseArgs, printStatus } from './harness-common.js'

const flags = parseArgs(process.argv.slice(2))
printStatus(await getStatus({ projectRoot: flags.projectRoot || process.cwd(), runId: flags.run }))
