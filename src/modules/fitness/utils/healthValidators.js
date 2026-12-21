const { parseNumber, throwIfInvalid, text } = require('../../../utils/validators');
const { bangkokDate, isCalendarDate } = require('../../../utils/date');

const validDate = (value) => isCalendarDate(value) && value >= '2000-01-01' && value <= bangkokDate();

function parseAmount(body, fields) {
  const amount = parseNumber(body.amount_ml, 1, 5000);
  if (amount === undefined || !Number.isInteger(amount)) fields.amount_ml = 'ใส่จำนวนเต็ม 1-5000 ml';
  return amount;
}

function parseWaterLog(body) {
  const fields = {};
  const amount = parseAmount(body, fields);
  if (!validDate(body.log_date)) fields.log_date = 'วันที่ไม่ถูกต้องหรือเป็นวันในอนาคต';
  throwIfInvalid(fields);
  return { amount_ml: amount, log_date: body.log_date };
}

function parseWaterUpdate(body) {
  const fields = {};
  const amount = parseAmount(body, fields);
  throwIfInvalid(fields);
  return { amount_ml: amount };
}

const OPTIONAL_MEASURES = {
  waist_cm: [20, 300], chest_cm: [30, 300], arm_cm: [10, 100], thigh_cm: [20, 200], body_fat_pct: [2, 75],
};

function parseBodyMetric(body) {
  const fields = {};
  const metric = {
    measurement_date: body.measurement_date,
    weight_kg: parseNumber(body.weight_kg, 20, 400),
    notes: text(body.notes) || null,
  };
  if (!validDate(metric.measurement_date)) fields.measurement_date = 'วันที่ไม่ถูกต้องหรือเป็นวันในอนาคต';
  if (body.weight_kg === '' || body.weight_kg === null || metric.weight_kg === undefined) fields.weight_kg = 'ใส่ 20-400 กก.';
  if (metric.notes && [...metric.notes].length > 500) fields.notes = 'ไม่เกิน 500 ตัวอักษร';

  for (const [key, [min, max]] of Object.entries(OPTIONAL_MEASURES)) {
    const raw = body[key];
    if (raw === undefined || raw === null || raw === '') {
      metric[key] = null;
      continue;
    }
    metric[key] = parseNumber(raw, min, max);
    if (metric[key] === undefined) fields[key] = `ใส่ ${min}-${max}`;
  }

  throwIfInvalid(fields);
  return metric;
}

module.exports = { parseWaterLog, parseWaterUpdate, parseBodyMetric };
