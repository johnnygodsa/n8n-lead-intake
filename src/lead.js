const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
const LIMITS = { name: 120, email: 254, phone: 40, company: 120, message: 2000, budget: 20, source: 60, submissionId: 64 };

export function clean(value, max) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Returns the E.164 form, or '' when the input cannot be a phone number. */
export function toE164(input, countryCode) {
  const text = String(input).trim();
  if (!/^\+?[\d\s().-]+$/.test(text)) return '';
  let digits = text.replace(/\D/g, '');
  if (!text.startsWith('+')) {
    if (digits.startsWith('00')) digits = digits.slice(2);
    else if (digits.startsWith('0')) digits = countryCode + digits.slice(1);
    else if (!(digits.startsWith(countryCode) && digits.length > 10)) digits = countryCode + digits;
  }
  return /^[1-9]\d{7,14}$/.test(digits) ? '+' + digits : '';
}

/**
 * @param {Record<string, unknown>} body
 * @returns {{lead: Record<string, string>, errors: string[]}}
 */
export function parseLead(body, { defaultCountryCode }) {
  const lead = Object.fromEntries(Object.entries(LIMITS).map(([field, max]) => [field, clean(body?.[field], max)]));
  const errors = [];
  if (!lead.name) errors.push('name is required');
  lead.email = lead.email.toLowerCase();
  if (lead.email && !EMAIL.test(lead.email)) errors.push('email is invalid');
  if (lead.phone) {
    lead.phone = toE164(lead.phone, defaultCountryCode);
    if (!lead.phone) errors.push('phone is invalid');
  }
  if (!lead.email && !lead.phone && !errors.includes('phone is invalid')) errors.push('email or phone is required');
  return { lead, errors };
}
