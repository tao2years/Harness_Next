import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { parseYaml } from './yaml.js'

export async function loadWorkflow(workflowPath) {
  const resolved = path.resolve(workflowPath)
  const content = await readFile(resolved, 'utf8')
  const parsed = parseYaml(content)
  return {
    ...parsed,
    __filePath: resolved,
    __source: content,
  }
}
