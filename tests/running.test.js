// Running Milestone 1: dashboard, ช่วงวันที่, การแยกข้อมูลระหว่างบัญชี และ migration รันซ้ำได้
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const mysql = require('mysql2/promise');
const { startApp } = require('./helpers');
const env = require('../src/config/env');
const { bangkokDate, addDays } = require('../src/utils/date');
const { paceSecondsPerKm } = require('../src/modules/running/utils/pace');

let ctx;
let ann;
let bob;
const today = bangkokDate();

test.before(async () => {
  ctx = await startApp();
  ann = await ctx.account('run_ann');
  bob = await ctx.account('run_bob');
});
test.after(() => ctx.stop());

const dashboard = (user, query = '') => user.client.request('GET', `/running/dashboard${query}`);

async function insert(user, date, values = {}) {
  const row = { user_id: user.id, activity_date: date, ...values };
  const keys = Object.keys(row);
  const [result] = await ctx.pool.execute(
    `INSERT INTO running_activities (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
    Object.values(row),
  );
  return result.insertId;
}

test('ยังไม่มีกิจกรรม: ค่าเป็น 0 หรือ null ไม่มีสถิติปลอม', async () => {
  const { status, body } = await dashboard(ann);
  assert.equal(status, 200);
  assert.deepEqual(body.totals, { activities: 0, distance_m: 0, duration_s: 0, avg_pace_s_km: null, avg_hr: null });
  assert.deepEqual(body.all_time, { activities: 0, distance_m: 0 });
  assert.equal(body.latest, null);
  assert.deepEqual(body.recent, []);
  assert.equal(body.to, today);
  assert.equal(body.from, addDays(today, -89));
});

test('ต้อง login', async () => {
  const guest = ctx.browser();
  await guest.request('GET', '/auth/csrf');
  assert.equal((await guest.request('GET', '/running/dashboard')).status, 401);
});

test('คำนวณยอดรวม ค่าเฉลี่ย กราฟ และรายการล่าสุด', async () => {
  await insert(ann, today, {
    start_time: '06:30:00', distance_m: 5000, duration_s: 1800, avg_hr: 150, vo2max: 45.5,
  });
  await insert(ann, addDays(today, -40), { distance_m: 10000, duration_s: 4200, avg_hr: 140, avg_pace_s_km: 421 });
  await insert(ann, addDays(today, -41), {}); // ภาพที่อ่านค่าไม่ได้: ทุกช่องเป็น NULL
  await insert(ann, addDays(today, -200), { distance_m: 3000, duration_s: 1200 });

  const { body } = await dashboard(ann);
  assert.equal(body.totals.activities, 3);
  assert.equal(body.totals.distance_m, 15000);
  assert.equal(body.totals.duration_s, 6000);
  assert.equal(body.totals.avg_pace_s_km, 400); // 6000 วิ / 15 กม. ไม่ใช่เฉลี่ยของ pace
  assert.equal(body.totals.avg_hr, 143); // ถ่วงน้ำหนักด้วยเวลา
  assert.deepEqual(body.all_time, { activities: 4, distance_m: 18000 });
  assert.equal(body.this_week.distance_m, 5000);
  assert.equal(body.this_month.distance_m, 5000);
  assert.equal(body.latest.avg_pace_s_km, 360); // ไม่มีค่าจากนาฬิกา จึงคำนวณให้
  assert.equal(body.latest.vo2max, 45.5);
  assert.equal(body.latest.start_time, '06:30:00');
  assert.equal(body.recent.length, 3);
  assert.equal(body.recent[1].avg_pace_s_km, 421); // ค่าจากนาฬิกาไม่ถูกเขียนทับ
  assert.equal(body.recent[2].distance_m, null);
  for (const series of [body.weeks, body.months]) {
    assert.equal(series.reduce((total, item) => total + item.distance_m, 0), 15000);
    assert.equal(series.reduce((total, item) => total + item.activities, 0), 3);
  }
  assert.ok(body.weeks.length >= 13 && body.weeks.some((week) => week.distance_m === 0));
});

test('กรองช่วงวันที่ และปฏิเสธช่วงที่ผิด', async () => {
  const day = addDays(today, -40);
  const { body } = await dashboard(ann, `?from=${day}&to=${day}`);
  assert.equal(body.totals.activities, 1);
  assert.equal(body.totals.distance_m, 10000);
  assert.equal(body.this_week.distance_m, 5000, 'สัปดาห์นี้ไม่ขึ้นกับช่วงที่เลือก');

  for (const query of [
    '?from=abc', '?to=2026-02-30', `?to=${addDays(today, 1)}`, `?from=${today}&to=${day}`,
    `?from=${addDays(today, -400)}`, '?from=2026-01-01&from=2026-01-02',
  ]) {
    assert.equal((await dashboard(ann, query)).status, 400, query);
  }
});

test('ไม่เห็นข้อมูลของบัญชีอื่น และ user_id จาก query ไม่มีผล', async () => {
  const { body } = await dashboard(bob, `?user_id=${ann.id}`);
  assert.equal(body.totals.activities, 0);
  assert.deepEqual(body.all_time, { activities: 0, distance_m: 0 });
  assert.equal(body.latest, null);
});

test('ลบกิจกรรมแล้ว lap ถูกลบตาม และ lap เลขซ้ำไม่ได้', async () => {
  const id = await insert(bob, today, { distance_m: 1000, duration_s: 360 });
  const lap = () => ctx.pool.execute(
    'INSERT INTO running_activity_laps (user_id, activity_id, lap_number, distance_m) VALUES (?, ?, 1, 1000)', [bob.id, id],
  );
  await lap();
  await assert.rejects(lap(), { code: 'ER_DUP_ENTRY' });
  await ctx.pool.execute('DELETE FROM running_activities WHERE id = ?', [id]);
  const [rows] = await ctx.pool.execute('SELECT id FROM running_activity_laps WHERE activity_id = ?', [id]);
  assert.equal(rows.length, 0);
});

test('migration 007 รันซ้ำได้โดยข้อมูลเดิมไม่หาย', async () => {
  const sql = await fs.readFile(path.join(__dirname, '../database/migrations/007_running.sql'), 'utf8');
  const connection = await mysql.createConnection({ ...env.db, multipleStatements: true });
  try {
    await connection.query(sql);
  } finally {
    await connection.end();
  }
  assert.equal((await dashboard(ann)).body.all_time.activities, 4);
});

test('pace: ข้อมูลไม่พอเป็น null', () => {
  assert.equal(paceSecondsPerKm(5000, 1800), 360);
  assert.equal(paceSecondsPerKm(0, 1800), null);
  assert.equal(paceSecondsPerKm(null, 1800), null);
  assert.equal(paceSecondsPerKm(5000, null), null);
});

test('หน้าเว็บโหลดไฟล์ของโมดูล Running ได้', async () => {
  for (const url of ['index.js', 'dashboard.js', 'styles.css']) {
    assert.equal((await fetch(`${ctx.base}/js/modules/running/${url}`)).status, 200, url);
  }
});
