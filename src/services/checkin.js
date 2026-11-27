import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as audit from '../repositories/audit.js';
import { normalizeCode } from '../lib/codes.js';
import { formatDay, formatDateTime, formatTime, isEventDay } from '../lib/time.js';
import { AppError, NotFoundError } from '../lib/errors.js';

// tone drives colour and icon on screen; title is always written out as well.
const result = (kind, tone, title, detail, extra = {}) => ({ kind, tone, title, detail, ...extra });

/**
 * Two checks, in order: does the code belong to this event, then what is its
 * status. Only a confirmed ticket, on the event day, is checked in.
 */
export async function checkIn(db, { eventId, code, staffId, now = new Date() }) {
  const ticketCode = normalizeCode(code);
  return db.tx(async (q) => {
    const event = await events.findById(q, eventId);
    if (!event) throw new NotFoundError('Choose an event first.');

    const found = await regs.findByCode(q, ticketCode);
    if (!found || found.event_id !== event.id)
      return result('invalid', 'bad', 'Invalid ticket', 'This code is not a ticket for this event.');

    if (found.status === 'confirmed' && !isEventDay(event, now))
      return result('wrong_day', 'bad', 'Not the event day', `This event is on ${formatDay(event.starts_at)}.`, {
        name: found.full_name,
      });

    if (found.status === 'confirmed') {
      const done = await regs.checkIn(q, { code: ticketCode, eventId: event.id, staffId });
      if (done) {
        await audit.record(q, {
          staffId,
          action: 'check_in',
          targetType: 'registration',
          targetId: done.id,
          detail: `${done.full_name} for ${event.title}`,
        });
        return result('checked_in', 'good', 'Checked in', `Checked in at ${formatTime(done.checked_in_at)}.`, {
          name: done.full_name,
          registrationId: done.id,
        });
      }
    }

    // Re-read: another device may have changed the row a moment ago.
    const current = await regs.findById(q, found.id);
    const extra = { name: current.full_name, registrationId: current.id };
    if (current.status === 'checked_in')
      return result('already', 'warn', 'Already checked in', `First checked in ${formatDateTime(current.checked_in_at)}.`, extra);
    if (current.status === 'waitlisted')
      return result('waitlisted', 'bad', 'On waitlist — not confirmed', 'This person does not have a spot yet.', extra);
    return result('cancelled', 'bad', 'Cancelled', 'This ticket was cancelled.', extra);
  });
}

export async function undo(db, registrationId, staffId) {
  return db.tx(async (q) => {
    const undone = await regs.undoCheckIn(q, registrationId, staffId);
    if (!undone) throw new AppError('That ticket is not checked in.', 409);
    await audit.record(q, {
      staffId,
      action: 'check_in_undone',
      targetType: 'registration',
      targetId: undone.id,
      detail: undone.full_name,
    });
    return undone;
  });
}

export async function counts(db, eventId) {
  const event = await events.findById(db, eventId);
  if (!event) throw new NotFoundError('That event does not exist.');
  return { checkedIn: event.checked_in, registered: event.taken };
}
