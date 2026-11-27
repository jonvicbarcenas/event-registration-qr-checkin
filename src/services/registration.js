import * as events from '../repositories/events.js';
import * as regs from '../repositories/registrations.js';
import * as audit from '../repositories/audit.js';
import { newTicketCode, normalizeCode } from '../lib/codes.js';
import { normalizeEmail } from '../lib/validation.js';
import { AppError, NotFoundError } from '../lib/errors.js';

const UNIQUE_VIOLATION = '23505';

export const spotsLeft = (event) => Math.max(0, event.capacity - event.taken);
export const hasEnded = (event, now = new Date()) => event.ends_at <= now;

/**
 * Returns { outcome, registration? } where outcome is one of
 * 'confirmed' | 'waitlisted' | 'full' | 'duplicate' | 'closed'.
 * Capacity is re-checked here, under a lock on the event row.
 */
export async function register(db, eventId, person, { joinWaitlist = false } = {}) {
  try {
    return await db.tx(async (q) => {
      const event = await events.lock(q, eventId);
      if (!event || event.status === 'draft') throw new NotFoundError('That event does not exist.');
      if (event.status !== 'published' || hasEnded(event)) return { outcome: 'closed' };

      if (await regs.findActiveByEmail(q, eventId, person.email)) return { outcome: 'duplicate' };

      const full = (await regs.countTaken(q, eventId)) >= event.capacity;
      if (full && !joinWaitlist) return { outcome: 'full' };
      const status = full ? 'waitlisted' : 'confirmed';

      const registration = await regs.insert(q, {
        eventId,
        ...person,
        ticketCode: newTicketCode(event.code_prefix),
        status,
      });
      return { outcome: status, registration };
    });
  } catch (err) {
    // Backstop: the partial unique index rejects a duplicate even without the check above.
    if (err.code === UNIQUE_VIOLATION && String(err.constraint ?? err.message).includes('one_active_per_email'))
      return { outcome: 'duplicate' };
    throw err;
  }
}

// Ticket code plus the email or mobile used to register. Any mismatch returns
// null, and the caller shows the same message for every kind of mismatch.
export async function findTicket(db, code, contact) {
  const registration = await regs.findByCode(db, normalizeCode(code));
  if (!registration) return null;
  const email = normalizeEmail(contact);
  const mobile = String(contact ?? '').replace(/[\s-]/g, '');
  return email && (registration.email === email || registration.mobile === mobile) ? registration : null;
}

/** staffId is null when the attendee cancels their own ticket. */
export async function cancel(db, registrationId, staffId = null) {
  return db.tx(async (q) => {
    const existing = await regs.findById(q, registrationId);
    if (!existing) throw new NotFoundError('That registration does not exist.');
    await events.lock(q, existing.event_id);

    const cancelled = await regs.cancel(q, registrationId);
    if (!cancelled) {
      const current = await regs.findById(q, registrationId);
      throw new AppError(
        current.status === 'checked_in'
          ? 'This ticket is already checked in, so it cannot be cancelled.'
          : 'This registration is already cancelled.',
        409,
      );
    }
    await audit.record(q, {
      staffId,
      action: 'registration_cancelled',
      targetType: 'registration',
      targetId: cancelled.id,
      detail: `${cancelled.full_name}${staffId ? '' : ' (cancelled by the attendee)'}`,
    });
    return cancelled;
  });
}

export async function promoteFirst(db, eventId, staffId) {
  return db.tx(async (q) => {
    const event = await events.lock(q, eventId);
    if (!event) throw new NotFoundError('That event does not exist.');
    if ((await regs.countTaken(q, eventId)) >= event.capacity)
      throw new AppError('There is no open spot. Cancel a registration or raise the capacity first.', 409);

    const next = await regs.firstWaitlisted(q, eventId);
    if (!next) throw new AppError('Nobody is on the waitlist.', 409);

    await regs.confirm(q, next.id);
    await audit.record(q, {
      staffId,
      action: 'waitlist_promoted',
      targetType: 'registration',
      targetId: next.id,
      detail: `${next.full_name} for ${event.title}`,
    });
    return { ...next, status: 'confirmed' };
  });
}
