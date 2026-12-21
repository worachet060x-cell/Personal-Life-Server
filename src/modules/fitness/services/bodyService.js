const pool = require('../../../config/database');
const HttpError = require('../../../utils/httpError');

const NUMERIC = ['weight_kg', 'waist_cm', 'chest_cm', 'arm_cm', 'thigh_cm', 'body_fat_pct'];
const FIELDS = ['measurement_date', ...NUMERIC, 'notes'];
const SELECT = `SELECT id, ${FIELDS.join(', ')} FROM body_metrics`;
const DUPLICATE = 'มีข้อมูลของวันที่นี้แล้ว ให้กดแก้ไขรายการเดิม';

function present(row) {
  for (const key of NUMERIC) row[key] = row[key] === null ? null : Number(row[key]);
  return row;
}

async function list(userId) {
  const [rows] = await pool.execute(`${SELECT} WHERE user_id = ? ORDER BY measurement_date DESC`, [userId]);
  const [[profile]] = await pool.execute('SELECT target_weight_kg FROM user_profiles WHERE user_id = ?', [userId]);
  return {
    metrics: rows.map(present),
    target_weight_kg: profile?.target_weight_kg ? Number(profile.target_weight_kg) : null,
  };
}

async function getOne(userId, id) {
  const [[row]] = await pool.execute(`${SELECT} WHERE id = ? AND user_id = ?`, [id, userId]);
  if (!row) throw new HttpError(404, 'ไม่พบรายการนี้');
  return present(row);
}

function onDuplicate(error) {
  if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, DUPLICATE, { measurement_date: DUPLICATE });
  throw error;
}

async function create(userId, metric) {
  const [result] = await pool.execute(
    `INSERT INTO body_metrics (user_id, ${FIELDS.join(', ')}) VALUES (?, ${FIELDS.map(() => '?').join(', ')})`,
    [userId, ...FIELDS.map((key) => metric[key])],
  ).catch(onDuplicate);
  return getOne(userId, result.insertId);
}

async function update(userId, id, metric) {
  await getOne(userId, id);
  await pool.execute(
    `UPDATE body_metrics SET ${FIELDS.map((key) => `${key} = ?`).join(', ')} WHERE id = ? AND user_id = ?`,
    [...FIELDS.map((key) => metric[key]), id, userId],
  ).catch(onDuplicate);
  return getOne(userId, id);
}

async function remove(userId, id) {
  const [result] = await pool.execute('DELETE FROM body_metrics WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบรายการนี้');
}

module.exports = { list, create, update, remove };
