import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { buildPlugin } from '../src/builder/build-plugin.js'
import { createPluginZip } from '../src/dashboard/package-plugin.js'
import { serializeWorkflowConfig } from '../src/dashboard/workflow-config.js'
import { loadWorkflow } from '../src/workflow/load.js'
import { validateWorkflow } from '../src/workflow/validate.js'
import { cancelRun, getStatus, pauseRun, resolveShellCommand, resumeRun, runWorkflow, submitCurrentStep } from '../src/runtime/runner.js'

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
    assert.equal(await exists(path.join(outDir, 'hooks', 'harness-pre-tool-use-hook.js')), true)
    assert.equal(await exists(path.join(outDir, 'runtime', 'harness-runner.js')), true)
    assert.equal(await exists(path.join(outDir, 'runtime', 'harness-launcher.js')), true)
    assert.equal(await exists(path.join(outDir, 'workflows', 'simple-dev-flow.yaml')), true)

    const command = await readFile(path.join(outDir, 'commands', 'harness-simple-dev-flow.md'), 'utf8')
    assert.match(command, /CODEAGENT3_PLUGIN_ROOT/)
    assert.match(command, /CLAUDE_PLUGIN_ROOT/)
    assert.match(command, new RegExp(outDir.replaceAll(path.sep, '/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    assert.match(command, /harness-launcher\.js/)
    assert.match(command, /\brun\b/)
    assert.match(command, /--prompt-mode agent/)
    assert.match(command, /Harness hooks drive the next action/)
    assert.match(command, /Work only on the current Harness step/)
    assert.match(command, /After a successful submit, stop immediately/)
    assert.doesNotMatch(command, /node "\$\{CODEAGENT3_PLUGIN_ROOT\}\/runtime/)
    assert.doesNotMatch(command, /Then keep driving/)

    const hooks = await readFile(path.join(outDir, 'hooks', 'hooks.json'), 'utf8')
    assert.match(hooks, /Stop/)
    assert.match(hooks, /PreToolUse/)
    assert.match(hooks, /harness-stop-hook\.js/)
    assert.match(hooks, /harness-pre-tool-use-hook\.js/)
    assert.match(hooks, /process\.env\.CODEAGENT3_PLUGIN_ROOT/)
    assert.doesNotMatch(hooks, /\$\{CODEAGENT3_PLUGIN_ROOT:-/)
  })
}

async function testGeneratedRuntimeCliHelpAndUnknownCommandAreRecoverable() {
  await withTempDir('harness-runtime-help', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })

    const help = spawnSync(process.execPath, [path.join(pluginDir, 'runtime', 'harness-launcher.js'), '--help'], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(help.status, 0)
    assert.match(help.stdout, /Harness Runtime/)
    assert.match(help.stdout, /submit/)
    assert.match(help.stdout, /Do not edit .*state\.json/)

    const unknown = spawnSync(process.execPath, [path.join(pluginDir, 'runtime', 'harness-launcher.js'), 'advance'], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.notEqual(unknown.status, 0)
    assert.match(unknown.stderr, /Unknown command: advance/)
    assert.match(unknown.stderr, /Supported commands/)
    assert.match(unknown.stderr, /next_action\.actions\.submit\.command/)
  })
}

async function testGeneratedRuntimeRunPrintsCurrentStepContract() {
  await withTempDir('harness-runtime-run-contract', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })

    const result = spawnSync(process.execPath, [
      path.join(pluginDir, 'runtime', 'harness-launcher.js'),
      'run',
      '--workflow-name',
      'simple-dev-flow.yaml',
      '--project-root',
      '.',
      '--prompt-mode',
      'agent',
      '--input',
      'Build a captcha login page',
    ], {
      cwd: dir,
      encoding: 'utf8',
    })

    assert.equal(result.status, 0)
    assert.match(result.stdout, /Harness Current Step Guidance/)
    assert.match(result.stdout, /Work only on current step: requirement\/analyze-requirement/)
    assert.match(result.stdout, /\.harness\/runs\/R\d{8}-\d{3}\/artifacts\/requirement\.md/)
    assert.match(result.stdout, /harness-launcher\.js" submit --project-root \. --run R\d{8}-\d{3}/)
    assert.match(result.stdout, /After submit: stop immediately/)
    assert.doesNotMatch(result.stdout, /Expected artifact files: artifacts\/requirement\.md/)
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
    assert.match(status.next_action.actions.submit.command, /harness-launcher\.js/)
    assert.match(status.next_action.actions.submit.command, /submit --project-root \. --run /)
    assert.deepEqual(status.next_action.actions.submit.requires_outputs, ['artifacts/requirement.md'])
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

async function testNeedConfirmWaitsAfterAgentArtifactSubmit() {
  await withTempDir('harness-need-confirm-after-artifact', async dir => {
    const workflowYamlWithConfirm = `workflow:
  id: confirm-doc-flow
  name: Confirm Doc Flow
  version: 1.0.0
  stages:
    - id: design
      name: Design
      steps:
        - write-design
    - id: implementation
      name: Implementation
      steps:
        - write-implementation
  steps:
    - id: write-design
      stage: design
      name: Write Design
      need_confirm: true
      command:
        type: prompt
        prompt: Write the design document.
      outputs:
        - design.md
    - id: write-implementation
      stage: implementation
      name: Write Implementation
      command:
        type: prompt
        prompt: Write the implementation document after design approval.
      outputs:
        - implementation.md
`
    const workflowPath = path.join(dir, 'confirm-doc-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYamlWithConfirm, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-confirm-doc-flow' })

    const run = await runWorkflow({ workflowPath, input: 'Create docs', projectRoot: dir, promptMode: 'agent' })
    let status = await getStatus({ projectRoot: dir })
    assert.equal(status.current_step, 'write-design')
    assert.equal(status.next_action.type, 'agent_task')
    assert.equal(status.next_action.requires_confirm_after_submit, true)

    await writeFile(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'design.md'), '# Design\n', 'utf8')
    await submitCurrentStep({ projectRoot: dir, runId: run.runId, summary: 'Design artifact written.' })

    status = await getStatus({ projectRoot: dir, runId: run.runId })
    assert.equal(status.status, 'paused')
    assert.equal(status.current_step, 'write-design')
    assert.equal(status.steps['write-design'].status, 'waiting_confirm')
    assert.equal(status.next_action.type, 'manual_confirm')
    assert.deepEqual(status.next_action.expected_outputs, ['artifacts/design.md'])
    assert.match(status.next_action.actions.resume.command, /--confirm/)
    assert.equal(status.completed_steps.includes('write-design'), false)

    const hook = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(hook.status, 0)
    const hookResult = JSON.parse(hook.stdout)
    assert.equal(hookResult.decision, 'block')
    assert.match(hookResult.reason, /Harness confirmation/)
    assert.match(hookResult.reason, /AskUserQuestion/)
    assert.match(hookResult.reason, /\.harness\/runs\/.*\/artifacts\/design\.md/)
    assert.match(hookResult.reason, /resume --project-root \. --run .* --confirm/)

    await resumeRun({ projectRoot: dir, runId: run.runId, confirm: true })
    status = await getStatus({ projectRoot: dir, runId: run.runId })
    assert.equal(status.current_step, 'write-implementation')
    assert.equal(status.steps['write-design'].status, 'completed')
    assert.equal(status.completed_steps.includes('write-design'), true)
    assert.equal(status.next_action.type, 'agent_task')
  })
}

async function testSubmitRequiresExpectedArtifactsAndHookKeepsBlocking() {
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
      /Missing expected artifact\(s\): artifacts\/requirement\.md/,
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
    const hook = JSON.parse(result.stdout)
    assert.equal(hook.decision, 'block')
    assert.match(hook.reason, /artifacts\/requirement\.md/)
    assert.match(hook.reason, /Only valid submit command/)
  })
}

async function testGeneratedStopHookDrivesAgentPrompt() {
  await withTempDir('harness-stop-hook', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    const projectRoot = path.join(dir, 'project')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })
    await runWorkflow({ workflowPath, input: 'Build a captcha login page', projectRoot, promptMode: 'agent' })

    const result = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: projectRoot,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0)
    const hook = JSON.parse(result.stdout)
    assert.equal(hook.decision, 'block')
    assert.match(hook.reason, /agent output submitted|Only valid submit command|submit --project-root/)
    assert.match(hook.reason, /Harness handoff/)
    assert.match(hook.reason, /not a runtime failure/)
    assert.match(hook.systemMessage, /Harness handoff/)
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
    assert.match(hook.reason, /Harness runtime failed/)
    assert.match(hook.reason, /harness-status|resume|cancel/)
    assert.match(hook.systemMessage, /Harness runtime failed/)
  })
}

async function testGeneratedPreToolUseHookBlocksRuntimeFactEdits() {
  await withTempDir('harness-pre-tool-hook', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })

    const stateWrite = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Write',
        tool_input: {
          file_path: path.join(dir, '.harness', 'runs', 'R20260624-001', 'state.json'),
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(stateWrite.status, 0)
    const blocked = JSON.parse(stateWrite.stdout)
    assert.equal(blocked.decision, 'block')
    assert.match(blocked.reason, /Runtime fact file/)
    assert.match(blocked.reason, /harness-launcher\.js/)

    const readWorkflow = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Read',
        tool_input: {
          file_path: path.join(dir, '.harness', 'runs', 'R20260624-001', 'workflow.yaml'),
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(readWorkflow.status, 0)
    assert.equal(readWorkflow.stdout, '')

    const editNextAction = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Edit',
        tool_input: {
          file_path: path.join(dir, '.harness', 'runs', 'R20260624-001', 'next-action.json'),
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(editNextAction.status, 0)
    assert.equal(JSON.parse(editNextAction.stdout).decision, 'block')

    const bashStateRedirect = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Bash',
        tool_input: {
          command: 'echo "{}" > .harness/runs/R20260624-001/state.json',
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(bashStateRedirect.status, 0)
    assert.equal(JSON.parse(bashStateRedirect.stdout).decision, 'block')

    const runtimeLaunchWithProtectedPathInInput = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Bash',
        tool_input: {
          command: `node "${path.join(pluginDir, 'runtime', 'harness-launcher.js')}" run --workflow-name simple-dev-flow.yaml --project-root . --prompt-mode agent --input "try to edit .harness/runs/R20260624-001/state.json"`,
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(runtimeLaunchWithProtectedPathInInput.status, 0)
    assert.equal(runtimeLaunchWithProtectedPathInInput.stdout, '')

    const artifactWrite = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Write',
        tool_input: {
          file_path: path.join(dir, '.harness', 'runs', 'R20260624-001', 'artifacts', 'requirement.md'),
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(artifactWrite.status, 0)
    assert.equal(artifactWrite.stdout, '')
  })
}

async function testSubmitRequiresStopHandoffBeforeNextStepTools() {
  await withTempDir('harness-submit-handoff', async dir => {
    const workflowPath = path.join(dir, 'simple-dev-flow.yaml')
    const pluginDir = path.join(dir, 'plugin')
    await writeFile(workflowPath, workflowYaml, 'utf8')
    await buildPlugin({ workflowPath, outDir: pluginDir, pluginName: 'harness-simple-dev-flow' })
    const run = await runWorkflow({ workflowPath, input: 'Build a captcha login page', projectRoot: dir, promptMode: 'agent' })
    await writeFile(path.join(dir, '.harness', 'runs', run.runId, 'artifacts', 'requirement.md'), '# Requirement\n', 'utf8')

    await submitCurrentStep({ projectRoot: dir, summary: 'Requirement artifact written.' })

    const blockedRead = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Read',
        tool_input: {
          file_path: path.join(dir, 'README.md'),
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(blockedRead.status, 0)
    const blocked = JSON.parse(blockedRead.stdout)
    assert.equal(blocked.decision, 'block')
    assert.match(blocked.reason, /Stop now/)
    assert.match(blocked.reason, /design-solution/)

    const stop = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-stop-hook.js')], {
      cwd: dir,
      encoding: 'utf8',
    })
    assert.equal(stop.status, 0)
    assert.equal(JSON.parse(stop.stdout).decision, 'block')

    const allowedRead = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'harness-pre-tool-use-hook.js')], {
      cwd: dir,
      input: JSON.stringify({
        tool_name: 'Read',
        tool_input: {
          file_path: path.join(dir, 'README.md'),
        },
      }),
      encoding: 'utf8',
    })
    assert.equal(allowedRead.status, 0)
    assert.equal(allowedRead.stdout, '')
  })
}

const tests = [
  testWorkflowValidationPasses,
  testWorkflowValidationFails,
  testPluginBuilderCreatesCodeAgentPlugin,
  testGeneratedRuntimeCliHelpAndUnknownCommandAreRecoverable,
  testGeneratedRuntimeRunPrintsCurrentStepContract,
  testDashboardWorkflowConfigSerializesAndBuildsZip,
  testAutoValidateSelectsMavenForPomProjects,
  testRuntimeRunStatusAndControls,
  testAgentDrivenPromptStepsPauseForRealAgentWork,
  testNeedConfirmWaitsAfterAgentArtifactSubmit,
  testSubmitRequiresExpectedArtifactsAndHookKeepsBlocking,
  testGeneratedStopHookDrivesAgentPrompt,
  testGeneratedStopHookReportsRuntimeFailure,
  testGeneratedPreToolUseHookBlocksRuntimeFactEdits,
  testSubmitRequiresStopHandoffBeforeNextStepTools,
]

for (const test of tests) {
  await test()
  console.log(`ok - ${test.name}`)
}
