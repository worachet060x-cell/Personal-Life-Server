// ทุก query มี user_id จาก session ; รายการของคนอื่นตอบ 404
const pool = require('../../../config/database');
const foodService = require('./foodService');
const HttpError = require('../../../utils/httpError');

const NUMERIC = ['quantity', 'serving_size', 'calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
const SELECT = `SELECT id, food_item_id, log_date, meal_type, food_name, quantity, serving_size, serving_unit,
  calories_kcal, protein_g, carbs_g, fat_g FROM food_logs`;

function present(row) {
  for (const key of NUMERIC) row[key] = Number(row[key]);
  return row;
}

// กันค่าคำนวณล้นคอลัมน์ เช่น กรอกกรัมในช่องจำนวนจาน
function assertReasonable(food, quantity) {
  const factor = quantity / food.serving_size;
  const tooBig = food.calories_kcal * factor > 20000
    || [food.protein_g, food.carbs_g, food.fat_g].some((value) => value * factor > 5000);
  if (tooBig) {
    throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { quantity: 'ปริมาณมากผิดปกติ ตรวจหน่วยอีกครั้ง' });
  }
}

async function listLogs(userId, date) {
  const [rows] = await pool.execute(`${SELECT} WHERE user_id = ? AND log_date = ? ORDER BY id`, [userId, date]);
  return rows.map(present);
}

async function getLog(userId, id) {
  const [[row]] = await pool.execute(`${SELECT} WHERE id = ? AND user_id = ?`, [id, userId]);
  if (!row) throw new HttpError(404, 'ไม่พบรายการนี้');
  return present(row);
}

async function createLog(userId, { entry, foodItemId, food, saveToMyFoods }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // อาหารจากฐานข้อมูล: ใช้ค่าจาก server เท่านั้น ไม่เชื่อค่าที่ client ส่งมา
    const source = foodItemId ? await foodService.getFood(userId, foodItemId, connection) : food;
    assertReasonable(source, entry.quantity);

    let linkedId = foodItemId ?? null;
    if (!foodItemId && saveToMyFoods) linkedId = await foodService.insertFood(userId, food, connection);

    const [result] = await connection.execute(
      `INSERT INTO food_logs (user_id, food_item_id, log_date, meal_type, food_name, quantity, serving_size,
         serving_unit, calories_per_serving, protein_per_serving, carbs_per_serving, fat_per_serving)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId, linkedId, entry.log_date, entry.meal_type, source.name, entry.quantity, source.serving_size,
        source.serving_unit, source.calories_kcal, source.protein_g, source.carbs_g, source.fat_g],
    );
    await connection.commit();
    return getLog(userId, result.insertId);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function updateLog(userId, id, entry) {
  const [[row]] = await pool.execute(
    `SELECT serving_size, calories_per_serving AS calories_kcal, protein_per_serving AS protein_g,
       carbs_per_serving AS carbs_g, fat_per_serving AS fat_g
     FROM food_logs WHERE id = ? AND user_id = ?`,
    [id, userId],
  );
  if (!row) throw new HttpError(404, 'ไม่พบรายการนี้');
  assertReasonable(row, entry.quantity);

  await pool.execute(
    'UPDATE food_logs SET quantity = ?, meal_type = ?, log_date = ? WHERE id = ? AND user_id = ?',
    [entry.quantity, entry.meal_type, entry.log_date, id, userId],
  );
  return getLog(userId, id);
}

async function deleteLog(userId, id) {
  const [result] = await pool.execute('DELETE FROM food_logs WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบรายการนี้');
}

module.exports = { listLogs, createLog, updateLog, deleteLog };
