const session = require('express-session');
const env = require('./env');
const MysqlSessionStore = require('../stores/mysqlSessionStore');

const COOKIE_NAME = 'sf.sid';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // ไม่ใช้งาน 7 วันต้อง login ใหม่

const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax' };

function createSessionMiddleware() {
  if (env.sessionSecret.length < 32) {
    throw new Error('ยังไม่มี SESSION_SECRET (อย่างน้อย 32 ตัวอักษร) ให้รัน npm run setup');
  }
  return session({
    name: COOKIE_NAME,
    secret: env.sessionSecret,
    store: new MysqlSessionStore(),
    resave: false,
    saveUninitialized: false,
    rolling: true,
    // 'auto' = ติด Secure เมื่อเข้าผ่าน https (Cloudflare) แต่ยังใช้ http ในบ้านได้
    cookie: { ...cookieOptions, secure: 'auto', maxAge: MAX_AGE_MS },
  });
}

module.exports = { createSessionMiddleware, COOKIE_NAME, cookieOptions };
