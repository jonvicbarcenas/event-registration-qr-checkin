// Spot counts are always computed from registrations, never stored, so they
// cannot drift.
const WITH_COUNTS = `
  SELECT e.*,
    COUNT(r.id) FILTER (WHERE r.status IN ('confirmed','checked_in'))::int AS taken,
    COUNT(r.id) FILTER (WHERE r.status = 'checked_in')::int AS checked_in,
    COUNT(r.id) FILTER (WHERE r.status = 'confirmed')::int AS not_arrived,
    COUNT(r.id) FILTER (WHERE r.status = 'waitlisted')::int AS waitlisted,
    COUNT(r.id) FILTER (WHERE r.status = 'cancelled')::int AS cancelled
  FROM events e LEFT JOIN registrations r ON r.event_id = e.id`;

export async function listAll(q) {
  const { rows } = await q.query(`${WITH_COUNTS} GROUP BY e.id ORDER BY e.starts_at, e.id`);
  return rows;
}

export async function listPublished(q) {
  const { rows } = await q.query(
    `${WITH_COUNTS} WHERE e.status = 'published' GROUP BY e.id ORDER BY e.starts_at, e.id`,
  );
  return rows;
}

export async function findById(q, id) {
  const { rows } = await q.query(`${WITH_COUNTS} WHERE e.id = $1 GROUP BY e.id`, [id]);
  return rows[0] ?? null;
}

// Row lock. Every change that depends on capacity takes this first, so two
// requests for the same event queue up instead of both seeing a free spot.
export async function lock(q, id) {
  const { rows } = await q.query('SELECT * FROM events WHERE id = $1 FOR UPDATE', [id]);
  return rows[0] ?? null;
}

export async function insert(q, e) {
  const { rows } = await q.query(
    `INSERT INTO events (title, description, venue, starts_at, ends_at, capacity, status, code_prefix, is_demo)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [e.title, e.description, e.venue, e.startsAt, e.endsAt, e.capacity, e.status, e.codePrefix, e.isDemo ?? false],
  );
  return rows[0];
}

export async function update(q, id, e) {
  const { rows } = await q.query(
    `UPDATE events SET title=$2, description=$3, venue=$4, starts_at=$5, ends_at=$6,
       capacity=$7, status=$8, is_demo=FALSE
     WHERE id=$1 RETURNING *`,
    [id, e.title, e.description, e.venue, e.startsAt, e.endsAt, e.capacity, e.status],
  );
  return rows[0];
}

export async function setStatus(q, id, status) {
  await q.query('UPDATE events SET status = $2 WHERE id = $1', [id, status]);
}
