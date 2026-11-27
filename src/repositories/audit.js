export async function record(q, { staffId = null, action, targetType, targetId, detail = '' }) {
  await q.query(
    'INSERT INTO audit_logs (staff_user_id, action, target_type, target_id, detail) VALUES ($1,$2,$3,$4,$5)',
    [staffId, action, targetType, targetId, detail],
  );
}

export async function list(q, limit = 200) {
  const { rows } = await q.query(
    `SELECT a.*, u.name AS staff_name FROM audit_logs a
     LEFT JOIN staff_users u ON u.id = a.staff_user_id
     ORDER BY a.created_at DESC, a.id DESC LIMIT $1`,
    [limit],
  );
  return rows;
}
