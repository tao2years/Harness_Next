import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  advanceRun,
  applyEvolutionDraft,
  compilePackage,
  createInstance,
  extractEvolutionCandidates,
  extractGovernanceEvolutionCandidates,
  generateGovernanceAuditReport,
  promoteEvolutionCandidate,
  recordAdapterInvocation,
  recordCommandEvidence,
  reviewEvolutionCandidate,
  reviewEvolutionDraft,
  startRun,
  validateRunById
} from '../src/runtime/kernel.mjs';
import { writeJsonFile } from '../src/core/fs.mjs';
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

test('extractGovernanceEvolutionCandidates creates a governance candidate from repeated audit findings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-evolution-governance-'));
  const reportPath = join(root, '.harness', 'reports', 'governance-audit', 'gar-governance-evolution.json');
  const report = {
    schema_version: 1,
    report_type: 'governance_audit',
    report_id: 'gar-governance-evolution',
    report_hash: 'hash-governance-evolution',
    coverage: { status: 'failed' },
    scope: { run_id: null, run_count: 0 },
    findings: [
      {
        finding_id: 'af-1',
        severity: 'error',
        subject: 'anchor_receipt_verification',
        reason: 'anchor_receipt_online_verification_failed',
        detail: 'receipt inclusion proof failed',
        refs: {
          anchor_kind: 'registry_audit_log',
          anchor_id: 'anchor-1',
          receipt_id: 'receipt-1',
          endpoint_hash: 'endpoint-hash-1',
          failures: ['receipt.inclusion_root_hash_mismatch']
        }
      },
      {
        finding_id: 'af-2',
        severity: 'error',
        subject: 'anchor_receipt_verification',
        reason: 'anchor_receipt_online_verification_failed',
        detail: 'receipt inclusion proof failed again',
        refs: {
          anchor_kind: 'registry_audit_log',
          anchor_id: 'anchor-2',
          receipt_id: 'receipt-2',
          endpoint_hash: 'endpoint-hash-1',
          failures: ['receipt.inclusion_leaf_hash_mismatch']
        }
      }
    ]
  };
  await writeJsonFile(reportPath, report);
  await writeJsonFile(join(root, '.harness', 'reports', 'governance-audit', 'latest.json'), {
    schema_version: 1,
    report_id: report.report_id,
    report_hash: report.report_hash,
    report_path: reportPath,
    status: 'failed',
    finding_count: 2
  });

  const extraction = await extractGovernanceEvolutionCandidates({ root, minOccurrences: 2 });
  const secondExtraction = await extractGovernanceEvolutionCandidates({ root, minOccurrences: 2 });
  const candidate = extraction.candidates[0];
  const review = await reviewEvolutionCandidate({
    root,
    candidateId: candidate.candidate_id,
    decision: 'accept',
    reviewer: 'security-architect',
    reason: 'repeated inclusion proof failure requires provider governance'
  });
  const promotion = await promoteEvolutionCandidate({ root, candidateId: candidate.candidate_id });
  const promotedMarkdown = await readFile(promotion.artifact_path, 'utf8');
  const events = await readEvents(join(root, '.harness', 'evo', 'events.jsonl'));

  assert.equal(extraction.status, 'extracted');
  assert.equal(extraction.candidate_count, 1);
  assert.equal(secondExtraction.candidates[0].candidate_id, candidate.candidate_id);
  assert.equal(events.filter((event) => event.type === 'lesson.governance_candidate.created').length, 1);
  assert.equal(candidate.type, 'governance');
  assert.equal(candidate.status, 'proposed');
  assert.equal(candidate.source.kind, 'governance_audit');
  assert.equal(candidate.source.report_id, report.report_id);
  assert.equal(candidate.failure.reason, 'anchor_receipt_online_verification_failed');
  assert.equal(candidate.failure.occurrence_count, 2);
  assert.equal(candidate.failure.refs.endpoint_hash[0], 'endpoint-hash-1');
  assert.equal(candidate.finding_refs.length, 2);
  assert.match(candidate.summary, /inclusion proof failure/);
  assert.equal(review.status, 'accepted');
  assert.equal(promotion.target, 'pitfalls');
  assert.match(promotedMarkdown, /Governance Report: gar-governance-evolution/);
  assert.match(promotedMarkdown, /af-1 anchor_receipt_online_verification_failed/);
});

test('promoteEvolutionCandidate can create reviewed policy drafts without applying them', async () => {
  const root = await mkdtemp(join(tmpdir(), 'harness-evolution-policy-draft-'));
  const reportPath = join(root, '.harness', 'reports', 'governance-audit', 'gar-policy-draft.json');
  await writeJsonFile(reportPath, {
    schema_version: 1,
    report_type: 'governance_audit',
    report_id: 'gar-policy-draft',
    report_hash: 'hash-policy-draft',
    coverage: { status: 'failed' },
    scope: { run_id: null, run_count: 0 },
    findings: [
      {
        finding_id: 'af-pin-draft-1',
        severity: 'critical',
        subject: 'anchor_provider_key_refresh',
        reason: 'jwks_pin_mismatch',
        detail: 'pin mismatch',
        refs: {
          provider_id: 'draft-provider',
          key_id: 'draft-key',
          endpoint_hash: 'draft-endpoint',
          pin_hash: 'draft-pin'
        }
      },
      {
        finding_id: 'af-pin-draft-2',
        severity: 'critical',
        subject: 'anchor_provider_key_refresh',
        reason: 'jwks_pin_mismatch',
        detail: 'pin mismatch again',
        refs: {
          provider_id: 'draft-provider',
          key_id: 'draft-key',
          endpoint_hash: 'draft-endpoint',
          pin_hash: 'draft-pin'
        }
      }
    ]
  });
  await writeJsonFile(join(root, '.harness', 'reports', 'governance-audit', 'latest.json'), {
    schema_version: 1,
    report_id: 'gar-policy-draft',
    report_hash: 'hash-policy-draft',
    report_path: reportPath,
    status: 'failed',
    finding_count: 2
  });
  const extraction = await extractGovernanceEvolutionCandidates({ root, minOccurrences: 2 });
  const candidate = extraction.candidates[0];
  await reviewEvolutionCandidate({
    root,
    candidateId: candidate.candidate_id,
    decision: 'accept',
    reviewer: 'security-architect',
    reason: 'promote to policy draft for review'
  });

  const promotion = await promoteEvolutionCandidate({
    root,
    candidateId: candidate.candidate_id,
    target: 'policy_drafts'
  });
  const proposal = await readFile(promotion.artifact_path, 'utf8');
  const draft = JSON.parse(await readFile(promotion.draft_path, 'utf8'));

  assert.equal(promotion.target, 'policy_drafts');
  assert.equal(promotion.draft_kind, 'policies');
  assert.match(promotion.artifact_path, /evo[\\/]drafts[\\/]policies/);
  assert.match(proposal, /Formalization Gate: pending review before apply/);
  assert.equal(draft.status, 'draft');
  assert.equal(draft.draft_type, 'policies');
  assert.equal(draft.formalization_gate.status, 'pending');
  assert.equal(draft.proposed_policy.finding_reason, 'jwks_pin_mismatch');
  assert.equal(existsSync(join(root, '.harness', 'rules', 'security', `evo-policy-${candidate.candidate_id}.json`)), false);
  await writeJsonFile(promotion.draft_path, {
    ...draft,
    proposed_policy: {
      ...draft.proposed_policy,
      policy_rules: [
        {
          capability: 'git.commit',
          resource_scope: 'repo',
          effect: 'require_approval',
          enforceability: 'enforced',
          reason: 'formalized_policy_requires_commit_review'
        }
      ]
    }
  });

  await assert.rejects(
    () => applyEvolutionDraft({ root, candidateId: candidate.candidate_id, draftKind: 'policies' }),
    /must be accepted before apply/
  );
  const draftReview = await reviewEvolutionDraft({
    root,
    candidateId: candidate.candidate_id,
    draftKind: 'policies',
    decision: 'accept',
    reviewer: 'policy-board',
    reason: 'policy draft is ready to formalize'
  });
  const applied = await applyEvolutionDraft({
    root,
    candidateId: candidate.candidate_id,
    draftKind: 'policies',
    actor: 'policy-board'
  });
  const formalPolicy = JSON.parse(await readFile(applied.target_path, 'utf8'));
  const updatedDraft = JSON.parse(await readFile(promotion.draft_path, 'utf8'));
  const updatedPromotion = JSON.parse(await readFile(join(root, '.harness', 'evo', 'promoted', `${candidate.candidate_id}.json`), 'utf8'));

  assert.equal(draftReview.status, 'accepted');
  assert.equal(applied.status, 'applied');
  assert.match(applied.target_path, /rules[\\/]policy[\\/]evolution[\\/]evo-policy-/);
  assert.equal(formalPolicy.status, 'active');
  assert.equal(formalPolicy.source_candidate_id, candidate.candidate_id);
  assert.equal(formalPolicy.finding_reason, 'jwks_pin_mismatch');
  assert.equal(formalPolicy.policy_rules.length, 1);
  assert.equal(formalPolicy.policy_rules[0].effect, 'require_approval');
  assert.equal(updatedDraft.status, 'applied');
  assert.equal(updatedDraft.formalization_gate.status, 'applied');
  assert.equal(updatedPromotion.formalization_status, 'applied');
  assert.equal(updatedPromotion.formalized_target_path, applied.target_path);

  const auditReport = await generateGovernanceAuditReport({ root, actor: 'policy-board' });
  assert.equal(auditReport.coverage.formalized_evolution_policy_count, 1);
  assert.equal(auditReport.coverage.formalized_evolution_policy_rule_count, 1);
  assert.equal(auditReport.formalized_evolution_governance.records[0].source_candidate_id, candidate.candidate_id);

  const compiled = await compilePackage({
    root,
    spec: {
      package_id: 'formalized-policy-runtime-flow',
      version: '1.0.0',
      entry_stage: 'implementation',
      stages: [
        {
          stage_id: 'implementation',
          capabilities: ['git.commit']
        }
      ],
      capability_bindings: [
        {
          capability_id: 'git.commit',
          adapter_id: 'git',
          operation: 'commit',
          enforceability: 'enforced'
        }
      ],
      policy: {
        rules: [
          {
            capability: 'git.commit',
            resource_scope: 'repo',
            effect: 'allow',
            enforceability: 'enforced'
          }
        ]
      }
    }
  });
  const instance = await createInstance({
    root,
    packageLockPath: compiled.packageLockPath,
    request: 'formalized policy runtime enforcement'
  });
  await startRun({
    root,
    runId: 'run-formalized-policy',
    request: 'formalized policy runtime enforcement',
    packageLockPath: compiled.packageLockPath,
    instanceLockPath: instance.instanceLockPath
  });
  const runtimeDecision = await recordAdapterInvocation({
    root,
    runId: 'run-formalized-policy',
    adapterId: 'git',
    operation: 'commit',
    capability: 'git.commit',
    subject: 'git commit',
    status: 'success'
  });
  assert.equal(runtimeDecision.policy.effect, 'require_approval');
  assert.equal(runtimeDecision.policy.reason, 'formalized_policy_requires_commit_review');
  assert.equal(runtimeDecision.approval.status, 'pending');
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
