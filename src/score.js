const OPS = {
  exists: (actual) => actual !== '',
  notIn: (actual, list) => actual !== '' && !list.includes(actual),
  containsAny: (actual, words) => words.some((word) => actual.toLowerCase().includes(word.toLowerCase())),
  gte: (actual, min) => actual !== '' && Number(actual.replace(/[$,]/g, '')) >= min,
};

export function scoreLead(lead, { rules, hot, warm }) {
  const fields = { ...lead, emailDomain: (lead.email || '').split('@')[1] || '' };
  const score = rules.reduce((sum, rule) => {
    const match = OPS[rule.op];
    if (!match) throw new Error(`Unknown scoring op: ${rule.op}`);
    return match(String(fields[rule.field] ?? ''), rule.value) ? sum + rule.points : sum;
  }, 0);
  return { score, tier: score >= hot ? 'hot' : score >= warm ? 'warm' : 'cold' };
}
