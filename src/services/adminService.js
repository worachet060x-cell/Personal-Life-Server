// จัดการบัญชีสมาชิก เลือกเฉพาะข้อมูลบัญชี ห้ามเพิ่มข้อมูลสุขภาพหรืออาหารในไฟล์นี้
const pool = require('../config/database');
const authService = require('./authService');
const HttpError = require('../utils/httpError');

const SELECT = `
  SELECT u.id, u.username, u.email, u.role, u.is_active, u.created_at, p.full_name
    FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id`;

const toMember = (row) => ({ ...row, is_active: Boolean(row.is_active) });

async function listUsers() {
  const [rows] = await pool.execute(`${SELECT} ORDER BY u.id`);
  return rows.map(toMember);
}

async function getUser(id) {
  const [[row]] = await pool.execute(`${SELECT} WHERE u.id = ?`, [id]);
  if (!row) throw new HttpError(404, 'ไม่พบสมาชิก');
  return toMember(row);
}

async function createMember({ fullName, ...account }) {
  const { id } = await authService.createUser(account);
  await authService.setPassword(id, account.password, { temporary: true }); // ผู้ดูแลรู้รหัสนี้ สมาชิกต้องเปลี่ยนเอง
  if (fullName) {
    try {
      await pool.execute('INSERT INTO user_profiles (user_id, full_name) VALUES (?, ?)', [id, fullName]);
    } catch (error) {
      await pool.execute('DELETE FROM users WHERE id = ?', [id]); // ไม่ทิ้งบัญชีครึ่งๆ กลางๆ
      throw error;
    }
  }
  return getUser(id);
}

// ผู้ดูแลจัดการบัญชีตัวเองจากหน้านี้ไม่ได้ จึงปิดบัญชีตัวเองจนไม่เหลือผู้ดูแลไม่ได้
async function otherUser(adminId, id) {
  if (adminId === id) {
    throw new HttpError(400, 'จัดการบัญชีของตัวเองจากหน้านี้ไม่ได้ (เปลี่ยนรหัสผ่านได้ที่ Settings)');
  }
  const member = await getUser(id);
  if (member.role === 'admin') throw new HttpError(403, 'จัดการบัญชีผู้ดูแลคนอื่นจากหน้านี้ไม่ได้');
  return member;
}

async function resetPassword(adminId, id, password) {
  await otherUser(adminId, id);
  await authService.setPassword(id, password, { temporary: true });
}

async function setActive(adminId, id, active) {
  await otherUser(adminId, id);
  await pool.execute('UPDATE users SET is_active = ? WHERE id = ?', [active ? 1 : 0, id]);
  if (!active) await authService.endSessions(id);
  return getUser(id);
}

module.exports = { listUsers, createMember, resetPassword, setActive };
