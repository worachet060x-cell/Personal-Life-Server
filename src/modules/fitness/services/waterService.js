const pool = require('../../../config/database');
const goalService = require('./goalService');
const HttpError = require('../../../utils/httpError');

const HISTORY_DAYS = 14;

function daysBefore(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - days);
  return value.toISOString().slice(0, 10);
}

/** รายการของวันนั้น ยอดรวม เป้าหมาย และยอดรายวันย้อนหลัง 14 วัน (วันที่ไม่ได้บันทึก = 0) */
async function getDay(userId, date) {
  const from = daysBefore(date, HISTORY_DAYS - 1);
  const [[logs], [totals], goal] = await Promise.all([
    pool.execute(
      'SELECT id, amount_ml, logged_at FROM water_logs WHERE user_id = ? AND log_date = ? ORDER BY id DESC',
      [userId, date],
    ),
    pool.execute(
      `SELECT log_date, SUM(amount_ml) AS total FROM water_logs
       WHERE user_id = ? AND log_date BETWEEN ? AND ? GROUP BY log_date`,
      [userId, from, date],
    ),
    goalService.getGoal(userId, date),
  ]);
  const byDate = new Map(totals.map((row) => [row.log_date, Number(row.total)]));
  const history = Array.from({ length: HISTORY_DAYS }, (_, index) => {
    const day = daysBefore(date, HISTORY_DAYS - 1 - index);
    return { date: day, total_ml: byDate.get(day) ?? 0 };
  });
  return { date, logs, total_ml: byDate.get(date) ?? 0, goal_ml: goal?.water_ml ?? null, history };
}

async function createLog(userId, { amount_ml: amount, log_date: date }) {
  const [result] = await pool.execute(
    'INSERT INTO water_logs (user_id, log_date, amount_ml) VALUES (?, ?, ?)',
    [userId, date, amount],
  );
  return { id: result.insertId, amount_ml: amount, log_date: date };
}

async function updateLog(userId, id, { amount_ml: amount }) {
  const [result] = await pool.execute(
    'UPDATE water_logs SET amount_ml = ? WHERE id = ? AND user_id = ?',
    [amount, id, userId],
  );
  // mysql2 นับแถวที่ตรงเงื่อนไข จึงเป็น 0 เฉพาะเมื่อไม่พบ
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบรายการนี้');
  return { id, amount_ml: amount };
}

async function deleteLog(userId, id) {
  const [result] = await pool.execute('DELETE FROM water_logs WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบรายการนี้');
}

module.exports = { getDay, createLog, updateLog, deleteLog };
