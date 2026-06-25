import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

const BUILTIN_WORKFLOWS = {
  'harness-dev-std': `workflow:
  id: harness-dev-std
  name: Harness Standard Development Flow
  version: 1.0.0
  description: Explicit standard development workflow based on Superpowers methodology.
  artifact_defaults:
    target: change
  stages:
    - id: discovery
      name: Requirement Discovery
      steps:
        - clarify-requirement-and-options
    - id: design
      name: Design
      steps:
        - write-design-doc
    - id: planning
      name: Planning
      steps:
        - write-implementation-plan
    - id: review
      name: Review
      steps:
        - review-tasks
    - id: validation
      name: Validation
      steps:
        - run-validation
    - id: delivery
      name: Delivery Handoff
      steps:
        - prepare-handoff
  steps:
    - id: clarify-requirement-and-options
      stage: discovery
      name: Clarify Requirement And Options
      command:
        type: prompt
        prompt: |
          Inspect the target project, existing files, and the user's request before editing.
          Use the bundled skill guide harness-dev-std-brainstorming if available.
          Ask one focused clarifying question at a time when required.
          Prefer AskUserQuestion when that tool is available; otherwise ask in chat.
          Do not write the final requirement artifact until the goal, scope, constraints, and acceptance criteria are clear.
          Write a concise requirement document with goals, non-goals, risks, and acceptance criteria.
      outputs:
        - path: requirement.md
          target: change
    - id: write-design-doc
      stage: design
      name: Write Design Document
      need_confirm: true
      command:
        type: prompt
        prompt: |
          Use the bundled skill guide harness-dev-std-brainstorming if available.
          Read .harness/changes/<change-id>/requirement.md and the relevant project files.
          Produce the selected design, alternatives considered, tradeoffs, implementation boundaries, validation strategy, and acceptance criteria.
          Write the design document for user review.
      outputs:
        - path: design.md
          target: change
    - id: write-implementation-plan
      stage: planning
      name: Write Implementation Plan
      need_confirm: true
      command:
        type: prompt
        prompt: |
          Use the bundled skill guide harness-dev-std-writing-plans if available.
          Read requirement.md and design.md from the Harness change directory.
          Produce an executable implementation plan with tasks, files, interfaces, tests, commands, expected results, and review gates.
          Include how TDD evidence will be produced for behavior changes.
      outputs:
        - path: implementation-plan.md
          target: change
    - id: review-tasks
      stage: review
      name: Review Tasks
      command:
        type: prompt
        prompt: |
          Use the bundled skill guides harness-dev-std-code-review and harness-dev-std-tdd if available.
          Review the implementation plan and current project state.
          Check TDD coverage, missing tests, implementation risks, and blockers.
          Record Critical or Important issues clearly and do not approve validation if blockers remain.
      outputs:
        - path: review-report.md
          target: change
    - id: run-validation
      stage: validation
      name: Run Validation
      command:
        type: shell
        command: harness:auto-validate
      outputs:
        - path: validation-report.md
          target: change
    - id: prepare-handoff
      stage: delivery
      name: Prepare Handoff
      command:
        type: prompt
        prompt: |
          Use the bundled skill guide harness-dev-std-finish if available.
          Summarize final status, validation evidence, branch state, risks, and suggested handoff action.
          Do not merge, push, discard, or perform destructive git operations without explicit user instruction.
      outputs:
        - path: handoff.md
          target: change
`,
}

export function listBuiltinWorkflows() {
  return Object.keys(BUILTIN_WORKFLOWS)
}

export function getBuiltinWorkflow(id) {
  const workflow = BUILTIN_WORKFLOWS[id]
  if (!workflow) {
    throw new Error(`Unknown builtin workflow: ${id}. Available: ${listBuiltinWorkflows().join(', ')}`)
  }
  return workflow
}

export async function writeBuiltinWorkflow(id, targetPath) {
  const resolved = path.resolve(targetPath)
  await mkdir(path.dirname(resolved), { recursive: true })
  await writeFile(resolved, getBuiltinWorkflow(id), 'utf8')
  return resolved
}
