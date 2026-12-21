// สูตรคำนวณ, เป้าหมาย, น้ำดื่ม และข้อมูลร่างกาย รวมการพยายามเข้าถึงข้ามบัญชี
process.env.ALLOW_REGISTRATION = 'true';
process.env.SESSION_SECRET = 'test-only-secret-0123456789-abcdefghij';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/database');
const { calculate } = require('../src/modules/fitness/services/calculationService');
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

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await account('ann');
  bob = await account('bo');
});

test.after(async () => {
  await pool.execute('DELETE FROM users WHERE email LIKE ?', [`%_${run}@test.invalid`]);
  server.close();
  await pool.end();
});

const man = {
  gender: 'male', date_of_birth: '1996-06-15', height_cm: 175, current_weight_kg: 70,
  activity_level: 'moderate', fitness_goal: 'maintain_weight', target_weight_kg: null,
};

test('สูตร Mifflin-St Jeor, BMI และ TDEE ตรงกับการคำนวณมือ', () => {
  // อายุ 30: 10*70 + 6.25*175 - 5*30 + 5 = 1648.75 ; x1.55 = 2555.56
  const result = calculate(man, '2026-12-11');
  assert.deepEqual([result.age, result.bmi, result.bmr, result.tdee], [30, 22.9, 1649, 2556]);
  assert.deepEqual(result.recommended, { calories_kcal: 2560, protein_g: 98, fat_g: 85, carbs_g: 351, water_ml: 2300 });
  // ผู้หญิง: ค่าคงที่ -161
  assert.equal(calculate({ ...man, gender: 'female' }, '2026-12-11').bmr, 1483);
  // ยังไม่ถึงวันเกิดปีนี้
  assert.equal(calculate({ ...man, date_of_birth: '1996-12-12' }, '2026-12-11').age, 29);

  const lose = calculate({ ...man, fitness_goal: 'lose_weight' }, '2026-12-11').recommended;
  assert.equal(lose.calories_kcal, 2060);
  const energy = lose.protein_g * 4 + lose.carbs_g * 4 + lose.fat_g * 9;
  assert.ok(Math.abs(energy - lose.calories_kcal) < 10);
});

test('ไม่แนะนำต่ำกว่าขั้นต่ำ ไม่คำนวณให้ผู้เยาว์ และบอกช่องที่ขาด', () => {
  const small = calculate({
    ...man, gender: 'female', height_cm: 150, current_weight_kg: 42, activity_level: 'sedentary',
    fitness_goal: 'lose_weight', target_weight_kg: 38,
  }, '2026-12-11');
  assert.equal(small.recommended.calories_kcal, 1200);
  assert.equal(small.notes.length, 2);

  const minor = calculate({ ...man, date_of_birth: '2012-01-01' }, '2026-12-11');
  assert.equal(minor.recommended, null);
  assert.equal(minor.bmi, null);

  const empty = calculate({}, '2026-12-11');
  assert.equal(empty.missing.length, 6);
  assert.equal(empty.recommended, null);
});

test('ใช้ค่าแนะนำ ปรับเอง และตั้งเป้าน้ำแยกจากเป้าอาหารได้', async () => {
  assert.equal((await alice.call('POST', '/nutrition/goals/recommended')).status, 400);

  // ตั้งแค่น้ำก่อน
  const water = await alice.call('PUT', '/nutrition/water-goal', { water_ml: 2500 });
  assert.deepEqual([water.body.goal.water_ml, water.body.goal.calories_kcal], [2500, null]);
  assert.equal((await alice.call('GET', '/dashboard')).body.goal.calories_kcal, null);

  await alice.call('PUT', '/profile', man);
  const auto = await alice.call('POST', '/nutrition/goals/recommended', { calories_kcal: 1 });
  assert.equal(auto.status, 200);
  assert.ok(auto.body.goal.calories_kcal > 2000);
  assert.equal(auto.body.goal.is_custom, false);

  const mine = { calories_kcal: 2100, protein_g: 140, carbs_g: 220, fat_g: 70 };
  const custom = await alice.call('PUT', '/nutrition/goals', mine);
  assert.deepEqual([custom.body.goal.calories_kcal, custom.body.goal.is_custom], [2100, true]);
  const waterAgain = await alice.call('PUT', '/nutrition/water-goal', { water_ml: 3000 });
  assert.deepEqual([waterAgain.body.goal.calories_kcal, waterAgain.body.goal.is_custom], [2100, true]);

  assert.equal((await alice.call('PUT', '/nutrition/water-goal', { water_ml: 100 })).status, 400);
  assert.equal((await bob.call('GET', '/nutrition/goals')).body.goal, null);
});

test('น้ำดื่ม: เพิ่ม แก้ ลบ ยอดรวม ประวัติ และอีกบัญชีแตะไม่ได้', async () => {
  const add = (amount, date = today) => alice.call('POST', '/water-logs', { amount_ml: amount, log_date: date });
  const first = (await add(100)).body.log;
  await add(250);
  await add(500);
  await add(300, '2026-01-02');

  for (const bad of [0, -1, 5001, 1.5, 'x', '']) assert.equal((await add(bad)).status, 400, String(bad));
  assert.equal((await add(100, '2999-01-01')).status, 400);

  assert.equal((await bob.call('PUT', `/water-logs/${first.id}`, { amount_ml: 5 })).status, 404);
  assert.equal((await bob.call('DELETE', `/water-logs/${first.id}`)).status, 404);
  assert.equal((await bob.call('GET', '/water-logs')).body.total_ml, 0);

  assert.equal((await alice.call('PUT', `/water-logs/${first.id}`, { amount_ml: 150 })).status, 200);
  assert.equal((await alice.call('PUT', `/water-logs/${first.id}`, { amount_ml: 150 })).status, 200);
  let day = (await alice.call('GET', `/water-logs?date=${today}`)).body;
  assert.equal(day.total_ml, 900);
  assert.equal(day.history.length, 14);
  assert.deepEqual(day.history.at(-1), { date: today, total_ml: 900 });

  await alice.call('DELETE', `/water-logs/${first.id}`);
  day = (await alice.call('GET', `/water-logs?date=${today}`)).body;
  assert.equal(day.total_ml, 750);
  assert.equal((await alice.call('GET', '/water-logs?date=2026-01-02')).body.total_ml, 300);
  assert.equal((await alice.call('GET', '/dashboard')).body.water_ml, 750);
});

test('ข้อมูลร่างกาย: CRUD, วันละ 1 รายการ และอีกบัญชีแตะไม่ได้', async () => {
  const carl = await account('cy');
  const metric = { measurement_date: '2026-03-01', weight_kg: 72.4, waist_cm: 80, body_fat_pct: '', notes: 'ตอนเช้า', user_id: bob.id };
  const created = await carl.call('POST', '/body-metrics', metric);
  assert.equal(created.status, 201);
  const { id } = created.body.metric;
  assert.equal((await carl.call('POST', '/body-metrics', metric)).status, 409);
  await carl.call('POST', '/body-metrics', { measurement_date: today, weight_kg: 70 });

  for (const [method, body] of [['PUT', { ...metric, weight_kg: 1000 }], ['PUT', metric], ['DELETE']]) {
    const status = (await bob.call(method, `/body-metrics/${id}`, body)).status;
    assert.ok(status === 404 || status === 400, `${method} ${status}`);
  }
  assert.equal((await bob.call('PUT', `/body-metrics/${id}`, metric)).status, 404);
  assert.equal((await bob.call('GET', '/body-metrics')).body.metrics.length, 0);

  // แก้ให้ชนกับอีกวันไม่ได้
  assert.equal((await carl.call('PUT', `/body-metrics/${id}`, { ...metric, measurement_date: today })).status, 409);
  const updated = await carl.call('PUT', `/body-metrics/${id}`, { ...metric, weight_kg: 73, waist_cm: '' });
  assert.deepEqual([updated.body.metric.weight_kg, updated.body.metric.waist_cm], [73, null]);
  assert.equal((await carl.call('POST', '/body-metrics', { measurement_date: today })).status, 400);

  const list = (await carl.call('GET', '/body-metrics')).body;
  assert.deepEqual(list.metrics.map((m) => m.weight_kg), [70, 73]);
  assert.equal((await carl.call('GET', '/profile')).body.profile.current_weight_kg, 70);
  assert.equal((await carl.call('DELETE', `/body-metrics/${id}`)).status, 204);
});
