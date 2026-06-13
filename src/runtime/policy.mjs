import { sha256Hex } from '../core/hash.mjs';

export function decidePolicy({ actor, capability, resourceScope, rules = [] }) {
  const matched = rules.find((rule) => {
    return (
      rule.capability === capability &&
      (rule.resource_scope === undefined || rule.resource_scope === resourceScope) &&
      (rule.actor === undefined || rule.actor === actor)
    );
  });

  if (!matched) {
    return {
      effect: 'unsupported_block',
      enforceability: 'unsupported',
      reason: 'no_policy_rule'
    };
  }

  return {
    effect: matched.effect,
    enforceability: matched.enforceability ?? 'enforced',
    reason: matched.reason ?? 'matched_policy_rule'
  };
}

export function createPolicyDecision({
  actor,
  capability,
  resourceScope = 'repo',
  rules = [{ capability, effect: 'allow', enforceability: 'enforced' }]
}) {
  const decision = decidePolicy({ actor, capability, resourceScope, rules });
  const seed = {
    actor,
    capability,
    resource_scope: resourceScope,
    effect: decision.effect,
    enforceability: decision.enforceability,
    reason: decision.reason
  };
  return {
    policy_decision_id: `pd-${sha256Hex(seed).slice(0, 16)}`,
    actor,
    capability,
    resource_scope: resourceScope,
    ...decision
  };
}
