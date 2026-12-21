const pool = require('../../../config/database');
const foodLogService = require('./foodLogService');
const goalService = require('./goalService');
const { MEAL_TYPES } = require('../utils/foodValidators');

const round = (value) => Math.round(value * 100) / 100;
const NUTRIENTS = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];

function sum(logs) {
  return Object.fromEntries(NUTRIENTS.map((key) => [key, round(logs.reduce((total, log) => total + log[key], 0))]));
}

async function getDashboard(userId, date) {
  const [logs, goal, [[water]], [[weight]], [[profile]], [recent], [workouts]] = await Promise.all([
    foodLogService.listLogs(userId, date),
    goalService.getGoal(userId, date),
    pool.execute('SELECT COALESCE(SUM(amount_ml), 0) AS total FROM water_logs WHERE user_id = ? AND log_date = ?', [userId, date]),
    pool.execute(
      `SELECT weight_kg, measurement_date FROM body_metrics
       WHERE user_id = ? AND measurement_date <= ? ORDER BY measurement_date DESC LIMIT 1`,
      [userId, date],
    ),
    pool.execute('SELECT target_weight_kg FROM user_profiles WHERE user_id = ?', [userId]),
    // กิจกรรมล่าสุดจนถึงวันที่เลือก
    pool.execute(
      `(SELECT 'food' AS type, food_name AS label, calories_kcal AS value, log_date AS date, created_at AS at, id
          FROM food_logs WHERE user_id = ? AND log_date <= ? ORDER BY created_at DESC, id DESC LIMIT 6)
       UNION ALL
       (SELECT 'water', NULL, amount_ml, log_date, logged_at, id
          FROM water_logs WHERE user_id = ? AND log_date <= ? ORDER BY logged_at DESC, id DESC LIMIT 6)
       UNION ALL
       (SELECT 'weight', NULL, weight_kg, measurement_date, updated_at, id
          FROM body_metrics WHERE user_id = ? AND measurement_date <= ? ORDER BY updated_at DESC, id DESC LIMIT 6)
       UNION ALL
       (SELECT 'workout', name, 0, log_date, created_at, id
          FROM workout_logs WHERE user_id = ? AND log_date <= ? ORDER BY created_at DESC, id DESC LIMIT 6)
       ORDER BY at DESC, id DESC LIMIT 6`,
      [userId, date, userId, date, userId, date, userId, date],
    ),
    pool.execute(
      `SELECT l.id, l.name, COUNT(s.id) AS sets FROM workout_logs l
         LEFT JOIN workout_sets s ON s.log_id = l.id
        WHERE l.user_id = ? AND l.log_date = ? GROUP BY l.id ORDER BY l.id`,
      [userId, date],
    ),
  ]);

  return {
    date,
    goal,
    totals: sum(logs),
    meals: MEAL_TYPES.map((type) => {
      const items = logs.filter((log) => log.meal_type === type);
      return { type, calories_kcal: sum(items).calories_kcal, items: items.map((log) => log.food_name) };
    }),
    water_ml: Number(water.total),
    weight: {
      current_kg: weight ? Number(weight.weight_kg) : null,
      measured_on: weight?.measurement_date ?? null,
      target_kg: profile?.target_weight_kg ? Number(profile.target_weight_kg) : null,
    },
    workouts: workouts.map((row) => ({ id: row.id, name: row.name, sets: Number(row.sets) })),
    recent: recent.map(({ type, label, value, date: day }) => ({ type, label, value: Number(value), date: day })),
  };
}

module.exports = { getDashboard };
