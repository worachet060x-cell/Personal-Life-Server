// สถิติคำนวณจากกิจกรรมที่ยืนยันแล้วเท่านั้น ไม่มีข้อมูล = null (ไม่เดาค่า)
const pool = require('../../../config/database');
const { addDays } = require('../../../utils/date');
const { paceSecondsPerKm } = require('../utils/pace');

const RECENT_LIMIT = 5;
const COLUMNS = `id, activity_date, start_time, distance_m, duration_s, calories_kcal, avg_pace_s_km,
  avg_hr, max_hr, avg_cadence, vo2max`;

/** สัปดาห์เริ่มวันจันทร์ */
function weekStart(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}
const monthStart = (date) => `${date.slice(0, 7)}-01`;
const nextMonth = (date) => monthStart(addDays(monthStart(date), 32));

const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] ?? 0), 0);

function present(row) {
  return {
    ...row,
    vo2max: row.vo2max === null ? null : Number(row.vo2max),
    // ค่าที่อ่านจากนาฬิกามาก่อน ถ้าไม่มีจึงคำนวณจากระยะและเวลา
    avg_pace_s_km: row.avg_pace_s_km ?? paceSecondsPerKm(row.distance_m, row.duration_s),
  };
}

function totals(rows) {
  // pace เฉลี่ยและ HR เฉลี่ยคิดเฉพาะกิจกรรมที่มีค่าครบ และถ่วงน้ำหนักด้วยระยะ/เวลา
  const paced = rows.filter((row) => row.distance_m && row.duration_s);
  const withHr = rows.filter((row) => row.avg_hr && row.duration_s);
  const hrSeconds = sum(withHr, 'duration_s');
  return {
    activities: rows.length,
    distance_m: sum(rows, 'distance_m'),
    duration_s: sum(rows, 'duration_s'),
    avg_pace_s_km: paceSecondsPerKm(sum(paced, 'distance_m'), sum(paced, 'duration_s')),
    avg_hr: hrSeconds ? Math.round(withHr.reduce((t, row) => t + row.avg_hr * row.duration_s, 0) / hrSeconds) : null,
  };
}

/** ช่วงสัปดาห์/เดือนทั้งหมดใน from-to รวมช่วงที่ไม่ได้วิ่ง (ระยะ 0) */
function series(rows, from, to, startOf, next) {
  const groups = new Map();
  for (let start = startOf(from); start <= to; start = next(start)) {
    groups.set(start, { start, activities: 0, distance_m: 0 });
  }
  for (const row of rows) {
    const group = groups.get(startOf(row.activity_date));
    group.activities += 1;
    group.distance_m += row.distance_m ?? 0;
  }
  return [...groups.values()];
}

async function getDashboard(userId, { from, to }, today) {
  const since = async (start) => {
    const [[row]] = await pool.execute(
      `SELECT COUNT(*) AS activities, COALESCE(SUM(distance_m), 0) AS distance_m
       FROM running_activities WHERE user_id = ? AND activity_date BETWEEN ? AND ?`,
      [userId, start, today],
    );
    return { from: start, activities: Number(row.activities), distance_m: Number(row.distance_m) };
  };

  const [[rows], week, month, allTime] = await Promise.all([
    pool.execute(
      `SELECT ${COLUMNS} FROM running_activities
       WHERE user_id = ? AND activity_date BETWEEN ? AND ?
       ORDER BY activity_date DESC, start_time DESC, id DESC`,
      [userId, from, to],
    ),
    since(weekStart(today)),
    since(monthStart(today)),
    since('2000-01-01'),
  ]);
  const activities = rows.map(present);

  return {
    from,
    to,
    totals: totals(activities),
    all_time: { activities: allTime.activities, distance_m: allTime.distance_m },
    this_week: week,
    this_month: month,
    weeks: series(activities, from, to, weekStart, (date) => addDays(date, 7)),
    months: series(activities, from, to, monthStart, nextMonth),
    recent: activities.slice(0, RECENT_LIMIT),
    latest: activities[0] ?? null,
  };
}

module.exports = { getDashboard };
