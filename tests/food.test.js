// Food, food log, goal และ dashboard กับฐานข้อมูลจริง รวมการพยายามเข้าถึงข้อมูลข้ามบัญชีด้วย ID
process.env.ALLOW_REGISTRATION = 'true';
process.env.SESSION_SECRET = 'test-only-secret-0123456789-abcdefghij';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/database');
const { seedFoods } = require('../scripts/seedFoods');
const { bangkokDate } = require('../src/utils/date');

const run = Date.now().toString(36);
const today = bangkokDate();
let server;
let base;
let alice;
let bob;

async function account(name) {
  let cookie = '';
  let csrf = '';
  const call = async (method, path, body) => {
    const headers = { Cookie: cookie, 'X-CSRF-Token': csrf };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}/api${path}`, { method, headers, body: body && JSON.stringify(body) });
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    const json = response.status === 204 ? null : await response.json();
    csrf = json?.csrfToken ?? csrf;
    return { status: response.status, body: json };
  };
  await call('GET', '/auth/csrf');
  const response = await call('POST', '/auth/register', {
    username: `${name}_${run}`, email: `${name}_${run}@test.invalid`, password: 'correct horse battery',
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return { call, id: response.body.user.id };
}

const custom = (name, extra = {}) => ({
  name, serving_size: 100, serving_unit: 'g', calories_kcal: 200, protein_g: 10, carbs_g: 20, fat_g: 8, ...extra,
});

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  await seedFoods(pool);
  alice = await account('amy');
  bob = await account('ben');
});

test.after(async () => {
  await pool.execute('DELETE FROM users WHERE email LIKE ?', [`%_${run}@test.invalid`]);
  server.close();
  await pool.end();
});

test('มีอาหารไทยตัวอย่าง ค้นหาภาษาไทยได้ และ seed ซ้ำไม่ซ้ำรายการ', async () => {
  assert.equal(await seedFoods(pool), 0);
  for (const word of ['กะเพรา', 'ข้าวมันไก่', 'ไข่เจียว', 'ไข่ต้ม', 'อกไก่', 'ข้าวสวย', 'กล้วย', 'นม', 'ขนมปัง']) {
    const { body } = await alice.call('GET', `/foods?q=${encodeURIComponent(word)}`);
    assert.ok(body.foods.length, word);
  }
  // % และ _ ต้องถูกมองเป็นตัวอักษรธรรมดา
  assert.equal((await alice.call('GET', '/foods?q=%25')).body.foods.length, 0);
  assert.equal((await alice.call('GET', '/foods?q[x]=1')).status, 200);
});

test('คำนวณตามปริมาณจริง: 100 g = 200 kcal กิน 150 g = 300 kcal', async () => {
  const { body: { food } } = await alice.call('POST', '/foods', custom(`ทดสอบ ${run}`));
  const created = await alice.call('POST', '/food-logs', {
    food_item_id: food.id, quantity: 150, meal_type: 'lunch', log_date: today,
    calories_kcal: 1, food_name: 'ปลอม', user_id: bob.id, // ต้องถูกเมินทั้งหมด
  });
  assert.equal(created.status, 201);
  const { log } = created.body;
  assert.deepEqual(
    [log.food_name, log.calories_kcal, log.protein_g, log.carbs_g, log.fat_g],
    [`ทดสอบ ${run}`, 300, 15, 30, 12],
  );

  const updated = await alice.call('PUT', `/food-logs/${log.id}`, { quantity: 50, meal_type: 'snack', log_date: today });
  assert.equal(updated.body.log.calories_kcal, 100);
  assert.equal(updated.body.log.meal_type, 'snack');

  // แก้/ลบอาหารต้นทางแล้ว ประวัติไม่เปลี่ยน
  await alice.call('PUT', `/foods/${food.id}`, custom(`ทดสอบ ${run}`, { calories_kcal: 999 }));
  assert.equal((await alice.call('DELETE', `/foods/${food.id}`)).status, 204);
  assert.equal((await alice.call('GET', `/foods/${food.id}`)).status, 404);
  const logs = (await alice.call('GET', `/food-logs?date=${today}`)).body.logs;
  assert.equal(logs.find((item) => item.id === log.id).calories_kcal, 100);
  assert.equal((await alice.call('DELETE', `/food-logs/${log.id}`)).status, 204);
});

test('บัญชีอื่นเปลี่ยน ID เพื่ออ่าน แก้ ลบ หรือใช้ข้อมูลไม่ได้', async () => {
  const { body: { food } } = await alice.call('POST', '/foods', custom(`ลับของเอมี่ ${run}`));
  const { body: { log } } = await alice.call('POST', '/food-logs', {
    food_item_id: food.id, quantity: 100, meal_type: 'dinner', log_date: today,
  });
  const entry = { quantity: 1, meal_type: 'lunch', log_date: today };

  const attempts = [
    ['GET', `/foods/${food.id}`],
    ['PUT', `/foods/${food.id}`, custom('ยึด')],
    ['DELETE', `/foods/${food.id}`],
    ['PUT', `/foods/${food.id}/favorite`],
    ['DELETE', `/foods/${food.id}/favorite`],
    ['POST', '/food-logs', { ...entry, food_item_id: food.id }],
    ['PUT', `/food-logs/${log.id}`, entry],
    ['DELETE', `/food-logs/${log.id}`],
  ];
  for (const [method, path, body] of attempts) {
    assert.equal((await bob.call(method, path, body)).status, 404, `${method} ${path}`);
  }
  assert.equal((await bob.call('GET', `/foods?q=${run}`)).body.foods.length, 0);
  assert.equal((await bob.call('GET', `/food-logs?date=${today}&user_id=${alice.id}`)).body.logs.length, 0);
  const dashboard = (await bob.call('GET', `/dashboard?date=${today}&user_id=${alice.id}`)).body;
  assert.equal(dashboard.totals.calories_kcal, 0);
  assert.equal(dashboard.recent.length, 0);

  const mine = (await alice.call('GET', `/food-logs?date=${today}`)).body.logs;
  assert.deepEqual(mine.map((item) => [item.id, item.calories_kcal, item.meal_type]), [[log.id, 200, 'dinner']]);
  assert.equal((await alice.call('GET', `/foods/${food.id}`)).body.food.name, `ลับของเอมี่ ${run}`);
  await alice.call('DELETE', `/food-logs/${log.id}`);
});

test('อาหารกลางแก้หรือลบไม่ได้ แต่ favorite ได้แยกกันคนละบัญชี', async () => {
  const [food] = (await alice.call('GET', `/foods?q=${encodeURIComponent('ไข่ต้ม')}`)).body.foods;
  assert.equal(food.is_own, false);
  assert.equal((await alice.call('PUT', `/foods/${food.id}`, custom('เปลี่ยน'))).status, 403);
  assert.equal((await alice.call('DELETE', `/foods/${food.id}`)).status, 403);

  assert.equal((await alice.call('PUT', `/foods/${food.id}/favorite`)).status, 204);
  assert.equal((await alice.call('PUT', `/foods/${food.id}/favorite`)).status, 204);
  assert.deepEqual((await alice.call('GET', '/foods?favorites=1')).body.foods.map((f) => f.id), [food.id]);
  assert.equal((await bob.call('GET', '/foods?favorites=1')).body.foods.length, 0);
});

test('กรอกเอง และเลือกเก็บเป็นอาหารของฉันได้', async () => {
  const base_ = { quantity: 2, meal_type: 'breakfast', log_date: today, serving_size: 1, serving_unit: 'ชิ้น', calories_kcal: 90 };
  const once = await bob.call('POST', '/food-logs', { ...base_, food_name: `ครั้งเดียว ${run}` });
  const kept = await bob.call('POST', '/food-logs', { ...base_, food_name: `เก็บไว้ ${run}`, save_to_my_foods: true });
  assert.equal(once.body.log.calories_kcal, 180);
  assert.equal(once.body.log.food_item_id, null);
  assert.ok(kept.body.log.food_item_id);
  const mine = (await bob.call('GET', '/foods?mine=1')).body.foods;
  assert.deepEqual(mine.map((food) => food.name), [`เก็บไว้ ${run}`]);
});

test('ข้อมูลผิดถูกปฏิเสธ', async () => {
  const good = { quantity: 1, meal_type: 'lunch', log_date: today, food_name: 'x', serving_size: 1, serving_unit: 'จาน', calories_kcal: 100 };
  const bad = [
    { quantity: 0 }, { quantity: -5 }, { quantity: 'abc' }, { meal_type: 'brunch' },
    { log_date: '2999-01-01' }, { log_date: '2026-02-30' }, { food_name: '' }, { calories_kcal: -1 },
    { food_item_id: 999999999, food_name: undefined, status: 404 },
    { serving_size: 0.1, calories_kcal: 10000, quantity: 10000 },
  ];
  for (const { status = 400, ...change } of bad) {
    const response = await bob.call('POST', '/food-logs', { ...good, ...change });
    assert.equal(response.status, status, JSON.stringify(change));
  }
  assert.equal((await bob.call('GET', '/food-logs?date=nope')).status, 400);
  assert.equal((await bob.call('DELETE', '/food-logs/1abc')).status, 404);
});

test('Dashboard รวมยอดจากฐานข้อมูลตามวันที่ และเป้าหมายแยกรายคน', async () => {
  const carl = await account('cat');
  assert.equal((await carl.call('GET', '/dashboard')).body.goal, null);
  assert.equal((await carl.call('PUT', '/nutrition/goals', { calories_kcal: 10 })).status, 400);
  const goal = { calories_kcal: 2000, protein_g: 120, carbs_g: 220, fat_g: 60 };
  assert.equal((await carl.call('PUT', '/nutrition/goals', goal)).status, 200);
  await carl.call('PUT', '/profile', { current_weight_kg: 70.5, target_weight_kg: 65 });

  const add = (meal, quantity, date = today) => carl.call('POST', '/food-logs', {
    ...custom('x'), food_name: `จาน ${meal}`, quantity, meal_type: meal, log_date: date,
  });
  await add('breakfast', 100);
  await add('lunch', 150);
  await add('lunch', 50);
  await add('dinner', 100, '2026-01-05');

  const now = (await carl.call('GET', `/dashboard?date=${today}`)).body;
  assert.equal(now.totals.calories_kcal, 600);
  assert.equal(now.totals.protein_g, 30);
  assert.equal(now.goal.calories_kcal, 2000);
  assert.deepEqual(now.meals.map((m) => m.calories_kcal), [200, 400, 0, 0]);
  assert.deepEqual(now.weight, { current_kg: 70.5, measured_on: today, target_kg: 65 });
  assert.equal(now.recent.length, 5);

  const past = (await carl.call('GET', '/dashboard?date=2026-01-05')).body;
  assert.equal(past.totals.calories_kcal, 200);
  assert.equal(past.goal, null);
  assert.equal(past.weight.current_kg, null);
  assert.deepEqual(past.recent.map((r) => r.type), ['food']);
  assert.equal((await bob.call('GET', '/nutrition/goals')).body.goal, null);
});
