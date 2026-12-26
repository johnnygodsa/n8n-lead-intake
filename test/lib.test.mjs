import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAuthorized, sign } from '../src/auth.js';
import { config } from '../src/config.js';
import { buildRow, findDuplicate } from '../src/dedupe.js';
import { staleLeads } from '../src/followup.js';
import { escapeSlack } from '../src/format.js';
import { parseLead, toE164 } from '../src/lead.js';
import { failedRow, parkMessage } from '../src/park.js';
import { scoreLead } from '../src/score.js';

const now = Date.parse('2026-01-10T00:00:00Z');

test('accepts the shared key or a fresh signature only', () => {
  const rawBody = Buffer.from('{"a":1}');
  const timestamp = String(now / 1000);
  const headers = { 'x-lead-timestamp': timestamp, 'x-lead-signature': sign('s', timestamp, rawBody) };
  assert.ok(isAuthorized({ headers: { 'x-lead-key': 'k' }, rawBody, key: 'k' }));
  assert.ok(isAuthorized({ headers, rawBody, secret: 's', now }));
  assert.ok(!isAuthorized({ headers, rawBody: Buffer.from('{"a":2}'), secret: 's', now }));
  assert.ok(!isAuthorized({ headers, rawBody, secret: 's', now: now + 600_000 }));
  assert.ok(!isAuthorized({ headers: { 'x-lead-key': '' }, rawBody, key: '' }));
});

test('normalizes phone numbers to E.164', () => {
  assert.equal(toE164('(202) 555-0147', '1'), '+12025550147');
  assert.equal(toE164('1-202-555-0147', '1'), '+12025550147');
  assert.equal(toE164('020 7946 0958', '44'), '+442079460958');
  assert.equal(toE164('0044 20 7946 0958', '1'), '+442079460958');
  assert.equal(toE164('call me', '1'), '');
});

test('trims, lowercases and validates', () => {
  const { lead, errors } = parseLead({ name: '  Ada   Example ', email: ' ADA@Example.COM ' }, config);
  assert.deepEqual(errors, []);
  assert.equal(lead.name, 'Ada Example');
  assert.equal(lead.email, 'ada@example.com');
  assert.deepEqual(parseLead({ name: 'x', email: 'nope' }, config).errors, ['email is invalid']);
  assert.deepEqual(parseLead(undefined, config).errors, ['name is required', 'email or phone is required']);
});

test('scores with the configured rules', () => {
  const lead = { email: 'ada@acme.example.com', phone: '+12025550147', company: 'Acme', message: 'Quote please', budget: '$8,000' };
  assert.deepEqual(scoreLead(lead, config.scoring), { score: 100, tier: 'hot' });
  assert.deepEqual(scoreLead({ message: 'hi' }, config.scoring), { score: 0, tier: 'cold' });
});

test('merges duplicates and only re-notifies unfinished ones', () => {
  const lead = { name: 'Ada', email: 'ada@example.com', phone: '', message: 'again', submissionId: 'b' };
  const stored = { id: '1', email: 'ADA@example.com', phone: '+12025550147', score: 50, tier: 'warm', notes: '', notified: 'true', submissionId: 'a' };
  assert.equal(findDuplicate([stored], lead), stored);
  const update = buildRow({ existing: stored, lead, score: 0, tier: 'cold', now: '2026-01-10T00:00:00Z' });
  assert.equal(update.notify, false);
  assert.equal(update.row.phone, stored.phone);
  assert.equal(update.row.tier, 'warm');
  assert.equal(update.row.notes, '2026-01-10 resubmitted: again');
  const replay = buildRow({ existing: { ...stored, notified: 'false', submissionId: 'b' }, lead, score: 0, tier: 'cold', now: '2026-01-10T00:00:00Z' });
  assert.equal(replay.notify, true);
  assert.equal(replay.row.notes, '');
});

test('lists only old, uncontacted leads', () => {
  const row = (id, status, createdAt) => ({ id, status, createdAt, score: 1 });
  const rows = [row('old', 'new', '2026-01-01'), row('done', 'contacted', '2026-01-01'), row('fresh', 'new', '2026-01-09')];
  assert.deepEqual(staleLeads(rows, 3, now).map((lead) => lead.id), ['old']);
});

test('parks a failed lead in a replayable form', () => {
  const lead = { name: 'Ada', submissionId: 'abc' };
  const row = failedRow({ execution: { id: '7', error: { message: parkMessage(lead) } } }, 'now');
  assert.equal(row.submissionId, 'abc');
  assert.deepEqual(JSON.parse(row.payload), lead);
  assert.equal(failedRow({ execution: { id: '8', error: { message: 'boom' } } }, 'now').payload, '');
});

test('escapes Slack control characters', () => {
  assert.equal(escapeSlack('<!channel> & co'), '&lt;!channel&gt; &amp; co');
});
