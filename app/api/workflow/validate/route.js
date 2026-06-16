import { NextResponse } from 'next/server'

import { serializeWorkflowConfig } from '../../../../src/dashboard/workflow-config.js'
import { parseYaml } from '../../../../src/workflow/yaml.js'
import { validateWorkflow } from '../../../../src/workflow/validate.js'

export async function POST(request) {
  const body = await request.json()
  const yaml = serializeWorkflowConfig(body.workflow || {})
  const document = parseYaml(yaml)
  const validation = validateWorkflow(document)

  return NextResponse.json({
    ok: validation.valid,
    message: validation.valid ? 'Workflow 校验通过。' : 'Workflow 校验失败。',
    errors: validation.errors,
    yaml,
  }, { status: validation.valid ? 200 : 400 })
}
