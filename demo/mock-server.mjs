// Stands in for Google Sheets, Slack and SMTP, and hosts the test form. Demo only.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function createMock({ file, webhookUrl, webhookKey }) {
  const db = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { leads: [], notifications: [] };
  let failing = '';
  const save = () => file && writeFileSync(file, JSON.stringify(db, null, 2));

  async function readJson(req) {
    let text = '';
    for await (const chunk of req) {
      text += chunk;
      if (text.length > 100_000) throw new Error('body too large');
    }
    return JSON.parse(text || '{}');
  }

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      const { pathname } = new URL(req.url, 'http://mock');
      const [, root, key] = pathname.split('/');
      // Requiring JSON keeps other websites from posting here without a CORS preflight.
      if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'json only' });

      if (req.method === 'GET' && pathname === '/') {
        return send(200, readFileSync(new URL('./form.html', import.meta.url)), 'text/html; charset=utf-8');
      }
      if (req.method === 'POST' && pathname === '/submit') {
        const upstream = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-lead-key': webhookKey },
          body: JSON.stringify(await readJson(req)),
        });
        return send(upstream.status, await upstream.json().catch(() => ({})));
      }
      if (req.method === 'POST' && pathname === '/_fail') {
        failing = (await readJson(req)).target ?? '';
        return send(200, { failing });
      }
      if (failing && failing === root) return send(503, { error: 'simulated outage' });

      if (req.method === 'GET' && pathname === '/leads') return send(200, { rows: db.leads });
      if (req.method === 'PUT' && root === 'leads' && key) {
        const fields = Object.fromEntries(Object.entries(await readJson(req)).filter(([name]) => !name.startsWith('_')));
        const row = db.leads.find((lead) => lead.id === key);
        if (row) Object.assign(row, fields);
        else db.leads.push({ ...fields, id: key });
        save();
        return send(200, { ok: true });
      }
      if (req.method === 'POST' && root === 'notify') {
        db.notifications.push({ channel: key, ...(await readJson(req)) });
        save();
        return send(200, { ok: true });
      }
      if (req.method === 'GET' && pathname === '/notifications') return send(200, { rows: db.notifications });
      send(404, { error: 'not found' });
    } catch (error) {
      send(500, { error: error.message });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 4010);
  mkdirSync(new URL('./data/', import.meta.url), { recursive: true });
  createMock({
    file: new URL('./data/store.json', import.meta.url),
    webhookUrl: process.env.LEAD_INTAKE_URL || 'http://127.0.0.1:5678/webhook/lead-intake',
    webhookKey: process.env.LEAD_WEBHOOK_KEY || '',
  }).listen(port, host, () => console.log(`Demo services and test form on http://${host}:${port}`));
}
