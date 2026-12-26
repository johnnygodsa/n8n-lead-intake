// Posts the sample leads to the webhook.
import { readFileSync } from 'node:fs';

const url = process.env.LEAD_INTAKE_URL || 'http://127.0.0.1:5678/webhook/lead-intake';
for (const lead of JSON.parse(readFileSync(new URL('./sample-leads.json', import.meta.url), 'utf8'))) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-lead-key': process.env.LEAD_WEBHOOK_KEY || '' },
    body: JSON.stringify(lead),
  });
  console.log(response.status, lead.name, await response.text());
}
