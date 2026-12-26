# n8n lead intake

n8n workflows that take leads from a website form, clean and score them, save them, tell the sales team, and keep the ones that fail for replay.

This is a demonstration project, not client work. All sample data is made up.

![n8n canvas of the lead intake workflow](docs/cover.png)

## Features

- Webhook protected by a shared key (`x-lead-key`) or an HMAC signature
- Trims input, validates email, converts phone numbers to E.164, drops honeypot spam
- Deduplicates by email or phone: the existing lead is updated with a note and nobody is pinged twice
- Rule-based scoring, edited in one **Config** node
- Optional one-line LLM summary (off by default; if the call fails the lead goes through without it)
- If storage or chat is down, the lead is parked in an n8n data table and replayed hourly or on demand
- Daily digest of leads not contacted for N days
- Demo variant with local stand-ins, plus a Google Sheets and Slack/email variant

| Response | Meaning |
| --- | --- |
| 201 | New lead saved |
| 200 | Duplicate updated, or spam silently ignored |
| 202 | Accepted but a downstream service failed; parked for replay |
| 401 | Missing or wrong key or signature |
| 422 | Invalid input |

## Quick start (Docker)

```bash
cp .env.example .env        # set LEAD_WEBHOOK_KEY
docker compose up -d
docker compose exec n8n n8n import:workflow --input=/workflows/error-handler.json
docker compose exec n8n n8n import:workflow --input=/workflows/lead-intake.json
docker compose exec n8n n8n import:workflow --input=/workflows/follow-up.json
docker compose exec n8n n8n publish:workflow --id=leadErrorHandler
docker compose exec n8n n8n publish:workflow --id=leadIntake
docker compose exec n8n n8n publish:workflow --id=leadFollowUp
docker compose restart n8n
```

Open the test form at http://127.0.0.1:4010 and the n8n editor at http://127.0.0.1:5678. Saved leads and notifications are at http://127.0.0.1:4010/leads and `/notifications`.

To send the sample leads: `LEAD_WEBHOOK_KEY=<your key> npm run send`.

### Without Docker

Needs Node 24. Set the environment variables listed under `environment` in `docker-compose.yml` (use `http://127.0.0.1` in both URLs), start `npx n8n@2.49.9 start` with `N8N_LISTEN_ADDRESS=127.0.0.1`, import and publish as above, and run `npm run demo` in a second terminal.

If you import through the editor instead of the command line, set **Settings > Error workflow** to "Lead error handler" on the other two workflows.

## Google Sheets and Slack

Import `workflows/production/lead-intake.json` and `follow-up.json` instead of the demo files (they use the same workflow ids), plus `error-handler.json`.

1. Create a spreadsheet with a sheet named `Leads` and this header row:
   `id, name, email, phone, company, message, budget, source, score, tier, status, notes, createdAt, updatedAt, lastContactedAt, notified, submissionId`
2. In n8n create the Google Sheets, Slack and (if used) SMTP credentials and select them on the nodes marked "(replace)".
3. Replace `REPLACE_WITH_SPREADSHEET_ID` in each Google Sheets node.
4. Invite the Slack app to `#leads`, or change the channel on the Slack node.
5. For email instead of Slack, set `notifyChannel: 'email'` and the two addresses in **Config**.

Set `status` to `contacted` or `closed`, or fill `lastContactedAt`, to take a lead off the follow-up digest.

## How it works

```
Webhook -> verify, clean -> load leads -> dedupe, score -> (LLM) -> save -> notify -> respond
                                 |                                    |        |
                                 +------------- on failure -----------+--------+-> 202, park
```

- A failed step answers 202 and then stops with an error that carries the lead. **Lead error handler** stores it in the `failed_leads` data table, keyed by submission id.
- **Replay now** (or the hourly trigger) posts parked leads back to the webhook and deletes a row only after a 200 or 201.
- A lead that was saved but not announced keeps `notified = false`, so the replay sends the notification without creating a second row.
- To call the webhook with HMAC, send `x-lead-timestamp` (Unix seconds, within 5 minutes) and `x-lead-signature: sha256=HMAC_SHA256(secret, timestamp + "." + rawBody)`.
- Code node logic lives in `src/`. `npm run build` writes it into the workflow JSON; CI fails if they differ. Edits made in the n8n editor are overwritten by the next build.

## Limitations

- The Google Sheets, Slack and SMTP nodes were **not** run against real accounts. With dummy credentials, only the failure path of the Sheets variant was checked (202 and parked).
- `docker-compose.yml` was not run; the end-to-end test used n8n 2.49.9 installed with npm on Windows.
- Deduplication reads all rows and then writes. Two identical submissions at the same instant can both be created, and large sheets get slow. Use a database with a unique index at volume.
- No rate limiting. Put the webhook behind a proxy that has it.
- Parked leads and n8n execution history contain personal data. Set retention to suit your obligations.
- Code nodes read secrets from environment variables, which requires `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`. Do not use that on an instance shared with untrusted workflow authors.
- Turning on the LLM summary sends the name, company and message to that provider.
- n8n itself is distributed under its [Sustainable Use License](https://docs.n8n.io/sustainable-use-license/). This repository contains only workflows and helper code (MIT).

## Tests

```bash
npm test        # unit tests for the functions in src/
npm run check   # workflow JSON matches src/
```

`test/e2e.mjs` drives a running n8n and the demo services through new, duplicate, spam, invalid, unauthorized, HMAC, and outage-then-replay cases. Its required environment variables are listed at the top of the file.

Built with AI coding tools (Claude Code), reviewed and tested before release.
