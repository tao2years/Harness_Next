const COMMAND_TYPES = new Set(['prompt', 'shell', 'manual'])

function requireText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

function duplicateIds(items) {
  const seen = new Set()
  const duplicates = new Set()
  for (const item of items) {
    if (!item?.id) continue
    if (seen.has(item.id)) duplicates.add(item.id)
    seen.add(item.id)
  }
  return [...duplicates]
}

export function validateWorkflow(document) {
  const errors = []
  const workflow = document?.workflow

  if (!workflow || typeof workflow !== 'object') {
    return { valid: false, errors: ['workflow must be an object'] }
  }

  if (!requireText(workflow.id)) errors.push('workflow.id is required')
  if (!Array.isArray(workflow.stages) || workflow.stages.length === 0) errors.push('workflow.stages must be non-empty')
  if (!Array.isArray(workflow.steps) || workflow.steps.length === 0) errors.push('workflow.steps must be non-empty')

  const stages = Array.isArray(workflow.stages) ? workflow.stages : []
  const steps = Array.isArray(workflow.steps) ? workflow.steps : []
  const stageIds = new Set(stages.map(stage => stage?.id).filter(Boolean))
  const stepIds = new Set(steps.map(step => step?.id).filter(Boolean))

  for (const id of duplicateIds(stages)) errors.push(`duplicate stage id: ${id}`)
  for (const id of duplicateIds(steps)) errors.push(`duplicate step id: ${id}`)

  for (const stage of stages) {
    if (!requireText(stage?.id)) errors.push('stage.id is required')
    if (!Array.isArray(stage?.steps)) {
      errors.push(`stage ${stage?.id ?? '<unknown>'} steps must be an array`)
      continue
    }
    for (const stepId of stage.steps) {
      if (!stepIds.has(stepId)) errors.push(`stage ${stage.id} references missing step: ${stepId}`)
    }
  }

  for (const step of steps) {
    if (!requireText(step?.id)) errors.push('step.id is required')
    if (!requireText(step?.stage) || !stageIds.has(step.stage)) {
      errors.push(`step ${step?.id ?? '<unknown>'} references missing stage: ${step?.stage ?? '<empty>'}`)
    }
    const type = step?.command?.type
    if (!COMMAND_TYPES.has(type)) {
      errors.push(`step ${step?.id ?? '<unknown>'} command.type must be one of prompt, shell, manual`)
      continue
    }
    if (type === 'shell' && !requireText(step.command.command)) {
      errors.push(`step ${step.id} shell command must be non-empty`)
    }
    if (type === 'prompt' && !requireText(step.command.prompt)) {
      errors.push(`step ${step.id} prompt command must be non-empty`)
    }
    if (step.outputs !== undefined && !Array.isArray(step.outputs)) {
      errors.push(`step ${step.id} outputs must be an array`)
    }
  }

  return { valid: errors.length === 0, errors }
}

export function assertValidWorkflow(document) {
  const result = validateWorkflow(document)
  if (!result.valid) {
    const error = new Error(`Invalid workflow:\n${result.errors.map(item => `- ${item}`).join('\n')}`)
    error.errors = result.errors
    throw error
  }
  return document
}
