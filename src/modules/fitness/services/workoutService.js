// Workout Planner: ทุกฟังก์ชันรับ userId จาก session เท่านั้น ไม่มีการคำนวณแคลอรี่จากการซ้อม
const pool = require('../../../config/database');
const HttpError = require('../../../utils/httpError');

const round = (value) => Math.round(value * 100) / 100;

// ---------- ท่า ----------
async function listExercises(userId, { q, muscle, mine }) {
  const conditions = ['is_active = 1', mine ? 'user_id = ?' : '(user_id IS NULL OR user_id = ?)'];
  const params = [userId];
  if (q) { conditions.push('name LIKE ?'); params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`); }
  if (muscle) { conditions.push('muscle_group = ?'); params.push(muscle); }
  const [rows] = await pool.execute(
    `SELECT id, name, muscle_group, equipment, user_id IS NOT NULL AS is_own
       FROM exercises WHERE ${conditions.join(' AND ')} ORDER BY muscle_group, name LIMIT 300`,
    params,
  );
  return rows.map((row) => ({ ...row, is_own: Boolean(row.is_own) }));
}

async function createExercise(userId, data) {
  const [result] = await pool.execute(
    'INSERT INTO exercises (user_id, name, muscle_group, equipment) VALUES (?, ?, ?, ?)',
    [userId, data.name, data.muscle_group, data.equipment],
  );
  return { id: result.insertId, ...data, is_own: true };
}

async function updateExercise(userId, id, data) {
  const [result] = await pool.execute(
    'UPDATE exercises SET name = ?, muscle_group = ?, equipment = ? WHERE id = ? AND user_id = ? AND is_active = 1',
    [data.name, data.muscle_group, data.equipment, id, userId],
  );
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบท่านี้');
  return { id, ...data, is_own: true };
}

async function deleteExercise(userId, id) {
  const [result] = await pool.execute('UPDATE exercises SET is_active = 0 WHERE id = ? AND user_id = ? AND is_active = 1', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบท่านี้');
}

/** FK ไม่ตรวจเจ้าของ: ท่าที่อ้างต้องเป็นท่ากลางหรือของตัวเอง */
async function assertUsable(db, userId, exerciseIds) {
  const ids = [...new Set(exerciseIds)];
  if (!ids.length) return;
  const [rows] = await db.execute(
    `SELECT id FROM exercises WHERE is_active = 1 AND (user_id IS NULL OR user_id = ?) AND id IN (${ids.map(() => '?').join(',')})`,
    [userId, ...ids],
  );
  if (rows.length !== ids.length) throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { exercises: 'มีท่าที่ไม่พบหรือใช้ไม่ได้' });
}

// ---------- แผน ----------
async function loadPlans(userId, planId) {
  const [plans] = await pool.execute(
    `SELECT id, name FROM workout_plans WHERE user_id = ? ${planId ? 'AND id = ?' : ''} ORDER BY id DESC`,
    planId ? [userId, planId] : [userId],
  );
  if (!plans.length) return [];
  const ids = plans.map((plan) => plan.id);
  const [rows] = await pool.execute(
    `SELECT d.plan_id, d.id AS day_id, d.name AS day_name, d.weekday, d.position AS day_position,
            w.exercise_id, e.name AS exercise_name, w.target_sets, w.target_reps, w.rest_seconds, w.position
       FROM workout_days d
       LEFT JOIN workout_exercises w ON w.day_id = d.id
       LEFT JOIN exercises e ON e.id = w.exercise_id
      WHERE d.plan_id IN (${ids.map(() => '?').join(',')})
      ORDER BY d.plan_id, d.position, w.position`,
    ids,
  );
  const result = plans.map((plan) => ({ ...plan, days: [] }));
  for (const row of rows) {
    const plan = result.find((item) => item.id === row.plan_id);
    let day = plan.days.find((item) => item.id === row.day_id);
    if (!day) {
      day = { id: row.day_id, name: row.day_name, weekday: row.weekday, exercises: [] };
      plan.days.push(day);
    }
    if (row.exercise_id) {
      day.exercises.push({
        exercise_id: row.exercise_id, name: row.exercise_name,
        target_sets: row.target_sets, target_reps: row.target_reps, rest_seconds: row.rest_seconds,
      });
    }
  }
  return result;
}

const listPlans = (userId) => loadPlans(userId);

async function getPlan(userId, id) {
  const [plan] = await loadPlans(userId, id);
  if (!plan) throw new HttpError(404, 'ไม่พบแผนนี้');
  return plan;
}

async function writeDays(connection, planId, days) {
  for (const [dayIndex, day] of days.entries()) {
    const [dayResult] = await connection.execute(
      'INSERT INTO workout_days (plan_id, position, name, weekday) VALUES (?, ?, ?, ?)',
      [planId, dayIndex, day.name, day.weekday],
    );
    for (const [index, item] of day.exercises.entries()) {
      await connection.execute(
        `INSERT INTO workout_exercises (day_id, exercise_id, position, target_sets, target_reps, rest_seconds)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [dayResult.insertId, item.exercise_id, index, item.target_sets, item.target_reps, item.rest_seconds],
      );
    }
  }
}

async function inTransaction(task) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await task(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function createPlan(userId, plan) {
  const id = await inTransaction(async (connection) => {
    await assertUsable(connection, userId, plan.days.flatMap((day) => day.exercises.map((e) => e.exercise_id)));
    const [result] = await connection.execute('INSERT INTO workout_plans (user_id, name) VALUES (?, ?)', [userId, plan.name]);
    await writeDays(connection, result.insertId, plan.days);
    return result.insertId;
  });
  return getPlan(userId, id);
}

async function updatePlan(userId, id, plan) {
  await inTransaction(async (connection) => {
    await assertUsable(connection, userId, plan.days.flatMap((day) => day.exercises.map((e) => e.exercise_id)));
    const [[owned]] = await connection.execute('SELECT id FROM workout_plans WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
    if (!owned) throw new HttpError(404, 'ไม่พบแผนนี้');
    await connection.execute('UPDATE workout_plans SET name = ? WHERE id = ?', [plan.name, id]);
    await connection.execute('DELETE FROM workout_days WHERE plan_id = ?', [id]); // บันทึกการซ้อมเก่าเหลือ plan_day_id = NULL
    await writeDays(connection, id, plan.days);
  });
  return getPlan(userId, id);
}

async function deletePlan(userId, id) {
  const [result] = await pool.execute('DELETE FROM workout_plans WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบแผนนี้');
}

// ---------- บันทึกการซ้อม ----------
const SESSION_SUMMARY = `
  SELECT l.id, l.log_date, l.name, COUNT(s.id) AS sets,
         COUNT(DISTINCT s.exercise_id) AS exercises,
         COALESCE(SUM(s.reps * COALESCE(s.weight_kg, 0)), 0) AS volume_kg
    FROM workout_logs l LEFT JOIN workout_sets s ON s.log_id = l.id`;

const toSummary = (row) => ({
  id: row.id, log_date: row.log_date, name: row.name,
  sets: Number(row.sets), exercises: Number(row.exercises), volume_kg: round(Number(row.volume_kg)),
});

async function listSessions(userId, from, to) {
  const [rows] = await pool.execute(
    `${SESSION_SUMMARY} WHERE l.user_id = ? AND l.log_date BETWEEN ? AND ?
      GROUP BY l.id ORDER BY l.log_date DESC, l.id DESC`,
    [userId, from, to],
  );
  return rows.map(toSummary);
}

async function getSession(userId, id) {
  const [[log]] = await pool.execute(
    'SELECT id, log_date, name, notes, plan_day_id FROM workout_logs WHERE id = ? AND user_id = ?',
    [id, userId],
  );
  if (!log) throw new HttpError(404, 'ไม่พบบันทึกนี้');
  const [rows] = await pool.execute(
    `SELECT s.exercise_id, e.name AS exercise_name, s.exercise_position, s.reps, s.weight_kg
       FROM workout_sets s JOIN exercises e ON e.id = s.exercise_id
      WHERE s.log_id = ? ORDER BY s.exercise_position, s.set_number`,
    [id],
  );
  const exercises = [];
  for (const row of rows) {
    let item = exercises.find((entry) => entry.position === row.exercise_position);
    if (!item) {
      item = { position: row.exercise_position, exercise_id: row.exercise_id, name: row.exercise_name, sets: [] };
      exercises.push(item);
    }
    item.sets.push({ reps: row.reps, weight_kg: row.weight_kg === null ? null : Number(row.weight_kg) });
  }
  return { ...log, exercises: exercises.map(({ position, ...rest }) => rest) };
}

async function writeSets(connection, logId, exercises) {
  for (const [position, item] of exercises.entries()) {
    for (const [index, set] of item.sets.entries()) {
      await connection.execute(
        'INSERT INTO workout_sets (log_id, exercise_id, exercise_position, set_number, reps, weight_kg) VALUES (?, ?, ?, ?, ?, ?)',
        [logId, item.exercise_id, position, index + 1, set.reps, set.weight_kg],
      );
    }
  }
}

async function checkPlanDay(db, userId, dayId) {
  if (!dayId) return;
  const [[row]] = await db.execute(
    'SELECT d.id FROM workout_days d JOIN workout_plans p ON p.id = d.plan_id WHERE d.id = ? AND p.user_id = ?',
    [dayId, userId],
  );
  if (!row) throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { plan_day_id: 'ไม่พบวันของแผนนี้' });
}

async function createSession(userId, data) {
  const id = await inTransaction(async (connection) => {
    await assertUsable(connection, userId, data.exercises.map((e) => e.exercise_id));
    await checkPlanDay(connection, userId, data.plan_day_id);
    const [result] = await connection.execute(
      'INSERT INTO workout_logs (user_id, log_date, name, plan_day_id, notes) VALUES (?, ?, ?, ?, ?)',
      [userId, data.log_date, data.name, data.plan_day_id, data.notes],
    );
    await writeSets(connection, result.insertId, data.exercises);
    return result.insertId;
  });
  return getSession(userId, id);
}

async function updateSession(userId, id, data) {
  await inTransaction(async (connection) => {
    await assertUsable(connection, userId, data.exercises.map((e) => e.exercise_id));
    await checkPlanDay(connection, userId, data.plan_day_id);
    const [[owned]] = await connection.execute('SELECT id FROM workout_logs WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
    if (!owned) throw new HttpError(404, 'ไม่พบบันทึกนี้');
    await connection.execute(
      'UPDATE workout_logs SET log_date = ?, name = ?, plan_day_id = ?, notes = ? WHERE id = ?',
      [data.log_date, data.name, data.plan_day_id, data.notes, id],
    );
    await connection.execute('DELETE FROM workout_sets WHERE log_id = ?', [id]);
    await writeSets(connection, id, data.exercises);
  });
  return getSession(userId, id);
}

async function deleteSession(userId, id) {
  const [result] = await pool.execute('DELETE FROM workout_logs WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบบันทึกนี้');
}

/** สถิติส่วนตัวต่อท่า: น้ำหนักสูงสุด (ครั้งที่ทำได้ที่น้ำหนักนั้น) และ 1RM โดยประมาณสูตร Epley */
async function personalRecords(userId) {
  const [rows] = await pool.execute(
    `SELECT s.exercise_id, e.name, s.reps, s.weight_kg, l.log_date
       FROM workout_sets s
       JOIN workout_logs l ON l.id = s.log_id
       JOIN exercises e ON e.id = s.exercise_id
      WHERE l.user_id = ? AND s.weight_kg > 0
      ORDER BY l.log_date, l.id`,
    [userId],
  );
  const best = new Map();
  for (const row of rows) {
    const weight = Number(row.weight_kg);
    const estimate = weight * (1 + row.reps / 30);
    const entry = best.get(row.exercise_id) ?? { exercise_id: row.exercise_id, name: row.name, max_weight_kg: 0, reps: 0, date: null, estimated_1rm_kg: 0 };
    if (weight > entry.max_weight_kg || (weight === entry.max_weight_kg && row.reps > entry.reps)) {
      Object.assign(entry, { max_weight_kg: weight, reps: row.reps, date: row.log_date });
    }
    entry.estimated_1rm_kg = Math.max(entry.estimated_1rm_kg, round(estimate));
    best.set(row.exercise_id, entry);
  }
  return [...best.values()].sort((a, b) => a.name.localeCompare(b.name, 'th'));
}

module.exports = {
  listExercises, createExercise, updateExercise, deleteExercise,
  listPlans, getPlan, createPlan, updatePlan, deletePlan,
  listSessions, getSession, createSession, updateSession, deleteSession, personalRecords,
};
