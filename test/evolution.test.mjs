import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  advanceRun,
  compilePackage,
  createInstance,
  extractEvolutionCandidates,
  promoteEvolutionCandidate,
  recordCommandEvidence,
  reviewEvolutionCandidate,
  startRun,
  validateRunById
} from '../src/runtime/kernel.mjs';
import { readEvents } from '../src/runtime/events.mjs';

test('extractEvolutionCandidates creates a reviewed-before-promotion pattern candidate from a completed run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-evolution-pattern-'));
  const run = await startCompletedRun({ root, runId: 'run-evolution-success' });

  const extraction = await extractEvolutionCandidates({ root, runId: 'run-evolution-success' });
  const candidate = extraction.candidates[0];
  await assert.rejects(
    () => promoteEvolutionCandidate({ root, candidateId: candidate.candidate_id }),
    /must be accepted before promotion/
  );
  const review = await reviewEvolutionCandidate({
    root,
    candidateId: candidate.candidate_id,
    decision: 'accept',
    reviewer: 'architect',
    reason: 'validated lifecycle pattern'
  });
  const promotion = await promoteEvolutionCandidate({ root, candidateId: candidate.candidate_id });
  const promotedMarkdown = await readFile(promotion.artifact_path, 'utf8');
  const events = await readEvents(join(run.runDir, 'events.jsonl'));

  assert.equal(extraction.status, 'extracted');
  assert.equal(extraction.run_id, 'run-evolution-success');
  assert.equal(candidate.type, 'pattern');
  assert.equal(candidate.status, 'proposed');
  assert.equal(candidate.source.run_id, 'run-evolution-success');
  assert.equal(candidate.evidence_refs.length, 1);
  assert.match(candidate.summary, /validated run/);
  assert.equal(existsSync(join(root, '.harness', 'evo', 'candidates', `${candidate.candidate_id}.json`)), true);
  assert.equal(events.some((event) => event.type === 'lesson.candidate.created'), true);
  assert.equal(review.status, 'accepted');
  assert.equal(existsSync(join(root, '.harness', 'evo', 'reviewed', `${candidate.candidate_id}.json`)), true);
  assert.equal(promotion.status, 'promoted');
  assert.equal(promotion.target, 'patterns');
  assert.match(promotedMarkdown, /validated lifecycle pattern/);
});

test('extractEvolutionCandidates creates a pitfall candidate from a blocked run', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-evolution-pitfall-'));
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'blocked-evolution-flow',
      version: '1.0.0',
      evolution: { candidate_types: ['pattern', 'pitfall'] },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'blocked evolution'
  });
  await startRun({
    root,
    runId: 'run-evolution-blocked',
    request: 'blocked evolution',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  await validateRunById({ root, runId: 'run-evolution-blocked' });

  const extraction = await extractEvolutionCandidates({ root, runId: 'run-evolution-blocked' });
  const candidate = extraction.candidates[0];

  assert.equal(extraction.status, 'extracted');
  assert.equal(candidate.type, 'pitfall');
  assert.equal(candidate.status, 'proposed');
  assert.equal(candidate.source.status, 'blocked');
  assert.equal(candidate.failure.reason, 'missing_required_evidence');
  assert.match(candidate.summary, /blocked run/);
  assert.equal(existsSync(join(root, '.harness', 'evo', 'candidates', `${candidate.candidate_id}.json`)), true);
});

async function startCompletedRun({ root, runId }) {
  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'successful-evolution-flow',
      version: '1.0.0',
      evolution: { candidate_types: ['pattern', 'pitfall'] },
      gates: [{ gate_id: 'tests', required_evidence: [{ kind: 'command_result', subject: 'npm test' }] }]
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'successful evolution'
  });
  const run = await startRun({
    root,
    runId,
    request: 'successful evolution',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  await recordCommandEvidence({
    root,
    runId,
    subject: 'npm test',
    exitCode: 0,
    stdout: 'tests pass'
  });
  await advanceRun({ root, runId });
  return run;
}
