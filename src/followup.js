const DAY = 86_400_000;
const DONE = ['contacted', 'closed'];

export function staleLeads(rows, days, now = Date.now()) {
  return rows
    .filter((row) => row.id && !DONE.includes(String(row.status).toLowerCase()))
    .filter((row) => now - Date.parse(row.lastContactedAt || row.createdAt) >= days * DAY)
    .sort((a, b) => Number(b.score) - Number(a.score));
}

export function digest(leads, days) {
  const lines = leads.slice(0, 20).map((row) => `- ${row.name} (${row.tier}, ${row.score}) ${row.email || row.phone}`);
  if (leads.length > 20) lines.push(`...and ${leads.length - 20} more`);
  return [`${leads.length} lead(s) not contacted for ${days}+ days:`, ...lines].join('\n');
}
