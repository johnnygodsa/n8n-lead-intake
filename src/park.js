export const PARK_PREFIX = 'PARK_LEAD:';

export function parkMessage(lead) {
  return PARK_PREFIX + JSON.stringify(lead);
}

/** Turns an n8n Error Trigger payload into a row for the failed_leads table. */
export function failedRow(event, now) {
  const message = String(event.execution?.error?.message ?? event.trigger?.error?.message ?? '');
  const start = message.indexOf(PARK_PREFIX);
  let payload = '';
  let submissionId = `execution-${event.execution?.id ?? now}`;
  if (start !== -1) {
    const lead = JSON.parse(message.slice(start + PARK_PREFIX.length));
    payload = JSON.stringify(lead);
    submissionId = lead.submissionId;
  }
  return {
    submissionId,
    payload,
    error: payload ? 'downstream write or notification failed' : message.slice(0, 500),
    executionId: String(event.execution?.id ?? ''),
    failedAt: now,
  };
}
