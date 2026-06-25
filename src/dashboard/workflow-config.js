function quote(value) {
  const text = String(value ?? '')
  if (!text.trim()) return "''"
  if (/^[a-zA-Z0-9_.@/-][a-zA-Z0-9_.@/ -]*$/.test(text) && !['true', 'false', 'null'].includes(text)) {
    return text
  }
  return JSON.stringify(text)
}

function block(value, indent) {
  const pad = ' '.repeat(indent)
  const text = String(value ?? '').trimEnd()
  if (!text) return `${pad}''`
  return text.split(/\r?\n/).map(line => `${pad}${line}`).join('\n')
}

function outputsYaml(outputs, indent) {
  const pad = ' '.repeat(indent)
  const list = Array.isArray(outputs) ? outputs.filter(Boolean) : []
  if (!list.length) return `${pad}[]`
  return list.map(output => {
    if (typeof output === 'string') return `${pad}- ${quote(output)}`
    const lines = [`${pad}- path: ${quote(output.path)}`]
    if (output.target) lines.push(`${pad}  target: ${quote(output.target)}`)
    return lines.join('\n')
  }).join('\n')
}

function normalizeStep(step) {
  const type = step?.command?.type || 'prompt'
  const command = { type }
  if (type === 'shell') command.command = step.command?.command || ''
  if (type === 'prompt') command.prompt = step.command?.prompt || ''
  if (type === 'manual') command.message = step.command?.message || ''
  return {
    id: step.id,
    stage: step.stage,
    name: step.name,
    description: step.description || '',
    command,
    outputs: Array.isArray(step.outputs) ? step.outputs : [],
    need_confirm: Boolean(step.need_confirm),
  }
}

export function defaultWorkflowConfig() {
  return {
    id: 'simple-dev-flow',
    name: '简单开发流程',
    version: '1.0.0',
    description: '需求分析到设计实现再到验证的最小流程',
    stages: [
      { id: 'requirement', name: '需求分析', description: '', steps: ['analyze-requirement'] },
      { id: 'implementation', name: '设计实现', description: '', steps: ['design-solution', 'implement-code'] },
      { id: 'validation', name: '验证', description: '', steps: ['run-validation'] },
    ],
    steps: [
      {
        id: 'analyze-requirement',
        stage: 'requirement',
        name: '分析需求',
        description: '',
        command: { type: 'prompt', prompt: '请分析用户需求，明确目标、边界、输入输出和验收标准。' },
        outputs: [{ path: 'requirement.md', target: 'change' }],
        need_confirm: false,
      },
      {
        id: 'design-solution',
        stage: 'implementation',
        name: '设计方案',
        description: '',
        command: { type: 'prompt', prompt: '基于 requirement.md 生成技术设计方案。' },
        outputs: [{ path: 'design.md', target: 'change' }],
        need_confirm: false,
      },
      {
        id: 'implement-code',
        stage: 'implementation',
        name: '代码实现',
        description: '',
        command: { type: 'prompt', prompt: '基于 requirement.md 和 design.md 完成代码实现。' },
        outputs: [{ path: 'implementation-summary.md', target: 'change' }],
        need_confirm: false,
      },
      {
        id: 'run-validation',
        stage: 'validation',
        name: '验证',
        description: '',
        command: { type: 'shell', command: 'harness:auto-validate' },
        outputs: [{ path: 'validation-report.md', target: 'change' }],
        need_confirm: false,
      },
    ],
  }
}

export function serializeWorkflowConfig(config) {
  const stages = Array.isArray(config.stages) ? config.stages : []
  const steps = Array.isArray(config.steps) ? config.steps.map(normalizeStep) : []
  const lines = [
    'workflow:',
    `  id: ${quote(config.id)}`,
    `  name: ${quote(config.name)}`,
    `  version: ${quote(config.version || '1.0.0')}`,
    `  description: ${quote(config.description || '')}`,
    '',
    '  stages:',
  ]

  for (const stage of stages) {
    lines.push(`    - id: ${quote(stage.id)}`)
    lines.push(`      name: ${quote(stage.name)}`)
    if (stage.description) lines.push(`      description: ${quote(stage.description)}`)
    lines.push('      steps:')
    for (const stepId of stage.steps || []) lines.push(`        - ${quote(stepId)}`)
  }

  lines.push('', '  steps:')
  for (const step of steps) {
    lines.push(`    - id: ${quote(step.id)}`)
    lines.push(`      stage: ${quote(step.stage)}`)
    lines.push(`      name: ${quote(step.name)}`)
    if (step.description) lines.push(`      description: ${quote(step.description)}`)
    if (step.need_confirm) lines.push('      need_confirm: true')
    lines.push('      command:')
    lines.push(`        type: ${quote(step.command.type)}`)
    if (step.command.type === 'prompt') {
      lines.push('        prompt: |')
      lines.push(block(step.command.prompt, 10))
    } else if (step.command.type === 'shell') {
      lines.push(`        command: ${quote(step.command.command)}`)
    } else if (step.command.type === 'manual') {
      lines.push(`        message: ${quote(step.command.message || '请确认后继续')}`)
    }
    lines.push('      outputs:')
    lines.push(outputsYaml(step.outputs, 8))
  }

  return `${lines.join('\n')}\n`
}
