import { Router } from 'express';
import { waitUntil } from '@vercel/functions';
import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as staff from '../repositories/staff.js';
import * as audit from '../repositories/audit.js';
import * as eventService from '../services/events.js';
import * as registration from '../services/registration.js';
import { hashPassword } from '../services/auth.js';
import { sendTicketEmail } from '../services/email.js';
import { requireOrganizer } from '../middleware/auth.js';
import { validateEvent } from '../lib/validation.js';
import { toCsv, excelText } from '../lib/csv.js';
import { formatDateTime } from '../lib/time.js';
import { AppError, NotFoundError, ValidationError } from '../lib/errors.js';
import * as view from '../views/organizer.js';
import { id } from './params.js';

// Fixed messages chosen by key, so the URL cannot put text on the page.
const MESSAGES = {
  saved: 'Event saved.',
  closed: 'Event closed.',
  cancelled: 'Registration cancelled.',
  promoted: 'Moved from the waitlist. Their ticket now works.',
  undone: 'Check-in undone.',
  staff: 'Staff accounts updated.',
};
const message = (req) =>
  typeof req.query.m === 'string' && Object.hasOwn(MESSAGES, req.query.m) ? MESSAGES[req.query.m] : null;

export function organizerRoutes(db) {
  const router = Router();

  async function loadEvent(rawId) {
    const event = await events.findById(db, id(rawId));
    if (!event) throw new NotFoundError('That event does not exist.');
    return event;
  }

  router.get('/staff/dashboard', requireOrganizer, async (req, res) => {
    res.send(view.dashboardPage({ events: await events.listAll(db), user: req.user, message: message(req) }));
  });

  router.get('/staff/events/new', requireOrganizer, (req, res) => {
    res.send(view.eventFormPage({ user: req.user }));
  });

  router.post('/staff/events/new', requireOrganizer, async (req, res) => {
    const { values, errors, data } = validateEvent(req.body);
    if (!data) return res.status(422).send(view.eventFormPage({ values, errors, user: req.user }));
    await eventService.create(db, data, req.user.id);
    res.redirect(303, '/staff/dashboard?m=saved');
  });

  router.get('/staff/events/:id/edit', requireOrganizer, async (req, res) => {
    res.send(view.eventFormPage({ event: await loadEvent(req.params.id), user: req.user }));
  });

  router.post('/staff/events/:id/edit', requireOrganizer, async (req, res) => {
    const event = await loadEvent(req.params.id);
    const { values, errors, data } = validateEvent(req.body);
    const form = (fieldErrors) =>
      res.status(422).send(view.eventFormPage({ event, values, errors: fieldErrors, user: req.user }));
    if (!data) return form(errors);
    try {
      await eventService.update(db, event.id, data, req.user.id);
    } catch (err) {
      if (err instanceof ValidationError) return form(err.fields);
      throw err;
    }
    res.redirect(303, '/staff/dashboard?m=saved');
  });

  router.post('/staff/events/:id/close', requireOrganizer, async (req, res) => {
    await eventService.close(db, id(req.params.id), req.user.id);
    res.redirect(303, '/staff/dashboard?m=closed');
  });

  async function attendees(req, res, eventId, { status = 200, error } = {}) {
    const event = await loadEvent(eventId);
    const search = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
    res.status(status).send(
      view.attendeesPage({
        event,
        registrations: await regs.listForEvent(db, event.id, search),
        search,
        user: req.user,
        message: message(req),
        error,
      }),
    );
  }

  router.get('/staff/events/:id/attendees', requireOrganizer, (req, res) => attendees(req, res, req.params.id));

  router.post('/staff/events/:id/promote', requireOrganizer, async (req, res) => {
    const event = await loadEvent(req.params.id);
    try {
      const promoted = await registration.promoteFirst(db, event.id, req.user.id);
      waitUntil(sendTicketEmail('promoted', event, promoted));
    } catch (err) {
      if (!(err instanceof AppError) || err.status !== 409) throw err;
      return attendees(req, res, event.id, { status: 409, error: err.message });
    }
    res.redirect(303, `/staff/events/${event.id}/attendees?m=promoted`);
  });

  router.post('/staff/registrations/:id/cancel', requireOrganizer, async (req, res) => {
    const reg = await regs.findById(db, id(req.params.id));
    if (!reg) throw new NotFoundError('That registration does not exist.');
    try {
      await registration.cancel(db, reg.id, req.user.id);
    } catch (err) {
      if (!(err instanceof AppError) || err.status !== 409) throw err;
      return attendees(req, res, reg.event_id, { status: 409, error: err.message });
    }
    res.redirect(303, `/staff/events/${reg.event_id}/attendees?m=cancelled`);
  });

  router.get('/staff/events/:id/export.csv', requireOrganizer, async (req, res) => {
    const event = await loadEvent(req.params.id);
    const list = await regs.listForEvent(db, event.id);
    const csv = toCsv(
      ['Name', 'Email', 'Mobile', 'Ticket code', 'Status', 'Registered at (Cebu)', 'Checked in at (Cebu)'],
      list.map((r) => [
        r.full_name,
        r.email,
        excelText(r.mobile),
        r.ticket_code,
        r.status.replace('_', ' '),
        formatDateTime(r.registered_at),
        r.checked_in_at ? formatDateTime(r.checked_in_at) : '',
      ]),
    );
    res.attachment(`attendees-event-${event.id}.csv`).type('text/csv; charset=utf-8').send(csv);
  });

  router.get('/staff/audit', requireOrganizer, async (req, res) => {
    res.send(view.auditPage({ entries: await audit.list(db), user: req.user }));
  });

  async function staffList(req, res, extra = {}) {
    res.status(extra.status ?? 200).send(
      view.staffPage({ staff: await staff.list(db), user: req.user, message: message(req), ...extra }),
    );
  }

  router.get('/staff/users', requireOrganizer, (req, res) => staffList(req, res));

  router.post('/staff/users', requireOrganizer, async (req, res) => {
    const values = {
      name: String(req.body.name ?? '').trim(),
      username: String(req.body.username ?? '').trim().toLowerCase(),
      role: req.body.role === 'organizer' ? 'organizer' : 'door',
    };
    const password = String(req.body.password ?? '');
    const errors = {};
    if (!values.name || values.name.length > 100) errors.name = 'Enter a name.';
    if (!/^[a-z0-9._-]{3,40}$/.test(values.username))
      errors.username = 'Use 3 to 40 letters, numbers, dots, dashes or underscores.';
    else if (await staff.findByUsername(db, values.username)) errors.username = 'That username is taken.';
    // bcrypt ignores everything past 72 bytes.
    if (password.length < 10 || Buffer.byteLength(password) > 72) errors.password = 'Use 10 to 72 characters.';
    if (Object.keys(errors).length) return staffList(req, res, { status: 422, values, errors });

    const passwordHash = await hashPassword(password);
    await db.tx(async (q) => {
      const created = await staff.insert(q, { ...values, passwordHash });
      await audit.record(q, {
        staffId: req.user.id,
        action: 'staff_created',
        targetType: 'staff',
        targetId: created.id,
        detail: `${values.username} (${values.role})`,
      });
    });
    res.redirect(303, '/staff/users?m=staff');
  });

  router.post('/staff/users/:id/active', requireOrganizer, async (req, res) => {
    const staffId = id(req.params.id);
    if (staffId === req.user.id) throw new AppError('You cannot deactivate your own account.', 409);
    const active = req.body.active === '1';
    await db.tx(async (q) => {
      const changed = await staff.setActive(q, staffId, active);
      if (!changed) throw new NotFoundError('That account does not exist.');
      await audit.record(q, {
        staffId: req.user.id,
        action: active ? 'staff_reactivated' : 'staff_deactivated',
        targetType: 'staff',
        targetId: staffId,
        detail: changed.username,
      });
    });
    res.redirect(303, '/staff/users?m=staff');
  });

  return router;
}
