export async function countTaken(q, eventId) {
  const { rows } = await q.query(
    `SELECT COUNT(*)::int AS n FROM registrations WHERE event_id = $1 AND status IN ('confirmed','checked_in')`,
    [eventId],
  );
  return rows[0].n;
}

export async function findActiveByEmail(q, eventId, email) {
  const { rows } = await q.query(
    `SELECT * FROM registrations WHERE event_id = $1 AND email = $2 AND status <> 'cancelled'`,
    [eventId, email],
  );
  return rows[0] ?? null;
}

export async function insert(q, r) {
  const { rows } = await q.query(
    `INSERT INTO registrations (event_id, full_name, email, mobile, ticket_code, status)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [r.eventId, r.fullName, r.email, r.mobile, r.ticketCode, r.status],
  );
  return rows[0];
}

export async function findByCode(q, code) {
  const { rows } = await q.query('SELECT * FROM registrations WHERE ticket_code = $1', [code]);
  return rows[0] ?? null;
}

export async function findById(q, id) {
  const { rows } = await q.query('SELECT * FROM registrations WHERE id = $1', [id]);
  return rows[0] ?? null;
}

export async function waitlistPosition(q, id) {
  // Compare inside the database: a JavaScript Date would lose microseconds.
  const { rows } = await q.query(
    `SELECT COUNT(*)::int AS n FROM registrations other, registrations me
     WHERE me.id = $1 AND other.event_id = me.event_id AND other.status = 'waitlisted'
       AND (other.registered_at, other.id) <= (me.registered_at, me.id)`,
    [id],
  );
  return rows[0].n;
}

export async function firstWaitlisted(q, eventId) {
  const { rows } = await q.query(
    `SELECT * FROM registrations WHERE event_id = $1 AND status = 'waitlisted'
     ORDER BY registered_at, id LIMIT 1 FOR UPDATE`,
    [eventId],
  );
  return rows[0] ?? null;
}

export async function confirm(q, id) {
  await q.query(`UPDATE registrations SET status = 'confirmed' WHERE id = $1`, [id]);
}

// The status check is inside the UPDATE, so of two simultaneous scans only one
// can match the row. The other gets nothing back.
export async function checkIn(q, { code, eventId, staffId }) {
  const { rows } = await q.query(
    `UPDATE registrations SET status = 'checked_in', checked_in_at = now(), checked_in_by = $3
     WHERE ticket_code = $1 AND event_id = $2 AND status = 'confirmed' RETURNING *`,
    [code, eventId, staffId],
  );
  return rows[0] ?? null;
}

export async function undoCheckIn(q, id, staffId) {
  const { rows } = await q.query(
    `UPDATE registrations SET status = 'confirmed', checked_in_at = NULL, checked_in_by = NULL,
       undone_at = now(), undone_by = $2
     WHERE id = $1 AND status = 'checked_in' RETURNING *`,
    [id, staffId],
  );
  return rows[0] ?? null;
}

export async function cancel(q, id) {
  const { rows } = await q.query(
    `UPDATE registrations SET status = 'cancelled', cancelled_at = now()
     WHERE id = $1 AND status IN ('confirmed','waitlisted') RETURNING *`,
    [id],
  );
  return rows[0] ?? null;
}

export async function listForEvent(q, eventId, search = '') {
  const term = String(search).trim();
  // Escape LIKE wildcards so a search for "%" means a literal percent sign.
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  // Lets "cdm7k3p" find CDM-7K3P-....
  const compact = term.replace(/[^a-z0-9]/gi, '');
  const { rows } = await q.query(
    `SELECT r.*, u.name AS undone_by_name
     FROM registrations r LEFT JOIN staff_users u ON u.id = r.undone_by
     WHERE r.event_id = $1
       AND ($2 = '' OR r.full_name ILIKE $3 OR r.ticket_code ILIKE $3
            OR ($4 <> '' AND REPLACE(r.ticket_code, '-', '') ILIKE '%' || $4 || '%'))
     ORDER BY r.registered_at, r.id`,
    [eventId, term, like, compact],
  );
  return rows;
}
