import { createHmac, timingSafeEqual } from 'node:crypto';

const MAX_SKEW_SECONDS = 300;

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export function sign(secret, timestamp, rawBody) {
  return 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex');
}

/**
 * Accepts either a shared key header or an HMAC signature. Unset secrets never match.
 * @param {{headers: Record<string, string>, rawBody: Buffer|string, key?: string, secret?: string, now?: number}} request
 */
export function isAuthorized({ headers, rawBody, key, secret, now = Date.now() }) {
  if (key && headers['x-lead-key'] && safeEqual(headers['x-lead-key'], key)) return true;
  const signature = headers['x-lead-signature'];
  const timestamp = Number(headers['x-lead-timestamp']);
  if (!secret || !signature || !Number.isFinite(timestamp)) return false;
  if (Math.abs(now / 1000 - timestamp) > MAX_SKEW_SECONDS) return false;
  return safeEqual(signature, sign(secret, headers['x-lead-timestamp'], rawBody));
}
