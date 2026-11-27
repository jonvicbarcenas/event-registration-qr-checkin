// Sign-in and the door: everything both roles may use.
import { Router } from 'express';
import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as auth from '../services/auth.js';
import * as checkin from '../services/checkin.js';
import { requireStaff, readToken, setSession, clearSession } from '../middleware/auth.js';
import { limiter } from '../middleware/security.js';
import { NotFoundError } from '../lib/errors.js';
import * as view from '../views/checkin.js';
import { id } from './params.js';

const home = (user) => (user.role === 'organizer' ? '/staff/dashboard' : '/staff/checkin');
// Only local staff paths, so "next" cannot send anyone to another site.
const safeNext = (next) => (typeof next === 'string' && /^\/staff\/[\w\-./]*$/.test(next) ? next : '');

export function staffRoutes(db) {
  const router = Router();
  const loginLimit = limiter({ minutes: 10, max: 10, onlyFailures: true });
  const checkinLimit = limiter({ minutes: 1, max: 120 });

  router.get('/staff', requireStaff, (req, res) => res.redirect(303, home(req.user)));

  router.get('/staff/login', (req, res) => {
    if (req.user) return res.redirect(303, home(req.user));
    res.send(view.loginPage({ next: safeNext(req.query.next) }));
  });

  router.post('/staff/login', loginLimit, async (req, res) => {
    const session = await auth.signIn(db, req.body.username, req.body.password);
    if (!session) {
      return res.status(401).send(
        view.loginPage({
          message: 'Wrong username or password.',
          username: req.body.username,
          next: safeNext(req.body.next),
        }),
      );
    }
    setSession(res, session.token);
    res.redirect(303, safeNext(req.body.next) || home(session.user));
  });

  router.post('/staff/logout', async (req, res) => {
    await auth.signOut(db, readToken(req));
    clearSession(res);
    res.redirect(303, '/staff/login');
  });

  router.get('/staff/checkin', requireStaff, async (req, res) => {
    const list = (await events.listAll(db)).filter((e) => e.status !== 'draft');
    res.send(view.chooseEventPage({ events: list, user: req.user }));
  });

  async function loadEvent(rawId) {
    const event = await events.findById(db, id(rawId));
    if (!event) throw new NotFoundError('That event does not exist.');
    return event;
  }

  router.get('/staff/checkin/:eventId', requireStaff, async (req, res) => {
    res.send(view.checkinPage({ event: await loadEvent(req.params.eventId), user: req.user }));
  });

  router.get('/staff/checkin/:eventId/counts', requireStaff, async (req, res) => {
    res.json(await checkin.counts(db, id(req.params.eventId)));
  });

  router.post('/staff/checkin/:eventId', requireStaff, checkinLimit, async (req, res) => {
    const eventId = id(req.params.eventId);
    const result = await checkin.checkIn(db, { eventId, code: req.body.code, staffId: req.user.id });
    // The script on the page asks for JSON. Without JavaScript the form still works.
    if (req.accepts(['html', 'json']) === 'json') {
      return res.json({ ...result, html: String(view.resultPanel(result)), counts: await checkin.counts(db, eventId) });
    }
    res.send(view.checkinPage({ event: await loadEvent(eventId), result, user: req.user }));
  });

  // Both roles can undo: the mistake happens at the door. It is always logged.
  router.post('/staff/registrations/:id/undo', requireStaff, async (req, res) => {
    const regId = id(req.params.id);
    const reg = await regs.findById(db, regId);
    if (!reg) throw new NotFoundError('That registration does not exist.');
    await checkin.undo(db, regId, req.user.id);
    const fromDoor = req.body.from === 'checkin' || req.user.role !== 'organizer';
    res.redirect(303, fromDoor ? `/staff/checkin/${reg.event_id}` : `/staff/events/${reg.event_id}/attendees?m=undone`);
  });

  return router;
}
