// End-to-end scenarios against a running n8n and demo mock. Not part of `npm test`.
// Start with an empty demo store (delete demo/data and restart the mock).
// Env: LEAD_WEBHOOK_KEY, LEAD_HMAC_SECRET, N8N_DB (path to database.sqlite),
// N8N_EMAIL, N8N_PASSWORD (the local owner account, used to run "Replay now").
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { sign } from '../src/auth.js';

const webhook = process.env.LEAD_INTAKE_URL || 'http://127.0.0.1:5678/webhook/lead-intake';
const mock = process.env.DEMO_API_URL || 'http://127.0.0.1:4010';
const key = process.env.LEAD_WEBHOOK_KEY;

const post = (url, body, headers = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
const submit = async (lead, headers = { 'x-lead-key': key }) => {
  const response = await post(webhook, JSON.stringify(lead), headers);
  return { status: response.status, body: await response.json() };
};
const rows = async (path) => (await (await fetch(mock + path)).json()).rows;
const outage = (target) => post(`${mock}/_fail`, JSON.stringify({ target }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parked() {
  const db = new DatabaseSync(process.env.N8N_DB, { readOnly: true });
  const table = db.prepare("SELECT id FROM data_table WHERE name = 'failed_leads'").get();
  const result = table ? db.prepare(`SELECT * FROM "data_table_user_${table.id}"`).all() : [];
  db.close();
  return result;
}

const editor = new URL('/', webhook).origin;
const browser = { 'browser-id': 'e2e' };

/** Same as pressing "Execute workflow" on the "Replay now" trigger. */
async function replay() {
  const login = await post(`${editor}/rest/login`, JSON.stringify({ emailOrLdapLoginId: process.env.N8N_EMAIL, password: process.env.N8N_PASSWORD }), browser);
  const cookie = login.headers.get('set-cookie')?.split(';')[0];
  const run = await post(`${editor}/rest/workflows/leadErrorHandler/run`, JSON.stringify({ triggerToStartFrom: { name: 'Replay now' } }), { ...browser, cookie });
  assert.ok(run.ok, `replay failed to start: ${run.status} ${await run.text()}`);
  for (let i = 0; i < 30 && parked().length; i++) await sleep(1000);
}

async function report(name, result) {
  const [leads, notices] = [await rows('/leads'), await rows('/notifications')];
  console.log(`${name.padEnd(28)} HTTP ${result.status} ${result.body.status.padEnd(12)} leads=${leads.length} notifications=${notices.length} parked=${parked().length}`);
  return { leads, notices };
}

const run = Date.now() % 1_000_000;
const lead = { name: '  Ada   Example ', email: `ADA${run}@acme.example.com`, phone: '(202) 555-0147', company: 'Acme Example Co', message: 'Please send a quote.' };
await outage('');
const before = { leads: (await rows('/leads')).length, notices: (await rows('/notifications')).length };

let result = await submit(lead);
let state = await report('new lead', result);
assert.equal(result.status, 201);
assert.equal(state.leads.at(-1).phone, '+12025550147');
assert.equal(state.leads.at(-1).name, 'Ada Example');
assert.equal(state.notices.length, before.notices + 1);

result = await submit({ name: 'Ada E', phone: '+1 202 555 0147', message: 'Following up.' });
state = await report('duplicate (phone)', result);
assert.equal(result.status, 200);
assert.equal(state.leads.length, before.leads + 1);
assert.equal(state.notices.length, before.notices + 1);
assert.match(state.leads.at(-1).notes, /resubmitted: Following up/);

result = await submit({ name: 'Bot', email: 'bot@example.com', company_website: 'http://spam.example.com' });
state = await report('honeypot spam', result);
assert.equal(result.status, 200);
assert.equal(state.leads.length, before.leads + 1);

result = await submit({ name: 'Bad', email: 'not-an-email' });
await report('invalid input', result);
assert.equal(result.status, 422);

result = await submit(lead, { 'x-lead-key': 'wrong' });
await report('wrong key', result);
assert.equal(result.status, 401);

const signed = JSON.stringify({ name: 'Cleo Demo', email: `cleo${run}@example.com` });
const timestamp = String(Math.floor(Date.now() / 1000));
const response = await post(webhook, signed, { 'x-lead-timestamp': timestamp, 'x-lead-signature': sign(process.env.LEAD_HMAC_SECRET, timestamp, signed) });
result = { status: response.status, body: await response.json() };
await report('HMAC signature', result);
assert.equal(result.status, 201);

for (const [target, label] of [['leads', 'store down'], ['notify', 'chat down']]) {
  const email = `${target}${run}@example.com`;
  await outage(target);
  result = await submit({ name: `Outage ${target}`, email });
  await sleep(5000);
  await outage('');
  state = await report(label, result);
  assert.equal(result.status, 202);
  assert.equal(parked().length, 1);

  await outage('');
  await replay();
  state = await report(`${label}: replayed`, { status: '-', body: { status: 'replay' } });
  const saved = state.leads.filter((row) => row.email === email);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].notified, 'true');
  assert.equal(state.notices.filter((notice) => notice.text.includes(email)).length, 1);
  assert.equal(parked().length, 0);
}
console.log('all scenarios passed');
