// คำสั่งกู้บัญชีบนเครื่อง server:
//   npm run user:admin -- <username>   ตั้งเป็นผู้ดูแล
//   npm run user:reset -- <username>   ออกรหัสผ่านชั่วคราว และเปิดใช้บัญชี
const crypto = require('node:crypto');
require('../src/config/env');
const pool = require('../src/config/database');
const authService = require('../src/services/authService');
const { explain } = require('./dbErrors');

async function main() {
  const [command, username] = process.argv.slice(2);
  if (!['admin', 'reset'].includes(command) || !username) {
    console.error('ใช้: npm run user:admin -- <username>  หรือ  npm run user:reset -- <username>');
    process.exitCode = 1;
    return;
  }

  const [[user]] = await pool.execute('SELECT id, username FROM users WHERE username = ?', [username]);
  if (!user) {
    console.error(`ไม่พบบัญชี "${username}"`);
    process.exitCode = 1;
    return;
  }

  if (command === 'admin') {
    await pool.execute("UPDATE users SET role = 'admin', is_active = 1 WHERE id = ?", [user.id]);
    console.log(`ตั้ง "${user.username}" เป็นผู้ดูแลแล้ว`);
    return;
  }

  const password = crypto.randomBytes(12).toString('base64url');
  await pool.execute('UPDATE users SET is_active = 1 WHERE id = ?', [user.id]);
  await authService.setPassword(user.id, password, { temporary: true });
  console.log(`รหัสผ่านชั่วคราวของ "${user.username}": ${password}`);
  console.log('login แล้วเปลี่ยนรหัสที่หน้า Settings');
}

main()
  .catch((error) => {
    console.error(explain(error));
    process.exitCode = 1;
  })
  .finally(() => pool.end());
