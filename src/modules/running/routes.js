// Running: กิจกรรมวิ่งและสถิติ
// เรียกหลัง requireAuth แล้ว ทุก route จึงต้อง login โดยอัตโนมัติ
const express = require('express');
const { rateLimit } = require('express-rate-limit');
const analytics = require('./controllers/analyticsController');
const uploads = require('./controllers/uploadController');
const { MAX_IMAGE_BYTES } = require('./services/imageService');

// รับไฟล์ภาพดิบ (ไม่ใช้ multipart) ชนิดอื่นจะไม่ถูกอ่าน body และถูกปฏิเสธที่ controller
const imageBody = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: MAX_IMAGE_BYTES });

// OCR กิน CPU: จำกัดต่อบัญชี (ตัวแปร session ผ่านการ login แล้วเสมอ)
const ocrLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: Number(process.env.RUNNING_OCR_LIMIT) || 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `running-ocr:${req.session.userId}`,
  message: { error: { message: 'อ่านภาพหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่' } },
});

module.exports = function registerRunning(router) {
  router.get('/running/dashboard', analytics.dashboard);

  router.post('/running/uploads', imageBody, uploads.upload);
  router.post('/running/ocr', ocrLimiter, uploads.runOcr);
  router.get('/running/imports/:id', uploads.getImport);
  router.delete('/running/imports/:id', uploads.cancelImport);
  router.get('/running/images/:id', uploads.getImage);
  router.delete('/running/images/:id', uploads.removeImage);
};
