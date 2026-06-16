import path from 'node:path'

import { ensureDir, writeJson } from './files.js'

function safeName(value) {
  return String(value).replace(/[^a-zA-Z0-9_.-]/g, '-')
}

export async function createCheckpoint(runDir, state, label) {
  const checkpoints = state.checkpoints ?? []
  const id = `ckp-${String(checkpoints.length + 1).padStart(3, '0')}-${safeName(label)}`
  const checkpointDir = path.join(runDir, 'checkpoints', id)
  await ensureDir(checkpointDir)
  await writeJson(path.join(checkpointDir, 'state.json'), state)
  checkpoints.push({
    id,
    label,
    created_at: new Date().toISOString(),
    path: `checkpoints/${id}/state.json`,
  })
  state.checkpoints = checkpoints
  return id
}
