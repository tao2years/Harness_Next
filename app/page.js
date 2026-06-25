'use client'

import { useMemo, useState } from 'react'

import { defaultWorkflowConfig, serializeWorkflowConfig } from '../src/dashboard/workflow-config.js'

function idFromName(value, fallback) {
  return String(value || fallback)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || fallback
}

function splitOutputs(value) {
  return value.split(/[\n,]/).map(item => item.trim()).filter(Boolean).map(item => ({ path: item, target: 'change' }))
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

export default function DashboardPage() {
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

  async function callApi(url) {
    setBusy(true)
    setResult(null)
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ workflow: normalizedWorkflow, pluginName }),
      })
      const data = await response.json()
      setResult({ ok: response.ok, ...data })
    } catch (error) {
      setResult({ ok: false, errors: [error instanceof Error ? error.message : String(error)] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell">
      <section className="topbar">
        <div>
          <h1>Harness MVP 配置看板</h1>
          <p>配置 Workflow，校验后生成 CodeAgentCLI plugin，并下载 zip 包。</p>
        </div>
        <div className="actions">
          <button type="button" onClick={() => callApi('/api/workflow/validate')} disabled={busy}>校验</button>
          <button type="button" className="primary" onClick={() => callApi('/api/plugin/build')} disabled={busy}>生成 Plugin</button>
        </div>
      </section>

      <section className="workspace">
        <div className="editor">
          <section className="panel">
            <h2>Workflow</h2>
            <div className="grid two">
              <TextField label="Workflow ID" value={workflow.id} onChange={value => {
                updateWorkflow({ id: idFromName(value, 'workflow') })
                setPluginName(`harness-${idFromName(value, 'workflow')}`)
              }} />
              <TextField label="插件名" value={pluginName} onChange={setPluginName} />
              <TextField label="名称" value={workflow.name} onChange={value => updateWorkflow({ name: value })} />
              <TextField label="版本" value={workflow.version} onChange={value => updateWorkflow({ version: value })} />
            </div>
            <TextArea label="描述" value={workflow.description} rows={3} onChange={value => updateWorkflow({ description: value })} />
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
                    <span>产物生成后需要确认</span>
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
            {!busy && !result && <p>点击校验或生成 Plugin。</p>}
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
