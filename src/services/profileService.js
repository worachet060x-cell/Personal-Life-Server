// ทุกฟังก์ชันรับ userId จาก session เท่านั้น
const pool = require('../config/database');
const { bangkokDate } = require('../utils/date');

const COLUMNS = [
  'full_name', 'gender', 'date_of_birth', 'height_cm',
  'target_weight_kg', 'activity_level', 'fitness_goal',
];

const toNumber = (value) => (value === null || value === undefined ? null : Number(value));

async function getProfile(userId) {
  const [[row]] = await pool.execute(
    `SELECT ${COLUMNS.join(', ')} FROM user_profiles WHERE user_id = ?`,
    [userId],
  );
  const [[latest]] = await pool.execute(
    'SELECT weight_kg FROM body_metrics WHERE user_id = ? ORDER BY measurement_date DESC LIMIT 1',
    [userId],
  );
  const profile = Object.fromEntries(COLUMNS.map((column) => [column, row?.[column] ?? null]));
  profile.height_cm = toNumber(profile.height_cm);
  profile.target_weight_kg = toNumber(profile.target_weight_kg);
  profile.current_weight_kg = toNumber(latest?.weight_kg);
  return profile;
}

async function updateProfile(userId, { profile, currentWeight }) {
  // ชื่อคอลัมน์มาจากรายการคงที่ด้านบนเท่านั้น ค่าส่งผ่าน placeholder
  const columns = COLUMNS.filter((column) => Object.hasOwn(profile, column));
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (columns.length) {
      await connection.execute(
        `INSERT INTO user_profiles (user_id, ${columns.join(', ')})
         VALUES (?, ${columns.map(() => '?').join(', ')})
         ON DUPLICATE KEY UPDATE ${columns.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
        [userId, ...columns.map((column) => profile[column])],
      );
    }

    // น้ำหนักปัจจุบันอยู่ใน body_metrics: บันทึกเป็นของวันนี้เฉพาะเมื่อค่าเปลี่ยน
    if (currentWeight !== undefined) {
      const [[latest]] = await connection.execute(
        'SELECT weight_kg FROM body_metrics WHERE user_id = ? ORDER BY measurement_date DESC LIMIT 1',
        [userId],
      );
      if (!latest || Number(latest.weight_kg) !== currentWeight) {
        await connection.execute(
          `INSERT INTO body_metrics (user_id, measurement_date, weight_kg) VALUES (?, ?, ?)
           ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg)`,
          [userId, bangkokDate(), currentWeight],
        );
      }
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return getProfile(userId);
}

module.exports = { getProfile, updateProfile };
