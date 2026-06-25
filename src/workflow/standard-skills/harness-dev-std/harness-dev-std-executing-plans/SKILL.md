---
name: harness-dev-std-executing-plans
description: "Use in /harness-dev-std coding stage when subagents are unavailable and implementation-plan.md must be executed inline."
---

# Executing Plans

## Harness Adaptation

This is the Harness standard-flow adaptation of Superpowers executing-plans. Use it as the fallback coding execution method when subagents are unavailable.

- Read `.harness/changes/<change-id>/implementation-plan.md`.
- Execute real source and test changes in the project tree; do not stop at plan review or documentation.
- Use `harness-dev-std-tdd` for task implementation discipline.
- Keep Runtime facts under `.harness/runs/**` read-only.
- Write coding evidence and remaining risks to `.harness/changes/<change-id>/implementation-summary.md`.
- Do not perform merge/push/discard/worktree cleanup from this step. Harness review, validation, and handoff steps handle the later gates.


## Overview

Load plan, review critically, execute all tasks, report when complete.

**Announce at start:** "I'm using the executing-plans skill to implement this plan."

**Note:** Tell your human partner that Superpowers works much better with access to subagents. The quality of its work will be significantly higher if run on a platform with subagent support (Claude Code, Codex CLI, Codex App, Copilot CLI, and Gemini CLI all qualify; see the per-platform tool refs in `../using-superpowers/references/`). If subagents are available, use harness-dev-std-subagent-driven-development instead of this skill.

## The Process

### Step 1: Load and Review Plan
1. Read plan file
2. Review critically - identify any questions or concerns about the plan
3. If concerns: Raise them with your human partner before starting
4. If no concerns: Create todos for the plan items and proceed

### Step 2: Execute Tasks

For each task:
1. Mark as in_progress
2. Follow each step exactly (plan has bite-sized steps)
3. Run verifications as specified
4. Mark as completed

### Step 3: Complete Development

After all tasks complete and verified:
- Write `.harness/changes/<change-id>/implementation-summary.md` with changed files, tests run, TDD evidence, and risks.
- Submit the Harness `implement-code` step and let Harness route review, validation, and handoff.

## When to Stop and Ask for Help

**STOP executing immediately when:**
- Hit a blocker (missing dependency, test fails, instruction unclear)
- Plan has critical gaps preventing starting
- You don't understand an instruction
- Verification fails repeatedly

**Ask for clarification rather than guessing.**

## When to Revisit Earlier Steps

**Return to Review (Step 1) when:**
- Partner updates the plan based on your feedback
- Fundamental approach needs rethinking

**Don't force through blockers** - stop and ask.

## Remember
- Review plan critically first
- Follow plan steps exactly
- Don't skip verifications
- Reference skills when plan says to
- Stop when blocked, don't guess
- Never start implementation on main/master branch without explicit user consent

## Integration

**Required workflow skills:**
- **harness-dev-std host workspace policy** - Ensures isolated workspace (creates one or verifies existing)
- **harness-dev-std-writing-plans** - Creates the plan this skill executes
- **harness-dev-std-finish** - Complete development after all tasks
