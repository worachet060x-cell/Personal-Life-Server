// Personal Finance: หมวดหมู่, รายรับ-จ่าย-ออม, สรุปช่วงเวลา, หนี้ และการแยกข้อมูลระหว่างบัญชี
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');
const { bangkokDate, addDays } = require('../src/utils/date');

let ctx;
let ann;
let bob;
const today = bangkokDate();

test.before(async () => {
  ctx = await startApp();
  ann = await ctx.account('fin_ann');
  bob = await ctx.account('fin_bob');
});
test.after(() => ctx.stop());

const call = (user, method, path, body) => user.client.request(method, `/finance${path}`, body);

async function categoryId(user, kind, name) {
  const { body } = await call(user, 'GET', '/categories');
  return body.categories.find((c) => c.kind === kind && c.name === name).id;
}

async function add(user, kind, amount, date, category) {
  const category_id = category ? await categoryId(user, ...category) : undefined;
  const response = await call(user, 'POST', '/transactions', { kind, amount, tx_date: date, category_id });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.transaction;
}

test('หมวดหมู่: มีชุดเริ่มต้น เพิ่ม/เปลี่ยนชื่อได้ ซ้ำไม่ได้ ลบได้เฉพาะที่ไม่มีรายการใช้', async () => {
  const list = await call(ann, 'GET', '/categories');
  assert.equal(list.status, 200);
  assert.ok(list.body.categories.some((c) => c.kind === 'expense' && c.name === 'อาหาร'));
  assert.ok(list.body.categories.some((c) => c.kind === 'income' && c.name === 'เงินเดือน'));
  assert.equal(list.body.categories.find((c) => c.kind === 'expense').name, 'อาหาร', 'เรียงตามลำดับสร้าง: หมวดที่ใช้บ่อยอยู่บน');

  const created = await call(ann, 'POST', '/categories', { name: 'กาแฟ', kind: 'expense' });
  assert.equal(created.status, 201);
  assert.equal((await call(ann, 'POST', '/categories', { name: 'กาแฟ', kind: 'expense' })).status, 409);
  assert.equal((await call(ann, 'POST', '/categories', { name: 'กาแฟ', kind: 'income' })).status, 201, 'ชื่อซ้ำข้ามประเภทได้');
  assert.equal((await call(ann, 'POST', '/categories', { name: '', kind: 'expense' })).status, 400);
  assert.equal((await call(ann, 'POST', '/categories', { name: 'x', kind: 'saving' })).status, 400);

  const id = created.body.category.id;
  assert.equal((await call(ann, 'PUT', `/categories/${id}`, { name: 'ร้านกาแฟ' })).status, 200);

  await add(ann, 'expense', 60, today, ['expense', 'ร้านกาแฟ']);
  const blocked = await call(ann, 'DELETE', `/categories/${id}`);
  assert.equal(blocked.status, 409);

  const unused = await call(ann, 'POST', '/categories', { name: 'ชั่วคราว', kind: 'expense' });
  assert.equal((await call(ann, 'DELETE', `/categories/${unused.body.category.id}`)).status, 204);
});

test('รายการ: ตรวจข้อมูลผิด (จำนวนเงิน วันที่ หมวด ประเภท)', async () => {
  const food = await categoryId(ann, 'expense', 'อาหาร');
  const salary = await categoryId(ann, 'income', 'เงินเดือน');
  const base = { kind: 'expense', amount: 100, tx_date: today, category_id: food };
  const expectBad = async (patch, field) => {
    const response = await call(ann, 'POST', '/transactions', { ...base, ...patch });
    assert.equal(response.status, 400, JSON.stringify(patch));
    if (field) assert.ok(response.body.error.fields[field], JSON.stringify(response.body));
  };
  await expectBad({ amount: 0 }, 'amount');
  await expectBad({ amount: -5 }, 'amount');
  await expectBad({ amount: '' }, 'amount');
  await expectBad({ amount: 10.005 }, 'amount'); // ห้ามปัดเศษเงียบๆ
  await expectBad({ amount: 1e12 }, 'amount');
  await expectBad({ tx_date: addDays(today, 1) }, 'tx_date');
  await expectBad({ tx_date: '2026-02-30' }, 'tx_date');
  await expectBad({ kind: 'transfer' }, 'kind');
  await expectBad({ category_id: undefined }, 'category_id');
  await expectBad({ category_id: salary }, 'category_id'); // หมวดรายรับใช้กับรายจ่ายไม่ได้
  await expectBad({ category_id: 999999999 }, 'category_id');
  await expectBad({ note: 'x'.repeat(201) }, 'note');
  assert.equal((await call(ann, 'POST', '/transactions', { ...base, amount: '12.50' })).status, 201, 'ตัวเลขเป็นสตริงได้');
});

test('เงินคงเหลือ/เงินเก็บ: รายรับ - รายจ่าย - ออม + ถอน', async () => {
  const user = await ctx.account('fin_calc');
  await add(user, 'income', 10000, '2025-01-05', ['income', 'ยอดยกมา']);
  await add(user, 'expense', 2500.5, '2025-01-06', ['expense', 'อาหาร']);
  await add(user, 'saving', 3000, '2025-01-07');
  await add(user, 'withdraw', 500, '2025-01-08');

  const summary = (await call(user, 'GET', '/summary?period=month&date=2025-01-15')).body;
  assert.deepEqual(summary.totals, { income: 10000, expense: 2500.5, saving: 3000, withdraw: 500, net: 7499.5 });
  // คงเหลือ = 10000 - 2500.50 - 3000 + 500 ; เงินเก็บ = 3000 - 500
  assert.deepEqual(
    [summary.position.balance, summary.position.savings, summary.position.total],
    [5000 - 0.5 + 0, 2500, 7499.5],
  );

  // ยอดสะสม ณ สิ้นช่วงที่เลือก ไม่รวมรายการหลังจากนั้น
  const early = (await call(user, 'GET', '/summary?period=day&date=2025-01-06')).body;
  assert.deepEqual([early.position.balance, early.position.savings], [7499.5, 0]);
});

test('สรุปรายวัน/สัปดาห์ (จันทร์-อาทิตย์)/เดือน แยกหมวดและรายวัน', async () => {
  const user = await ctx.account('fin_range');
  // 2025-03-12 เป็นวันพุธ: สัปดาห์ = 10-16 มี.ค.
  await add(user, 'expense', 100, '2025-03-09', ['expense', 'อาหาร']);   // อาทิตย์ก่อนหน้า ไม่นับ
  await add(user, 'expense', 200, '2025-03-10', ['expense', 'อาหาร']);   // จันทร์
  await add(user, 'expense', 50, '2025-03-12', ['expense', 'เดินทาง']);
  await add(user, 'income', 900, '2025-03-16', ['income', 'เงินเดือน']); // อาทิตย์
  await add(user, 'expense', 400, '2025-03-17', ['expense', 'อาหาร']);   // จันทร์ถัดไป ไม่นับ

  const week = (await call(user, 'GET', '/summary?period=week&date=2025-03-12')).body;
  assert.deepEqual([week.from, week.to], ['2025-03-10', '2025-03-16']);
  assert.deepEqual([week.totals.expense, week.totals.income], [250, 900]);
  assert.equal(week.series.length, 7);
  assert.deepEqual(week.expense_by_category.map((c) => [c.name, c.total, c.percent]), [['อาหาร', 200, 80], ['เดินทาง', 50, 20]]);
  assert.equal(week.series.find((d) => d.date === '2025-03-12').expense, 50);

  const sunday = (await call(user, 'GET', '/summary?period=week&date=2025-03-16')).body;
  assert.deepEqual([sunday.from, sunday.to], ['2025-03-10', '2025-03-16'], 'อาทิตย์ต้องอยู่สัปดาห์เดียวกับจันทร์ก่อนหน้า');

  const month = (await call(user, 'GET', '/summary?period=month&date=2025-03-12')).body;
  assert.deepEqual([month.from, month.to, month.series.length], ['2025-03-01', '2025-03-31', 31]);
  assert.equal(month.totals.expense, 750);

  const day = (await call(user, 'GET', '/summary?period=day&date=2025-03-10')).body;
  assert.deepEqual([day.totals.expense, day.series.length], [200, 1]);

  const feb = (await call(user, 'GET', '/summary?period=month&date=2024-02-10')).body;
  assert.equal(feb.to, '2024-02-29', 'ปีอธิกสุรทิน');

  assert.equal((await call(user, 'GET', '/summary?period=year')).status, 400);
  assert.equal((await call(user, 'GET', '/summary?date=nope')).status, 400);
});

test('รายการ: กรอง แก้ไข ลบ และ list ตามช่วงวันที่', async () => {
  const user = await ctx.account('fin_list');
  const a = await add(user, 'expense', 10, '2025-05-01', ['expense', 'อาหาร']);
  await add(user, 'income', 20, '2025-05-02', ['income', 'เงินเดือน']);
  await add(user, 'expense', 30, '2025-06-01', ['expense', 'เดินทาง']);

  const may = (await call(user, 'GET', '/transactions?from=2025-05-01&to=2025-05-31')).body;
  assert.equal(may.transactions.length, 2);
  assert.equal(may.transactions[0].tx_date, '2025-05-02', 'ใหม่สุดก่อน');
  const onlyExpense = (await call(user, 'GET', '/transactions?from=2025-05-01&to=2025-06-30&kind=expense')).body;
  assert.deepEqual(onlyExpense.transactions.map((t) => t.amount), [30, 10]);
  assert.equal((await call(user, 'GET', '/transactions?kind=bogus')).status, 400);

  const travel = await categoryId(user, 'expense', 'เดินทาง');
  const edited = await call(user, 'PUT', `/transactions/${a.id}`, { kind: 'expense', amount: 15.25, tx_date: '2025-05-03', category_id: travel, note: 'แก้' });
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const after = (await call(user, 'GET', '/transactions?from=2025-05-01&to=2025-05-31')).body.transactions.find((t) => t.id === a.id);
  assert.deepEqual([after.amount, after.category_name, after.note], [15.25, 'เดินทาง', 'แก้']);

  assert.equal((await call(user, 'DELETE', `/transactions/${a.id}`)).status, 204);
  assert.equal((await call(user, 'DELETE', `/transactions/${a.id}`)).status, 404);
});

test('หนี้: ชำระบางส่วน/ครบ, สถานะ, ห้ามจ่ายเกิน และบันทึกเข้าบัญชีคู่กัน', async () => {
  const user = await ctx.account('fin_debt');
  await add(user, 'income', 5000, '2025-02-01', ['income', 'ยอดยกมา']);

  const bad = await call(user, 'POST', '/debts', { direction: 'owe', party: '', principal: 0 });
  assert.equal(bad.status, 400);

  const overdue = (await call(user, 'POST', '/debts', { direction: 'owe', party: 'ธนาคาร A', principal: 1000, due_date: '2025-02-10' })).body.debt;
  const soon = (await call(user, 'POST', '/debts', { direction: 'owe', party: 'เพื่อน', principal: 300, due_date: addDays(today, 3) })).body.debt;
  const lent = (await call(user, 'POST', '/debts', { direction: 'lent', party: 'น้อง', principal: 200 })).body.debt;

  let list = (await call(user, 'GET', '/debts')).body;
  const byId = (id) => list.debts.find((d) => d.id === id);
  assert.equal(byId(overdue.id).status, 'overdue');
  assert.equal(byId(soon.id).days_until_due, 3);
  assert.deepEqual(
    [list.summary.owe_remaining, list.summary.lent_remaining, list.summary.overdue_count, list.summary.due_soon_count],
    [1300, 200, 1, 1],
  );
  assert.equal(list.debts[0].id, overdue.id, 'ครบกำหนดก่อนอยู่บนสุด');

  const pay = (id, body) => call(user, 'POST', `/debts/${id}/payments`, body);
  assert.equal((await pay(overdue.id, { amount: 1000.01, pay_date: today, record_transaction: true })).status, 400, 'จ่ายเกินยอด');
  assert.equal((await pay(overdue.id, { amount: 100, pay_date: addDays(today, 1) })).status, 400, 'วันอนาคต');

  const first = await pay(overdue.id, { amount: 400, pay_date: '2025-02-15', record_transaction: true });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  await pay(overdue.id, { amount: 100, pay_date: '2025-02-16' }); // ไม่บันทึกเข้าบัญชี

  // เงินคงเหลือลดเฉพาะก้อนที่เลือกบันทึก: 5000 - 400
  const month = (await call(user, 'GET', '/summary?period=month&date=2025-02-20')).body;
  assert.equal(month.position.balance, 4600);
  assert.deepEqual(month.expense_by_category.map((c) => [c.name, c.total]), [['ชำระหนี้', 400]]);

  list = (await call(user, 'GET', '/debts')).body;
  assert.deepEqual([byId(overdue.id).paid, byId(overdue.id).remaining], [500, 500]);
  assert.equal(byId(overdue.id).payments.length, 2);

  // รายการที่ระบบสร้างคู่กับการชำระ แก้/ลบตรงๆ ไม่ได้
  const linked = (await call(user, 'GET', '/transactions?from=2025-02-15&to=2025-02-15')).body.transactions[0];
  assert.equal(linked.from_debt, true);
  assert.equal((await call(user, 'DELETE', `/transactions/${linked.id}`)).status, 409);

  // ลบการชำระ -> รายการรับ/จ่ายคู่กันหายด้วย เงินกลับมา
  assert.equal((await call(user, 'DELETE', `/debt-payments/${first.body.payment.id}`)).status, 204);
  assert.equal((await call(user, 'GET', '/summary?period=month&date=2025-02-20')).body.position.balance, 5000);

  // ลูกหนี้ (lent) บันทึกเข้าบัญชีเป็นรายรับ
  assert.equal((await pay(lent.id, { amount: 200, pay_date: '2025-02-20', record_transaction: true })).status, 201);
  list = (await call(user, 'GET', '/debts')).body;
  assert.equal(byId(lent.id).status, 'paid');
  assert.equal(list.debts.at(-1).id, lent.id, 'จ่ายครบแล้วอยู่ล่างสุด');
  assert.equal((await pay(lent.id, { amount: 1, pay_date: today })).status, 400, 'หนี้ที่ครบแล้วจ่ายซ้ำไม่ได้');
  const income = (await call(user, 'GET', '/summary?period=month&date=2025-02-20')).body.income_by_category;
  assert.ok(income.some((c) => c.name === 'รับชำระหนี้' && c.total === 200));

  // แก้ยอดหนี้ต่ำกว่าที่ชำระแล้วไม่ได้
  const low = await call(user, 'PUT', `/debts/${overdue.id}`, { direction: 'owe', party: 'ธนาคาร A', principal: 50 });
  assert.equal(low.status, 400);
  assert.ok(low.body.error.fields.principal);
  const raise = await call(user, 'PUT', `/debts/${overdue.id}`, { direction: 'owe', party: 'ธนาคาร A', principal: 2000, due_date: '2025-02-10' });
  assert.equal(raise.status, 200);

  assert.equal((await call(user, 'DELETE', `/debts/${soon.id}`)).status, 204);
  assert.equal((await call(user, 'DELETE', `/debts/${soon.id}`)).status, 404);
});

test('จ่ายหนี้พร้อมกันหลายคำขอ: รวมกันต้องไม่เกินยอดคงเหลือ', async () => {
  const user = await ctx.account('fin_race');
  const debt = (await call(user, 'POST', '/debts', { direction: 'owe', party: 'แข่งกัน', principal: 100 })).body.debt;
  const results = await Promise.all(Array.from({ length: 5 }, () => (
    call(user, 'POST', `/debts/${debt.id}/payments`, { amount: 100, pay_date: today, record_transaction: true })
  )));
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  const list = (await call(user, 'GET', '/debts')).body.debts[0];
  assert.deepEqual([list.paid, list.remaining, list.status], [100, 0, 'paid']);
  const month = (await call(user, 'GET', `/summary?period=day&date=${today}`)).body;
  assert.equal(month.totals.expense, 100, 'ต้องมีรายจ่ายคู่กันแค่ก้อนเดียว');
});

test('ข้อมูลของใครของมัน: อีกบัญชีอ่าน/แก้/ลบ/ใช้หมวดหรือหนี้ของคนอื่นไม่ได้', async () => {
  const mine = await add(ann, 'income', 777, '2025-04-01', ['income', 'เงินเดือน']);
  const annFood = await categoryId(ann, 'expense', 'อาหาร');
  const debt = (await call(ann, 'POST', '/debts', { direction: 'owe', party: 'ลับ', principal: 500 })).body.debt;
  const payment = (await call(ann, 'POST', `/debts/${debt.id}/payments`, { amount: 10, pay_date: today })).body.payment;

  const bobTx = (await call(bob, 'GET', '/transactions?from=2025-04-01&to=2025-04-30')).body.transactions;
  assert.equal(bobTx.length, 0);
  assert.equal((await call(bob, 'GET', '/summary?period=month&date=2025-04-10')).body.totals.income, 0);
  assert.equal((await call(bob, 'GET', '/debts')).body.debts.length, 0);

  const bobFood = await categoryId(bob, 'expense', 'อาหาร');
  assert.notEqual(bobFood, annFood);
  const stolen = { kind: 'expense', amount: 1, tx_date: today, category_id: annFood };
  assert.equal((await call(bob, 'POST', '/transactions', stolen)).status, 400, 'ใช้หมวดของคนอื่นไม่ได้');

  assert.equal((await call(bob, 'PUT', `/transactions/${mine.id}`, { ...stolen, category_id: bobFood })).status, 404);
  assert.equal((await call(bob, 'DELETE', `/transactions/${mine.id}`)).status, 404);
  assert.equal((await call(bob, 'PUT', `/categories/${annFood}`, { name: 'แฮ็ก' })).status, 404);
  assert.equal((await call(bob, 'DELETE', `/categories/${annFood}`)).status, 404);
  assert.equal((await call(bob, 'PUT', `/debts/${debt.id}`, { direction: 'owe', party: 'x', principal: 999 })).status, 404);
  assert.equal((await call(bob, 'DELETE', `/debts/${debt.id}`)).status, 404);
  assert.equal((await call(bob, 'POST', `/debts/${debt.id}/payments`, { amount: 1, pay_date: today })).status, 404);
  assert.equal((await call(bob, 'DELETE', `/debt-payments/${payment.id}`)).status, 404);

  const still = (await call(ann, 'GET', '/debts')).body.debts.find((d) => d.id === debt.id);
  assert.deepEqual([still.party, still.principal, still.paid], ['ลับ', 500, 10]);
});

test('รูปแนบ: เพิ่ม ดู เปลี่ยน ลบได้ ตรวจชนิดไฟล์ และคนอื่นเข้าถึงไม่ได้', async () => {
  const tx = await add(ann, 'expense', 99, '2025-07-01', ['expense', 'อาหาร']);
  const url = `${ctx.base}/api/finance/transactions/${tx.id}/image`;
  const send = (user, method, body, type = 'image/jpeg') => fetch(url, {
    method,
    body,
    headers: { Cookie: user.client.state.cookie, 'X-CSRF-Token': user.client.state.csrf, ...(body && { 'Content-Type': type }) },
  });
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200_000, 7)]);
  const list = async () => (await call(ann, 'GET', '/transactions?from=2025-07-01&to=2025-07-01')).body.transactions[0];

  assert.equal((await list()).has_image, false);
  assert.equal((await send(ann, 'PUT', Buffer.from('<svg/>'))).status, 400, 'ไม่ใช่ JPEG');
  assert.equal((await send(ann, 'PUT', jpeg, 'image/png')).status, 400);
  assert.equal((await send(ann, 'PUT', Buffer.concat([jpeg, Buffer.alloc(700_000)]))).status, 413, 'ใหญ่เกิน');
  assert.equal((await send(ann, 'PUT', jpeg)).status, 204);
  assert.equal((await send(ann, 'PUT', jpeg)).status, 204, 'เปลี่ยนรูปทับได้');
  assert.equal((await list()).has_image, true);

  const got = await send(ann, 'GET');
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(jpeg));

  for (const method of ['GET', 'PUT', 'DELETE']) {
    assert.equal((await send(bob, method, method === 'PUT' ? jpeg : undefined)).status, 404, method);
  }
  assert.equal((await fetch(url)).status, 401);

  assert.equal((await send(ann, 'DELETE')).status, 204);
  assert.equal((await send(ann, 'GET')).status, 404);
  await send(ann, 'PUT', jpeg);
  await call(ann, 'DELETE', `/transactions/${tx.id}`);
  const [[{ total }]] = await ctx.pool.execute('SELECT COUNT(*) AS total FROM finance_tx_images WHERE transaction_id = ?', [tx.id]);
  assert.equal(Number(total), 0, 'ลบรายการแล้วรูปหายด้วย');
});
