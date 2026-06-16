#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const runtimeDir = path.dirname(fileURLToPath(import.meta.url))
const pluginRoot = path.dirname(runtimeDir)

function rewriteArgs(argv) {
  const [command = 'status', ...rest] = argv
  const rewritten = []
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index]
    if (arg === '--workflow-name') {
      const workflowFile = rest[++index]
      rewritten.push('--workflow', path.join(pluginRoot, 'workflows', workflowFile))
    } else {
      rewritten.push(arg)
    }
  }
  return [command, ...rewritten]
}

const args = [
  path.join(runtimeDir, 'harness-runner.js'),
  ...rewriteArgs(process.argv.slice(2)),
]
const result = spawnSync(process.execPath, args, { stdio: 'inherit' })
process.exit(result.status ?? 1)
