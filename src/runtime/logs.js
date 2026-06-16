import { appendFile } from 'node:fs/promises'
import path from 'node:path'

import { ensureDir } from './files.js'

export async function appendLog(runDir, event) {
  const entry = {
    timestamp: new Date().toISOString(),
    ...event,
  }
  const logPath = path.join(runDir, 'logs', 'runtime.log')
  await ensureDir(path.dirname(logPath))
  await appendFile(logPath, `${JSON.stringify(entry)}\n`, 'utf8')
}
