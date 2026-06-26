'use client'

import { useMemo, useState } from 'react'

import {
  defaultPluginNameForWorkflow,
  defaultWorkflowConfig,
  serializeWorkflowConfig,
  standardWorkflowConfig,
} from '../src/dashboard/workflow-config.js'

const TEMPLATES = {
  simple: {
    id: 'simple',
    label: '基础流程',
    pluginName: 'harness-simple-dev-flow',
    getWorkflow: defaultWorkflowConfig,
  },
  standard: {
    id: 'standard',
    label: '标准研发流程',
    pluginName: 'harness-dev-std',
    getWorkflow: standardWorkflowConfig,
  },
}

function idFromName(value, fallback) {
  return String(value || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || fallback
}

function splitOutputs(value) {
  return value
    .split(/[\n,]/)
    .map(item => item.trim())
    .filter(Boolean)
    .map(item => ({ path: item, target: 'change' }))
}

function outputsText(outputs) {
  return (outputs || []).map(output => (typeof output === 'string' ? output : output.path)).filter(Boolean).join('\n')
}

function TextField({ label, value, onChange, placeholder = '' }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} />
    </label>
  )
}

function TextArea({ label, value, onChange, rows = 4 }) {
  return (
    <label className="field">
      <span>{label}</span>
      <textarea rows={rows} value={value} onChange={event => onChange(event.target.value)} />
    </label>
  )
}

function templateStats(workflow) {
  const confirmCount = workflow.steps.filter(step => step.need_confirm).length
  const changeOutputs = workflow.steps.flatMap(step => step.outputs || []).filter(output => output?.target === 'change').length
  return [
    `${workflow.stages.length} 个阶段`,
    `${workflow.steps.length} 个步骤`,
    `${confirmCount} 个确认点`,
    `${changeOutputs} 个 changes 产物`,
  ]
}

export default function DashboardPage() {
  const [activeTemplate, setActiveTemplate] = useState('simple')
  const [workflow, setWorkflow] = useState(defaultWorkflowConfig())
  const [pluginName, setPluginName] = useState('harness-simple-dev-flow')
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)

  const normalizedWorkflow = useMemo(() => ({
    ...workflow,
    stages: workflow.stages.map(stage => ({
      ...stage,
      steps: workflow.steps.filter(step => step.stage === stage.id).map(step => step.id),
    })),
  }), [workflow])
  const yaml = useMemo(() => serializeWorkflowConfig(normalizedWorkflow), [normalizedWorkflow])
  const standardWorkflow = useMemo(() => standardWorkflowConfig(), [])

  function updateWorkflow(patch) {
    setWorkflow(current => ({ ...current, ...patch }))
  }

  function updateStage(index, patch) {
    setWorkflow(current => {
      const stages = current.stages.map((stage, itemIndex) => (itemIndex === index ? { ...stage, ...patch } : stage))
      return { ...current, stages }
    })
  }

  function updateStep(index, patch) {
    setWorkflow(current => {
      const steps = current.steps.map((step, itemIndex) => (itemIndex === index ? { ...step, ...patch } : step))
      return { ...current, steps }
    })
  }

  function loadTemplate(templateId) {
    const template = TEMPLATES[templateId]
    const nextWorkflow = template.getWorkflow()
    setActiveTemplate(templateId)
    setWorkflow(nextWorkflow)
    setPluginName(template.pluginName || defaultPluginNameForWorkflow(nextWorkflow))
    setResult(null)
  }

  function addStage() {
    setWorkflow(current => {
      const id = `stage-${current.stages.length + 1}`
      return {
        ...current,
        stages: [...current.stages, { id, name: `阶段 ${current.stages.length + 1}`, description: '', steps: [] }],
      }
    })
  }

  function addStep(stageId = workflow.stages[0]?.id || 'stage-1') {
    setWorkflow(current => {
      const id = `step-${current.steps.length + 1}`
      return {
        ...current,
        steps: [
          ...current.steps,
          {
            id,
            stage: stageId,
            name: `步骤 ${current.steps.length + 1}`,
            description: '',
            command: { type: 'prompt', prompt: '请完成这个步骤。' },
            outputs: [{ path: `${id}.md`, target: 'change' }],
            need_confirm: false,
          },
        ],
      }
    })
  }

  function removeStep(index) {
    setWorkflow(current => ({ ...current, steps: current.steps.filter((_, itemIndex) => itemIndex !== index) }))
  }

  async function callApi(url, override = {}) {
    setBusy(true)
    setResult(null)
    try {
      const requestWorkflow = override.workflow || normalizedWorkflow
      const requestPluginName = override.pluginName || pluginName
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ workflow: requestWorkflow, pluginName: requestPluginName }),
      })
      const data = await response.json()
      setResult({ ok: response.ok, ...data })
    } catch (error) {
      setResult({ ok: false, errors: [error instanceof Error ? error.message : String(error)] })
    } finally {
      setBusy(false)
    }
  }

  function buildStandardPlugin() {
    callApi('/api/plugin/build', {
      workflow: standardWorkflow,
      pluginName: 'harness-dev-std',
    })
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <h1>Harness Plugin Builder</h1>
          <p>选择流程模板，校验后生成可直接用于 CodeAgentCLI 的 Harness plugin。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={() => callApi('/api/workflow/validate')} disabled={busy}>校验当前流程</button>
          <button type="button" className="primary" onClick={() => callApi('/api/plugin/build')} disabled={busy}>生成当前 Plugin</button>
        </div>
      </section>

      <nav className="tabs" aria-label="Workflow templates">
        {Object.values(TEMPLATES).map(template => (
          <button
            key={template.id}
            type="button"
            className={activeTemplate === template.id ? 'tab active' : 'tab'}
            onClick={() => loadTemplate(template.id)}
          >
            {template.label}
          </button>
        ))}
      </nav>

      <section className="template-band">
        {activeTemplate === 'simple' ? (
          <article className="template-card">
            <div>
              <h2>基础流程</h2>
              <p>适合快速验证 Runtime、submit、Stop hook 和自动验证链路。当前页面的编辑器和右上角按钮都会操作这套基础流程。</p>
              <ul>
                {templateStats(defaultWorkflowConfig()).map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
            <div className="card-actions">
              <button type="button" className="primary" onClick={() => callApi('/api/plugin/build')} disabled={busy}>生成基础流程 Plugin</button>
            </div>
          </article>
        ) : (
          <article className="template-card featured">
            <div>
              <h2>标准研发流程</h2>
              <p>内置需求澄清、设计确认、实施计划、编码执行、任务评审、验证和交付收口，并随插件打包标准 flow skills。</p>
              <ul>
                {templateStats(standardWorkflow).map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
            <div className="card-actions">
              <button type="button" onClick={() => loadTemplate('standard')}>重置为标准模板</button>
              <button type="button" className="primary" onClick={buildStandardPlugin} disabled={busy}>一键生成标准 Plugin</button>
            </div>
          </article>
        )}
      </section>

      <section className="workspace">
        <div className="editor">
          <section className="panel">
            <h2>Workflow</h2>
            <div className="grid two">
              <TextField label="Workflow ID" value={workflow.id} onChange={value => {
                const id = idFromName(value, 'workflow')
                updateWorkflow({ id })
                setPluginName(defaultPluginNameForWorkflow({ id }))
              }} />
              <TextField label="插件名" value={pluginName} onChange={setPluginName} />
              <TextField label="名称" value={workflow.name} onChange={value => updateWorkflow({ name: value })} />
              <TextField label="版本" value={workflow.version} onChange={value => updateWorkflow({ version: value })} />
            </div>
            <TextArea label="描述" value={workflow.description} rows={3} onChange={value => updateWorkflow({ description: value })} />
            <div className="meta-row">
              <span>默认产物位置</span>
              <code>{workflow.artifact_defaults?.target === 'change' ? '.harness/changes/&lt;change-id&gt;' : '.harness/runs/&lt;run-id&gt;/artifacts'}</code>
            </div>
          </section>

          <section className="panel">
            <div className="panel-title">
              <h2>Stages</h2>
              <button type="button" onClick={addStage}>新增阶段</button>
            </div>
            <div className="stage-list">
              {workflow.stages.map((stage, index) => (
                <div className="row" key={stage.id}>
                  <TextField label="ID" value={stage.id} onChange={value => updateStage(index, { id: idFromName(value, `stage-${index + 1}`) })} />
                  <TextField label="名称" value={stage.name} onChange={value => updateStage(index, { name: value })} />
                </div>
              ))}
            </div>
          </section>

          <section className="panel">
            <div className="panel-title">
              <h2>Steps</h2>
              <button type="button" onClick={() => addStep()}>新增步骤</button>
            </div>
            <div className="step-list">
              {workflow.steps.map((step, index) => (
                <article className="step" key={step.id}>
                  <div className="step-head">
                    <strong>{step.name || step.id}</strong>
                    <button type="button" className="ghost" onClick={() => removeStep(index)}>删除</button>
                  </div>
                  <div className="grid two">
                    <TextField label="Step ID" value={step.id} onChange={value => updateStep(index, { id: idFromName(value, `step-${index + 1}`) })} />
                    <label className="field">
                      <span>所属阶段</span>
                      <select value={step.stage} onChange={event => updateStep(index, { stage: event.target.value })}>
                        {workflow.stages.map(stage => <option key={stage.id} value={stage.id}>{stage.name || stage.id}</option>)}
                      </select>
                    </label>
                    <TextField label="名称" value={step.name} onChange={value => updateStep(index, { name: value })} />
                    <label className="field">
                      <span>类型</span>
                      <select value={step.command.type} onChange={event => {
                        const type = event.target.value
                        const command = type === 'shell'
                          ? { type, command: 'npm test' }
                          : type === 'manual'
                            ? { type, message: '请确认后继续。' }
                            : { type, prompt: '请完成这个步骤。' }
                        updateStep(index, { command })
                      }}>
                        <option value="prompt">prompt</option>
                        <option value="shell">shell</option>
                        <option value="manual">manual</option>
                      </select>
                    </label>
                  </div>
                  {step.command.type === 'prompt' && (
                    <TextArea label="Prompt" value={step.command.prompt || ''} rows={5} onChange={value => updateStep(index, { command: { ...step.command, prompt: value } })} />
                  )}
                  {step.command.type === 'shell' && (
                    <TextField label="Shell 命令" value={step.command.command || ''} onChange={value => updateStep(index, { command: { ...step.command, command: value } })} />
                  )}
                  {step.command.type === 'manual' && (
                    <TextField label="人工确认提示" value={step.command.message || ''} onChange={value => updateStep(index, { command: { ...step.command, message: value } })} />
                  )}
                  <TextArea label="输出文件，逗号或换行分隔" value={outputsText(step.outputs)} rows={2} onChange={value => updateStep(index, { outputs: splitOutputs(value) })} />
                  <label className="check">
                    <input type="checkbox" checked={Boolean(step.need_confirm)} onChange={event => updateStep(index, { need_confirm: event.target.checked })} />
                    <span>产物生成后需要用户确认</span>
                  </label>
                </article>
              ))}
            </div>
          </section>
        </div>

        <aside className="preview">
          <section className="panel result">
            <h2>结果</h2>
            {busy && <p>处理中...</p>}
            {!busy && !result && <p>可以校验当前流程，或直接一键生成标准研发流程 Plugin。</p>}
            {result && (
              <div className={result.ok ? 'ok' : 'bad'}>
                <p>{result.message || (result.ok ? '操作完成' : '操作失败')}</p>
                {result.errors?.length > 0 && <pre>{result.errors.join('\n')}</pre>}
                {result.pluginDir && <p>Plugin：<code>{result.pluginDir}</code></p>}
                {result.zipPath && <p>Zip：<code>{result.zipPath}</code></p>}
                {result.downloadUrl && <a className="download" href={result.downloadUrl}>下载 plugin zip</a>}
              </div>
            )}
          </section>
          <section className="panel yaml">
            <h2>Workflow YAML</h2>
            <pre>{yaml}</pre>
          </section>
        </aside>
      </section>
    </main>
  )
}
