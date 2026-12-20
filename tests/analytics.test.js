// สถิติเทียบกับข้อมูลที่รู้คำตอบ และต้องไม่ปนข้อมูลของอีกบัญชี
process.env.ALLOW_REGISTRATION = 'true';
process.env.SESSION_SECRET = 'test-only-secret-0123456789-abcdefghij';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/database');
const { bangkokDate, addDays } = require('../src/utils/date');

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

const eat = (who, date, kcal) => who.call('POST', '/food-logs', {
  log_date: date, meal_type: 'lunch', quantity: 1, food_name: 'x', serving_size: 1, serving_unit: 'จาน',
  calories_kcal: kcal, protein_g: kcal / 20, carbs_g: kcal / 10, fat_g: kcal / 40,
});

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await account('abi');
  bob = await account('bill');

  // จันทร์ 2 มี.ค. 2026 ถึง ศุกร์ 3 เม.ย. 2026: ข้ามทั้งสัปดาห์และเดือน
  await eat(alice, '2026-03-02', 1000);
  await eat(alice, '2026-03-02', 600);
  await eat(alice, '2026-03-08', 2000); // อาทิตย์ = สัปดาห์เดียวกับ 2 มี.ค.
  await eat(alice, '2026-03-09', 1200); // จันทร์ = สัปดาห์ใหม่
  await eat(alice, '2026-04-01', 1800);
  await eat(alice, '2026-02-28', 9000); // นอกช่วง
  await eat(bob, '2026-03-02', 5000);
  await alice.call('POST', '/water-logs', { amount_ml: 500, log_date: '2026-03-02' });
  await alice.call('POST', '/water-logs', { amount_ml: 700, log_date: '2026-03-02' });
  await alice.call('POST', '/water-logs', { amount_ml: 800, log_date: '2026-03-03' });
  await alice.call('POST', '/body-metrics', { measurement_date: '2026-03-02', weight_kg: 70 });
  await alice.call('POST', '/body-metrics', { measurement_date: '2026-04-01', weight_kg: 68.5 });
  await pool.execute(
    `INSERT INTO nutrition_goals (user_id, effective_date, calories_kcal, water_ml) VALUES
     (?, '2026-02-01', 2000, 2000), (?, '2026-03-09', 1800, 2500)`,
    [alice.id, alice.id],
  );
});

test.after(async () => {
  await pool.execute('DELETE FROM users WHERE email LIKE ?', [`%_${run}@test.invalid`]);
  server.close();
  await pool.end();
});

test('ค่าเฉลี่ยคิดเฉพาะวันที่บันทึก และรวมหลายรายการในวันเดียว', async () => {
  const { body } = await alice.call('GET', '/analytics/summary?from=2026-03-01&to=2026-04-03');
  assert.equal(body.days.length, 34);
  assert.equal(body.days_logged, 4);
  assert.equal(body.total_calories_kcal, 6600);
  assert.deepEqual(body.averages, { calories_kcal: 1650, protein_g: 82.5, carbs_g: 165, fat_g: 41.3 });
  assert.deepEqual([body.water_days, body.average_water_ml], [2, 1000]);
  assert.deepEqual(body.weights, [{ date: '2026-03-02', weight_kg: 70 }, { date: '2026-04-01', weight_kg: 68.5 }]);

  const day = (date) => body.days.find((item) => item.date === date);
  assert.deepEqual([day('2026-03-02').calories_kcal, day('2026-03-02').water_ml], [1600, 1200]);
  assert.equal(day('2026-03-04').calories_kcal, null);
  // เป้าหมายเปลี่ยนตามวันที่มีผล
  assert.deepEqual([day('2026-03-08').calorie_goal_kcal, day('2026-03-09').calorie_goal_kcal], [2000, 1800]);
});

test('สรุปรายสัปดาห์ (เริ่มจันทร์) และรายเดือน', async () => {
  const { body } = await alice.call('GET', '/analytics/summary?from=2026-03-01&to=2026-04-03');
  const week = (start) => body.weeks.find((item) => item.start === start);
  assert.deepEqual([week('2026-02-23').from, week('2026-02-23').to, week('2026-02-23').days_logged], ['2026-03-01', '2026-03-01', 0]);
  assert.deepEqual([week('2026-03-02').days_logged, week('2026-03-02').total_calories_kcal, week('2026-03-02').averages.calories_kcal], [2, 3600, 1800]);
  assert.equal(week('2026-03-09').total_calories_kcal, 1200);
  assert.deepEqual(body.months.map((m) => [m.start, m.total_calories_kcal]), [['2026-03-01', 4800], ['2026-04-01', 1800]]);
});

test('endpoint weekly / monthly และค่าเริ่มต้น 30 วัน', async () => {
  await eat(alice, today, 500);
  const weeks = (await alice.call('GET', '/analytics/weekly')).body.weeks;
  assert.equal(weeks.length, 12);
  assert.equal(weeks.at(-1).to, today);
  assert.ok(weeks.at(-1).total_calories_kcal >= 500);
  assert.equal((await alice.call('GET', '/analytics/monthly')).body.months.length, 12);
  const month = (await alice.call('GET', '/analytics/summary')).body;
  assert.deepEqual([month.from, month.to, month.days.length], [addDays(today, -29), today, 30]);
});

test('ไม่ปนข้อมูลบัญชีอื่น แม้ส่ง user_id และต้อง login', async () => {
  const { body } = await bob.call('GET', `/analytics/summary?from=2026-03-01&to=2026-04-03&user_id=${alice.id}`);
  assert.deepEqual([body.days_logged, body.total_calories_kcal, body.water_days, body.weights.length], [1, 5000, 0, 0]);
  assert.equal((await fetch(`${base}/api/analytics/summary`)).status, 401);
});

test('ช่วงวันที่ผิดถูกปฏิเสธ', async () => {
  const bad = [
    'from=2026-03-02&to=2026-03-01', 'from=2025-01-01&to=2026-03-01', 'from=2026-02-30', 'to=2999-01-01', 'from=2026-03-01&from=2026-03-02',
  ];
  for (const query of bad) assert.equal((await alice.call('GET', `/analytics/summary?${query}`)).status, 400, query);
  const oneDay = await alice.call('GET', '/analytics/summary?from=2026-03-02&to=2026-03-02');
  assert.equal(oneDay.body.days.length, 1);
  assert.equal((await alice.call('GET', '/analytics/summary?from=2025-04-03&to=2026-04-03')).status, 200);
});
