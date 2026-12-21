// สถิติการออกกำลังกายจากบันทึกจริงในฐานข้อมูล ทุกคำสั่งกรองด้วย user_id จาก session
// วอลุ่ม = Σ (ครั้ง × น้ำหนัก) เซ็ตน้ำหนักตัว (ไม่มีน้ำหนัก) นับเป็นเซ็ตและครั้ง แต่ไม่เพิ่มวอลุ่ม
const pool = require('../../../config/database');
const HttpError = require('../../../utils/httpError');
const { addDays } = require('../../../utils/date');

const round = (value) => Math.round(value * 100) / 100;
const weekStart = (date) => addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

async function getSummary(userId, from, to) {
  const [rows] = await pool.execute(
    `SELECT l.id AS log_id, l.log_date, s.exercise_id, e.name, e.muscle_group, s.reps, s.weight_kg
       FROM workout_logs l
       JOIN workout_sets s ON s.log_id = l.id
       JOIN exercises e ON e.id = s.exercise_id
      WHERE l.user_id = ? AND l.log_date BETWEEN ? AND ?`,
    [userId, from, to],
  );

  const sessions = new Set();
  const dates = new Set();
  const weeks = new Map();
  const muscles = new Map();
  const exercises = new Map();
  const bump = (map, key, init) => {
    if (!map.has(key)) map.set(key, init());
    return map.get(key);
  };
  const weekSessions = new Map();
  let reps = 0;
  let volume = 0;

  for (const row of rows) {
    const weight = row.weight_kg === null ? 0 : Number(row.weight_kg);
    const setVolume = row.reps * weight;
    sessions.add(row.log_id);
    dates.add(row.log_date);
    reps += row.reps;
    volume += setVolume;

    const week = bump(weeks, weekStart(row.log_date), () => ({ sets: 0, volume_kg: 0 }));
    week.sets += 1;
    week.volume_kg += setVolume;
    bump(weekSessions, weekStart(row.log_date), () => new Set()).add(row.log_id);

    const muscle = bump(muscles, row.muscle_group, () => ({ muscle_group: row.muscle_group, sets: 0, volume_kg: 0 }));
    muscle.sets += 1;
    muscle.volume_kg += setVolume;

    const exercise = bump(exercises, row.exercise_id, () => ({
      exercise_id: row.exercise_id, name: row.name, muscle_group: row.muscle_group,
      logs: new Set(), sets: 0, volume_kg: 0, max_weight_kg: null,
    }));
    exercise.logs.add(row.log_id);
    exercise.sets += 1;
    exercise.volume_kg += setVolume;
    if (row.weight_kg !== null) exercise.max_weight_kg = Math.max(exercise.max_weight_kg ?? 0, weight);
  }

  // ทุกสัปดาห์ในช่วง (สัปดาห์ที่ไม่ได้ซ้อมเป็น 0) ปลายช่วงตัดตามที่เลือกจริง
  const weekList = [];
  for (let start = weekStart(from); start <= to; start = addDays(start, 7)) {
    const data = weeks.get(start);
    weekList.push({
      start,
      from: start < from ? from : start,
      to: addDays(start, 6) > to ? to : addDays(start, 6),
      sessions: weekSessions.get(start)?.size ?? 0,
      sets: data?.sets ?? 0,
      volume_kg: round(data?.volume_kg ?? 0),
    });
  }

  const totalDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  const totalSets = rows.length;
  return {
    from,
    to,
    sessions: sessions.size,
    days_trained: dates.size,
    sets: totalSets,
    reps,
    volume_kg: round(volume),
    sessions_per_week: round((sessions.size / totalDays) * 7),
    weeks: weekList,
    muscle_groups: [...muscles.values()]
      .map((item) => ({ ...item, volume_kg: round(item.volume_kg), share: totalSets ? round((item.sets / totalSets) * 100) : 0 }))
      .sort((a, b) => b.sets - a.sets),
    exercises: [...exercises.values()]
      .map(({ logs, ...item }) => ({ ...item, sessions: logs.size, volume_kg: round(item.volume_kg) }))
      .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name, 'th'))
      .slice(0, 50),
  };
}

/** พัฒนาการของท่าหนึ่งทีละครั้งที่ซ้อม: น้ำหนักสูงสุด, 1RM โดยประมาณ (Epley), วอลุ่ม */
async function getExerciseProgress(userId, exerciseId, from, to) {
  const [[exercise]] = await pool.execute(
    'SELECT id, name FROM exercises WHERE id = ? AND (user_id IS NULL OR user_id = ?)',
    [exerciseId, userId],
  );
  if (!exercise) throw new HttpError(404, 'ไม่พบท่านี้');

  const [rows] = await pool.execute(
    `SELECT l.id AS log_id, l.log_date, s.reps, s.weight_kg
       FROM workout_sets s JOIN workout_logs l ON l.id = s.log_id
      WHERE l.user_id = ? AND s.exercise_id = ? AND l.log_date BETWEEN ? AND ?
      ORDER BY l.log_date, l.id, s.set_number`,
    [userId, exerciseId, from, to],
  );
  const sessions = new Map();
  for (const row of rows) {
    const weight = row.weight_kg === null ? null : Number(row.weight_kg);
    const entry = sessions.get(row.log_id) ?? { date: row.log_date, sets: 0, max_weight_kg: null, estimated_1rm_kg: null, volume_kg: 0, max_reps: 0 };
    entry.sets += 1;
    entry.max_reps = Math.max(entry.max_reps, row.reps);
    if (weight !== null && weight > 0) {
      entry.max_weight_kg = Math.max(entry.max_weight_kg ?? 0, weight);
      entry.estimated_1rm_kg = Math.max(entry.estimated_1rm_kg ?? 0, round(weight * (1 + row.reps / 30)));
      entry.volume_kg += row.reps * weight;
    }
    sessions.set(row.log_id, entry);
  }
  return {
    exercise,
    from,
    to,
    points: [...sessions.values()].map((entry) => ({ ...entry, volume_kg: round(entry.volume_kg) })),
  };
}

module.exports = { getSummary, getExerciseProgress };
