// อาหารกลางจาก database/seeds/foods.json: เพิ่มเฉพาะชื่อที่ยังไม่มี ไม่เขียนทับของเดิม
const data = require('../database/seeds/foods.json');

async function seedFoods(pool) {
  const [rows] = await pool.execute('SELECT name FROM food_items WHERE user_id IS NULL');
  const existing = new Set(rows.map((row) => row.name));
  const missing = [...data.dishes, ...data.basics].filter(([name]) => !existing.has(name));

  for (const food of missing) {
    await pool.execute(
      `INSERT INTO food_items (user_id, name, serving_size, serving_unit, calories_kcal, protein_g, carbs_g, fat_g)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?)`,
      food,
    );
  }
  return missing.length;
}

module.exports = { seedFoods };
