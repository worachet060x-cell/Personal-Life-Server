const pool = require('../../../config/database');
const profileService = require('../../../services/profileService');
const { calculate } = require('./calculationService');
const HttpError = require('../../../utils/httpError');
const { bangkokDate } = require('../../../utils/date');

const MACROS = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
const DEFAULT_WATER_ML = 2000;

/** เป้าหมายที่มีผลในวันนั้น (ยังไม่เคยตั้ง = null, ตั้งแค่น้ำ = ค่าอาหารเป็น null) */
async function getGoal(userId, date) {
  const [[row]] = await pool.execute(
    `SELECT effective_date, ${MACROS.join(', ')}, water_ml, is_custom FROM nutrition_goals
     WHERE user_id = ? AND effective_date <= ? ORDER BY effective_date DESC LIMIT 1`,
    [userId, date],
  );
  if (!row) return null;
  for (const key of MACROS) row[key] = row[key] === null ? null : Number(row[key]);
  row.is_custom = Boolean(row.is_custom);
  return row;
}

/** บันทึกเป็นเป้าหมายของวันนี้ (ของวันก่อนเก็บไว้เป็นประวัติ) ค่าที่ไม่ส่งมาคงเดิม */
async function saveGoal(userId, changes, { custom } = {}) {
  const today = bangkokDate();
  const previous = await getGoal(userId, today);
  const next = {
    ...Object.fromEntries(MACROS.map((key) => [key, previous?.[key] ?? null])),
    water_ml: previous?.water_ml ?? DEFAULT_WATER_ML,
    is_custom: previous?.is_custom ?? false,
    ...changes,
  };
  if (custom !== undefined) next.is_custom = custom;

  const columns = [...MACROS, 'water_ml', 'is_custom'];
  await pool.execute(
    `INSERT INTO nutrition_goals (user_id, effective_date, ${columns.join(', ')})
     VALUES (?, ?, ${columns.map(() => '?').join(', ')})
     ON DUPLICATE KEY UPDATE ${columns.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
    [userId, today, ...columns.map((column) => next[column])],
  );
  return getGoal(userId, today);
}

async function getCalculation(userId) {
  return calculate(await profileService.getProfile(userId));
}

/** ใช้ค่าที่ server คำนวณจากโปรไฟล์ ไม่รับตัวเลขจาก client */
async function applyRecommended(userId) {
  const { recommended, missing, notes } = await getCalculation(userId);
  if (!recommended) {
    throw new HttpError(400, missing.length ? `กรอกโปรไฟล์ให้ครบก่อน: ${missing.join(', ')}` : notes[0]);
  }
  return saveGoal(userId, recommended, { custom: false });
}

module.exports = { getGoal, saveGoal, getCalculation, applyRecommended };
