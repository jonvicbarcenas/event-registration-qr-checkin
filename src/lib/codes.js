import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

// No 0/O, 1/I/L: staff may have to read a code off a phone and type it.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const RANDOM_LENGTH = 12; // about 59 bits, far beyond guessing under rate limits

export function newTicketCode(prefix) {
  let body = '';
  for (let i = 0; i < RANDOM_LENGTH; i++) body += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${body.match(/.{4}/g).join('-')}`;
}

// Accepts what people actually type: lower case, spaces, missing dashes.
export function normalizeCode(input) {
  const raw = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const match = raw.match(/^([A-Z]{3})([A-Z0-9]{12})$/);
  return match ? `${match[1]}-${match[2].match(/.{4}/g).join('-')}` : raw.slice(0, 40);
}

export function prefixFromTitle(title) {
  const words = title.toUpperCase().replace(/[^A-Z ]/g, '').split(/\s+/).filter(Boolean);
  const initials = words.map((w) => w[0]).join('');
  return (initials.length >= 3 ? initials : words.join('') + 'EVT').slice(0, 3);
}

// A ticket page shows personal details, so its URL needs a signature as well as
// the code. Someone who only photographs the QR cannot open the page.
export const signTicket = (code, secret) =>
  createHmac('sha256', secret).update(code).digest('base64url').slice(0, 32);

export function verifyTicket(code, signature, secret) {
  const expected = Buffer.from(signTicket(code, secret));
  const given = Buffer.from(String(signature ?? ''));
  return expected.length === given.length && timingSafeEqual(expected, given);
}
