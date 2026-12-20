const bcrypt = require('bcrypt');
const pool = require('../config/database');
const HttpError = require('../utils/httpError');

const BCRYPT_ROUNDS = 12;
// ใช้เทียบตอนไม่พบผู้ใช้ เพื่อให้เวลาตอบใกล้เคียงกัน เดาจากความเร็วไม่ได้ว่ามีบัญชีไหม
const DUMMY_HASH = bcrypt.hashSync('no-such-user', BCRYPT_ROUNDS);

const publicUser = ({ id, username, email, role, must_change_password: mustChange }) => (
  { id, username, email, role, must_change_password: Boolean(mustChange) });

async function createUser({ username, email, password }) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  try {
    const [result] = await pool.execute(
      'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)',
      [username, email, passwordHash],
    );
    return { id: result.insertId, username, email, role: 'member' };
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้แล้ว');
    throw error;
  }
}

async function verifyCredentials(identifier, password) {
  const column = identifier.includes('@') ? 'email' : 'username'; // ค่าคงที่ ไม่ได้มาจากผู้ใช้
  const [[user]] = await pool.execute(
    `SELECT id, username, email, role, must_change_password, is_active, password_hash FROM users WHERE ${column} = ?`,
    [identifier],
  );
  const matches = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  // บัญชีที่ถูกปิดตอบเหมือนรหัสผิด ไม่บอกสถานะบัญชี
  return user && matches && user.is_active ? publicUser(user) : null;
}

async function findUser(id) {
  const [[user]] = await pool.execute(
    'SELECT id, username, email, role, must_change_password FROM users WHERE id = ? AND is_active = 1',
    [id],
  );
  return user ? publicUser(user) : null;
}

/** เปลี่ยนรหัสแล้วเตะ session ของผู้ใช้นี้ทุกเครื่อง (ผู้เรียกต้องออก session ใหม่ให้เครื่องปัจจุบัน) */
async function changePassword(userId, currentPassword, newPassword) {
  const [[user]] = await pool.execute('SELECT password_hash FROM users WHERE id = ?', [userId]);
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
    throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง', { currentPassword: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' });
  }
  await setPassword(userId, newPassword);
}

async function setPassword(userId, newPassword, { temporary = false } = {}) {
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await pool.execute(
    'UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?',
    [passwordHash, temporary ? 1 : 0, userId],
  );
  await endSessions(userId);
}

async function endSessions(userId) {
  await pool.execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
}

/** ถ้ายังไม่มีผู้ดูแล ให้บัญชีแรกสุดเป็น admin คืนชื่อบัญชีที่ถูกตั้ง (หรือ null) */
async function ensureAdmin() {
  const [[admin]] = await pool.execute("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 LIMIT 1");
  if (admin) return null;
  const [[first]] = await pool.execute('SELECT id, username FROM users WHERE is_active = 1 ORDER BY id LIMIT 1');
  if (!first) return null;
  await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [first.id]);
  return first.username;
}

module.exports = {
  createUser, verifyCredentials, findUser, changePassword, setPassword, endSessions, ensureAdmin,
};
