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

function cloneConfig(config) {
  return JSON.parse(JSON.stringify(config))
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

const SIMPLE_DEV_FLOW = {
  id: 'simple-dev-flow',
  name: '简单开发流程',
  version: '1.0.0',
  description: '需求分析到设计实现再到验证的最小流程。',
  artifact_defaults: { target: 'change' },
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

const STANDARD_DEV_FLOW = {
  id: 'harness-dev-std',
  name: 'Harness 标准研发流程',
  version: '1.0.0',
  description: '基于 Superpowers 方法论的显式标准研发流程，覆盖需求澄清、设计确认、计划、编码、评审、验证和交付收口。',
  artifact_defaults: { target: 'change' },
  stages: [
    { id: 'discovery', name: '需求澄清', description: '', steps: ['clarify-requirement-and-options'] },
    { id: 'design', name: '设计确认', description: '', steps: ['write-design-doc'] },
    { id: 'planning', name: '实施计划', description: '', steps: ['write-implementation-plan'] },
    { id: 'coding', name: '编码执行', description: '', steps: ['implement-code'] },
    { id: 'review', name: '任务评审', description: '', steps: ['review-tasks'] },
    { id: 'validation', name: '验证', description: '', steps: ['run-validation'] },
    { id: 'delivery', name: '交付收口', description: '', steps: ['prepare-handoff'] },
  ],
  steps: [
    {
      id: 'clarify-requirement-and-options',
      stage: 'discovery',
      name: '澄清需求与方案选项',
      description: '',
      command: {
        type: 'prompt',
        prompt: [
          'Inspect the target project, existing files, and the user\'s request before editing.',
          'Use the bundled skill guide harness-dev-std-brainstorming if available.',
          'Ask one focused clarifying question at a time when required.',
          'Prefer AskUserQuestion when that tool is available; otherwise ask in chat.',
          'Do not write the final requirement artifact until the goal, scope, constraints, and acceptance criteria are clear.',
          'Write a concise requirement document with goals, non-goals, risks, and acceptance criteria.',
        ].join('\n'),
      },
      outputs: [{ path: 'requirement.md', target: 'change' }],
      need_confirm: false,
    },
    {
      id: 'write-design-doc',
      stage: 'design',
      name: '编写设计文档',
      description: '',
      command: {
        type: 'prompt',
        prompt: [
          'Use the bundled skill guide harness-dev-std-brainstorming if available.',
          'Read .harness/changes/<change-id>/requirement.md and the relevant project files.',
          'Produce the selected design, alternatives considered, tradeoffs, implementation boundaries, validation strategy, and acceptance criteria.',
          'Write the design document for user review.',
        ].join('\n'),
      },
      outputs: [{ path: 'design.md', target: 'change' }],
      need_confirm: true,
    },
    {
      id: 'write-implementation-plan',
      stage: 'planning',
      name: '编写实施计划',
      description: '',
      command: {
        type: 'prompt',
        prompt: [
          'Use the bundled skill guide harness-dev-std-writing-plans if available.',
          'Read requirement.md and design.md from the Harness change directory.',
          'Produce an executable implementation plan with tasks, files, interfaces, tests, commands, expected results, and review gates.',
          'Include how TDD evidence will be produced for behavior changes.',
        ].join('\n'),
      },
      outputs: [{ path: 'implementation-plan.md', target: 'change' }],
      need_confirm: true,
    },
    {
      id: 'implement-code',
      stage: 'coding',
      name: '执行编码',
      description: '',
      command: {
        type: 'prompt',
        prompt: [
          'This is the coding execution step for the approved plan.',
          'Use the bundled skill guide harness-dev-std-subagent-driven-development when subagent tools are available.',
          'If subagents are unavailable, use the bundled skill guide harness-dev-std-executing-plans.',
          'Use the bundled skill guide harness-dev-std-tdd if available.',
          'Read requirement.md, design.md, and implementation-plan.md from the Harness change directory.',
          'Execute the approved implementation plan against the source tree; this step must perform the requested coding work, not only write documentation.',
          'For multi-task plans, execute the tasks with implementer/reviewer checkpoints as described by the selected execution skill.',
          'Follow RED/GREEN/REFACTOR for behavior changes when feasible, and record any justified exception.',
          'Modify source files and tests as needed, then write an implementation summary with changed files, behavioral changes, TDD evidence, commands run, and remaining risks.',
          'If implementation is blocked, write the concrete blocker and do not claim the coding work is complete.',
        ].join('\n'),
      },
      outputs: [{ path: 'implementation-summary.md', target: 'change' }],
      need_confirm: false,
    },
    {
      id: 'review-tasks',
      stage: 'review',
      name: '评审任务结果',
      description: '',
      command: {
        type: 'prompt',
        prompt: [
          'Use the bundled skill guides harness-dev-std-code-review and harness-dev-std-tdd if available.',
          'Review the actual source changes against requirement.md, design.md, implementation-plan.md, and implementation-summary.md.',
          'Inspect git diff, changed files, tests, TDD evidence, missing coverage, implementation risks, and blockers.',
          'Record Critical or Important issues clearly and do not approve validation if blockers remain.',
        ].join('\n'),
      },
      outputs: [{ path: 'review-report.md', target: 'change' }],
      need_confirm: false,
    },
    {
      id: 'run-validation',
      stage: 'validation',
      name: '运行验证',
      description: '',
      command: { type: 'shell', command: 'harness:auto-validate' },
      outputs: [{ path: 'validation-report.md', target: 'change' }],
      need_confirm: false,
    },
    {
      id: 'prepare-handoff',
      stage: 'delivery',
      name: '准备交付收口',
      description: '',
      command: {
        type: 'prompt',
        prompt: [
          'Use the bundled skill guide harness-dev-std-finish if available.',
          'Summarize final status, validation evidence, branch state, risks, and suggested handoff action.',
          'Do not merge, push, discard, or perform destructive git operations without explicit user instruction.',
        ].join('\n'),
      },
      outputs: [{ path: 'handoff.md', target: 'change' }],
      need_confirm: false,
    },
  ],
}

export function defaultWorkflowConfig() {
  return cloneConfig(SIMPLE_DEV_FLOW)
}

export function standardWorkflowConfig() {
  return cloneConfig(STANDARD_DEV_FLOW)
}

export function workflowTemplateConfig(templateId) {
  return templateId === 'standard-dev' ? standardWorkflowConfig() : defaultWorkflowConfig()
}

export function defaultPluginNameForWorkflow(workflow) {
  const id = workflow?.id || 'workflow'
  return id.startsWith('harness-') ? id : `harness-${id}`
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
  ]

  if (config.artifact_defaults?.target) {
    lines.push('  artifact_defaults:')
    lines.push(`    target: ${quote(config.artifact_defaults.target)}`)
  }

  lines.push('', '  stages:')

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
