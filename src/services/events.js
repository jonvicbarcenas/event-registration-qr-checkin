import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as audit from '../repositories/audit.js';
import { prefixFromTitle } from '../lib/codes.js';
import { addDays, manilaDate, manilaTime, fromManila } from '../lib/time.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';

export async function create(db, data, staffId) {
  return db.tx(async (q) => {
    const event = await events.insert(q, { ...data, codePrefix: prefixFromTitle(data.title) });
    await audit.record(q, { staffId, action: 'event_created', targetType: 'event', targetId: event.id, detail: event.title });
    return event;
  });
}

export async function update(db, id, data, staffId) {
  return db.tx(async (q) => {
    if (!(await events.lock(q, id))) throw new NotFoundError('That event does not exist.');
    const taken = await regs.countTaken(q, id);
    if (data.capacity < taken)
      throw new ValidationError({
        capacity: `${taken} people are already registered. Capacity cannot be lower than ${taken}.`,
      });
    const event = await events.update(q, id, data);
    await audit.record(q, {
      staffId,
      action: 'event_edited',
      targetType: 'event',
      targetId: id,
      detail: `${event.title} (${event.status}, capacity ${event.capacity})`,
    });
    return event;
  });
}

export async function close(db, id, staffId) {
  return db.tx(async (q) => {
    const event = await events.lock(q, id);
    if (!event) throw new NotFoundError('That event does not exist.');
    await events.setStatus(q, id, 'closed');
    await audit.record(q, { staffId, action: 'event_closed', targetType: 'event', targetId: id, detail: event.title });
  });
}

// Check-in only works on the event day. So that the demo stays testable on any
// day, seeded events marked is_demo move forward when their date has passed.
// Editing an event clears the flag; events you create are never touched.
const DEMO_OFFSETS = { 'Cebu Dev Meetup 2026': 0, 'Intro to PostgreSQL Workshop': 0, 'Mobile UI Clinic': 14 };

export async function rollDemoEvents(db, now = new Date()) {
  const today = manilaDate(now);
  const { rows } = await db.query('SELECT * FROM events WHERE is_demo');
  for (const e of rows) {
    const offset = DEMO_OFFSETS[e.title];
    // The seeded past and draft events are not in the list and stay put.
    if (offset === undefined || manilaDate(e.starts_at) >= today) continue;
    const date = addDays(today, offset);
    await db.query('UPDATE events SET starts_at = $2, ends_at = $3 WHERE id = $1', [
      e.id,
      fromManila(date, manilaTime(e.starts_at)),
      fromManila(date, manilaTime(e.ends_at)),
    ]);
  }
}
