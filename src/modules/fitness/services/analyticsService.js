// สถิติคำนวณจากรายการจริง ค่าเฉลี่ยคิดเฉพาะวันที่มีการบันทึก (วันที่ไม่ได้บันทึกไม่นับเป็น 0)
const pool = require('../../../config/database');
const { addDays } = require('../../../utils/date');

const NUTRIENTS = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
const round = (value) => Math.round(value * 10) / 10;

function listDates(from, to) {
  const dates = [];
  for (let date = from; date <= to; date = addDays(date, 1)) dates.push(date);
  return dates;
}

/** สัปดาห์เริ่มวันจันทร์ */
function weekStart(date) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}
const monthStart = (date) => `${date.slice(0, 7)}-01`;

function average(days, key) {
  const values = days.map((day) => day[key]).filter((value) => value !== null);
  return values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

function summarize(days) {
  const logged = days.filter((day) => day.calories_kcal !== null);
  const drank = days.filter((day) => day.water_ml !== null);
  return {
    days_logged: logged.length,
    total_calories_kcal: round(logged.reduce((sum, day) => sum + day.calories_kcal, 0)),
    averages: Object.fromEntries(NUTRIENTS.map((key) => [key, average(logged, key)])),
    water_days: drank.length,
    average_water_ml: average(drank, 'water_ml'),
  };
}

/** แบ่งกลุ่มตามสัปดาห์/เดือน; from-to คือส่วนที่อยู่ในช่วงที่เลือกจริง */
function groupBy(days, keyOf) {
  const groups = new Map();
  for (const day of days) {
    const key = keyOf(day.date);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(day);
  }
  return [...groups].map(([start, items]) => ({
    start, from: items[0].date, to: items.at(-1).date, ...summarize(items),
  }));
}

async function dailyData(userId, from, to) {
  const range = [userId, from, to];
  const [[food], [water], [goals]] = await Promise.all([
    pool.execute(
      `SELECT log_date, ${NUTRIENTS.map((key) => `SUM(${key}) AS ${key}`).join(', ')}
       FROM food_logs WHERE user_id = ? AND log_date BETWEEN ? AND ? GROUP BY log_date`,
      range,
    ),
    pool.execute(
      `SELECT log_date, SUM(amount_ml) AS total FROM water_logs
       WHERE user_id = ? AND log_date BETWEEN ? AND ? GROUP BY log_date`,
      range,
    ),
    pool.execute(
      `SELECT effective_date, calories_kcal, water_ml FROM nutrition_goals
       WHERE user_id = ? AND effective_date <= ? ORDER BY effective_date`,
      [userId, to],
    ),
  ]);
  const foodByDate = new Map(food.map((row) => [row.log_date, row]));
  const waterByDate = new Map(water.map((row) => [row.log_date, Number(row.total)]));

  let next = 0;
  let goal = null;
  return listDates(from, to).map((date) => {
    while (next < goals.length && goals[next].effective_date <= date) goal = goals[next++];
    const row = foodByDate.get(date);
    return {
      date,
      ...Object.fromEntries(NUTRIENTS.map((key) => [key, row ? round(Number(row[key])) : null])),
      water_ml: waterByDate.get(date) ?? null,
      calorie_goal_kcal: goal?.calories_kcal ? Number(goal.calories_kcal) : null,
      water_goal_ml: goal?.water_ml ?? null,
    };
  });
}

async function getSummary(userId, from, to) {
  const [days, [weights], [[profile]]] = await Promise.all([
    dailyData(userId, from, to),
    pool.execute(
      `SELECT measurement_date AS date, weight_kg FROM body_metrics
       WHERE user_id = ? AND measurement_date BETWEEN ? AND ? ORDER BY measurement_date`,
      [userId, from, to],
    ),
    pool.execute('SELECT target_weight_kg FROM user_profiles WHERE user_id = ?', [userId]),
  ]);
  return {
    from,
    to,
    ...summarize(days),
    days,
    weeks: groupBy(days, weekStart),
    months: groupBy(days, monthStart),
    weights: weights.map((row) => ({ date: row.date, weight_kg: Number(row.weight_kg) })),
    target_weight_kg: profile?.target_weight_kg ? Number(profile.target_weight_kg) : null,
  };
}

async function getWeekly(userId, today, count = 12) {
  const days = await dailyData(userId, addDays(weekStart(today), -7 * (count - 1)), today);
  return groupBy(days, weekStart);
}

async function getMonthly(userId, today, count = 12) {
  const first = new Date(`${monthStart(today)}T00:00:00Z`);
  first.setUTCMonth(first.getUTCMonth() - (count - 1));
  const days = await dailyData(userId, first.toISOString().slice(0, 10), today);
  return groupBy(days, monthStart);
}

module.exports = { getSummary, getWeekly, getMonthly };
