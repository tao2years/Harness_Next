import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { buildPlugin } from '../src/builder/build-plugin.js'
import { createPluginZip } from '../src/dashboard/package-plugin.js'
import { serializeWorkflowConfig, standardWorkflowConfig } from '../src/dashboard/workflow-config.js'
import { ensureVisualizer } from '../src/plugin-runtime/harness-visualizer.js'
import { writeBuiltinWorkflow } from '../src/workflow/builtin.js'
import { loadWorkflow } from '../src/workflow/load.js'
import { validateWorkflow } from '../src/workflow/validate.js'
import { cancelRun, getStatus, pauseRun, resolveShellCommand, resumeRun, runWorkflow, submitCurrentStep } from '../src/runtime/runner.js'

process.env.HARNESS_VISUALIZER_DISABLED = '1'

const workflowYaml = `workflow:
  id: simple-dev-flow
  name: Simple Dev Flow
  version: 1.0.0
  description: Requirement to implementation to validation.
  stages:
    - id: requirement
      name: Requirement
      steps:
        - analyze-requirement
    - id: implementation
      name: Implementation
      steps:
        - design-solution
    - id: validation
      name: Validation
      steps:
        - run-validation
  steps:
    - id: analyze-requirement
      stage: requirement
      name: Analyze requirement
      command:
        type: prompt
        prompt: |
          Analyze the user request and write acceptance criteria.
      outputs:
        - requirement.md
    - id: design-solution
      stage: implementation
      name: Design solution
      command:
        type: manual
        message: Confirm design before validation.
      outputs:
        - design.md
    - id: run-validation
      stage: validation
      name: Run validation
      command:
        type: shell
        command: node -e "console.log('validation ok')"
      outputs:
        - validation-report.md
`

async function withTempDir(name, fn) {
  const dir = await mkdtemp(path.join(os.tmpdir(), `${name}-`))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function exists(filePath) {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

async function testWorkflowValidationPasses() {
  await withTempDir('harness-workflow-valid', async dir => {
    const file = path.join(dir, 'workflow.yaml')
    await writeFile(file, workflowYaml, 'utf8')
    const loaded = await loadWorkflow(file)
    const result = validateWorkflow(loaded)

    assert.equal(result.valid, true)
    assert.deepEqual(result.errors, [])
    assert.equal(loaded.workflow.stages.length, 3)
    assert.equal(loaded.workflow.steps[0].command.prompt.includes('acceptance criteria'), true)
  })
}

async function testWorkflowValidationFails() {
  const invalid = {
    workflow: {
      id: 'bad-flow',
      name: 'Bad',
      version: '1.0.0',
      stages: [{ id: 'stage-a', name: 'Stage A', steps: ['missing-step'] }],
      steps: [
        {
          id: 'step-a',
          stage: 'missing-stage',
          name: 'Step A',
          command: { type: 'shell', command: '' },
        },
      ],
    },
  }

  const result = validateWorkflow(invalid)
  assert.equal(result.valid, false)
  assert.match(result.errors.join('\n'), /missing-step/)
  assert.match(result.errors.join('\n'), /missing-stage/)
  assert.match(result.errors.join('\n'), /shell command/)
}

async function testPluginBuilderCreatesCodeAgentPlugin() {
  await withTempDir('harness-plugin-build', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const outDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')

    const result = await buildPlugin({
      workflowPath,
      outDir,
      pluginName: 'harness-simple-dev-flow',
    })

    assert.equal(result.pluginName, 'harness-simple-dev-flow')
    assert.equal(await exists(path.join(outDir, 'plugin.json')), true)
    assert.equal(await exists(path.join(outDir, 'package.json')), true)
    assert.equal(await exists(path.join(outDir, '.claude-plugin', 'plugin.json')), true)
    assert.equal(await exists(path.join(outDir, 'commands', 'harness-simple-dev-flow.md')), true)
    assert.equal(await exists(path.join(outDir, 'commands', 'harness-status.md')), true)
    assert.equal(await exists(path.join(outDir, 'hooks', 'hooks.json')), true)
    assert.equal(await exists(path.join(outDir, 'hooks', 'harness-stop-hook.js')), true)
    assert.equal(await exists(path.join(outDir, 'runtime', 'harness-runner.js')), true)
    assert.equal(await exists(path.join(outDir, 'runtime', 'harness-launcher.js')), true)
    assert.equal(await exists(path.join(outDir, 'runtime', 'harness-visualizer.js')), true)
    assert.equal(await exists(path.join(outDir, 'workflows', 'simple-dev-flow.yaml')), true)

    const command = await readFile(path.join(outDir, 'commands', 'harness-simple-dev-flow.md'), 'utf8')
    assert.match(command, /CODEAGENT3_PLUGIN_ROOT/)
    assert.match(command, /CLAUDE_PLUGIN_ROOT/)
    assert.match(command, new RegExp(outDir.replaceAll(path.sep, '/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.match(command, /harness-launcher\.js/)
    assert.match(command, /\brun\b/)
    assert.match(command, /--prompt-mode agent/)
    assert.match(command, /MANDATORY FIRST ACTION/)
    assert.match(command, /Do not call Skill/)
    assert.match(command, /Harness Current Step Guidance/)
    assert.match(command, /keep driving the active Harness step/)
    assert.match(command, /not complete until the printed submit command succeeds/)
    assert.match(command, /Do not stop after only starting the runtime/)
    assert.match(command, /Do not start the next Harness step until the Stop hook injects it/)
    assert.doesNotMatch(command, /node "\$\{CODEAGENT3_PLUGIN_ROOT\}\/runtime/)
    assert.doesNotMatch(command, /Then keep driving/)

    const hooks = await readFile(path.join(outDir, 'hooks', 'hooks.json'), 'utf8')
    assert.match(hooks, /Stop/)
    assert.match(hooks, /harness-stop-hook\.js/)
    assert.match(hooks, /process\.env\.CODEAGENT3_PLUGIN_ROOT/)
    assert.doesNotMatch(hooks, /\$\{CODEAGENT3_PLUGIN_ROOT:-/)
  })
}

async function testBuiltinStandardWorkflowBuildsPlugin() {
  await withTempDir('harness-builtin-std-build', async dir => {
    const workflowPath = path.join(dir, 'harness-dev-std.yaml')
    const outDir = path.join(dir, 'plugin')

    await writeBuiltinWorkflow('harness-dev-std', workflowPath)
    const loaded = await loadWorkflow(workflowPath)
    assert.equal(validateWorkflow(loaded).valid, true)
    assert.equal(loaded.workflow.id, 'harness-dev-std')
    assert.equal(loaded.workflow.steps.some(step => step.need_confirm), true)
    assert.equal(loaded.workflow.steps[0].outputs[0].target, 'change')
    assert.deepEqual(
      loaded.workflow.stages.map(stage => stage.id),
      ['discovery', 'design', 'planning', 'coding', 'review', 'validation', 'delivery'],
    )
    const implementStep = loaded.workflow.steps.find(step => step.id === 'implement-code')
    assert.equal(implementStep.stage, 'coding')
    assert.match(implementStep.command.prompt, /harness-dev-std-subagent-driven-development/)
    assert.match(implementStep.command.prompt, /harness-dev-std-executing-plans/)
    assert.match(implementStep.command.prompt, /must perform the requested coding work/)
    assert.deepEqual(implementStep.outputs, [{ path: 'implementation-summary.md', target: 'change' }])

    const defaultResult = await buildPlugin({ workflowPath, outDir: path.join(dir, 'default-plugin') })
    assert.equal(defaultResult.pluginName, 'harness-dev-std')
    assert.equal(await exists(path.join(dir, 'default-plugin', 'commands', 'harness-dev-std.md')), true)
    assert.equal(await exists(path.join(dir, 'default-plugin', 'commands', 'harness-harness-dev-std.md')), false)

    const result = await buildPlugin({ workflowPath, outDir, pluginName: 'harness-dev-std' })
    assert.equal(result.pluginName, 'harness-dev-std')
    assert.equal(await exists(path.join(outDir, 'commands', 'harness-dev-std.md')), true)
    assert.equal(await exists(path.join(outDir, 'workflows', 'harness-dev-std.yaml')), true)
    const mainCommand = await readFile(path.join(outDir, 'commands', 'harness-dev-std.md'), 'utf8')
    assert.match(mainCommand, /MANDATORY FIRST ACTION/)
    assert.match(mainCommand, /Do not call Skill/)
    assert.match(mainCommand, /Do not call Read, Glob, Grep, Edit, Write, or Task/)
    assert.match(mainCommand, /Harness Current Step Guidance/)
    assert.match(mainCommand, /keep driving the active Harness step/)
    assert.match(mainCommand, /not complete until the printed submit command succeeds/)
    assert.match(mainCommand, /Do not stop after only starting the runtime/)
    assert.match(mainCommand, /Do not start the next Harness step until the Stop hook injects it/)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-brainstorming', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-writing-plans', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-executing-plans', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-tdd', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-code-review', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-verification', 'SKILL.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-finish', 'SKILL.md')), true)

    const workflowSnapshot = await readFile(path.join(outDir, 'workflows', 'harness-dev-std.yaml'), 'utf8')
    assert.match(workflowSnapshot, /target: change/)
    assert.match(workflowSnapshot, /AskUserQuestion/)
    assert.match(workflowSnapshot, /harness-dev-std-brainstorming/)
    assert.match(workflowSnapshot, /implement-code/)
    assert.match(workflowSnapshot, /harness-dev-std-subagent-driven-development/)
    assert.match(workflowSnapshot, /harness-dev-std-executing-plans/)
    assert.match(workflowSnapshot, /implementation-summary\.md/)

    const brainstormingSkill = await readFile(path.join(outDir, 'skills', 'harness-dev-std-brainstorming', 'SKILL.md'), 'utf8')
    assert.match(brainstormingSkill, /AskUserQuestion/)
    assert.match(brainstormingSkill, /\.harness\/changes\/<change-id>/)
    assert.ok(brainstormingSkill.length > 7000, 'built-in brainstorming skill should vendor the full Superpowers guidance, not a short summary')
    assert.match(brainstormingSkill, /Brainstorming Ideas Into Designs/)

    const tddSkill = await readFile(path.join(outDir, 'skills', 'harness-dev-std-tdd', 'SKILL.md'), 'utf8')
    assert.ok(tddSkill.length > 9000, 'built-in TDD skill should preserve the full Superpowers guidance')
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-tdd', 'testing-anti-patterns.md')), true)

    const subagentSkill = await readFile(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'SKILL.md'), 'utf8')
    assert.ok(subagentSkill.length > 15000, 'built-in subagent execution skill should preserve the full Superpowers guidance')
    assert.match(subagentSkill, /Subagent-Driven Development/)
    assert.match(subagentSkill, /\.harness\/changes\/<change-id>\/implementation-plan\.md/)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'implementer-prompt.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'task-reviewer-prompt.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'scripts', 'task-brief')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'scripts', 'review-package')), true)

    const executingPlansSkill = await readFile(path.join(outDir, 'skills', 'harness-dev-std-executing-plans', 'SKILL.md'), 'utf8')
    assert.ok(executingPlansSkill.length > 2500, 'built-in executing-plans skill should preserve the full Superpowers guidance')
    assert.match(executingPlansSkill, /Executing Plans/)
    assert.match(executingPlansSkill, /implementation-summary\.md/)

    const reviewSkill = await readFile(path.join(outDir, 'skills', 'harness-dev-std-code-review', 'SKILL.md'), 'utf8')
    assert.match(reviewSkill, /review-report\.md/)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-code-review', 'code-reviewer.md')), true)

    const finishSkill = await readFile(path.join(outDir, 'skills', 'harness-dev-std-finish', 'SKILL.md'), 'utf8')
    assert.match(finishSkill, /does not automatically merge, push, create PRs, discard work, or remove worktrees/)
    assert.match(finishSkill, /Record handoff/)
  })
}

async function testDashboardWorkflowConfigSerializesAndBuildsZip() {
  await withTempDir('harness-dashboard', async dir => {
    const config = {
      id: 'dashboard-flow',
      name: 'Dashboard Flow',
      version: '1.0.0',
      description: 'Created from dashboard.',
      stages: [
        { id: 'requirement', name: 'Requirement', description: '', steps: ['analyze'] },
      ],
      steps: [
        {
          id: 'analyze',
          stage: 'requirement',
          name: 'Analyze',
          description: '',
          command: { type: 'prompt', prompt: 'Analyze request.' },
          outputs: ['requirement.md'],
          need_confirm: false,
        },
      ],
    }
    const yaml = serializeWorkflowConfig(config)
    const workflowPath = path.join(dir, 'dashboard-flow.yaml')
    const outDir = path.join(dir, 'plugin')
    const zipPath = path.join(dir, 'plugin.zip')
    await writeFile(workflowPath, yaml, 'utf8')

    const loaded = await loadWorkflow(workflowPath)
    assert.equal(validateWorkflow(loaded).valid, true)

    await buildPlugin({ workflowPath, outDir, pluginName: 'harness-dashboard-flow' })
    const zip = await createPluginZip({ sourceDir: outDir, zipPath })

    assert.equal(zip.fileCount > 5, true)
    assert.equal(await exists(zipPath), true)
    const bytes = await readFile(zipPath)
    assert.equal(bytes.subarray(0, 2).toString('utf8'), 'PK')
  })
}

async function testDashboardStandardWorkflowTemplateBuildsPlugin() {
  await withTempDir('harness-dashboard-standard', async dir => {
    const config = standardWorkflowConfig()
    const yaml = serializeWorkflowConfig(config)
    const workflowPath = path.join(dir, 'harness-dev-std.yaml')
    const outDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, yaml, 'utf8')

    assert.match(yaml, /id: harness-dev-std/)
    assert.match(yaml, /artifact_defaults:/)
    assert.match(yaml, /target: change/)
    assert.match(yaml, /need_confirm: true/)
    assert.match(yaml, /harness-dev-std-subagent-driven-development/)
    assert.match(yaml, /implementation-summary\.md/)

    const loaded = await loadWorkflow(workflowPath)
    assert.equal(validateWorkflow(loaded).valid, true)
    assert.equal(loaded.workflow.id, 'harness-dev-std')
    assert.equal(loaded.workflow.artifact_defaults.target, 'change')
    assert.equal(loaded.workflow.steps.find(step => step.id === 'write-design-doc').need_confirm, true)

    await buildPlugin({ workflowPath, outDir, pluginName: 'harness-dev-std' })
    assert.equal(await exists(path.join(outDir, 'commands', 'harness-dev-std.md')), true)
    assert.equal(await exists(path.join(outDir, 'skills', 'harness-dev-std-subagent-driven-development', 'SKILL.md')), true)
  })
}

async function testHarnessVisualizerServesRunState() {
  await withTempDir('harness-visualizer', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    const run = await runWorkflow({
      workflowPath,
      input: 'Build a captcha login page',
      projectRoot: dir,
      promptMode: 'agent',
    })

    const previous = process.env.HARNESS_VISUALIZER_DISABLED
    delete process.env.HARNESS_VISUALIZER_DISABLED
    let info
    try {
      info = await ensureVisualizer({ projectRoot: dir, runId: run.runId })
      assert.match(info.url, /^http:\/\/127\.0\.0\.1:\d+$/)
      const response = await fetch(`${info.url}/api/status`)
      assert.equal(response.status, 200)
      const data = await response.json()
      assert.equal(data.run_id, run.runId)
      assert.equal(data.state.workflow_id, 'simple-dev-flow')
      assert.equal(data.state.current_step, 'analyze-requirement')
      assert.equal(data.workflow.stages.length, 3)
      assert.equal(data.workflow.steps.length, 3)
      assert.equal(data.change_files.length, 1)
    } finally {
      if (previous === undefined) delete process.env.HARNESS_VISUALIZER_DISABLED
      else process.env.HARNESS_VISUALIZER_DISABLED = previous
      if (info?.pid) {
        try {
          await fetch(`${info.url}/api/stop`)
          await new Promise(resolve => setTimeout(resolve, 200))
        } catch {
          // Best-effort graceful shutdown.
        }
        try {
          process.kill(info.pid)
        } catch {
          // Best-effort cleanup for the test server.
        }
      }
    }
  })
}

async function testAutoValidateSelectsMavenForPomProjects() {
  await withTempDir('harness-auto-validate', async dir => {
    await writeFile(path.join(dir, 'pom.xml'), '<project></project>', 'utf8')
    const command = await resolveShellCommand(dir, 'harness:auto-validate')
    assert.equal(command, 'mvn test')
  })
}

async function testRuntimeRunStatusAndControls() {
  await withTempDir('harness-runtime', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    await writeFile(workflowPath, workflowYaml, 'utf8')

    const run = await runWorkflow({
      workflowPath,
      input: 'Build a captcha login page',
      projectRoot: dir,
    })

    assert.match(run.runId, /^R\d{8}-\d{3}$/)
    assert.equal(await exists(path.join(dir, '.harness', 'runs', run.runId, 'state.json')), true)
    assert.equal(await exists(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'requirement.md')), true)
    assert.equal(await exists(path.join(dir, '.harness', 'runs', run.runId, 'checkpoints', 'ckp-001-run-start', 'state.json')), true)

    let status = await getStatus({ projectRoot: dir })
    assert.equal(status.run_id, run.runId)
    assert.equal(status.status, 'paused')
    assert.equal(status.current_step, 'design-solution')
    assert.equal(status.next_action.type, 'manual_confirm')

    await resumeRun({ projectRoot: dir, confirm: true })
    status = await getStatus({ projectRoot: dir })
    assert.equal(status.status, 'completed')
    assert.equal(status.completed_steps.includes('run-validation'), true)
    assert.equal(await exists(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'validation-report.md')), true)

    await pauseRun({ projectRoot: dir })
    status = await getStatus({ projectRoot: dir })
    assert.equal(status.status, 'paused')

    await cancelRun({ projectRoot: dir })
    status = await getStatus({ projectRoot: dir })
    assert.equal(status.status, 'cancelled')
    assert.equal(status.active_run_id, null)
  })
}

async function testAgentDrivenPromptStepsPauseForRealAgentWork() {
  await withTempDir('harness-agent-driven', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    await writeFile(workflowPath, workflowYaml, 'utf8')

    const run = await runWorkflow({
      workflowPath,
      input: 'Build a captcha login page',
      projectRoot: dir,
      promptMode: 'agent',
    })

    let status = await getStatus({ projectRoot: dir })
    assert.equal(status.status, 'paused')
    assert.equal(status.current_step, 'analyze-requirement')
    assert.equal(status.next_action.type, 'agent_task')
    assert.equal(status.completed_steps.includes('analyze-requirement'), false)
    assert.deepEqual(status.blocked_steps, ['analyze-requirement'])
    assert.equal(status.stages.requirement.status, 'running')
    assert.equal(await exists(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'requirement.md')), false)
    const pausedState = JSON.parse(await readFile(path.join(dir, '.harness', 'runs', run.runId, 'state.json'), 'utf8'))
    assert.equal(pausedState.stages.requirement.status, 'running')
    assert.equal(pausedState.steps['analyze-requirement'].status, 'blocked')

    await writeFile(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'requirement.md'), '# Requirement\n', 'utf8')
    await submitCurrentStep({ projectRoot: dir, summary: 'Requirement artifact written.' })
    status = await getStatus({ projectRoot: dir })
    assert.equal(status.current_step, 'design-solution')
    assert.equal(status.next_action.type, 'manual_confirm')
    assert.equal(status.completed_steps.includes('analyze-requirement'), true)
  })
}

async function testChangeTargetOutputsAndNeedConfirmAfterSubmit() {
  await withTempDir('harness-change-target', async dir => {
    const workflowYamlWithChangeOutputs = `workflow:
  id: change-target-flow
  name: Change Target Flow
  version: 1.0.0
  stages:
    - id: design
      name: Design
      steps:
        - write-design
    - id: planning
      name: Planning
      steps:
        - write-plan
  steps:
    - id: write-design
      stage: design
      name: Write Design
      need_confirm: true
      command:
        type: prompt
        prompt: |
          Write design.md under the change directory.
      outputs:
        - path: design.md
          target: change
    - id: write-plan
      stage: planning
      name: Write Plan
      command:
        type: prompt
        prompt: |
          Write implementation-plan.md after design confirmation.
      outputs:
        - path: implementation-plan.md
          target: change
`
    const workflowPath = path.join(dir, 'change-target-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYamlWithChangeOutputs, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-change-target-flow' })

    const run = await runWorkflow({ workflowPath, input: 'Create a design', projectRoot: dir, promptMode: 'agent' })
    let status = await getStatus({ projectRoot: dir, runId: run.runId })
    assert.equal(status.next_action.type, 'agent_task')
    assert.equal(status.next_action.change_id, run.runId)
    assert.equal(status.next_action.expected_outputs[0].target, 'change')
    assert.match(status.next_action.expected_outputs[0].display_path, /\.harness\/changes\/R\d{8}-\d{3}\/design\.md/)

    await assert.rejects(
      submitCurrentStep({ projectRoot: dir, runId: run.runId, summary: 'Missing change artifact.' }),
      /\.harness\/changes\/.*\/design\.md/,
    )

    const designPath = path.join(dir, '.harness', 'changes', run.runId, 'design.md')
    await writeFile(designPath, '# Design\n', 'utf8')
    await submitCurrentStep({ projectRoot: dir, runId: run.runId, summary: 'Design artifact written.' })
    status = await getStatus({ projectRoot: dir, runId: run.runId })
    assert.equal(status.current_step, 'write-design')
    assert.equal(status.steps['write-design'].status, 'waiting_confirm')
    assert.equal(status.next_action.type, 'manual_confirm')
    assert.equal(status.next_action.expected_outputs[0].display_path, `.harness/changes/${run.runId}/design.md`)

    const hookResult = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(hookResult.status, 0)
    const hook = JSON.parse(hookResult.stdout)
    assert.equal(hook.decision, 'block')
    assert.match(hook.reason, new RegExp(`\\.harness/changes/${run.runId}/design\\.md`))
    assert.match(hook.reason, /Use AskUserQuestion/)
    assert.match(hook.reason, new RegExp(`Review artifact\\(s\\):\\n\\.harness/changes/${run.runId}/design\\.md`))
    assert.match(hook.reason, /--confirm/)
    assert.doesNotMatch(hook.reason, /next-action\.json/)
    assert.ok(hook.reason.length < 800, 'manual confirm Stop hook reason should stay compact')
    assert.doesNotMatch(hook.reason, /Required behavior:/)

    const repeatedHookResult = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(repeatedHookResult.status, 0)
    assert.equal(repeatedHookResult.stdout, '')

    await resumeRun({ projectRoot: dir, runId: run.runId, confirm: true })
    status = await getStatus({ projectRoot: dir, runId: run.runId })
    assert.equal(status.current_step, 'write-plan')
    assert.equal(status.next_action.type, 'agent_task')
    assert.equal(await exists(designPath), true)
    assert.equal(await exists(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'design.md')), false)
  })
}

async function testGeneratedPreToolUseHookBlocksRunFactsButAllowsChanges() {
  await withTempDir('harness-pre-tool-use', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })

    const hookPath = path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')
    assert.equal(await exists(hookPath), true)

    const blocked = spawnSync(process.execPath, [hookPath], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Write',
        tool_input: { file_path: path.join(dir, '.harness', 'runs', 'R20260625-001', 'state.json') },
      }),
      encoding: 'utf8',
    })
    assert.equal(blocked.status, 0)
    const blockedResult = JSON.parse(blocked.stdout)
    assert.equal(blockedResult.decision, 'block')
    assert.match(blockedResult.reason, /Runtime private fact access is blocked/)

    const readState = spawnSync(process.execPath, [hookPath], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Read',
        tool_input: { file_path: path.join(dir, '.harness', 'runs', 'R20260625-001', 'next-action.json') },
      }),
      encoding: 'utf8',
    })
    assert.equal(readState.status, 0)
    const readStateResult = JSON.parse(readState.stdout)
    assert.equal(readStateResult.decision, 'block')
    assert.match(readStateResult.reason, /Runtime private fact access is blocked/)

    const readLog = spawnSync(process.execPath, [hookPath], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Read',
        tool_input: { file_path: path.join(dir, '.harness', 'runs', 'R20260625-001', 'logs', 'runtime.log') },
      }),
      encoding: 'utf8',
    })
    assert.equal(readLog.status, 0)
    assert.equal(readLog.stdout.trim(), '')

    const allowed = spawnSync(process.execPath, [hookPath], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Write',
        tool_input: { file_path: path.join(dir, '.harness', 'changes', 'R20260625-001', 'design.md') },
      }),
      encoding: 'utf8',
    })
    assert.equal(allowed.status, 0)
    assert.equal(allowed.stdout.trim(), '')
  })
}

async function testGeneratedRunnerHidesFutureStepsByDefault() {
  await withTempDir('harness-runner-safe-output', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    const projectRoot = path.join(dir, 'project')
    const agentStepWorkflow = workflowYaml.replace(
      `      command:
        type: manual
        message: Confirm design before validation.`,
      `      command:
        type: prompt
        prompt: |
          Write the technical design.`,
    )
    await writeFile(workflowPath, agentStepWorkflow, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })

    const runnerPath = path.join(pluginDir, 'runtime', 'harness-runner.js')
    const generatedWorkflowPath = path.join(pluginDir, 'workflows', 'simple-dev-flow.yaml')
    const runResult = spawnSync(process.execPath, [
      runnerPath,
      'run',
      '--workflow',
      generatedWorkflowPath,
      '--project-root',
      projectRoot,
      '--prompt-mode',
      'agent',
      '--input',
      'Build a captcha login page',
    ], { encoding: 'utf8' })
    assert.equal(runResult.status, 0)
    assert.match(runResult.stdout, /Harness run started: R\d{8}-\d{3}/)
    assert.match(runResult.stdout, /Harness Current Step Guidance/)
    assert.match(runResult.stdout, /NEXT ASSISTANT ACTION IS MANDATORY/)
    assert.match(runResult.stdout, /Exploration alone is not completion/)
    assert.match(runResult.stdout, /Run the submit command below in Bash before ending the turn/)
    assert.doesNotMatch(runResult.stdout, /Pending Steps/)
    assert.doesNotMatch(runResult.stdout, /Next Action/)

    const runId = runResult.stdout.match(/R\d{8}-\d{3}/)[0]
    await writeFile(path.join(projectRoot, '.harness', 'runs', runId, 'artifacts', 'requirement.md'), '# Requirement\n', 'utf8')

    const submitResult = spawnSync(process.execPath, [
      runnerPath,
      'submit',
      '--project-root',
      projectRoot,
      '--run',
      runId,
      '--summary',
      'Requirement artifact written.',
    ], { encoding: 'utf8' })
    assert.equal(submitResult.status, 0)
    assert.match(submitResult.stdout, /Harness step submitted/)
    assert.match(submitResult.stdout, /Harness step boundary reached/)
    assert.match(submitResult.stdout, /Stop now/)
    assert.doesNotMatch(submitResult.stdout, /Harness Current Step Guidance/)
    assert.doesNotMatch(submitResult.stdout, /NEXT ASSISTANT ACTION IS MANDATORY/)
    assert.doesNotMatch(submitResult.stdout, /Pending Steps/)
    assert.doesNotMatch(submitResult.stdout, /Next Action/)
    assert.match(submitResult.stdout, /design-solution/)
    assert.doesNotMatch(submitResult.stdout, /implement-code/)

    const turnControl = JSON.parse(await readFile(path.join(projectRoot, '.harness', 'runs', runId, 'turn-control.json'), 'utf8'))
    assert.equal(turnControl.handoff_required, true)
    assert.equal(turnControl.next_action_type, 'agent_task')

    const hookResult = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: projectRoot,
      encoding: 'utf8',
    })
    assert.equal(hookResult.status, 0)
    const hook = JSON.parse(hookResult.stdout)
    assert.equal(hook.decision, 'block')
    assert.match(hook.reason, /Harness next step required/)
    assert.match(hook.reason, /design-solution/)
    assert.match(hook.reason, /Submit command:/)
    assert.ok(hook.reason.length < 900, 'agent step Stop hook reason should stay compact')

    const repeatedHook = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: projectRoot,
      encoding: 'utf8',
    })
    assert.equal(repeatedHook.status, 0)
    assert.equal(repeatedHook.stdout, '')

    const statusResult = spawnSync(process.execPath, [
      runnerPath,
      'status',
      '--project-root',
      projectRoot,
      '--run',
      runId,
    ], { encoding: 'utf8' })
    assert.equal(statusResult.status, 0)
    assert.doesNotMatch(statusResult.stdout, /Pending Steps/)
    assert.doesNotMatch(statusResult.stdout, /Next Action/)

    const verboseStatus = spawnSync(process.execPath, [
      runnerPath,
      'status',
      '--project-root',
      projectRoot,
      '--run',
      runId,
      '--verbose',
    ], { encoding: 'utf8' })
    assert.equal(verboseStatus.status, 0)
    assert.match(verboseStatus.stdout, /Pending Steps/)
    assert.match(verboseStatus.stdout, /Next Action/)
  })
}

async function testGeneratedRunnerDoesNotPromiseStopHookAfterFinalSubmit() {
  await withTempDir('harness-runner-final-output', async dir => {
    const workflowPath = path.join(dir, 'one-step-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    const projectRoot = path.join(dir, 'project')
    const oneStepWorkflow = `workflow:
  id: one-step-flow
  name: One Step Flow
  version: 1.0.0
  stages:
    - id: finish
      name: Finish
      steps:
        - write-final
  steps:
    - id: write-final
      stage: finish
      name: Write Final
      command:
        type: prompt
        prompt: |
          Write the final note.
      outputs:
        - final.md
`
    await writeFile(workflowPath, oneStepWorkflow, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-one-step-flow' })

    const runnerPath = path.join(pluginDir, 'runtime', 'harness-runner.js')
    const generatedWorkflowPath = path.join(pluginDir, 'workflows', 'one-step-flow.yaml')
    const runResult = spawnSync(process.execPath, [
      runnerPath,
      'run',
      '--workflow',
      generatedWorkflowPath,
      '--project-root',
      projectRoot,
      '--prompt-mode',
      'agent',
      '--input',
      'Write final',
    ], { encoding: 'utf8' })
    assert.equal(runResult.status, 0)
    const runId = runResult.stdout.match(/R\d{8}-\d{3}/)[0]
    await writeFile(path.join(projectRoot, '.harness', 'runs', runId, 'artifacts', 'final.md'), '# Final\n', 'utf8')

    const submitResult = spawnSync(process.execPath, [
      runnerPath,
      'submit',
      '--project-root',
      projectRoot,
      '--run',
      runId,
      '--summary',
      'Final artifact written.',
    ], { encoding: 'utf8' })
    assert.equal(submitResult.status, 0)
    assert.match(submitResult.stdout, /Harness workflow completed/)
    assert.match(submitResult.stdout, /No further Stop hook handoff is required/)
    assert.doesNotMatch(submitResult.stdout, /inject the next actionable step/)
  })
}

async function testSubmitRequiresExpectedArtifactsAndRuntimeKeepsGuidance() {
  await withTempDir('harness-submit-missing-artifact', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })
    const run = await runWorkflow({
      workflowPath,
      input: 'Build a captcha login page',
      projectRoot: dir,
      promptMode: 'agent',
    })

    await assert.rejects(
      submitCurrentStep({ projectRoot: dir, summary: 'Trying without artifact.' }),
      /Missing expected artifact\(s\): .*artifacts\/requirement\.md/,
    )

    const state = JSON.parse(await readFile(path.join(dir, '.harness', 'runs', run.runId, 'state.json'), 'utf8'))
    assert.equal(state.status, 'paused')
    assert.equal(state.current_step, 'analyze-requirement')
    assert.equal(state.steps['analyze-requirement'].status, 'blocked')

    const result = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0)
    assert.equal(result.stdout, '')
  })
}

async function testGeneratedRuntimeOutputDrivesAgentPrompt() {
  await withTempDir('harness-runtime-guidance', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    const projectRoot = path.join(dir, 'project')
    const agentStepWorkflow = workflowYaml.replace(
      `      command:
        type: manual
        message: Confirm design before validation.`,
      `      command:
        type: prompt
        prompt: |
          Write the technical design.`,
    )
    await writeFile(workflowPath, agentStepWorkflow, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })
    const runnerPath = path.join(pluginDir, 'runtime', 'harness-runner.js')
    const generatedWorkflowPath = path.join(pluginDir, 'workflows', 'simple-dev-flow.yaml')
    const runResult = spawnSync(process.execPath, [
      runnerPath,
      'run',
      '--workflow',
      generatedWorkflowPath,
      '--project-root',
      projectRoot,
      '--prompt-mode',
      'agent',
      '--input',
      'Build a captcha login page',
    ], { encoding: 'utf8' })
    assert.equal(runResult.status, 0)
    assert.match(runResult.stdout, /Harness Current Step Guidance/)
    assert.match(runResult.stdout, /NEXT ASSISTANT ACTION IS MANDATORY/)
    assert.match(runResult.stdout, /Exploration alone is not completion/)
    assert.match(runResult.stdout, /Submit command:/)
    assert.match(runResult.stdout, /Write artifact\(s\): .*requirement\.md/)
    assert.match(runResult.stdout, /submit --project-root \. --run R\d{8}-\d{3}/)
    assert.doesNotMatch(runResult.stdout, /Stop hook/)

    const result = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: projectRoot,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0)
    assert.equal(result.stdout, '')

    const repeated = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: projectRoot,
      encoding: 'utf8',
    })
    assert.equal(repeated.status, 0)
    assert.equal(repeated.stdout, '')
  })
}

async function testGeneratedStopHookReportsRuntimeFailure() {
  await withTempDir('harness-stop-hook-failure', async dir => {
    const workflowPath = path.join(dir, 'failure-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    const projectRoot = path.join(dir, 'project')
    const failingWorkflow = workflowYaml.replace('node -e "console.log(\'validation ok\')"', 'node -e "process.exit(7)"')
    await writeFile(workflowPath, failingWorkflow, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-failure-flow' })
    const run = await runWorkflow({ workflowPath, input: 'Build a captcha login page', projectRoot, promptMode: 'agent' })
    await writeFile(path.join(projectRoot, '.harness', 'runs', run.runId, 'artifacts', 'requirement.md'), '# Requirement\n', 'utf8')
    await submitCurrentStep({ projectRoot, summary: 'Requirement artifact written.' })
    await resumeRun({ projectRoot, confirm: true })

    const result = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: projectRoot,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0)
    const hook = JSON.parse(result.stdout)
    assert.equal(hook.decision, 'block')
    assert.match(hook.reason, /runtime failure/)
    assert.match(hook.reason, /harness-status|resume|cancel/)
    assert.match(hook.reason, /runtime\.log/)
    assert.ok(hook.reason.length < 900, 'failure Stop hook reason should stay compact')
    assert.match(hook.systemMessage, /Harness runtime failed/)
  })
}

const tests = [
  testWorkflowValidationPasses,
  testWorkflowValidationFails,
  testPluginBuilderCreatesCodeAgentPlugin,
  testBuiltinStandardWorkflowBuildsPlugin,
  testDashboardWorkflowConfigSerializesAndBuildsZip,
  testDashboardStandardWorkflowTemplateBuildsPlugin,
  testHarnessVisualizerServesRunState,
  testAutoValidateSelectsMavenForPomProjects,
  testRuntimeRunStatusAndControls,
  testAgentDrivenPromptStepsPauseForRealAgentWork,
  testChangeTargetOutputsAndNeedConfirmAfterSubmit,
  testGeneratedPreToolUseHookBlocksRunFactsButAllowsChanges,
  testGeneratedRunnerHidesFutureStepsByDefault,
  testGeneratedRunnerDoesNotPromiseStopHookAfterFinalSubmit,
  testSubmitRequiresExpectedArtifactsAndRuntimeKeepsGuidance,
  testGeneratedRuntimeOutputDrivesAgentPrompt,
  testGeneratedStopHookReportsRuntimeFailure,
]

for (const test of tests) {
  await test()
  console.log(`ok - ${test.name}`)
}
