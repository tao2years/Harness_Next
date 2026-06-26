import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadWorkflow } from '../workflow/load.js'
import { assertValidWorkflow } from '../workflow/validate.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..', '..')

function commandFrontmatter({ name, description, argumentHint = '' }) {
  const hint = argumentHint ? `argument-hint: "${argumentHint}"\n` : ''
  return `---\nname: ${name}\ndescription: ${description}\n${hint}---\n\n`
}

function portablePath(filePath) {
  return filePath.split(path.sep).join('/')
}

function pluginRootExpression(fallbackRoot) {
  return `\${CODEAGENT3_PLUGIN_ROOT:-\${CLAUDE_PLUGIN_ROOT:-${portablePath(fallbackRoot)}}}`
}

function jsSingleQuoted(value) {
  return `'${portablePath(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

function nodeHookBridgeCommand({ fallbackRoot, relativeScript }) {
  const parts = relativeScript.split('/').map(part => jsSingleQuoted(part)).join(',')
  const code = [
    "const path=require('node:path'),cp=require('node:child_process')",
    `const root=process.env.CODEAGENT3_PLUGIN_ROOT||process.env.CLAUDE_PLUGIN_ROOT||${jsSingleQuoted(fallbackRoot)}`,
    `const r=cp.spawnSync(process.execPath,[path.join(root,${parts})],{stdio:'inherit'})`,
    'process.exit(r.status??1)',
  ].join(';')
  return `node -e "${code.replace(/"/g, '\\"')}"`
}

function launcherCommand({ fallbackRoot, action, workflowFile = '', includeInput = false, confirm = false }) {
  const args = [action]
  if (workflowFile) args.push('--workflow-name', workflowFile)
  args.push('--project-root', '.')
  if (action === 'run') args.push('--prompt-mode', 'agent')
  if (includeInput) args.push('--input', '"$ARGUMENTS"')
  if (confirm) args.push('--confirm')
  return `node "${pluginRootExpression(fallbackRoot)}/runtime/harness-launcher.js" ${args.join(' ')}`
}

function mainCommand({ commandName, workflowFile, fallbackRoot }) {
  return `${commandFrontmatter({
    name: commandName,
    description: 'Start the generated Harness workflow runtime. First action must run the launcher command.',
    argumentHint: '[request]',
  })}You are executing a Harness slash command. This command is not a skill guide.

MANDATORY FIRST ACTION:
Call the Bash tool with exactly this command before doing anything else:

\`\`\`sh
${launcherCommand({ fallbackRoot, action: 'run', workflowFile, includeInput: true })}
\`\`\`

Until that Bash tool result returns:
- Do not call Skill.
- Do not call Read, Glob, Grep, Edit, Write, or Task.
- Do not inspect the target project.
- Do not infer or perform any workflow step yourself.

After that Bash tool returns, keep driving the active Harness step in the same assistant turn:
- Read the Harness Current Step Guidance from the Bash output.
- Immediately use the relevant Skill/Read/Glob/Edit/Write tools needed for that current step.
- Write only the requested artifact(s), then run the printed submit command.
- The step is not complete until the printed submit command succeeds.
- Do not stop after only starting the runtime.
- After submit succeeds, stop immediately if the output says a Harness step boundary was reached.
- Do not start the next Harness step until the Stop hook injects it.
`
}

function controlCommand({ name, action, description, fallbackRoot }) {
  return `${commandFrontmatter({ name, description })}Run:

\`\`\`bash
${launcherCommand({ fallbackRoot, action, confirm: action === 'resume' })}
\`\`\`
`
}

function pluginManifest({ pluginName, workflow }) {
  return {
    name: pluginName,
    version: '0.1.0',
    description: `Generated Harness workflow plugin for ${workflow.name || workflow.id}.`,
    author: { name: 'Harness MVP' },
    license: 'MIT',
    keywords: ['harness', 'workflow', 'codeagentcli'],
    commands: ['./commands/'],
    skills: ['./skills/'],
  }
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

async function copyRuntime(outDir) {
  const runtimeDir = path.join(outDir, 'runtime')
  await mkdir(path.join(runtimeDir, 'lib'), { recursive: true })
  await cp(path.join(repoRoot, 'src', 'runtime'), path.join(runtimeDir, 'lib', 'runtime'), { recursive: true })
  await cp(path.join(repoRoot, 'src', 'workflow'), path.join(runtimeDir, 'lib', 'workflow'), { recursive: true })
  await cp(path.join(repoRoot, 'src', 'plugin-runtime', 'harness-runner.js'), path.join(runtimeDir, 'harness-runner.js'))
  await cp(path.join(repoRoot, 'src', 'plugin-runtime', 'harness-launcher.js'), path.join(runtimeDir, 'harness-launcher.js'))
  await cp(path.join(repoRoot, 'src', 'plugin-runtime', 'harness-status.js'), path.join(runtimeDir, 'harness-status.js'))
  await cp(path.join(repoRoot, 'src', 'plugin-runtime', 'harness-common.js'), path.join(runtimeDir, 'harness-common.js'))
  await cp(path.join(repoRoot, 'src', 'plugin-runtime', 'harness-visualizer.js'), path.join(runtimeDir, 'harness-visualizer.js'))
}

async function copyHooks(outDir) {
  const hooksDir = path.join(outDir, 'hooks')
  await mkdir(hooksDir, { recursive: true })
  await cp(path.join(repoRoot, 'src', 'plugin-hooks', 'harness-stop-hook.js'), path.join(hooksDir, 'harness-stop-hook.js'))
  await cp(path.join(repoRoot, 'src', 'plugin-hooks', 'harness-pre-tool-use-hook.js'), path.join(hooksDir, 'harness-pre-tool-use-hook.js'))
  const stopCommand = nodeHookBridgeCommand({ fallbackRoot: outDir, relativeScript: 'hooks/harness-stop-hook.js' })
  const preToolUseCommand = nodeHookBridgeCommand({ fallbackRoot: outDir, relativeScript: 'hooks/harness-pre-tool-use-hook.js' })
  await writeJson(path.join(hooksDir, 'hooks.json'), {
    description: 'Harness MVP hooks - Stop hook gates confirmation/failure and PreToolUse protects runtime facts.',
    hooks: {
      PreToolUse: [
        {
          hooks: [
            {
              type: 'command',
              command: preToolUseCommand,
              timeout: 30,
            },
          ],
        },
      ],
      Stop: [
        {
          hooks: [
            {
              type: 'command',
              command: stopCommand,
              timeout: 30,
            },
          ],
        },
      ],
    },
  })
}

async function copyStandardSkills(outDir, workflow) {
  const sourceDir = path.join(repoRoot, 'src', 'workflow', 'standard-skills', workflow.id)
  let entries = []
  try {
    entries = await readdir(sourceDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    await cp(path.join(sourceDir, entry.name), path.join(outDir, 'skills', entry.name), {
      recursive: true,
      force: true,
    })
  }
}

export async function buildPlugin({ workflowPath, outDir, pluginName }) {
  const document = assertValidWorkflow(await loadWorkflow(workflowPath))
  const workflow = document.workflow
  const name = pluginName || (workflow.id.startsWith('harness-') ? workflow.id : `harness-${workflow.id}`)
  const resolvedOut = path.resolve(outDir)
  const workflowFile = `${workflow.id}.yaml`

  await mkdir(resolvedOut, { recursive: true })
  await Promise.all([
    mkdir(path.join(resolvedOut, 'commands'), { recursive: true }),
    mkdir(path.join(resolvedOut, 'workflows'), { recursive: true }),
    mkdir(path.join(resolvedOut, 'skills'), { recursive: true }),
    mkdir(path.join(resolvedOut, 'hooks'), { recursive: true }),
  ])

  const manifest = pluginManifest({ pluginName: name, workflow })
  await writeJson(path.join(resolvedOut, 'plugin.json'), manifest)
  await writeJson(path.join(resolvedOut, '.claude-plugin', 'plugin.json'), manifest)
  await writeJson(path.join(resolvedOut, 'package.json'), {
    name,
    version: '0.1.0',
    type: 'module',
    private: true,
  })

  await writeFile(path.join(resolvedOut, 'commands', `${name}.md`), mainCommand({ commandName: name, workflowFile, fallbackRoot: resolvedOut }), 'utf8')
  await writeFile(path.join(resolvedOut, 'commands', 'harness-status.md'), controlCommand({
    name: 'harness-status',
    action: 'status',
    description: 'Show Harness run status.',
    fallbackRoot: resolvedOut,
  }), 'utf8')
  await writeFile(path.join(resolvedOut, 'commands', 'harness-pause.md'), controlCommand({
    name: 'harness-pause',
    action: 'pause',
    description: 'Pause the active Harness run.',
    fallbackRoot: resolvedOut,
  }), 'utf8')
  await writeFile(path.join(resolvedOut, 'commands', 'harness-resume.md'), controlCommand({
    name: 'harness-resume',
    action: 'resume',
    description: 'Resume the active Harness run.',
    fallbackRoot: resolvedOut,
  }), 'utf8')
  await writeFile(path.join(resolvedOut, 'commands', 'harness-cancel.md'), controlCommand({
    name: 'harness-cancel',
    action: 'cancel',
    description: 'Cancel the active Harness run.',
    fallbackRoot: resolvedOut,
  }), 'utf8')

  await writeFile(path.join(resolvedOut, 'workflows', workflowFile), await readFile(path.resolve(workflowPath), 'utf8'), 'utf8')
  await copyStandardSkills(resolvedOut, workflow)
  await copyRuntime(resolvedOut)
  await copyHooks(resolvedOut)
  await writeFile(path.join(resolvedOut, 'README.md'), `# ${name}

Generated Harness MVP plugin for \`${workflow.id}\`.

## Usage

\`\`\`text
/${name} "Describe the requested change"
/harness-status
/harness-pause
/harness-resume
/harness-cancel
\`\`\`

For local development with CodeAgentCLI:

\`\`\`bash
codeagentcli --plugin-dir <path-to-this-plugin>
\`\`\`

## Runtime Model

This plugin is runtime-guided with hook guardrails:

1. The slash command starts Harness Runtime with \`--prompt-mode agent\`.
2. Runtime writes \`.harness/runs/<run-id>/next-action.json\` and prints the current step guidance.
3. The Agent writes the expected artifact(s), then runs \`runtime submit\`.
4. Runtime advances to the next action and marks a step handoff boundary.
5. The Agent stops after submit; the Stop hook injects the next actionable step on the next turn.
6. Stop hook also blocks states that must stop, such as manual confirmation or runtime failure.

The runtime writes project state to \`.harness/runs\`. Do not hand-edit \`.harness\` state files.
`, 'utf8')

  return { pluginName: name, outDir: resolvedOut }
}
