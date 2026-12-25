const express = require('express');
const { getHealth } = require('../controllers/healthController');
const auth = require('../controllers/authController');
const profile = require('../controllers/profileController');
const admin = require('../controllers/adminController');
const { createSessionMiddleware } = require('../config/session');
const { requireAuth, requireAdmin, requireRegistrationOpen } = require('../middleware/auth');
const { verifyCsrf } = require('../middleware/csrf');
const limits = require('../middleware/rateLimits');

const router = express.Router();

// health ไม่ต้องใช้ session จึงตอบได้แม้ฐานข้อมูลล่ม
router.get('/health', getHealth);

router.use(createSessionMiddleware());
router.use(verifyCsrf);

// ---------- ไม่ต้อง login ----------
router.get('/auth/csrf', auth.getCsrf);
router.post('/auth/register', requireRegistrationOpen, limits.registerLimiter, auth.register);
router.post('/auth/login', limits.loginIpLimiter, limits.loginAccountLimiter, auth.login);

// ---------- ทุกอย่างใต้บรรทัดนี้ต้อง login (endpoint ใหม่ถูกป้องกันโดยอัตโนมัติ) ----------
router.use(requireAuth);

router.get('/auth/me', auth.me);
router.post('/auth/logout', auth.logout);
router.put('/auth/password', limits.passwordLimiter, auth.changePassword);
router.get('/profile', profile.getProfile);
router.put('/profile', profile.updateProfile);

// ---------- โมดูลของแต่ละแอป (เพิ่มแอปใหม่: สร้าง src/modules/<ชื่อ>/routes.js แล้วลงทะเบียนที่นี่) ----------
require('../modules/fitness/routes')(router);
require('../modules/finance/routes')(router);
require('../modules/running/routes')(router);

// ---------- ผู้ดูแลระบบ: จัดการบัญชีเท่านั้น ไม่มีทางอ่านข้อมูลสุขภาพของคนอื่น ----------
router.use('/admin', requireAdmin);
router.get('/admin/users', admin.listUsers);
router.post('/admin/users', admin.createUser);
router.put('/admin/users/:id/password', admin.resetPassword);
router.put('/admin/users/:id/active', admin.setActive);

module.exports = router;
