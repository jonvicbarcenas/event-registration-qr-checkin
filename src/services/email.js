import { mkdirSync, writeFileSync } from 'node:fs';
import nodemailer from 'nodemailer';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { signTicket } from '../lib/codes.js';
import { formatDay, formatRange } from '../lib/time.js';
import { escapeHtml as esc } from '../views/html.js';

export const ticketPath = (code) => `/t/${encodeURIComponent(code)}?k=${signTicket(code, config.appSecret)}`;

const SUBJECT = {
  confirmed: (title) => `Your ticket for ${title}`,
  waitlisted: (title) => `You are on the waitlist for ${title}`,
  promoted: (title) => `A spot opened: your ticket for ${title}`,
};
const LEAD = {
  confirmed: 'You are registered. Show this QR code at the door.',
  waitlisted: 'The event is full. You are on the waitlist, and this is not a ticket yet.',
  promoted: 'A spot opened and you are now confirmed. Show this QR code at the door.',
};

export function compose(kind, event, reg) {
  const when = `${formatDay(event.starts_at)}, ${formatRange(event.starts_at, event.ends_at)} (Cebu time)`;
  const url = `${config.baseUrl}${ticketPath(reg.ticket_code)}`;
  const lead = LEAD[kind];
  const withQr = kind !== 'waitlisted';
  const text = [
    `Hi ${reg.full_name},`, '', lead, '', event.title, when, event.venue,
    `Ticket code: ${reg.ticket_code}`, '', `View your ticket: ${url}`,
  ].join('\n');
  const html = `<p>Hi ${esc(reg.full_name)},</p><p>${esc(lead)}</p>
<p><strong>${esc(event.title)}</strong><br>${esc(when)}<br>${esc(event.venue)}</p>
<p>Ticket code: <strong>${esc(reg.ticket_code)}</strong></p>
${withQr ? '<p><img src="cid:ticket-qr" alt="QR code for your ticket" width="240" height="240"></p>' : ''}
<p><a href="${esc(url)}">View your ticket</a></p>`;
  return { subject: SUBJECT[kind](event.title), text, html, withQr };
}

async function sendViaMailtrap({ to, subject, text, html, attachments }) {
  const { mailtrapToken, mailtrapInboxId, from } = config.mail;
  const [, name = 'Event Check-in', email = from] = from.match(/^(.*?)\s*<(.+)>$/) ?? [];
  const response = await fetch(`https://sandbox.api.mailtrap.io/api/send/${encodeURIComponent(mailtrapInboxId)}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${mailtrapToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: { email, name },
      to: [{ email: to }],
      subject,
      text,
      html,
      attachments: attachments.map((a) => ({
        filename: a.filename,
        content: a.content.toString('base64'),
        type: 'image/png',
        disposition: 'inline',
        content_id: a.cid,
      })),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Mailtrap responded ${response.status}`);
}

// Chosen by environment variables. The HTTP option exists because several
// hosts block outbound SMTP ports.
async function deliver(message) {
  const { mailtrapToken, mailtrapInboxId, smtpUrl, from } = config.mail;
  if (mailtrapToken && mailtrapInboxId) return sendViaMailtrap(message);
  if (smtpUrl) {
    return nodemailer.createTransport(smtpUrl, { connectionTimeout: 10_000 }).sendMail({ from, ...message });
  }
  // No provider configured: write the message to disk so it can be inspected.
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
  const info = await transport.sendMail({ from, ...message });
  const { outboxDir } = config.mail;
  mkdirSync(outboxDir, { recursive: true });
  const file = `${outboxDir}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.eml`;
  writeFileSync(file, info.message);
  console.log(`Email not sent (no provider configured). Saved to ${file}`);
}

/** Never throws: a mail problem must not undo a saved registration. */
export async function sendTicketEmail(kind, event, reg) {
  try {
    const { withQr, ...message } = compose(kind, event, reg);
    const attachments = withQr
      ? [{ filename: 'ticket-qr.png', content: await QRCode.toBuffer(reg.ticket_code, { width: 480, margin: 2 }), cid: 'ticket-qr' }]
      : [];
    await deliver({ to: reg.email, ...message, attachments });
  } catch (err) {
    console.error(`Could not send ${kind} email for registration ${reg.id}: ${err.message}`);
  }
}
