export async function findByUsername(q, username) {
  const { rows } = await q.query('SELECT * FROM staff_users WHERE username = $1', [username]);
  return rows[0] ?? null;
}

export async function list(q) {
  const { rows } = await q.query('SELECT id, name, username, role, active FROM staff_users ORDER BY id');
  return rows;
}

export async function count(q) {
  const { rows } = await q.query('SELECT COUNT(*)::int AS n FROM staff_users');
  return rows[0].n;
}

export async function insert(q, { name, username, passwordHash, role }) {
  const { rows } = await q.query(
    'INSERT INTO staff_users (name, username, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id',
    [name, username, passwordHash, role],
  );
  return rows[0];
}

export async function setActive(q, id, active) {
  const { rows } = await q.query('UPDATE staff_users SET active = $2 WHERE id = $1 RETURNING username', [id, active]);
  if (!active) await q.query('DELETE FROM sessions WHERE staff_user_id = $1', [id]);
  return rows[0] ?? null;
}

export async function createSession(q, tokenHash, staffId, expiresAt) {
  await q.query('DELETE FROM sessions WHERE expires_at < now()');
  await q.query('INSERT INTO sessions (token_hash, staff_user_id, expires_at) VALUES ($1,$2,$3)', [
    tokenHash,
    staffId,
    expiresAt,
  ]);
}

export async function findBySession(q, tokenHash) {
  const { rows } = await q.query(
    `SELECT u.id, u.name, u.username, u.role FROM sessions s
     JOIN staff_users u ON u.id = s.staff_user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [tokenHash],
  );
  return rows[0] ?? null;
}

export async function deleteSession(q, tokenHash) {
  await q.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
}
