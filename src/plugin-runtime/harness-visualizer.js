#!/usr/bin/env node
import { createServer, get as httpGet } from 'node:http'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'

const runtimeDir = path.dirname(fileURLToPath(import.meta.url))

function parseArgs(argv) {
  const flags = { _: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg.startsWith('--')) {
      flags._.push(arg)
      continue
    }
    const key = arg.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase())
    const next = argv[index + 1]
    if (!next || next.startsWith('--')) {
      flags[key] = true
    } else {
      flags[key] = next
      index += 1
    }
  }
  return flags
}

function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return fallback
  }
}

function readText(filePath, fallback = '') {
  try {
    return readFileSync(filePath, 'utf8')
  } catch {
    return fallback
  }
}

function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/')
}

function infoPath(projectRoot) {
  return path.join(projectRoot, '.harness', 'runs', 'visualizer.json')
}

function healthCheck(url) {
  return new Promise(resolve => {
    const request = httpGet(`${url.replace(/\/$/, '')}/api/health`, response => {
      response.resume()
      resolve(response.statusCode === 200)
    })
    request.on('error', () => resolve(false))
    request.setTimeout(500, () => {
      request.destroy()
      resolve(false)
    })
  })
}

async function waitForInfo(projectRoot, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const info = readJson(infoPath(projectRoot), null)
    if (info?.url && await healthCheck(info.url)) return info
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  return readJson(infoPath(projectRoot), null)
}

export async function ensureVisualizer({ projectRoot = process.cwd() } = {}) {
  if (process.env.HARNESS_VISUALIZER_DISABLED === '1') return null
  const root = path.resolve(projectRoot)
  const existing = readJson(infoPath(root), null)
  if (existing?.url && await healthCheck(existing.url)) return existing

  await mkdir(path.join(root, '.harness', 'runs'), { recursive: true })
  const child = spawn(process.execPath, [
    path.join(runtimeDir, 'harness-visualizer.js'),
    'serve',
    '--project-root',
    root,
  ], {
    cwd: runtimeDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
  return await waitForInfo(root)
}

function workflowSnapshot(runDir) {
  const workflowPath = path.join(runDir, 'workflow.yaml')
  const yaml = readText(workflowPath, '')
  if (!yaml) return { stages: [], steps: [], yaml: '' }
  return {
    ...parseWorkflowYaml(yaml),
    yaml,
  }
}

function unquote(value) {
  const text = String(value || '').trim()
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    try {
      return JSON.parse(text)
    } catch {
      return text.slice(1, -1)
    }
  }
  return text
}

function parseWorkflowYaml(yaml) {
  const stages = []
  const steps = []
  let section = ''
  let current = null
  let readingStageSteps = false

  for (const line of yaml.split(/\r?\n/)) {
    if (/^  stages:\s*$/.test(line)) {
      section = 'stages'
      current = null
      readingStageSteps = false
      continue
    }
    if (/^  steps:\s*$/.test(line)) {
      section = 'steps'
      current = null
      readingStageSteps = false
      continue
    }
    if (section === 'stages') {
      const id = line.match(/^    - id:\s*(.+)$/)
      if (id) {
        current = { id: unquote(id[1]), name: '', steps: [] }
        stages.push(current)
        readingStageSteps = false
        continue
      }
      const name = line.match(/^      name:\s*(.+)$/)
      if (name && current) {
        current.name = unquote(name[1])
        continue
      }
      if (/^      steps:\s*$/.test(line)) {
        readingStageSteps = true
        continue
      }
      const stepId = line.match(/^        -\s*(.+)$/)
      if (stepId && current && readingStageSteps) current.steps.push(unquote(stepId[1]))
    }
    if (section === 'steps') {
      const id = line.match(/^    - id:\s*(.+)$/)
      if (id) {
        current = { id: unquote(id[1]), stage: '', name: '' }
        steps.push(current)
        continue
      }
      const stage = line.match(/^      stage:\s*(.+)$/)
      if (stage && current) {
        current.stage = unquote(stage[1])
        continue
      }
      const name = line.match(/^      name:\s*(.+)$/)
      if (name && current) current.name = unquote(name[1])
    }
  }

  return { stages, steps }
}

function listFiles(root, relativeDir) {
  const absoluteDir = path.join(root, relativeDir)
  if (!existsSync(absoluteDir)) return []
  const files = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const absolutePath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(absolutePath)
      } else {
        const stats = statSync(absolutePath)
        files.push({
          path: toPosixPath(path.relative(root, absolutePath)),
          size: stats.size,
          updated_at: stats.mtime.toISOString(),
        })
      }
    }
  }
  walk(absoluteDir)
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

function runData(projectRoot) {
  const root = path.resolve(projectRoot)
  const latest = readJson(path.join(root, '.harness', 'runs', 'latest.json'), {})
  const runId = latest.active_run_id || latest.latest_run_id
  if (!runId) {
    return {
      has_harness: existsSync(path.join(root, '.harness')),
      project_root: root,
      status: 'not_started',
    }
  }

  const runDir = path.join(root, '.harness', 'runs', runId)
  const state = readJson(path.join(runDir, 'state.json'), {})
  const nextAction = readJson(path.join(runDir, 'next-action.json'), {})?.next_action || null
  const turnControl = readJson(path.join(runDir, 'turn-control.json'), null)
  const workflow = workflowSnapshot(runDir)
  const changeId = state.change_id || state.run_id || runId
  const changeFiles = listFiles(root, path.join('.harness', 'changes', changeId))
  const runArtifacts = listFiles(root, path.join('.harness', 'runs', runId, 'artifacts'))
  const runtimeLog = readText(path.join(runDir, 'logs', 'runtime.log'), '')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-80)
    .map(line => {
      try {
        return JSON.parse(line)
      } catch {
        return { message: line }
      }
    })

  return {
    has_harness: true,
    project_root: root,
    latest_run_id: latest.latest_run_id || null,
    active_run_id: latest.active_run_id || null,
    run_id: runId,
    change_id: changeId,
    state,
    workflow,
    next_action: nextAction,
    turn_control: turnControl,
    change_files: changeFiles,
    run_artifacts: runArtifacts,
    runtime_log: runtimeLog,
    updated_at: new Date().toISOString(),
  }
}

function json(response, value, status = 200) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(value, null, 2))
}

function html(response) {
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Harness Run Visualizer</title>
  <style>
    :root { color-scheme: light; --bg:#eef2f6; --panel:#fff; --line:#d8e0ea; --text:#17202a; --muted:#64748b; --ok:#0f766e; --warn:#b7791f; --bad:#b42318; --primary:#126b5f; }
    * { box-sizing: border-box; }
    body { margin:0; background:var(--bg); color:var(--text); font-family: Arial, "Microsoft YaHei", sans-serif; }
    header { display:flex; justify-content:space-between; gap:16px; align-items:flex-start; padding:18px 22px; background:#fff; border-bottom:1px solid var(--line); position:sticky; top:0; z-index:2; }
    h1 { margin:0 0 6px; font-size:22px; }
    h2 { margin:0 0 12px; font-size:16px; }
    .muted { color:var(--muted); }
    .shell { display:grid; grid-template-columns:minmax(0, 1.2fr) minmax(360px, .8fr); gap:14px; padding:14px; }
    .panel { background:var(--panel); border:1px solid var(--line); border-radius:8px; padding:14px; }
    .summary { display:grid; grid-template-columns:repeat(4, minmax(0,1fr)); gap:10px; }
    .metric { background:#f8fafc; border:1px solid var(--line); border-radius:7px; padding:10px; }
    .metric strong { display:block; font-size:18px; margin-top:4px; }
    .timeline { display:flex; flex-direction:column; gap:10px; }
    .stage { border:1px solid var(--line); border-radius:8px; overflow:hidden; }
    .stage-head { display:flex; justify-content:space-between; gap:10px; padding:10px 12px; background:#f8fafc; }
    .steps { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px; padding:10px; }
    .step { border:1px solid var(--line); border-radius:7px; padding:10px; min-height:96px; }
    .status { display:inline-flex; align-items:center; min-height:24px; border-radius:999px; padding:2px 8px; font-size:12px; border:1px solid var(--line); background:#fff; }
    .completed { color:var(--ok); border-color:#9bd3ca; background:#eefaf8; }
    .blocked, .waiting_confirm { color:var(--warn); border-color:#e8c87b; background:#fff8e8; }
    .failed { color:var(--bad); border-color:#f0a29a; background:#fff1ef; }
    .running { color:#155e75; border-color:#8bd1e3; background:#eefbff; }
    .pending { color:var(--muted); }
    ul { margin:8px 0 0; padding-left:18px; }
    li { margin:4px 0; }
    code, pre { font-family: Consolas, "Courier New", monospace; font-size:12px; }
    pre { white-space:pre-wrap; word-break:break-word; margin:0; max-height:360px; overflow:auto; }
    .files { display:flex; flex-direction:column; gap:8px; }
    .file { display:flex; justify-content:space-between; gap:10px; border-bottom:1px solid #edf1f5; padding-bottom:7px; }
    .log-line { border-bottom:1px solid #edf1f5; padding:7px 0; }
    @media (max-width: 980px) { header, .shell { display:flex; flex-direction:column; } .summary { grid-template-columns:1fr 1fr; } }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>Harness Run Visualizer</h1>
      <div class="muted" id="project"></div>
    </div>
    <div class="muted" id="updated">Loading...</div>
  </header>
  <main class="shell">
    <section class="panel">
      <h2>阶段与步骤</h2>
      <div id="timeline" class="timeline"></div>
    </section>
    <aside>
      <section class="panel">
        <h2>运行概览</h2>
        <div id="summary" class="summary"></div>
      </section>
      <section class="panel" style="margin-top:14px">
        <h2>下一动作</h2>
        <pre id="next"></pre>
      </section>
      <section class="panel" style="margin-top:14px">
        <h2>产物</h2>
        <div id="files" class="files"></div>
      </section>
      <section class="panel" style="margin-top:14px">
        <h2>Runtime Log</h2>
        <div id="logs"></div>
      </section>
    </aside>
  </main>
  <script>
    const statusClass = value => ['completed','blocked','waiting_confirm','failed','running','pending'].includes(value) ? value : 'pending';
    const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
    function render(data) {
      document.getElementById('project').textContent = data.project_root || '';
      document.getElementById('updated').textContent = data.updated_at ? 'Updated ' + new Date(data.updated_at).toLocaleTimeString() : 'No run';
      const state = data.state || {};
      const steps = state.steps || {};
      const stages = state.stages || {};
      const workflowStages = data.workflow?.stages || [];
      const workflowSteps = data.workflow?.steps || [];
      const stepById = Object.fromEntries(workflowSteps.map(step => [step.id, step]));
      const completed = Object.values(steps).filter(step => step.status === 'completed').length;
      const failed = Object.values(steps).filter(step => step.status === 'failed').length;
      document.getElementById('summary').innerHTML = [
        ['Run', data.run_id || 'none'],
        ['Workflow', state.workflow_id ? state.workflow_id + '@' + (state.workflow_version || '') : 'none'],
        ['Status', state.status || data.status || 'unknown'],
        ['Progress', completed + '/' + Object.keys(steps).length + (failed ? ' failed:' + failed : '')],
      ].map(([label, value]) => '<div class="metric"><span class="muted">' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>').join('');
      document.getElementById('timeline').innerHTML = workflowStages.map(stage => {
        const stageStatus = stages[stage.id]?.status || 'pending';
        const stepIds = stage.steps || [];
        const stepHtml = stepIds.map(stepId => {
          const step = stepById[stepId] || { id: stepId, name: stepId };
          const stepState = steps[stepId] || { status: 'pending', outputs: [] };
          const outputs = (stepState.outputs || []).map(item => '<li><code>' + esc(item) + '</code></li>').join('');
          return '<article class="step"><strong>' + esc(step.name || step.id) + '</strong><div style="margin-top:8px"><span class="status ' + statusClass(stepState.status) + '">' + esc(stepState.status || 'pending') + '</span></div>' + (outputs ? '<ul>' + outputs + '</ul>' : '<p class="muted">No artifact yet</p>') + '</article>';
        }).join('');
        return '<section class="stage"><div class="stage-head"><strong>' + esc(stage.name || stage.id) + '</strong><span class="status ' + statusClass(stageStatus) + '">' + esc(stageStatus) + '</span></div><div class="steps">' + stepHtml + '</div></section>';
      }).join('') || '<p class="muted">No Harness workflow yet.</p>';
      document.getElementById('next').textContent = JSON.stringify(data.next_action || {}, null, 2);
      const files = [...(data.change_files || []), ...(data.run_artifacts || [])];
      document.getElementById('files').innerHTML = files.length ? files.map(file => '<div class="file"><code>' + esc(file.path) + '</code><span class="muted">' + esc(file.size) + ' B</span></div>').join('') : '<p class="muted">No artifact files yet.</p>';
      document.getElementById('logs').innerHTML = (data.runtime_log || []).length ? data.runtime_log.map(item => '<div class="log-line"><code>' + esc(item.type || 'log') + '</code> ' + esc(item.step || '') + '<div>' + esc(item.message || item.command || '') + '</div></div>').join('') : '<p class="muted">No runtime log yet.</p>';
    }
    async function refresh() {
      try {
        const response = await fetch('/api/status', { cache: 'no-store' });
        render(await response.json());
      } catch (error) {
        document.getElementById('updated').textContent = 'Disconnected';
      }
    }
    refresh();
    setInterval(refresh, 1500);
  </script>
</body>
</html>`)
}

async function serve({ projectRoot, host = '127.0.0.1', port = 0 }) {
  const root = path.resolve(projectRoot)
  await mkdir(path.join(root, '.harness', 'runs'), { recursive: true })
  const server = createServer((request, response) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || '127.0.0.1'}`)
    if (url.pathname === '/api/health') return json(response, { ok: true })
    if (url.pathname === '/api/status') return json(response, runData(root))
    if (url.pathname === '/api/stop') {
      json(response, { ok: true })
      server.close(() => process.exit(0))
      return
    }
    return html(response)
  })
  server.listen(Number(port), host, () => {
    const address = server.address()
    const actualPort = typeof address === 'object' && address ? address.port : port
    const info = {
      url: `http://${host}:${actualPort}`,
      host,
      port: actualPort,
      project_root: root,
      pid: globalThis.process?.pid,
      started_at: new Date().toISOString(),
    }
    writeFileSync(infoPath(root), `${JSON.stringify(info, null, 2)}\n`, 'utf8')
  })
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href
if (isMain) {
  const [command = 'serve', ...rest] = process.argv.slice(2)
  if (command === 'serve') {
    const flags = parseArgs(rest)
    serve({
      projectRoot: flags.projectRoot || process.cwd(),
      host: flags.host || '127.0.0.1',
      port: flags.port || 0,
    })
  }
}
