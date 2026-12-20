const { rateLimit } = require('express-rate-limit');

const MINUTE = 60 * 1000;

function limiter(options) {
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: { message: 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่' } },
    ...options,
  });
}

const apiLimiter = limiter({ windowMs: 15 * MINUTE, limit: 600 });

// นับเฉพาะครั้งที่ล้มเหลว ทั้งราย IP และรายบัญชี (กันเดารหัสจากหลาย IP)
const loginIpLimiter = limiter({ windowMs: 15 * MINUTE, limit: 10, skipSuccessfulRequests: true });
const loginAccountLimiter = limiter({
  windowMs: 60 * MINUTE,
  limit: 30,
  skipSuccessfulRequests: true,
  // ตัดเครื่องหมายกำกับ (á = a ตาม collation ของฐานข้อมูล) ไม่งั้นเลี่ยงลิมิตด้วยการสะกดแปลกๆ ได้
  keyGenerator: (req) => `account:${String(req.body?.identifier ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().slice(0, 191)}`,
});

const registerLimiter = limiter({ windowMs: 60 * MINUTE, limit: 10 });
const passwordLimiter = limiter({ windowMs: 15 * MINUTE, limit: 10, skipSuccessfulRequests: true });

module.exports = { apiLimiter, loginIpLimiter, loginAccountLimiter, registerLimiter, passwordLimiter };
