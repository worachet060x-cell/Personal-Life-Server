// ท่ากลางจาก database/seeds/exercises.json: เพิ่มเฉพาะชื่อที่ยังไม่มี ไม่เขียนทับของเดิม
const { exercises } = require('../database/seeds/exercises.json');

async function seedExercises(pool) {
  const [rows] = await pool.execute('SELECT name FROM exercises WHERE user_id IS NULL');
  const existing = new Set(rows.map((row) => row.name));
  const missing = exercises.filter(([name]) => !existing.has(name));
  for (const exercise of missing) {
    await pool.execute('INSERT INTO exercises (user_id, name, muscle_group, equipment) VALUES (NULL, ?, ?, ?)', exercise);
  }
  return missing.length;
}

module.exports = { seedExercises };
