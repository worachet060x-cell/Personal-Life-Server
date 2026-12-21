const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../../.env'), quiet: true });

function integer(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`${name} ใน .env ต้องเป็นตัวเลข 1-65535`);
  }
  return value;
}

const dbName = process.env.DB_NAME || 'personal_life_server';
if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
  throw new Error('DB_NAME ใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข และ _');
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  host: process.env.HOST || '127.0.0.1',
  port: integer('PORT', 3000),
  sessionSecret: process.env.SESSION_SECRET || '',
  // ปิดไว้เป็นค่าเริ่มต้น เพราะหน้าเว็บอาจเปิดออกอินเทอร์เน็ตผ่าน Cloudflare
  allowRegistration: process.env.ALLOW_REGISTRATION === 'true',
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: integer('DB_PORT', 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: dbName,
  },
};
