const HINTS = {
  ECONNREFUSED: 'ต่อ MySQL ไม่ได้ ตรวจว่ากด Start ที่ MySQL ใน XAMPP Control Panel แล้ว และ DB_PORT ถูกต้อง',
  ETIMEDOUT: 'ต่อ MySQL ไม่ทันเวลา ตรวจ DB_HOST และ DB_PORT',
  ER_ACCESS_DENIED_ERROR: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง ตรวจ DB_USER และ DB_PASSWORD ใน .env',
  ER_ACCESS_DENIED_NO_PASSWORD_ERROR: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง ตรวจ DB_USER และ DB_PASSWORD ใน .env',
  ER_DBACCESS_DENIED_ERROR: 'ผู้ใช้นี้ไม่มีสิทธิ์ในฐานข้อมูลนี้ ตรวจคำสั่ง GRANT ใน README',
  ER_BAD_DB_ERROR: 'ยังไม่มีฐานข้อมูล ให้รัน npm run db:init ก่อน',
};

function explain(error) {
  const hint = HINTS[error.code];
  return `${hint ? `${hint}\n` : ''}[${error.code || 'ERROR'}] ${error.message}`;
}

module.exports = { explain };
