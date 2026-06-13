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
