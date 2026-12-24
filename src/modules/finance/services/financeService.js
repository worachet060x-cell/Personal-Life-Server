const pool = require('../../../config/database');
const HttpError = require('../../../utils/httpError');
const { bangkokDate, addDays } = require('../../../utils/date');
const { nextOccurrence, monthlyEquivalent } = require('../utils/recurrence');

const DEFAULT_CATEGORIES = {
  expense: ['อาหาร', 'เดินทาง', 'ที่พัก/ค่าน้ำไฟ', 'ช้อปปิ้ง', 'สุขภาพ', 'บันเทิง', 'การศึกษา', 'ชำระหนี้', 'อื่นๆ'],
  income: ['เงินเดือน', 'รายได้เสริม', 'ของขวัญ', 'ยอดยกมา', 'รับชำระหนี้', 'อื่นๆ'],
};
const DEBT_PAYMENT_CATEGORY = { owe: ['expense', 'ชำระหนี้'], lent: ['income', 'รับชำระหนี้'] };
const LIST_LIMIT = 1000;
const DUE_SOON_DAYS = 7;

const money = (value) => Math.round(Number(value ?? 0) * 100) / 100;
const cents = (value) => Math.round(Number(value) * 100);
const baht = (value) => Number(value).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function inTransaction(task) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await task(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// ---------- หมวดหมู่ ----------

/** ผู้ใช้ที่ยังไม่มีหมวดเลยจะได้ชุดเริ่มต้น (INSERT IGNORE + unique key กันซ้ำเมื่อเรียกพร้อมกัน) */
async function ensureDefaults(userId) {
  const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM finance_categories WHERE user_id = ?', [userId]);
  if (total) return;
  const rows = Object.entries(DEFAULT_CATEGORIES).flatMap(([kind, names]) => names.map((name) => [userId, kind, name]));
  await pool.query('INSERT IGNORE INTO finance_categories (user_id, kind, name) VALUES ?', [rows]);
}

async function listCategories(userId) {
  await ensureDefaults(userId);
  const [rows] = await pool.execute(
    `SELECT c.id, c.kind, c.name,
            (SELECT COUNT(*) FROM finance_transactions t WHERE t.category_id = c.id)
          + (SELECT COUNT(*) FROM finance_recurring r WHERE r.category_id = c.id) AS uses
     FROM finance_categories c WHERE c.user_id = ? ORDER BY c.kind, c.id`,
    [userId],
  );
  return rows.map((row) => ({ ...row, uses: Number(row.uses) }));
}

const duplicate = (error) => error.code === 'ER_DUP_ENTRY';

async function createCategory(userId, { name, kind }) {
  await ensureDefaults(userId);
  try {
    const [result] = await pool.execute('INSERT INTO finance_categories (user_id, kind, name) VALUES (?, ?, ?)', [userId, kind, name]);
    return { id: result.insertId, kind, name, uses: 0 };
  } catch (error) {
    if (duplicate(error)) throw new HttpError(409, 'มีหมวดหมู่ชื่อนี้อยู่แล้ว', { name: 'มีหมวดหมู่ชื่อนี้อยู่แล้ว' });
    throw error;
  }
}

async function renameCategory(userId, id, { name }) {
  try {
    const [result] = await pool.execute('UPDATE finance_categories SET name = ? WHERE id = ? AND user_id = ?', [name, id, userId]);
    if (!result.affectedRows) throw new HttpError(404, 'ไม่พบหมวดหมู่');
  } catch (error) {
    if (duplicate(error)) throw new HttpError(409, 'มีหมวดหมู่ชื่อนี้อยู่แล้ว', { name: 'มีหมวดหมู่ชื่อนี้อยู่แล้ว' });
    throw error;
  }
  return { id, name };
}

async function deleteCategory(userId, id) {
  // ล็อกแถวหมวดไว้: การเพิ่มรายการที่อ้างหมวดนี้ต้องรอ จึงไม่มีรายการหลุดเป็นไม่มีหมวดระหว่างลบ
  await inTransaction(async (connection) => {
    const [[category]] = await connection.execute('SELECT id FROM finance_categories WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
    if (!category) throw new HttpError(404, 'ไม่พบหมวดหมู่');
    const [[{ uses }]] = await connection.execute(
      `SELECT (SELECT COUNT(*) FROM finance_transactions WHERE category_id = ?)
            + (SELECT COUNT(*) FROM finance_recurring WHERE category_id = ?) AS uses`,
      [id, id],
    );
    if (uses) throw new HttpError(409, 'หมวดนี้มีรายการใช้อยู่ ลบไม่ได้ (เปลี่ยนชื่อแทนได้)');
    await connection.execute('DELETE FROM finance_categories WHERE id = ? AND user_id = ?', [id, userId]);
  });
}

/** หมวดตามชื่อ (สร้างให้ถ้าผู้ใช้ลบไปแล้ว) ใช้กับรายการที่ระบบสร้างเอง เช่น ชำระหนี้ */
async function categoryByName(connection, userId, kind, name) {
  await connection.execute('INSERT IGNORE INTO finance_categories (user_id, kind, name) VALUES (?, ?, ?)', [userId, kind, name]);
  const [[row]] = await connection.execute(
    'SELECT id FROM finance_categories WHERE user_id = ? AND kind = ? AND name = ?',
    [userId, kind, name],
  );
  return row.id;
}

async function assertCategory(userId, categoryId, kind) {
  if (categoryId === null) return;
  const [[row]] = await pool.execute('SELECT kind FROM finance_categories WHERE id = ? AND user_id = ?', [categoryId, userId]);
  if (!row || row.kind !== kind) throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { category_id: 'หมวดหมู่ไม่ถูกต้อง' });
}

// ---------- รายการรับ-จ่าย-ออม ----------

function monthRange(date) {
  const [year, month] = date.split('-').map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${date.slice(0, 7)}-01`, to: `${date.slice(0, 7)}-${String(last).padStart(2, '0')}` };
}

async function listTransactions(userId, query) {
  await postDueRecurring(userId);
  const range = query.from || query.to ? { from: query.from ?? '2000-01-01', to: query.to ?? '2100-12-31' } : monthRange(bangkokDate());
  const where = ['t.user_id = ?', 't.tx_date BETWEEN ? AND ?'];
  const params = [userId, range.from, range.to];
  if (query.kind) { where.push('t.kind = ?'); params.push(query.kind); }
  if (query.categoryId) { where.push('t.category_id = ?'); params.push(query.categoryId); }

  const [rows] = await pool.execute(
    `SELECT t.id, t.tx_date, t.kind, t.category_id, c.name AS category_name, t.amount, t.note, t.recurring_id,
            EXISTS (SELECT 1 FROM finance_debt_payments p WHERE p.transaction_id = t.id) AS from_debt,
            EXISTS (SELECT 1 FROM finance_tx_images i WHERE i.transaction_id = t.id) AS has_image
     FROM finance_transactions t LEFT JOIN finance_categories c ON c.id = t.category_id
     WHERE ${where.join(' AND ')}
     ORDER BY t.tx_date DESC, t.id DESC LIMIT ${LIST_LIMIT + 1}`,
    params,
  );
  const truncated = rows.length > LIST_LIMIT;
  return {
    ...range,
    truncated,
    transactions: rows.slice(0, LIST_LIMIT).map((row) => ({ ...row, amount: money(row.amount), from_debt: Boolean(row.from_debt), has_image: Boolean(row.has_image) })),
  };
}

async function createTransaction(userId, tx) {
  await assertCategory(userId, tx.category_id, tx.kind);
  const [result] = await pool.execute(
    'INSERT INTO finance_transactions (user_id, tx_date, kind, category_id, amount, note) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, tx.tx_date, tx.kind, tx.category_id, tx.amount, tx.note],
  );
  return { id: result.insertId, ...tx };
}

async function assertNotDebtPayment(id) {
  const [[linked]] = await pool.execute('SELECT id FROM finance_debt_payments WHERE transaction_id = ? LIMIT 1', [id]);
  if (linked) throw new HttpError(409, 'รายการนี้มาจากการชำระหนี้ ให้แก้หรือลบที่หน้าหนี้สิน');
}

async function updateTransaction(userId, id, tx) {
  const [[existing]] = await pool.execute('SELECT id FROM finance_transactions WHERE id = ? AND user_id = ?', [id, userId]);
  if (!existing) throw new HttpError(404, 'ไม่พบรายการนี้');
  await assertNotDebtPayment(id);
  await assertCategory(userId, tx.category_id, tx.kind);
  await pool.execute(
    'UPDATE finance_transactions SET tx_date = ?, kind = ?, category_id = ?, amount = ?, note = ? WHERE id = ? AND user_id = ?',
    [tx.tx_date, tx.kind, tx.category_id, tx.amount, tx.note, id, userId],
  );
  return { id, ...tx };
}

async function deleteTransaction(userId, id) {
  const [[existing]] = await pool.execute('SELECT id FROM finance_transactions WHERE id = ? AND user_id = ?', [id, userId]);
  if (!existing) throw new HttpError(404, 'ไม่พบรายการนี้');
  await assertNotDebtPayment(id);
  await pool.execute('DELETE FROM finance_transactions WHERE id = ? AND user_id = ?', [id, userId]);
}

// ---------- รูปแนบ ----------

async function assertOwnTransaction(userId, id) {
  const [[row]] = await pool.execute('SELECT id FROM finance_transactions WHERE id = ? AND user_id = ?', [id, userId]);
  if (!row) throw new HttpError(404, 'ไม่พบรายการนี้');
}

async function getImage(userId, id) {
  const [[row]] = await pool.execute('SELECT data FROM finance_tx_images WHERE transaction_id = ? AND user_id = ?', [id, userId]);
  if (!row) throw new HttpError(404, 'ไม่พบรูปภาพ');
  return row.data;
}

async function saveImage(userId, id, data) {
  await assertOwnTransaction(userId, id);
  await pool.execute(
    'INSERT INTO finance_tx_images (transaction_id, user_id, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)',
    [id, userId, data],
  );
}

async function deleteImage(userId, id) {
  await assertOwnTransaction(userId, id);
  await pool.execute('DELETE FROM finance_tx_images WHERE transaction_id = ? AND user_id = ?', [id, userId]);
}

// ---------- รายการประจำ ----------

const MAX_CATCH_UP = 400; // กันลูปยาวเมื่อเปิดแอปหลังหายไปนานมาก ที่เหลือจะลงในคำขอถัดไป

/**
 * ลงรายการที่ถึงวันครบรอบแล้วให้ครบ (วันที่ของรายการ = วันครบรอบนั้นๆ ไม่ใช่วันนี้)
 * ล็อกแถวต้นแบบ (FOR UPDATE) แล้วค่อยลงและเลื่อน next_date จึงไม่ลงซ้ำแม้เปิดหลายหน้าพร้อมกัน
 */
async function postDueRecurring(userId) {
  const today = bangkokDate();
  const [due] = await pool.execute(
    `SELECT id FROM finance_recurring
     WHERE user_id = ? AND is_active = 1 AND next_date <= ? AND (end_date IS NULL OR next_date <= end_date)`,
    [userId, today],
  );
  for (const { id } of due) {
    await inTransaction(async (connection) => {
      const [[item]] = await connection.execute('SELECT * FROM finance_recurring WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
      if (!item || !item.is_active) return;
      let next = item.next_date;
      let posted = 0;
      while (next <= today && (!item.end_date || next <= item.end_date) && posted < MAX_CATCH_UP) {
        await connection.execute(
          'INSERT INTO finance_transactions (user_id, tx_date, kind, category_id, amount, note, recurring_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [userId, next, item.kind, item.category_id, item.amount, item.name, item.id],
        );
        next = nextOccurrence(next, item.frequency, item.anchor_day);
        posted += 1;
      }
      if (posted) await connection.execute('UPDATE finance_recurring SET next_date = ? WHERE id = ?', [next, id]);
    });
  }
}

function recurringView(row) {
  const amount = money(row.amount);
  let status = 'active';
  if (!row.is_active) status = 'paused';
  else if (row.end_date && row.next_date > row.end_date) status = 'ended';
  return {
    id: row.id, name: row.name, kind: row.kind, category_id: row.category_id, category_name: row.category_name,
    amount, frequency: row.frequency, next_date: row.next_date, end_date: row.end_date,
    is_active: Boolean(row.is_active), status, monthly_amount: monthlyEquivalent(amount, row.frequency),
  };
}

async function listRecurring(userId) {
  await postDueRecurring(userId);
  const [rows] = await pool.execute(
    `SELECT r.*, c.name AS category_name FROM finance_recurring r LEFT JOIN finance_categories c ON c.id = r.category_id
     WHERE r.user_id = ? ORDER BY r.is_active DESC, r.next_date, r.id LIMIT 500`,
    [userId],
  );
  const items = rows.map(recurringView);
  const monthly = (kind) => money(items.filter((item) => item.status === 'active' && item.kind === kind).reduce((sum, item) => sum + item.monthly_amount, 0));
  return { recurring: items, summary: { monthly_income: monthly('income'), monthly_expense: monthly('expense'), monthly_saving: monthly('saving') } };
}

async function createRecurring(userId, item) {
  if (item.start_date < bangkokDate()) {
    throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { start_date: 'ต้องเป็นวันนี้หรืออนาคต (ระบบไม่ลงรายการย้อนหลังให้)' });
  }
  await assertCategory(userId, item.category_id, item.kind);
  const [result] = await pool.execute(
    `INSERT INTO finance_recurring (user_id, name, kind, category_id, amount, frequency, anchor_day, next_date, end_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [userId, item.name, item.kind, item.category_id, item.amount, item.frequency, Number(item.start_date.slice(8)), item.start_date, item.end_date],
  );
  await postDueRecurring(userId); // เริ่มวันนี้ = ลงรายการแรกทันที
  return { id: result.insertId };
}

/** start_date ตอนแก้ = "ครั้งถัดไป" ถ้าเป็นอดีต (เช่นหยุดไว้นานแล้วเปิดใหม่) ข้ามไปครั้งที่ยังไม่ถึง ไม่ลงย้อนหลัง */
async function updateRecurring(userId, id, item) {
  await assertCategory(userId, item.category_id, item.kind);
  await inTransaction(async (connection) => {
    const [[existing]] = await connection.execute('SELECT next_date, anchor_day FROM finance_recurring WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
    if (!existing) throw new HttpError(404, 'ไม่พบรายการประจำ');
    const today = bangkokDate();
    const changed = item.start_date !== existing.next_date;
    const anchor = changed ? Number(item.start_date.slice(8)) : existing.anchor_day;
    let next = item.start_date;
    for (let guard = 0; next < today && guard < 6000; guard += 1) next = nextOccurrence(next, item.frequency, anchor);
    await connection.execute(
      `UPDATE finance_recurring SET name = ?, kind = ?, category_id = ?, amount = ?, frequency = ?, anchor_day = ?,
              next_date = ?, end_date = ?, is_active = ? WHERE id = ? AND user_id = ?`,
      [item.name, item.kind, item.category_id, item.amount, item.frequency, anchor, next, item.end_date, item.is_active ? 1 : 0, id, userId],
    );
  });
  await postDueRecurring(userId);
  return { id };
}

async function deleteRecurring(userId, id) {
  const [result] = await pool.execute('DELETE FROM finance_recurring WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบรายการประจำ');
}

// ---------- สรุป ----------

/** วัน = วันเดียว, สัปดาห์ = จันทร์-อาทิตย์, เดือน = วันที่ 1 ถึงสิ้นเดือน */
function periodRange(period, date) {
  if (period === 'day') return { from: date, to: date };
  if (period === 'week') {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = อาทิตย์
    const from = addDays(date, -((weekday + 6) % 7));
    return { from, to: addDays(from, 6) };
  }
  return monthRange(date);
}

function breakdown(rows, kind) {
  const items = rows.filter((row) => row.kind === kind);
  const total = items.reduce((sum, row) => sum + Number(row.total), 0);
  return items
    .map((row) => ({
      category_id: row.category_id,
      name: row.name ?? 'ไม่ระบุหมวด',
      total: money(row.total),
      percent: total ? Math.round((Number(row.total) / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.total - a.total);
}

async function getSummary(userId, { period, date }) {
  await postDueRecurring(userId);
  const { from, to } = periodRange(period, date);
  const [[totalRows], [categoryRows], [dayRows], [[position]]] = await Promise.all([
    pool.execute(
      'SELECT kind, SUM(amount) AS total FROM finance_transactions WHERE user_id = ? AND tx_date BETWEEN ? AND ? GROUP BY kind',
      [userId, from, to],
    ),
    pool.execute(
      `SELECT t.kind, t.category_id, c.name, SUM(t.amount) AS total
       FROM finance_transactions t LEFT JOIN finance_categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.tx_date BETWEEN ? AND ? AND t.kind IN ('income','expense') GROUP BY t.kind, t.category_id, c.name`,
      [userId, from, to],
    ),
    pool.execute(
      `SELECT tx_date, kind, SUM(amount) AS total FROM finance_transactions
       WHERE user_id = ? AND tx_date BETWEEN ? AND ? AND kind IN ('income','expense') GROUP BY tx_date, kind`,
      [userId, from, to],
    ),
    pool.execute(
      `SELECT COALESCE(SUM(CASE kind WHEN 'income' THEN amount WHEN 'withdraw' THEN amount ELSE -amount END), 0) AS balance,
              COALESCE(SUM(CASE kind WHEN 'saving' THEN amount WHEN 'withdraw' THEN -amount ELSE 0 END), 0) AS savings
       FROM finance_transactions WHERE user_id = ? AND tx_date <= ?`,
      [userId, to],
    ),
  ]);

  const sum = Object.fromEntries(totalRows.map((row) => [row.kind, money(row.total)]));
  const totals = { income: sum.income ?? 0, expense: sum.expense ?? 0, saving: sum.saving ?? 0, withdraw: sum.withdraw ?? 0 };

  const byDay = new Map();
  for (const row of dayRows) byDay.set(row.tx_date, { ...byDay.get(row.tx_date), [row.kind]: money(row.total) });
  const series = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    series.push({ date: day, income: byDay.get(day)?.income ?? 0, expense: byDay.get(day)?.expense ?? 0 });
  }

  const balance = money(position.balance);
  const savings = money(position.savings);
  return {
    period, from, to,
    totals: { ...totals, net: money(totals.income - totals.expense) },
    expense_by_category: breakdown(categoryRows, 'expense'),
    income_by_category: breakdown(categoryRows, 'income'),
    series,
    position: { as_of: to, balance, savings, total: money(balance + savings) },
  };
}

// ---------- หนี้ ----------

function debtView(row, payments, today) {
  const paid = money(payments.reduce((sum, payment) => sum + payment.amount, 0));
  const principal = money(row.principal);
  const remaining = money(principal - paid);
  let status = 'open';
  if (remaining <= 0) status = 'paid';
  else if (row.due_date && row.due_date < today) status = 'overdue';
  const daysUntilDue = row.due_date
    ? Math.round((new Date(`${row.due_date}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000)
    : null;
  return {
    id: row.id, direction: row.direction, party: row.party, principal, paid, remaining,
    due_date: row.due_date, days_until_due: status === 'paid' ? null : daysUntilDue,
    note: row.note, status, payments,
  };
}

async function listDebts(userId) {
  const today = bangkokDate();
  const [[rows], [payRows]] = await Promise.all([
    pool.execute('SELECT id, direction, party, principal, due_date, note FROM finance_debts WHERE user_id = ? ORDER BY id DESC LIMIT 500', [userId]),
    pool.execute(
      'SELECT id, debt_id, pay_date, amount, note, transaction_id FROM finance_debt_payments WHERE user_id = ? ORDER BY pay_date DESC, id DESC',
      [userId],
    ),
  ]);
  const byDebt = new Map();
  for (const row of payRows) {
    const list = byDebt.get(row.debt_id) ?? [];
    list.push({ id: row.id, pay_date: row.pay_date, amount: money(row.amount), note: row.note, recorded: row.transaction_id !== null });
    byDebt.set(row.debt_id, list);
  }
  const debts = rows.map((row) => debtView(row, byDebt.get(row.id) ?? [], today));

  // ยังไม่จ่าย: เรียงตามวันครบกำหนด (ไม่มีกำหนดอยู่ท้าย) ที่จ่ายครบแล้วอยู่ล่างสุด
  const rank = (debt) => (debt.status === 'paid' ? 2 : debt.due_date ? 0 : 1);
  debts.sort((a, b) => rank(a) - rank(b) || (a.due_date ?? '').localeCompare(b.due_date ?? '') || b.id - a.id);

  const open = debts.filter((debt) => debt.status !== 'paid');
  const remainingOf = (direction) => money(open.filter((debt) => debt.direction === direction).reduce((sum, debt) => sum + debt.remaining, 0));
  return {
    debts,
    summary: {
      owe_remaining: remainingOf('owe'),
      lent_remaining: remainingOf('lent'),
      overdue_count: open.filter((debt) => debt.status === 'overdue').length,
      due_soon_count: open.filter((debt) => debt.status === 'open' && debt.days_until_due !== null && debt.days_until_due <= DUE_SOON_DAYS).length,
    },
  };
}

async function createDebt(userId, debt) {
  const [result] = await pool.execute(
    'INSERT INTO finance_debts (user_id, direction, party, principal, due_date, note) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, debt.direction, debt.party, debt.principal, debt.due_date, debt.note],
  );
  return { id: result.insertId, ...debt };
}

async function updateDebt(userId, id, debt) {
  return inTransaction(async (connection) => {
    const [[existing]] = await connection.execute('SELECT id, direction FROM finance_debts WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
    if (!existing) throw new HttpError(404, 'ไม่พบรายการหนี้');
    const [[{ paid }]] = await connection.execute('SELECT COALESCE(SUM(amount), 0) AS paid FROM finance_debt_payments WHERE debt_id = ?', [id]);
    if (cents(debt.principal) < cents(paid)) {
      throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { principal: `ต่ำกว่ายอดที่ชำระแล้ว (${baht(paid)})` });
    }
    if (debt.direction !== existing.direction && cents(paid) > 0) {
      throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { direction: 'เปลี่ยนประเภทไม่ได้เมื่อมีการชำระแล้ว' });
    }
    await connection.execute(
      'UPDATE finance_debts SET direction = ?, party = ?, principal = ?, due_date = ?, note = ? WHERE id = ? AND user_id = ?',
      [debt.direction, debt.party, debt.principal, debt.due_date, debt.note, id, userId],
    );
    return { id, ...debt };
  });
}

/** ลบหนี้ + ประวัติชำระ; รายการรับ/จ่ายที่เคยบันทึกคู่กันยังอยู่ เพราะเงินเคลื่อนไหวจริงไปแล้ว */
async function deleteDebt(userId, id) {
  const [result] = await pool.execute('DELETE FROM finance_debts WHERE id = ? AND user_id = ?', [id, userId]);
  if (!result.affectedRows) throw new HttpError(404, 'ไม่พบรายการหนี้');
}

async function addPayment(userId, debtId, payment) {
  return inTransaction(async (connection) => {
    const [[debt]] = await connection.execute(
      'SELECT id, direction, party, principal FROM finance_debts WHERE id = ? AND user_id = ? FOR UPDATE',
      [debtId, userId],
    );
    if (!debt) throw new HttpError(404, 'ไม่พบรายการหนี้');
    const [[{ paid }]] = await connection.execute('SELECT COALESCE(SUM(amount), 0) AS paid FROM finance_debt_payments WHERE debt_id = ?', [debtId]);
    const remaining = cents(debt.principal) - cents(paid);
    if (cents(payment.amount) > remaining) {
      throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { amount: remaining > 0 ? `เกินยอดคงเหลือ (${baht(remaining / 100)})` : 'หนี้นี้ชำระครบแล้ว' });
    }

    let transactionId = null;
    if (payment.record) {
      const [kind, categoryName] = DEBT_PAYMENT_CATEGORY[debt.direction];
      const categoryId = await categoryByName(connection, userId, kind, categoryName);
      const [tx] = await connection.execute(
        'INSERT INTO finance_transactions (user_id, tx_date, kind, category_id, amount, note) VALUES (?, ?, ?, ?, ?, ?)',
        [userId, payment.pay_date, kind, categoryId, payment.amount, `หนี้: ${debt.party}`.slice(0, 200)],
      );
      transactionId = tx.insertId;
    }
    const [result] = await connection.execute(
      'INSERT INTO finance_debt_payments (debt_id, user_id, pay_date, amount, note, transaction_id) VALUES (?, ?, ?, ?, ?, ?)',
      [debtId, userId, payment.pay_date, payment.amount, payment.note, transactionId],
    );
    return { id: result.insertId, debt_id: debtId, amount: payment.amount, pay_date: payment.pay_date, recorded: transactionId !== null };
  });
}

async function deletePayment(userId, id) {
  await inTransaction(async (connection) => {
    const [[payment]] = await connection.execute(
      'SELECT id, transaction_id FROM finance_debt_payments WHERE id = ? AND user_id = ? FOR UPDATE',
      [id, userId],
    );
    if (!payment) throw new HttpError(404, 'ไม่พบรายการชำระ');
    await connection.execute('DELETE FROM finance_debt_payments WHERE id = ?', [id]);
    if (payment.transaction_id) {
      await connection.execute('DELETE FROM finance_transactions WHERE id = ? AND user_id = ?', [payment.transaction_id, userId]);
    }
  });
}

module.exports = {
  listCategories, createCategory, renameCategory, deleteCategory,
  listTransactions, createTransaction, updateTransaction, deleteTransaction, getImage, saveImage, deleteImage,
  getSummary, listRecurring, createRecurring, updateRecurring, deleteRecurring, listDebts, createDebt, updateDebt, deleteDebt, addPayment, deletePayment,
};
