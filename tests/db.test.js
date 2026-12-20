// ทดสอบ schema กับฐานข้อมูลจริง ทุกข้อทำใน transaction แล้ว rollback จึงไม่ทิ้งข้อมูลไว้
const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../src/config/database');

test.after(() => pool.end());

async function inRollback(work) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await work(connection);
  } finally {
    await connection.rollback();
    connection.release();
  }
}

async function createUser(db, name) {
  const unique = `${name}_${Date.now()}`.slice(0, 30);
  const [result] = await db.execute(
    'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
    [unique, `${unique}@test.invalid`, 'not-a-real-hash'],
  );
  return result.insertId;
}

function logFood(db, userId, quantity, name = 'ข้าวกะเพรา') {
  return db.execute(
    `INSERT INTO food_logs (user_id, log_date, meal_type, food_name, quantity,
       serving_size, serving_unit, calories_per_serving, protein_per_serving)
     VALUES (?, '2026-12-11', 'lunch', ?, ?, 100, 'g', 200, 10)`,
    [userId, name, quantity],
  );
}

test('100 g = 200 kcal กิน 150 g ได้ 300 kcal และแก้ปริมาณแล้วคำนวณใหม่', () => inRollback(async (db) => {
  const userId = await createUser(db, 'calc');
  const [{ insertId }] = await logFood(db, userId, 150);
  const read = async () => (await db.execute(
    'SELECT food_name, log_date, calories_kcal, protein_g FROM food_logs WHERE id = ?', [insertId],
  ))[0][0];

  assert.deepEqual({ ...await read() }, {
    food_name: 'ข้าวกะเพรา', log_date: '2026-12-11', calories_kcal: '300.00', protein_g: '15.00',
  });

  await db.execute('UPDATE food_logs SET quantity = 50 WHERE id = ?', [insertId]);
  assert.equal((await read()).calories_kcal, '100.00');
}));

test('ฐานข้อมูลปฏิเสธข้อมูลผิด', () => inRollback(async (db) => {
  const userId = await createUser(db, 'bad');
  await assert.rejects(logFood(db, userId, 0), /constraint/i);
  await assert.rejects(logFood(db, 999999999, 100), { code: 'ER_NO_REFERENCED_ROW_2' });
  await db.execute("INSERT INTO body_metrics (user_id, measurement_date, weight_kg) VALUES (?, '2026-12-11', 60)", [userId]);
  await assert.rejects(
    db.execute("INSERT INTO body_metrics (user_id, measurement_date, weight_kg) VALUES (?, '2026-12-11', 61)", [userId]),
    { code: 'ER_DUP_ENTRY' },
  );
}));

test('ลบ user แล้วข้อมูลของคนนั้นหายหมด ของอีกคนยังอยู่', () => inRollback(async (db) => {
  const first = await createUser(db, 'one');
  const second = await createUser(db, 'two');
  await logFood(db, first, 100);
  await logFood(db, second, 100);

  await db.execute('DELETE FROM users WHERE id = ?', [first]);

  const [rows] = await db.execute('SELECT user_id FROM food_logs WHERE user_id IN (?, ?)', [first, second]);
  assert.deepEqual(rows.map((row) => row.user_id), [second]);
}));

test('ลบอาหารจากฐานข้อมูลแล้วประวัติการกินยังอยู่', () => inRollback(async (db) => {
  const userId = await createUser(db, 'history');
  const [food] = await db.execute(
    "INSERT INTO food_items (user_id, name, serving_size, serving_unit, calories_kcal) VALUES (?, 'ไข่ต้ม', 1, 'ฟอง', 70)",
    [userId],
  );
  const [log] = await logFood(db, userId, 100);
  await db.execute('UPDATE food_logs SET food_item_id = ? WHERE id = ?', [food.insertId, log.insertId]);

  await db.execute('DELETE FROM food_items WHERE id = ?', [food.insertId]);

  const [[row]] = await db.execute('SELECT food_item_id, calories_kcal FROM food_logs WHERE id = ?', [log.insertId]);
  assert.equal(row.food_item_id, null);
  assert.equal(row.calories_kcal, '200.00');
}));
