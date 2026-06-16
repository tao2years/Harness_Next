import { readdir } from 'node:fs/promises'
import path from 'node:path'

import { ensureDir, writeJson, writeText } from './files.js'

export function harnessDir(projectRoot) {
  return path.join(projectRoot, '.harness')
}

export function runsDir(projectRoot) {
  return path.join(harnessDir(projectRoot), 'runs')
}

export function latestPath(projectRoot) {
  return path.join(runsDir(projectRoot), 'latest.json')
}

export function runDir(projectRoot, runId) {
  return path.join(runsDir(projectRoot), runId)
}

export async function ensureHarness(projectRoot) {
  const root = harnessDir(projectRoot)
  await Promise.all([
    ensureDir(path.join(root, 'runs')),
    ensureDir(path.join(root, 'rules')),
    ensureDir(path.join(root, 'changes')),
    ensureDir(path.join(root, 'specs')),
    ensureDir(path.join(root, 'evo')),
  ])
  await writeText(path.join(root, 'index.md'), '# Harness\n\nRuntime state for Harness MVP runs.\n')
}

export async function nextRunId(projectRoot, now = new Date()) {
  await ensureDir(runsDir(projectRoot))
  const ymd = now.toISOString().slice(0, 10).replaceAll('-', '')
  const prefix = `R${ymd}-`
  const entries = await readdir(runsDir(projectRoot), { withFileTypes: true }).catch(() => [])
  const existing = entries
    .filter(entry => entry.isDirectory() && entry.name.startsWith(prefix))
    .map(entry => Number(entry.name.slice(prefix.length)))
    .filter(Number.isFinite)
  const next = existing.length ? Math.max(...existing) + 1 : 1
  return `${prefix}${String(next).padStart(3, '0')}`
}

export async function writeLatest(projectRoot, latest) {
  await writeJson(latestPath(projectRoot), {
    latest_run_id: latest.latest_run_id,
    active_run_id: latest.active_run_id ?? null,
    updated_at: new Date().toISOString(),
  })
}
