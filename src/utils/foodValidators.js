const HttpError = require('./httpError');
const { bangkokDate, isCalendarDate } = require('./date');
const { parseNumber, throwIfInvalid, text } = require('./validators');

const MEAL_TYPES = ['breakfast', 'lunch', 'dinner', 'snack'];

const NUMBER_FIELDS = {
  serving_size: [0.1, 10000],
  calories_kcal: [0, 10000],
  protein_g: [0, 1000],
  carbs_g: [0, 1000],
  fat_g: [0, 1000],
};
const OPTIONAL = new Set(['protein_g', 'carbs_g', 'fat_g']);

function collectFood(body, nameKey, fields) {
  const name = text(body[nameKey]);
  const unit = text(body.serving_unit);
  if (!name || [...name].length > 150) fields[nameKey] = 'ใส่ชื่อไม่เกิน 150 ตัวอักษร';
  if (!unit || [...unit].length > 20) fields.serving_unit = 'ใส่หน่วย เช่น g, จาน, ฟอง';

  const food = { name, serving_unit: unit };
  for (const [key, [min, max]] of Object.entries(NUMBER_FIELDS)) {
    const raw = body[key];
    const empty = raw === undefined || raw === null || raw === '';
    const value = empty && OPTIONAL.has(key) ? 0 : parseNumber(raw, min, max);
    if (value === undefined) fields[key] = `ใส่ตัวเลข ${min}-${max}`;
    food[key] = value;
  }
  return food;
}

function parseFood(body) {
  const fields = {};
  const food = collectFood(body, 'name', fields);
  throwIfInvalid(fields);
  return food;
}

function parseDate(value, field = 'date') {
  if (!isCalendarDate(value) || value < '2000-01-01' || value > bangkokDate()) {
    throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { [field]: 'วันที่ไม่ถูกต้องหรือเป็นวันในอนาคต' });
  }
  return value;
}

/** ไม่ส่งมา = วันนี้ (เวลาไทย) */
const dateOrToday = (value) => (value === undefined || value === '' ? bangkokDate() : parseDate(value));

function collectEntry(body, fields) {
  const quantity = parseNumber(body.quantity, 0.01, 10000);
  if (quantity === undefined) fields.quantity = 'ใส่ปริมาณ 0.01-10000';
  if (!MEAL_TYPES.includes(body.meal_type)) fields.meal_type = 'เลือกมื้ออาหาร';
  if (!isCalendarDate(body.log_date) || body.log_date < '2000-01-01' || body.log_date > bangkokDate()) {
    fields.log_date = 'วันที่ไม่ถูกต้องหรือเป็นวันในอนาคต';
  }
  return { quantity, meal_type: body.meal_type, log_date: body.log_date };
}

/** บันทึกจากฐานข้อมูล (food_item_id) หรือกรอกเอง (food_name + ค่าโภชนาการ) */
function parseNewLog(body) {
  const fields = {};
  const entry = collectEntry(body, fields);

  if (body.food_item_id !== undefined && body.food_item_id !== null && body.food_item_id !== '') {
    const id = Number(body.food_item_id);
    if (!Number.isInteger(id) || id < 1) fields.food_item_id = 'ไม่พบอาหาร';
    throwIfInvalid(fields);
    return { entry, foodItemId: id };
  }

  const food = collectFood(body, 'food_name', fields);
  throwIfInvalid(fields);
  return { entry, food, saveToMyFoods: body.save_to_my_foods === true || body.save_to_my_foods === 'on' };
}

function parseLogUpdate(body) {
  const fields = {};
  const entry = collectEntry(body, fields);
  throwIfInvalid(fields);
  return entry;
}

const WATER_RANGE = [500, 8000];

function parseGoal(body) {
  const rules = {
    calories_kcal: [800, 10000], protein_g: [0, 1000], carbs_g: [0, 1500], fat_g: [0, 1000], water_ml: WATER_RANGE,
  };
  const fields = {};
  const goal = {};
  for (const [key, [min, max]] of Object.entries(rules)) {
    const empty = body[key] === '' || body[key] === null || body[key] === undefined;
    if (key === 'water_ml' && empty) continue; // ไม่ส่งเป้าน้ำ = ใช้ค่าเดิม
    goal[key] = empty ? undefined : parseNumber(body[key], min, max);
    if (goal[key] === undefined) fields[key] = `ใส่ตัวเลข ${min}-${max}`;
  }
  throwIfInvalid(fields);
  if (goal.water_ml !== undefined) goal.water_ml = Math.round(goal.water_ml);
  return goal;
}

function parseWaterGoal(body) {
  const value = parseNumber(body.water_ml, ...WATER_RANGE);
  if (value === undefined) throwIfInvalid({ water_ml: `ใส่ตัวเลข ${WATER_RANGE.join('-')}` });
  return Math.round(value);
}

/** id ใน URL: ผิดรูปแบบถือว่าไม่พบ */
function parseId(value) {
  if (!/^[1-9]\d{0,9}$/.test(value)) throw new HttpError(404, 'ไม่พบข้อมูล');
  return Number(value);
}

module.exports = { MEAL_TYPES, parseFood, parseDate, dateOrToday, parseNewLog, parseLogUpdate, parseGoal, parseWaterGoal, parseId };
