// รายการประจำ: รอบวัน, ลงรายการอัตโนมัติ, ไม่ลงซ้ำ, หยุด/สิ้นสุด และการแยกข้อมูลระหว่างบัญชี
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');
const pool = require('../src/config/database');
const { bangkokDate, addDays } = require('../src/utils/date');
const { nextOccurrence, monthlyEquivalent } = require('../src/modules/finance/utils/recurrence');

let ctx;
let ann;
let bob;
const today = bangkokDate();

test.before(async () => {
  ctx = await startApp();
  ann = await ctx.account('rec_ann');
  bob = await ctx.account('rec_bob');
});
test.after(() => ctx.stop());

const call = (user, method, path, body) => user.client.request(method, `/finance${path}`, body);
const categoryId = async (user, kind, name) => (await call(user, 'GET', '/categories')).body.categories.find((c) => c.kind === kind && c.name === name).id;
const txs = async (user) => (await call(user, 'GET', '/transactions?from=2000-01-01&to=2100-12-31')).body.transactions;

async function create(user, patch = {}) {
  const category_id = patch.kind === 'saving' ? undefined : await categoryId(user, 'expense', 'ที่พัก/ค่าน้ำไฟ');
  const response = await call(user, 'POST', '/recurring', {
    name: 'ค่าเช่า', kind: 'expense', amount: 5000, frequency: 'monthly', start_date: addDays(today, 3), category_id, ...patch,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.recurring.id;
}
const rows = async (user) => (await call(user, 'GET', '/recurring')).body;

test('รอบวัน: รายสัปดาห์/เดือน/ปี และการยึดวันที่ 31 / 29 ก.พ.', () => {
  assert.equal(nextOccurrence('2025-01-30', 'weekly', 30), '2025-02-06');
  assert.equal(nextOccurrence('2025-01-31', 'monthly', 31), '2025-02-28');
  assert.equal(nextOccurrence('2025-02-28', 'monthly', 31), '2025-03-31', 'กลับมาเป็น 31 ไม่ติด 28');
  assert.equal(nextOccurrence('2024-01-31', 'monthly', 31), '2024-02-29');
  assert.equal(nextOccurrence('2025-12-15', 'monthly', 15), '2026-01-15');
  assert.equal(nextOccurrence('2024-02-29', 'yearly', 29), '2025-02-28');
  assert.equal(nextOccurrence('2027-02-28', 'yearly', 29), '2028-02-29');
  assert.equal(nextOccurrence('2025-12-31', 'weekly', 31), '2026-01-07');
  assert.equal(monthlyEquivalent(1200, 'yearly'), 100);
  assert.equal(monthlyEquivalent(100, 'weekly'), 433.33);
});

test('ตรวจข้อมูล: ชื่อ ความถี่ หมวด วันที่ และห้ามเริ่มย้อนหลัง', async () => {
  const food = await categoryId(ann, 'expense', 'อาหาร');
  const base = { name: 'x', kind: 'expense', amount: 10, frequency: 'monthly', start_date: today, category_id: food };
  const bad = async (patch, field) => {
    const response = await call(ann, 'POST', '/recurring', { ...base, ...patch });
    assert.equal(response.status, 400, JSON.stringify(patch));
    assert.ok(response.body.error.fields[field], JSON.stringify(response.body));
  };
  await bad({ name: '' }, 'name');
  await bad({ amount: 0 }, 'amount');
  await bad({ frequency: 'daily' }, 'frequency');
  await bad({ category_id: undefined }, 'category_id');
  await bad({ start_date: 'x' }, 'start_date');
  await bad({ start_date: addDays(today, -1) }, 'start_date');
  await bad({ end_date: addDays(today, -5), start_date: addDays(today, 1) }, 'end_date');
  assert.equal((await call(ann, 'POST', '/recurring', { ...base, kind: 'saving', category_id: undefined, name: 'ออมประจำ', start_date: addDays(today, 9) })).status, 201);
});

test('เริ่มวันนี้ = ลงรายการแรกทันที ครั้งถัดไปเลื่อนเป็นเดือนหน้า และนับในสรุป', async () => {
  const user = await ctx.account('rec_now');
  const id = await create(user, { name: 'ค่าเน็ต', amount: 599, start_date: today });
  const [tx] = await txs(user);
  assert.deepEqual([tx.tx_date, tx.amount, tx.note, tx.category_name, tx.recurring_id], [today, 599, 'ค่าเน็ต', 'ที่พัก/ค่าน้ำไฟ', id]);

  const { recurring, summary } = await rows(user);
  assert.equal(recurring[0].next_date, nextOccurrence(today, 'monthly', Number(today.slice(8))));
  assert.equal(recurring[0].status, 'active');
  assert.equal(summary.monthly_expense, 599);

  const day = (await call(user, 'GET', `/summary?period=day&date=${today}`)).body;
  assert.equal(day.totals.expense, 599);
  assert.equal((await txs(user)).length, 1, 'เรียกซ้ำต้องไม่ลงซ้ำ');

  // รายการที่ระบบลงให้ แก้เองได้ (เป็นรายการธรรมดา)
  const food = await categoryId(user, 'expense', 'อาหาร');
  const edit = await call(user, 'PUT', `/transactions/${tx.id}`, { kind: 'expense', amount: 650, tx_date: today, category_id: food, note: 'ปรับ' });
  assert.equal(edit.status, 200);
});

test('ลงย้อนให้ครบทุกรอบที่ถึงกำหนด (เปิดแอปหลังหายไปนาน) ด้วยวันที่ของแต่ละรอบ', async () => {
  const user = await ctx.account('rec_catch');
  const id = await create(user, { name: 'ค่าส่วนกลาง', amount: 100, frequency: 'weekly', start_date: addDays(today, 1) });
  await pool.execute('UPDATE finance_recurring SET next_date = ? WHERE id = ?', [addDays(today, -70), id]);

  const list = await txs(user);
  assert.equal(list.length, 11); // -70, -63, ... -7, 0
  assert.deepEqual([list.at(-1).tx_date, list[0].tx_date], [addDays(today, -70), today]);
  assert.equal((await rows(user)).recurring[0].next_date, addDays(today, 7));
});

test('เปิดหลายหน้าพร้อมกัน: ไม่ลงซ้ำ', async () => {
  const user = await ctx.account('rec_race');
  const id = await create(user, { frequency: 'weekly', start_date: addDays(today, 1) });
  await pool.execute('UPDATE finance_recurring SET next_date = ? WHERE id = ?', [addDays(today, -14), id]);
  await Promise.all(Array.from({ length: 6 }, (_, i) => (i % 2 ? call(user, 'GET', `/summary?period=month&date=${today}`) : call(user, 'GET', '/recurring'))));
  assert.equal((await txs(user)).length, 3); // -14, -7, 0
});

test('หยุดชั่วคราว: ไม่ลงรายการ เปิดใหม่ข้ามรอบที่พลาดไปโดยไม่ลงย้อนหลัง', async () => {
  const user = await ctx.account('rec_pause');
  const id = await create(user, { frequency: 'weekly', start_date: addDays(today, 1) });
  const food = await categoryId(user, 'expense', 'อาหาร');
  const body = (patch) => ({ name: 'ค่าเช่า', kind: 'expense', amount: 5000, frequency: 'weekly', category_id: food, start_date: addDays(today, 1), end_date: '', ...patch });

  assert.equal((await call(user, 'PUT', `/recurring/${id}`, body({ is_active: false }))).status, 200);
  await pool.execute('UPDATE finance_recurring SET next_date = ? WHERE id = ?', [addDays(today, -21), id]);
  assert.equal((await txs(user)).length, 0);
  assert.equal((await rows(user)).recurring[0].status, 'paused');
  assert.equal((await rows(user)).summary.monthly_expense, 0, 'ที่หยุดอยู่ไม่นับเป็นภาระประจำเดือน');

  assert.equal((await call(user, 'PUT', `/recurring/${id}`, body({ start_date: addDays(today, -30), is_active: true }))).status, 200);
  assert.equal((await txs(user)).length, 0, 'ไม่ลงย้อนหลัง');
  const item = (await rows(user)).recurring[0];
  assert.equal(item.next_date, addDays(today, 5)); // -30 + 35
  assert.equal(item.status, 'active');
});

test('วันสิ้นสุด: ลงถึงวันนั้นแล้วหยุด', async () => {
  const user = await ctx.account('rec_end');
  const id = await create(user, { frequency: 'weekly', start_date: addDays(today, 1), end_date: addDays(today, 60) });
  await pool.execute('UPDATE finance_recurring SET next_date = ?, end_date = ? WHERE id = ?', [addDays(today, -14), today, id]);
  const list = await txs(user);
  assert.deepEqual(list.map((t) => t.tx_date), [today, addDays(today, -7), addDays(today, -14)]);
  assert.equal((await rows(user)).recurring[0].status, 'ended');
  assert.equal((await txs(user)).length, 3);
});

test('ลบต้นแบบแล้วรายการที่ลงไปแล้วยังอยู่ และหมวดที่ถูกใช้โดยรายการประจำลบไม่ได้', async () => {
  const user = await ctx.account('rec_del');
  const id = await create(user, { name: 'สมาชิก', amount: 99, start_date: today });
  const rent = await categoryId(user, 'expense', 'ที่พัก/ค่าน้ำไฟ');
  assert.equal((await call(user, 'DELETE', `/categories/${rent}`)).status, 409);
  assert.equal((await call(user, 'GET', '/categories')).body.categories.find((c) => c.id === rent).uses, 2);

  assert.equal((await call(user, 'DELETE', `/recurring/${id}`)).status, 204);
  assert.equal((await call(user, 'DELETE', `/recurring/${id}`)).status, 404);
  const [tx] = await txs(user);
  assert.deepEqual([tx.note, tx.recurring_id], ['สมาชิก', null]);
  assert.equal((await rows(user)).recurring.length, 0);
});

test('ข้อมูลของใครของมัน: อีกบัญชีแก้/ลบรายการประจำของคนอื่นไม่ได้ และไม่ถูกลงรายการ', async () => {
  const id = await create(ann, { name: 'ลับ', start_date: today });
  const food = await categoryId(bob, 'expense', 'อาหาร');
  const payload = { name: 'x', kind: 'expense', amount: 1, frequency: 'monthly', category_id: food, start_date: addDays(today, 2) };
  assert.equal((await call(bob, 'PUT', `/recurring/${id}`, payload)).status, 404);
  assert.equal((await call(bob, 'DELETE', `/recurring/${id}`)).status, 404);
  assert.equal((await rows(bob)).recurring.length, 0);
  assert.equal((await txs(bob)).length, 0);
  const annFood = await categoryId(ann, 'expense', 'อาหาร');
  assert.equal((await call(bob, 'POST', '/recurring', { ...payload, category_id: annFood })).status, 400, 'ใช้หมวดของคนอื่นไม่ได้');
  assert.equal((await rows(ann)).recurring.find((r) => r.id === id).name, 'ลับ');
});
