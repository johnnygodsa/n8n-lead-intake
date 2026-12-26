export function findDuplicate(rows, lead) {
  return rows.find(
    (row) =>
      (lead.email && String(row.email).toLowerCase() === lead.email) ||
      (lead.phone && String(row.phone).replace(/^'/, '') === lead.phone),
  );
}

/**
 * Builds the row to write. A row that was saved but never notified is notified again,
 * so replaying a failed submission finishes the job without duplicating it.
 */
export function buildRow({ existing, lead, score, tier, now, id }) {
  const { submissionId, ...fields } = lead;
  if (!existing) {
    const row = {
      id, ...fields, score, tier, status: 'new', notes: '',
      createdAt: now, updatedAt: now, lastContactedAt: '', notified: 'false', submissionId,
    };
    return { row, action: 'create', notify: true };
  }
  const filled = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== ''));
  const replay = existing.submissionId === submissionId;
  const note = `${now.slice(0, 10)} resubmitted${lead.message ? `: ${lead.message}` : ''}`;
  const row = {
    ...existing, ...filled,
    score: Math.max(Number(existing.score) || 0, score),
    tier: score > (Number(existing.score) || 0) ? tier : existing.tier,
    notes: replay ? existing.notes : [existing.notes, note].filter(Boolean).join('\n'),
    updatedAt: now, submissionId,
  };
  return { row, action: 'update', notify: String(existing.notified).toLowerCase() !== 'true' };
}
