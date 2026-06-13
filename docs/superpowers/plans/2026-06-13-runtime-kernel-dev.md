# Runtime Kernel Development Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the first working Harness_Next Runtime Kernel and CodeAgentCLI adapter skeleton that can create a controlled Run, write a hash-chained event ledger, capture evidence, validate gates, and expose `/harness` commands.

**Architecture:** A dependency-free Node.js ESM runtime under `src/` provides deterministic file-backed control-plane primitives. `.cac-plugin/`, `commands/`, `hooks/`, and `scripts/` expose the runtime as a CodeAgentCLI inline plugin. Tests use Node's built-in `node:test` runner and temporary workspaces.

**Tech Stack:** Node.js ESM, built-in `node:test`, built-in `assert`, `fs/promises`, `crypto`, PowerShell-friendly npm scripts.

---

## File Structure

- `package.json`: npm metadata and scripts.
- `src/core/hash.mjs`: canonical JSON and SHA-256 helpers.
- `src/core/fs.mjs`: safe filesystem helpers.
- `src/runtime/events.mjs`: append-only event ledger with hash chain validation.
- `src/runtime/state.mjs`: deterministic state projection from events.
- `src/runtime/evidence.mjs`: evidence records and payload hashing.
- `src/runtime/checkpoint.mjs`: checkpoint records.
- `src/runtime/policy.mjs`: policy decision primitives.
- `src/runtime/validation.mjs`: lock, event, evidence, projection, gate validation.
- `src/runtime/kernel.mjs`: init, compile, instance, run, status, validate, recover commands.
- `src/adapter/codeagentcli.mjs`: CodeAgentCLI host event normalization.
- `scripts/harness-next.mjs`: CLI entrypoint for `/harness`.
- `scripts/hook-bridge.mjs`: CodeAgentCLI hook bridge.
- `.cac-plugin/plugin.json`: CodeAgentCLI plugin manifest.
- `commands/harness.md`: command description.
- `hooks/hooks.json`: host hook registration.
- `test/*.test.mjs`: behavior tests.
- `.harness/runs/dev-20260613/*`: development trace, state, and validation artifacts.

## Task 1: Project Test Harness

**Files:**
- Create: `package.json`
- Create: `test/hash.test.mjs`
- Create: `src/core/hash.mjs`

- [ ] **Step 1: Write failing hash tests**

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, sha256Hex } from '../src/core/hash.mjs';

test('canonicalJson sorts object keys recursively', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":1}');
});

test('sha256Hex returns stable hex digest', () => {
  assert.equal(sha256Hex('harness'), '59a1fc78f5dd796c821132748d653f362f31284cf719eec7e3a77d6d09f4e791');
});
```

- [ ] **Step 2: Run red test**

Run: `npm test -- test/hash.test.mjs`

Expected: fail because `src/core/hash.mjs` does not exist.

- [ ] **Step 3: Implement hash helpers**

Create deterministic JSON serialization and SHA-256 hashing.

- [ ] **Step 4: Run green test**

Run: `npm test -- test/hash.test.mjs`

Expected: pass.

## Task 2: Event Ledger And State Projection

**Files:**
- Create: `test/events.test.mjs`
- Create: `src/core/fs.mjs`
- Create: `src/runtime/events.mjs`
- Create: `src/runtime/state.mjs`

- [ ] **Step 1: Write failing event ledger tests**

Tests verify:

- first event has `seq` 1 and `prev_event_hash` null
- second event references first event hash
- validation detects tampered event payload
- projection reconstructs current stage and status from events

- [ ] **Step 2: Run red test**

Run: `npm test -- test/events.test.mjs`

Expected: fail because runtime event modules do not exist.

- [ ] **Step 3: Implement event ledger and projection**

Implement append, read, validate hash chain, and project state.

- [ ] **Step 4: Run green test**

Run: `npm test -- test/events.test.mjs`

Expected: pass.

## Task 3: Evidence, Checkpoint, Policy, Validation

**Files:**
- Create: `test/validation.test.mjs`
- Create: `src/runtime/evidence.mjs`
- Create: `src/runtime/checkpoint.mjs`
- Create: `src/runtime/policy.mjs`
- Create: `src/runtime/validation.mjs`

- [ ] **Step 1: Write failing validation tests**

Tests verify:

- evidence includes producer event id and payload hash
- required gate fails when evidence is missing
- agent summary evidence cannot satisfy required gate
- command result evidence can satisfy required gate
- checkpoint includes event seq, package hash, instance hash, and state hash

- [ ] **Step 2: Run red test**

Run: `npm test -- test/validation.test.mjs`

Expected: fail because validation modules do not exist.

- [ ] **Step 3: Implement evidence, checkpoint, policy, validation**

Implement deterministic records and gate validation.

- [ ] **Step 4: Run green test**

Run: `npm test -- test/validation.test.mjs`

Expected: pass.

## Task 4: Runtime Kernel Commands

**Files:**
- Create: `test/kernel.test.mjs`
- Create: `src/runtime/kernel.mjs`

- [ ] **Step 1: Write failing kernel tests**

Tests verify:

- `initWorkspace` creates `.harness/` directory structure
- `compilePackage` creates package lock with hash
- `createInstance` creates instance lock with hash
- `startRun` writes run.started, stage.entered, checkpoint.created
- `statusRun` reads projection
- `validateRun` blocks required gates with missing evidence
- `recoverRun` writes recovery plan with failure code and next action

- [ ] **Step 2: Run red test**

Run: `npm test -- test/kernel.test.mjs`

Expected: fail because kernel module does not exist.

- [ ] **Step 3: Implement kernel commands**

Implement file-backed commands using the runtime modules.

- [ ] **Step 4: Run green test**

Run: `npm test -- test/kernel.test.mjs`

Expected: pass.

## Task 5: CodeAgentCLI Plugin And Hook Bridge

**Files:**
- Create: `test/codeagentcli.test.mjs`
- Create: `src/adapter/codeagentcli.mjs`
- Create: `scripts/harness-next.mjs`
- Create: `scripts/hook-bridge.mjs`
- Create: `.cac-plugin/plugin.json`
- Create: `commands/harness.md`
- Create: `hooks/hooks.json`

- [ ] **Step 1: Write failing adapter tests**

Tests verify:

- host hook names normalize to Harness event types
- unknown host hook is rejected
- CLI `init`, `run`, `status`, `validate`, `recover` dispatch to kernel commands
- plugin manifest references existing scripts and command file

- [ ] **Step 2: Run red test**

Run: `npm test -- test/codeagentcli.test.mjs`

Expected: fail because adapter and plugin files do not exist.

- [ ] **Step 3: Implement adapter, CLI, hook bridge, plugin files**

Implement CodeAgentCLI integration boundary without external dependencies.

- [ ] **Step 4: Run green test**

Run: `npm test -- test/codeagentcli.test.mjs`

Expected: pass.

## Task 6: Development Trace And Self-Validation Loop

**Files:**
- Create: `.harness/runs/dev-20260613/config.yaml`
- Create: `.harness/runs/dev-20260613/events.jsonl`
- Create: `.harness/runs/dev-20260613/state.json`
- Create: `.harness/runs/dev-20260613/latest.json`
- Create: `.harness/runs/dev-20260613/artifacts/validation.md`

- [ ] **Step 1: Write development run record**

Record branch, commit base, implementation scope, commands, and evidence.

- [ ] **Step 2: Run full validation**

Run:

```powershell
npm test
node scripts/harness-next.mjs init --root .tmp/self-loop
node scripts/harness-next.mjs run --root .tmp/self-loop --request "self loop validation"
node scripts/harness-next.mjs status --root .tmp/self-loop
node scripts/harness-next.mjs validate --root .tmp/self-loop
node scripts/harness-next.mjs recover --root .tmp/self-loop
```

Expected: tests pass; self-loop creates Run artifacts; validation returns blocked until required command evidence exists; recover writes a recovery plan.

- [ ] **Step 3: Persist validation evidence**

Update `.harness/runs/dev-20260613/artifacts/validation.md` with command outputs and result summary.

## Self-Review Checklist

- Every production module has a failing test first.
- Runtime facts are written to `events.jsonl`.
- `state.json` is projection only.
- Evidence has producer event id and payload hash.
- Agent summary cannot satisfy required gate.
- CodeAgentCLI is adapter, not architecture center.
- ccrt is trace provider only.
- No external npm dependency is required.
