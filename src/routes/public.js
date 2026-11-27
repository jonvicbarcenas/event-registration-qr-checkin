import { Router } from 'express';
import QRCode from 'qrcode';
import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as registration from '../services/registration.js';
import { sendTicketEmail, ticketPath } from '../services/email.js';
import { validateRegistration } from '../lib/validation.js';
import { verifyTicket } from '../lib/codes.js';
import { config } from '../config.js';
import { AppError, NotFoundError } from '../lib/errors.js';
import { limiter } from '../middleware/security.js';
import * as view from '../views/public.js';
import { id } from './params.js';

const NOT_FOUND = 'Ticket not found. Check the code and the email or mobile number.';
const TICKET_MESSAGES = {
  registered: 'You are registered. Show this QR code at the door.',
  waitlisted: 'You joined the waitlist.',
  cancelled: 'Your registration is cancelled.',
};

export function publicRoutes(db) {
  const router = Router();
  const lookupLimit = limiter({ minutes: 1, max: 10 });
  const registerLimit = limiter({ minutes: 1, max: 20 });
  // Only failed opens count, so refreshing your own ticket is never limited.
  const badLinkLimit = limiter({ minutes: 1, max: 20, onlyFailures: true });

  // Drafts do not exist as far as attendees are concerned.
  async function visibleEvent(rawId) {
    const event = await events.findById(db, id(rawId));
    if (!event || event.status === 'draft') throw new NotFoundError('That event does not exist.');
    return event;
  }

  router.get('/', async (req, res) => {
    res.send(view.eventListPage({ events: await events.listPublished(db), user: req.user }));
  });

  router.get('/events/:id', async (req, res) => {
    res.send(view.eventPage({ event: await visibleEvent(req.params.id), user: req.user }));
  });

  router.get('/events/:id/register', async (req, res) => {
    const event = await visibleEvent(req.params.id);
    const closed = event.status !== 'published' || registration.hasEnded(event);
    const waitlist = req.query.waitlist === '1' && registration.spotsLeft(event) === 0;
    if (closed || (registration.spotsLeft(event) === 0 && !waitlist)) return res.redirect(303, `/events/${event.id}`);
    res.send(view.registerPage({ event, waitlist, user: req.user }));
  });

  router.post('/events/:id/register', registerLimit, async (req, res) => {
    const event = await visibleEvent(req.params.id);
    const joinWaitlist = req.body.intent === 'waitlist';
    const { values, errors } = validateRegistration(req.body);
    const page = (status, extra) =>
      res.status(status).send(view.registerPage({ event, values, waitlist: joinWaitlist, user: req.user, ...extra }));

    if (Object.keys(errors).length) return page(422, { errors });

    const { outcome, registration: saved } = await registration.register(db, event.id, values, { joinWaitlist });

    if (outcome === 'duplicate')
      return page(409, {
        message: 'This email is already registered for this event. Use "My ticket" to find your ticket.',
      });
    if (outcome === 'closed') return page(409, { message: 'Registration is closed for this event.' });
    if (outcome === 'full')
      return page(409, {
        waitlist: true,
        message: 'Sorry, the event just became full. You can join the waitlist below.',
      });

    // Not awaited: a slow mail server must not delay the ticket page.
    sendTicketEmail(outcome, event, saved);
    const note = outcome === 'waitlisted' ? 'waitlisted' : 'registered';
    res.redirect(303, `${ticketPath(saved.ticket_code)}&m=${note}`);
  });

  async function renderTicket(req, res, reg, { status = 200, message, error } = {}) {
    const event = await events.findById(db, reg.event_id);
    const admits = reg.status === 'confirmed' || reg.status === 'checked_in';
    res.set('Cache-Control', 'no-store').status(status).send(
      view.ticketPage({
        event,
        registration: reg,
        // The QR holds exactly the ticket code, so any QR app shows the code.
        qrSvg: admits ? await QRCode.toString(reg.ticket_code, { type: 'svg', margin: 2 }) : null,
        position: reg.status === 'waitlisted' ? await regs.waitlistPosition(db, reg.id) : null,
        message,
        error,
        user: req.user,
      }),
    );
  }

  router.get('/t/:code', badLinkLimit, async (req, res) => {
    const { code } = req.params;
    const reg = verifyTicket(code, req.query.k, config.appSecret) ? await regs.findByCode(db, code) : null;
    if (!reg) return res.status(404).send(view.lookupPage({ message: NOT_FOUND, user: req.user }));
    const key = typeof req.query.m === 'string' && Object.hasOwn(TICKET_MESSAGES, req.query.m) ? req.query.m : null;
    await renderTicket(req, res, reg, { message: key && TICKET_MESSAGES[key] });
  });

  router.get('/ticket', (req, res) => res.send(view.lookupPage({ user: req.user })));

  router.post('/ticket', lookupLimit, async (req, res) => {
    const reg = await registration.findTicket(db, req.body.code, req.body.contact);
    if (!reg) {
      // Same response whichever part was wrong, and nothing about the ticket.
      return res.status(404).send(view.lookupPage({ message: NOT_FOUND, values: req.body, user: req.user }));
    }
    res.redirect(303, ticketPath(reg.ticket_code));
  });

  router.post('/ticket/cancel', lookupLimit, async (req, res) => {
    const reg = await registration.findTicket(db, req.body.code, req.body.contact);
    if (!reg) return res.status(404).send(view.lookupPage({ message: NOT_FOUND, user: req.user }));
    try {
      await registration.cancel(db, reg.id);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      return renderTicket(req, res, await regs.findById(db, reg.id), { status: err.status, error: err.message });
    }
    res.redirect(303, `${ticketPath(reg.ticket_code)}&m=cancelled`);
  });

  return router;
}
