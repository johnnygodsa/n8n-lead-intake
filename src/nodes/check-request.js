const config = $('Config').first().json;
const { headers, body } = $('Webhook').first().json;
const rawBody = $input.first().binary?.data ? await this.helpers.getBinaryDataBuffer(0, 'data') : Buffer.alloc(0);

const reject = (httpStatus, response) => [{ json: { ok: false, httpStatus, response } }];

if (!isAuthorized({ headers, rawBody, key: $env.LEAD_WEBHOOK_KEY, secret: $env.LEAD_HMAC_SECRET })) {
  return reject(401, { status: 'unauthorized' });
}
// Bots get the same answer as a success so they do not retry.
if (clean(body?.[config.honeypotField], 200)) return reject(200, { status: 'received' });

const { lead, errors } = parseLead(body, config);
if (errors.length) return reject(422, { status: 'invalid', errors });

lead.submissionId ||= randomUUID();
return [{ json: { ok: true, lead } }];
