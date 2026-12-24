const { parseNumber, throwIfInvalid, text } = require('../../../utils/validators');
const { bangkokDate, isCalendarDate } = require('../../../utils/date');

const TX_KINDS = ['income', 'expense', 'saving', 'withdraw'];
const CATEGORY_KINDS = ['income', 'expense'];
const DIRECTIONS = ['owe', 'lent'];
const MAX_MONEY = 9999999999.99;
const MONEY_MESSAGE = 'ใส่จำนวนเงินมากกว่า 0 (ทศนิยมไม่เกิน 2 ตำแหน่ง)';

const pastDate = (value) => isCalendarDate(value) && value >= '2000-01-01' && value <= bangkokDate();
const PAST_MESSAGE = 'วันที่ไม่ถูกต้องหรือเป็นวันในอนาคต';

/** จำนวนเงิน: > 0 และทศนิยมไม่เกิน 2 ตำแหน่ง (ไม่ปัดเศษให้เงียบๆ) */
function parseMoney(value) {
  const amount = parseNumber(value, 0.01, MAX_MONEY);
  if (amount === undefined) return undefined;
  const original = Number(value); // parseNumber ปัดเป็น 2 ตำแหน่งแล้ว จึงเทียบกับค่าที่ส่งมาจริง
  return Math.abs(original * 100 - Math.round(original * 100)) < 1e-6 ? amount : undefined;
}

function parseOptionalId(value) {
  if (value === undefined || value === null || value === '') return null;
  const raw = String(value);
  return /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : undefined;
}

const limitedText = (value, max) => {
  const result = text(value);
  return [...result].length <= max ? result : undefined;
};

// ต้องต่ำกว่า max_allowed_packet ของ XAMPP (ค่าเริ่มต้น 1 MB)
const MAX_IMAGE_BYTES = 800 * 1024;

function parseImage(body) {
  const isJpeg = Buffer.isBuffer(body) && body.length > 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  throwIfInvalid(isJpeg ? {} : { image: 'ไฟล์รูปไม่ถูกต้อง' });
  return body;
}

function parseTransaction(body) {
  const fields = {};
  const kind = TX_KINDS.includes(body.kind) ? body.kind : undefined;
  if (!kind) fields.kind = 'เลือกประเภทรายการ';

  const amount = parseMoney(body.amount);
  if (amount === undefined) fields.amount = MONEY_MESSAGE;
  if (!pastDate(body.tx_date)) fields.tx_date = PAST_MESSAGE;

  const note = limitedText(body.note, 200);
  if (note === undefined) fields.note = 'ไม่เกิน 200 ตัวอักษร';

  let categoryId = null;
  if (kind === 'income' || kind === 'expense') {
    categoryId = parseOptionalId(body.category_id);
    if (!categoryId) fields.category_id = 'เลือกหมวดหมู่';
  }

  throwIfInvalid(fields);
  return { kind, amount, tx_date: body.tx_date, category_id: categoryId, note: note || null };
}

function parseTransactionQuery(query) {
  const fields = {};
  const range = {};
  for (const key of ['from', 'to']) {
    if (query[key] === undefined || query[key] === '') continue;
    if (!isCalendarDate(query[key]) || query[key] < '2000-01-01' || query[key] > '2100-12-31') {
      fields[key] = 'วันที่ไม่ถูกต้อง';
    } else range[key] = query[key];
  }
  const filter = {};
  if (query.kind !== undefined && query.kind !== '') {
    if (TX_KINDS.includes(query.kind)) filter.kind = query.kind;
    else fields.kind = 'ประเภทไม่ถูกต้อง';
  }
  if (query.category_id !== undefined && query.category_id !== '') {
    const id = parseOptionalId(query.category_id);
    if (id) filter.categoryId = id;
    else fields.category_id = 'หมวดหมู่ไม่ถูกต้อง';
  }
  throwIfInvalid(fields);
  return { ...range, ...filter };
}

function parseCategory(body, { withKind }) {
  const fields = {};
  const name = text(body.name);
  if (!name || [...name].length > 50) fields.name = 'ใส่ชื่อ 1-50 ตัวอักษร';
  let kind;
  if (withKind) {
    kind = CATEGORY_KINDS.includes(body.kind) ? body.kind : undefined;
    if (!kind) fields.kind = 'เลือกประเภท';
  }
  throwIfInvalid(fields);
  return { name, kind };
}

function parseSummaryQuery(query) {
  const period = query.period === undefined || query.period === '' ? 'month' : query.period;
  const fields = {};
  if (!['day', 'week', 'month'].includes(period)) fields.period = 'ช่วงเวลาไม่ถูกต้อง';
  const date = query.date === undefined || query.date === '' ? bangkokDate() : query.date;
  if (!isCalendarDate(date) || date < '2000-01-01' || date > '2100-12-31') fields.date = 'วันที่ไม่ถูกต้อง';
  throwIfInvalid(fields);
  return { period, date };
}

function parseDebt(body) {
  const fields = {};
  const direction = DIRECTIONS.includes(body.direction) ? body.direction : undefined;
  if (!direction) fields.direction = 'เลือกประเภทหนี้';
  const party = text(body.party);
  if (!party || [...party].length > 100) fields.party = 'ใส่ชื่อ 1-100 ตัวอักษร';
  const principal = parseMoney(body.principal);
  if (principal === undefined) fields.principal = MONEY_MESSAGE;

  let dueDate = null;
  if (body.due_date !== undefined && body.due_date !== null && body.due_date !== '') {
    if (!isCalendarDate(body.due_date) || body.due_date < '2000-01-01' || body.due_date > '2100-12-31') {
      fields.due_date = 'วันที่ไม่ถูกต้อง';
    } else dueDate = body.due_date;
  }
  const note = limitedText(body.note, 500);
  if (note === undefined) fields.note = 'ไม่เกิน 500 ตัวอักษร';

  throwIfInvalid(fields);
  return { direction, party, principal, due_date: dueDate, note: note || null };
}

function parsePayment(body) {
  const fields = {};
  const amount = parseMoney(body.amount);
  if (amount === undefined) fields.amount = MONEY_MESSAGE;
  if (!pastDate(body.pay_date)) fields.pay_date = PAST_MESSAGE;
  const note = limitedText(body.note, 200);
  if (note === undefined) fields.note = 'ไม่เกิน 200 ตัวอักษร';
  throwIfInvalid(fields);
  return { amount, pay_date: body.pay_date, note: note || null, record: body.record_transaction === true };
}

const FREQUENCIES = ['weekly', 'monthly', 'yearly'];

function parseRecurring(body) {
  const fields = {};
  const name = text(body.name);
  if (!name || [...name].length > 100) fields.name = 'ใส่ชื่อ 1-100 ตัวอักษร';
  const kind = TX_KINDS.includes(body.kind) ? body.kind : undefined;
  if (!kind) fields.kind = 'เลือกประเภทรายการ';
  const amount = parseMoney(body.amount);
  if (amount === undefined) fields.amount = MONEY_MESSAGE;
  const frequency = FREQUENCIES.includes(body.frequency) ? body.frequency : undefined;
  if (!frequency) fields.frequency = 'เลือกความถี่';

  let categoryId = null;
  if (kind === 'income' || kind === 'expense') {
    categoryId = parseOptionalId(body.category_id);
    if (!categoryId) fields.category_id = 'เลือกหมวดหมู่';
  }

  const inRange = (value) => isCalendarDate(value) && value >= '2000-01-01' && value <= '2100-12-31';
  if (!inRange(body.start_date)) fields.start_date = 'วันที่ไม่ถูกต้อง';
  let endDate = null;
  if (body.end_date !== undefined && body.end_date !== null && body.end_date !== '') {
    if (!inRange(body.end_date)) fields.end_date = 'วันที่ไม่ถูกต้อง';
    else if (inRange(body.start_date) && body.end_date < body.start_date) fields.end_date = 'ต้องไม่ก่อนวันเริ่ม';
    else endDate = body.end_date;
  }

  throwIfInvalid(fields);
  return {
    name, kind, amount, frequency, category_id: categoryId,
    start_date: body.start_date, end_date: endDate, is_active: body.is_active !== false,
  };
}

module.exports = {
  parseRecurring, parseImage, MAX_IMAGE_BYTES,
  parseTransaction, parseTransactionQuery, parseCategory, parseSummaryQuery, parseDebt, parsePayment,
};
