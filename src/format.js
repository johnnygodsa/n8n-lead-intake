/** Stops user input from creating Slack links or mentions. */
export function escapeSlack(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function leadMessage(row) {
  return [
    `New ${row.tier} lead (score ${row.score}): ${row.name}${row.company ? ` - ${row.company}` : ''}`,
    [row.email, row.phone].filter(Boolean).join(' | '),
    row.message,
  ].filter(Boolean).join('\n');
}
